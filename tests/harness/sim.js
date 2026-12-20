// Whole-game simulation: deterministic bot games and random-action fuzzing.
import { makeRng } from '../../src/game/board.js';
import { totalVP, RuleError, applyAction } from '../../src/game/rules.js';
import { Game } from './game.js';
import { legalActions, compareLegal } from './legal.js';
import { findLeaks } from './invariants.js';

/**
 * Play one bot-only game. Same options -> same game.
 * Returns { game, steps, turns, winner, reason }.
 */
export function botGame({ players = 4, seed = 1, winPoints, maxSteps = 20000 } = {}) {
  const game = new Game({ players, seed, winPoints, startingPlayer: seed % (typeof players === 'number' ? players : players.length) });
  const r = game.runBots({ maxSteps });
  return { game, steps: r.steps, turns: game.state.turnNumber, winner: game.state.winner, reason: r.reason };
}

/** Run many bot games and summarise them. Throws nothing; failures are collected. */
export function simulate({ games = 100, players = 4, seed = 1, winPoints, maxSteps = 20000 } = {}) {
  const results = [];
  const failures = [];
  for (let i = 0; i < games; i++) {
    const gs = seed + i;
    const n = Array.isArray(players) ? players[i % players.length] : players;
    try {
      const r = botGame({ players: n, seed: gs, winPoints, maxSteps });
      results.push({ seed: gs, players: n, turns: r.turns, steps: r.steps, winner: r.winner, reason: r.reason, vp: r.game.state.players.map((_, p) => totalVP(r.game.state, p)) });
      if (r.reason !== 'ended') failures.push({ seed: gs, players: n, error: `game did not end (${r.reason} after ${r.steps} steps)` });
    } catch (e) {
      failures.push({ seed: gs, players: n, error: e.message });
    }
  }
  const done = results.filter((r) => r.reason === 'ended');
  const turns = done.map((r) => r.turns).sort((a, b) => a - b);
  const winsBySeat = {};
  for (const r of done) winsBySeat[r.winner] = (winsBySeat[r.winner] || 0) + 1;
  return {
    games,
    finished: done.length,
    failures,
    turns: turns.length ? { min: turns[0], median: turns[turns.length >> 1], max: turns[turns.length - 1], mean: +(turns.reduce((a, b) => a + b, 0) / turns.length).toFixed(1) } : null,
    winsBySeat,
    results,
  };
}

// Values that must never be accepted where the engine expects an id.
const BAD_IDS = [1.5, NaN, -1, 1e9, Infinity, null, undefined, '3', '0', true, {}, [], [1, 2]];
const BAD_TYPES = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', '', 'nope'];
const BAD_RESOURCES = ['gold', '__proto__', 'constructor', '', null, 3, ['ore']];
const BAD_HANDS = [{ gold: 1 }, { timber: -1 }, { timber: 1.5 }, { timber: '1' }, { timber: NaN }, { timber: Infinity }, null, 'ore', [], { __proto__: null, toString: 1 }];

/**
 * Corrupt a legal action so that it must be rejected: a bad id, a bad resource,
 * a bad hand or a non-action type. Returns null when nothing can be corrupted.
 */
export function corrupt(action, pick) {
  const choose = (arr) => arr[Math.floor(pick() * arr.length)];
  const a = { ...action };
  const idFields = ['vertex', 'edge', 'hex', 'target', 'id', 'counterId', 'with'].filter((k) => k in a);
  const roll = pick();
  if (roll < 0.25) return { ...a, type: choose(BAD_TYPES) };
  if (idFields.length && roll < 0.75) {
    a[choose(idFields)] = choose(BAD_IDS);
    return a;
  }
  if (a.type === 'discard' || a.type === 'offerTrade' || a.type === 'counterTrade') {
    const k = a.type === 'discard' ? 'resources' : choose(['give', 'want']);
    a[k] = choose(BAD_HANDS);
    return a;
  }
  if (a.type === 'bankTrade') { a[choose(['give', 'get'])] = choose(BAD_RESOURCES); return a; }
  if (a.type === 'playDev' && a.card === 'monopoly') { a.resource = choose(BAD_RESOURCES); return a; }
  if (a.type === 'playDev' && a.card === 'yearOfPlenty') { a.resources = choose([['ore'], ['ore', 'gold'], 'ore', null, ['ore', 'ore', 'ore']]); return a; }
  if (a.type === 'playDev') { a.card = choose(['university', 'gold', '__proto__', null]); return a; }
  return { ...a, type: choose(BAD_TYPES) };
}

/** Throws unless the engine rejects `bad` with a RuleError and leaves the state alone. */
function expectRejected(g, p, bad) {
  const before = JSON.stringify(g.state);
  let ok = false;
  try {
    applyAction(g.state, p, bad, () => 0.5);
  } catch (e) {
    if (!(e instanceof RuleError)) throw new Error(`malformed action crashed the engine (${e.constructor.name}: ${e.message}): p${p} ${describeBad(bad)}`);
    ok = true;
  }
  if (!ok) throw new Error(`malformed action was accepted: p${p} ${describeBad(bad)}`);
  if (JSON.stringify(g.state) !== before) throw new Error(`rejected action mutated the input state: p${p} ${describeBad(bad)}`);
}

function describeBad(a) {
  return JSON.stringify(a, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v === undefined ? '(undefined)' : v));
}

/**
 * Fuzz the engine with random legal actions (mixed with bot moves), checking
 * invariants after every action, that some player can always act, that redacted
 * views leak nothing and (every `compareEvery` steps) that legalActions matches a
 * brute-force check against applyAction.
 *
 * options: games, seed, players (number or list cycled per game), maxSteps per game,
 *          botShare (0-1, chance of using the bot's move; default 0.5),
 *          offers (allow random offerTrade, default true), compareEvery (default 0 = off),
 *          chaos (0-1, chance per step of also sending a corrupted copy of a legal
 *          action, which must be rejected with a RuleError; default 0),
 *          stopOnFailure (default true)
 * Returns { games, steps, failures: [{ game, seed, step, error, trace }] }.
 */
export function fuzz({
  games = 50, seed = 1, players = [2, 3, 4], maxSteps = 3000, botShare = 0.5, offers = true, compareEvery = 0, chaos = 0, stopOnFailure = true,
} = {}) {
  const failures = [];
  let total = 0;
  let ended = 0;
  for (let i = 0; i < games; i++) {
    const gs = seed + i;
    const n = Array.isArray(players) ? players[i % players.length] : players;
    const pick = makeRng((gs * 2654435761) >>> 0);
    const g = new Game({ players: n, seed: gs, startingPlayer: gs % n });
    let step = 0;
    try {
      for (; step < maxSteps && g.state.phase !== 'ended'; step++) {
        const s = g.state;
        const options = [];
        for (let p = 0; p < n; p++) for (const a of legalActions(s, p, { offers, discardLimit: 30 })) options.push({ p, a });
        if (!options.length) throw new Error(`deadlock: no player has a legal action\n${g.summary()}`);
        if (compareEvery && step % compareEvery === 0) {
          for (let p = 0; p < n; p++) {
            const { missing, extra } = compareLegal(s, p);
            if (missing.length || extra.length) throw new Error(`legalActions disagrees with applyAction for p${p}: missing ${JSON.stringify(missing)} extra ${JSON.stringify(extra)}`);
          }
        }
        if (chaos && pick() < chaos) {
          const base = options[Math.floor(pick() * options.length)];
          expectRejected(g, base.p, corrupt(base.a, pick));
        }
        let choice = null;
        if (pick() < botShare) {
          const actorsNow = [...new Set(options.map((o) => o.p))];
          const p = actorsNow[Math.floor(pick() * actorsNow.length)];
          const a = g.botMove(p);
          if (a) choice = { p, a, bot: true };
        }
        if (!choice) choice = options[Math.floor(pick() * options.length)];
        try {
          g.act(choice.p, choice.a);
        } catch (e) {
          if (choice.bot && e instanceof RuleError) throw new Error(`bot p${choice.p} proposed an illegal move: ${e.message}`);
          if (e instanceof RuleError) throw new Error(`legalActions listed a move the rules reject: ${e.message}`);
          throw e;
        }
        g.clock += 1000;
        for (let v = -1; v < n; v++) {
          const leaks = findLeaks(g.state, v);
          if (leaks.length) throw new Error(`redaction leak for viewer ${v}: ${leaks.join('; ')}`);
        }
      }
    } catch (e) {
      failures.push({ game: i, seed: gs, players: n, step, error: e.message, trace: g.trace() });
    }
    total += step;
    if (g.state.phase === 'ended') ended++;
    if (failures.length && stopOnFailure) break;
  }
  return { games, steps: total, ended, failures };
}
