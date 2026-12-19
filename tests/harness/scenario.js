// JSON scenarios: describe a situation and a list of steps, no JavaScript needed.
// See tests/harness/README.md for the format. runScenario never throws for a
// failing scenario; it returns { ok, name, error, failedStep, transcript, game }.
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { RuleError } from '../../src/game/rules.js';
import { Game } from './game.js';
import { HarnessError, normalizeAction } from './refs.js';
import { legalActions } from './legal.js';

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const isOp = (x) => isObj(x) && Object.keys(x).length > 0 && Object.keys(x).every((k) => k.startsWith('$'));
const show = (x) => JSON.stringify(x);

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Compare actual against expected. Objects match partially (only listed keys),
 * arrays and primitives exactly. Operators: $eq (exact deep), $ne, $gt, $gte, $lt,
 * $lte, $in, $contains (array element / substring), $len, $exists, $not, $match (regex).
 * Returns a list of mismatch descriptions.
 */
export function match(actual, expected, path = '') {
  const at = path || '(root)';
  if (isOp(expected)) {
    const out = [];
    for (const [op, v] of Object.entries(expected)) {
      switch (op) {
        case '$eq': if (!deepEqual(actual, v)) out.push(`${at}: expected exactly ${show(v)}, got ${show(actual)}`); break;
        case '$ne': if (deepEqual(actual, v)) out.push(`${at}: expected anything but ${show(v)}`); break;
        case '$gt': if (!(actual > v)) out.push(`${at}: expected > ${v}, got ${show(actual)}`); break;
        case '$gte': if (!(actual >= v)) out.push(`${at}: expected >= ${v}, got ${show(actual)}`); break;
        case '$lt': if (!(actual < v)) out.push(`${at}: expected < ${v}, got ${show(actual)}`); break;
        case '$lte': if (!(actual <= v)) out.push(`${at}: expected <= ${v}, got ${show(actual)}`); break;
        case '$in': if (!v.some((x) => deepEqual(x, actual))) out.push(`${at}: expected one of ${show(v)}, got ${show(actual)}`); break;
        case '$contains':
          if (typeof actual === 'string') { if (!actual.includes(v)) out.push(`${at}: expected to contain ${show(v)}, got ${show(actual)}`); }
          else if (!Array.isArray(actual) || !actual.some((x) => match(x, v).length === 0)) out.push(`${at}: expected an element matching ${show(v)}, got ${show(actual)}`);
          break;
        case '$len': {
          const len = actual == null ? undefined : Array.isArray(actual) || typeof actual === 'string' ? actual.length : Object.keys(actual).length;
          out.push(...match(len, v, `${at}.length`));
          break;
        }
        case '$exists': if ((actual !== undefined && actual !== null) !== v) out.push(`${at}: expected ${v ? 'a value' : 'no value'}, got ${show(actual)}`); break;
        case '$not': if (match(actual, v).length === 0) out.push(`${at}: expected not to match ${show(v)}`); break;
        case '$match': if (typeof actual !== 'string' || !new RegExp(v, 'i').test(actual)) out.push(`${at}: expected to match /${v}/i, got ${show(actual)}`); break;
        default: out.push(`${at}: unknown operator ${op}`);
      }
    }
    return out;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return [`${at}: expected array ${show(expected)}, got ${show(actual)}`];
    if (actual.length !== expected.length) return [`${at}: expected ${show(expected)}, got ${show(actual)}`];
    return expected.flatMap((e, i) => match(actual[i], e, `${path}[${i}]`));
  }
  if (isObj(expected)) {
    if (!isObj(actual)) return [`${at}: expected object ${show(expected)}, got ${show(actual)}`];
    return Object.entries(expected).flatMap(([k, v]) => match(actual[k], v, path ? `${path}.${k}` : k));
  }
  return actual === expected ? [] : [`${at}: expected ${show(expected)}, got ${show(actual)}`];
}

/** Read a dotted path ("players.0.hand.ore", "vp.1") from an object. */
export function getPath(obj, path) {
  return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/**
 * Check an expect block ({ path: matcher, ... }) against a game. Returns mismatches.
 * Paths starting "view.N." read the redacted state player N receives (N = -1: spectator).
 */
export function checkExpect(game, expect) {
  const probe = game.probe();
  const views = new Map();
  return Object.entries(expect).flatMap(([path, want]) => {
    const m = /^view\.(-?\d+)\.(.+)$/.exec(path);
    if (!m) return match(getPath(probe, path), want, path);
    const viewer = Number(m[1]);
    if (!views.has(viewer)) views.set(viewer, game.view(viewer));
    return match(getPath(views.get(viewer), m[2]), want, path);
  });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

const perPlayer = (obj, fn) => {
  for (const [p, v] of Object.entries(obj || {})) fn(Number(p), v);
};

/** Apply a setup block (used by "setup" and by "set" steps). Order is fixed: see README. */
export function applySetup(g, setup = {}) {
  const known = ['tiles', 'harbors', 'winPoints', 'autoSetup', 'pieces', 'raider', 'knights', 'dev', 'deckTop', 'deckSize', 'hands', 'bank', 'play', 'raw'];
  for (const k of Object.keys(setup)) if (!known.includes(k)) throw new HarnessError(`Unknown setup key "${k}" (known: ${known.join(', ')})`);
  for (const [h, t] of Object.entries(setup.tiles || {})) g.withTile(Number(h), t);
  for (const [i, type] of Object.entries(setup.harbors || {})) g.withHarbor(Number(i), type);
  if (setup.winPoints != null) g.withWinPoints(setup.winPoints);
  if (setup.autoSetup) g.autoSetup();
  perPlayer(setup.pieces, (p, pc) => {
    for (const v of pc.settlements || []) g.withSettlement(p, v);
    for (const v of pc.cities || []) g.withCity(p, v);
    for (const e of pc.roads || []) g.withRoad(p, e);
    for (const path of [].concat(pc.path || [])) g.withRoadPath(p, path.from, path.length, { avoid: path.avoid || [] });
  });
  if (setup.raider != null) g.withRaider(setup.raider);
  perPlayer(setup.knights, (p, n) => g.withKnights(p, n));
  perPlayer(setup.dev, (p, cards) => {
    for (const c of cards) {
      if (typeof c === 'string') g.withDev(p, c);
      else g.withDev(p, c.type, { playable: c.playable ?? true });
    }
  });
  if (setup.deckTop) g.withDeckTop(setup.deckTop);
  if (setup.deckSize != null) g.withDeckSize(setup.deckSize);
  perPlayer(setup.hands, (p, h) => g.withHand(p, h));
  if (setup.bank) g.withBank(setup.bank);
  if (setup.play) g.startPlay(setup.play === true ? {} : setup.play);
  if (setup.raw) g.mutate((s) => Object.assign(s, JSON.parse(JSON.stringify(setup.raw))));
  return g;
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

function ruleMessage(e) {
  return e.ruleMessage ?? e.message;
}

function failsMatch(msg, want) {
  if (want === true) return true;
  return msg.toLowerCase().includes(String(want).toLowerCase());
}

function untilFn(until) {
  if (!until) return undefined;
  return (g) => checkExpect(g, until).length === 0;
}

const STEP_KINDS = ['act', 'expect', 'bots', 'set', 'can', 'cannot', 'legal', 'print'];

function runStep(g, step, transcript) {
  const kinds = STEP_KINDS.filter((k) => k in step);
  if (kinds.length !== 1) throw new HarnessError(`A step needs exactly one of ${STEP_KINDS.join(', ')}; got ${JSON.stringify(Object.keys(step))}`);
  const kind = kinds[0];
  const p = step.player ?? null;
  switch (kind) {
    case 'act': {
      const player = p ?? g.state.current;
      if (step.fails != null && step.fails !== false) {
        const msg = g.fails(player, step.act, undefined, { raw: !!step.raw });
        if (!failsMatch(msg, step.fails)) throw new HarnessError(`p${player} ${JSON.stringify(step.act)} failed with "${msg}", expected it to mention "${step.fails}"`);
        transcript.push(`p${player} ${JSON.stringify(step.act)} rejected: ${msg}`);
        return;
      }
      try {
        const events = g.act(player, step.act, { dice: step.dice, steal: step.steal, rng: step.rng, raw: !!step.raw });
        transcript.push(`p${player} ${JSON.stringify(step.raw ? step.act : normalizeAction(step.act))} -> ${events.map((e) => e.type).join(', ') || 'ok'}`);
      } catch (e) {
        if (e instanceof RuleError) throw new HarnessError(`Rule rejected the action: ${e.message}`);
        throw e;
      }
      return;
    }
    case 'expect': {
      const bad = checkExpect(g, step.expect);
      if (bad.length) throw new HarnessError(`Expectation failed:\n  - ${bad.join('\n  - ')}`);
      transcript.push(`expect ${Object.keys(step.expect).join(', ')}: ok`);
      return;
    }
    case 'bots': {
      const b = step.bots === true ? {} : step.bots;
      const r = g.runBots({ seats: b.seats, until: untilFn(b.until), maxSteps: b.maxSteps ?? 20000, decline: !!b.decline });
      transcript.push(`bots ran ${r.steps} steps (${r.reason}${r.waitingFor?.length ? `, waiting for p${r.waitingFor.join(', p')}` : ''})`);
      if (b.until && r.reason !== 'until') throw new HarnessError(`bots stopped (${r.reason}) before reaching ${JSON.stringify(b.until)}`);
      if (b.expectReason && r.reason !== b.expectReason) throw new HarnessError(`bots stopped with ${r.reason}, expected ${b.expectReason}`);
      return;
    }
    case 'set':
      applySetup(g, step.set);
      transcript.push(`set ${Object.keys(step.set).join(', ')}`);
      return;
    case 'can':
    case 'cannot': {
      const player = p ?? g.state.current;
      const ok = g.can(player, step[kind], { raw: !!step.raw });
      if (ok !== (kind === 'can')) {
        const why = ok ? 'it is legal' : `it is rejected: ${(() => { try { return g.fails(player, step[kind]); } catch (e) { return e.message; } })()}`;
        throw new HarnessError(`Expected p${player} ${kind === 'can' ? 'to be able' : 'not to be able'} to ${JSON.stringify(step[kind])}, but ${why}`);
      }
      transcript.push(`p${player} ${kind} ${JSON.stringify(step[kind])}: ok`);
      return;
    }
    case 'legal': {
      const spec = step.legal;
      const player = spec.player ?? p ?? g.state.current;
      const list = legalActions(g.state, player, { offers: !!spec.offers });
      const out = [];
      for (const want of spec.includes || []) if (!list.some((a) => match(a, normalizeAction(want)).length === 0)) out.push(`no legal action matches ${JSON.stringify(want)}`);
      for (const nope of spec.excludes || []) {
        const hit = list.find((a) => match(a, normalizeAction(nope)).length === 0);
        if (hit) out.push(`legal action ${JSON.stringify(hit)} matches excluded ${JSON.stringify(nope)}`);
      }
      if (spec.count != null) out.push(...match(list.length, spec.count, 'count'));
      if (spec.types != null) out.push(...match([...new Set(list.map((a) => a.type))].sort(), spec.types, 'types'));
      if (out.length) throw new HarnessError(`Legal actions for p${player} (${list.length}):\n  - ${out.join('\n  - ')}`);
      transcript.push(`p${player} legal actions (${list.length}): ok`);
      return;
    }
    case 'print':
      transcript.push(g.summary());
      return;
    default:
      throw new HarnessError(`Unknown step kind ${kind}`);
  }
}

/**
 * Run a scenario object. Options: game (an existing Game to continue).
 * Returns { ok, name, error, failedStep, stepIndex, transcript, game }.
 */
export function runScenario(spec, { game } = {}) {
  const name = spec.name || '(unnamed scenario)';
  const transcript = [];
  let g = game;
  let i = -1;
  try {
    const known = ['name', 'description', 'game', 'setup', 'steps', 'tags', '$schema'];
    for (const k of Object.keys(spec)) if (!known.includes(k)) throw new HarnessError(`Unknown scenario key "${k}" (known: ${known.join(', ')})`);
    const gameKeys = ['players', 'seed', 'startingPlayer', 'winPoints', 'board', 'invariants'];
    for (const k of Object.keys(spec.game || {})) if (!gameKeys.includes(k)) throw new HarnessError(`Unknown game key "${k}" (known: ${gameKeys.join(', ')})`);
    if (!g) g = new Game({ players: 4, seed: 1, ...(spec.game || {}) });
    applySetup(g, spec.setup);
    const steps = spec.steps || [];
    for (i = 0; i < steps.length; i++) runStep(g, steps[i], transcript);
    return { ok: true, name, transcript, game: g };
  } catch (e) {
    const failedStep = i >= 0 ? spec.steps[i] : null;
    const where = i >= 0 ? `step ${i + 1}${failedStep?.note ? ` (${failedStep.note})` : ''}: ${JSON.stringify(failedStep)}` : 'setup';
    const state = g ? `\nState:\n${g.summary()}` : '';
    const error = `${name}\nFailed at ${where}\n${e instanceof HarnessError || e instanceof RuleError ? e.message : e.stack}${state}`;
    return { ok: false, name, error, failedStep, stepIndex: i, transcript, game: g };
  }
}

export function loadScenario(file) {
  const text = readFileSync(file, 'utf8');
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new HarnessError(`${file}: invalid JSON (${e.message})`);
  }
}

/** All *.json scenario files under the given files/directories (recursively). */
export function scenarioFiles(paths) {
  const out = [];
  for (const p of paths) {
    if (statSync(p).isDirectory()) {
      for (const f of readdirSync(p).sort()) {
        const full = join(p, f);
        if (statSync(full).isDirectory()) out.push(...scenarioFiles([full]));
        else if (f.endsWith('.json')) out.push(full);
      }
    } else out.push(p);
  }
  return out;
}
