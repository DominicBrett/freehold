#!/usr/bin/env node
// Command-line front end for the FREEHOLD rules harness (tests/harness).
// Run `npm run harness -- help` for usage.
import { writeFileSync, mkdirSync, readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  Game, runScenario, loadScenario, scenarioFiles, simulate, fuzz,
} from '../tests/harness/index.js';
import { generateMap } from '../src/game/board.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const HELP = `FREEHOLD rules harness

Usage: npm run harness -- <command> [options]

  board [--seed N] [--full]
      Print the map for a seed: hex ids, terrain, numbers, corner vertex ids and
      harbors. --full adds every vertex with its hexes, neighbours and harbor.

  scenario [paths...] [--verbose]
      Run JSON scenarios (files or directories; default tests/scenarios).
      --verbose prints each step's transcript.

  state <scenario.json> [--player P] [--legal] [--full]
      Run a scenario and print the final state, optionally the legal actions of
      player P (default: current player) and the board.

  sim [--games N] [--players 2,3,4] [--seed S] [--win N] [--json]
      Play bot-only games and report turn counts, wins per seat and failures.

  fuzz [--games N] [--seed S] [--players 2,3,4] [--steps N] [--bot-share F]
       [--compare N] [--chaos F] [--no-offers] [--out FILE]
      Play games with random legal moves mixed with bot moves, checking invariants,
      redaction and progress after every action. --compare N also cross-checks
      legalActions against applyAction every N steps. --chaos F (0-1) also sends
      corrupted copies of legal moves, which must be rejected cleanly. A failure writes a replayable
      trace (default .scratch/harness/fuzz-failure.json).

  replay <trace.json> [--up-to N] [--steps]
      Rebuild a game from a trace and print its state (and, with --steps, the actions).

Exit code is 1 when any scenario, simulation or fuzz game fails.`;

function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next != null && !next.startsWith('--')) { opt[k] = next; i++; } else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

const num = (v, d) => (v == null || v === true ? d : Number(v));
const list = (v, d) => (v == null || v === true ? d : String(v).split(',').map(Number));

function cmdBoard(opt) {
  const seed = num(opt.seed, 1);
  const g = new Game({ players: 2, board: generateMap(seed), seed });
  console.log(`Board for seed ${seed}`);
  console.log(g.board({ full: !!opt.full }));
  return 0;
}

function cmdScenario(pos, opt) {
  const files = scenarioFiles(pos.length ? pos : [join(root, 'tests/scenarios')]);
  let failed = 0;
  for (const f of files) {
    const r = runScenario(loadScenario(f));
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  (${f.replace(root + '\\', '').replace(root + '/', '')})`);
    if (opt.verbose) for (const line of r.transcript) console.log('      ' + line.replace(/\n/g, '\n      '));
    if (!r.ok) {
      failed++;
      console.log('      ' + r.error.replace(/\n/g, '\n      '));
    }
  }
  console.log(`\n${files.length - failed}/${files.length} scenarios passed`);
  return failed ? 1 : 0;
}

function cmdState(pos, opt) {
  if (!pos[0]) throw new Error('state needs a scenario file');
  const r = runScenario(loadScenario(pos[0]));
  if (!r.ok) console.log(r.error + '\n');
  const g = r.game;
  if (!g) return 1;
  if (opt.full) console.log(g.board({ full: true }) + '\n');
  console.log(g.summary());
  console.log('\nRecent log:\n  ' + g.log(8).join('\n  '));
  if (opt.legal) {
    const p = num(opt.player, g.state.current);
    const acts = g.legal(p);
    console.log(`\nLegal actions for p${p} (${acts.length}):`);
    for (const a of acts) console.log('  ' + JSON.stringify(a));
  }
  return r.ok ? 0 : 1;
}

function cmdSim(opt) {
  const res = simulate({ games: num(opt.games, 50), players: list(opt.players, [2, 3, 4]), seed: num(opt.seed, 1), winPoints: opt.win ? Number(opt.win) : undefined });
  if (opt.json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(`${res.finished}/${res.games} games finished`);
    if (res.turns) console.log(`turns: min ${res.turns.min}, median ${res.turns.median}, mean ${res.turns.mean}, max ${res.turns.max}`);
    console.log(`wins by seat: ${JSON.stringify(res.winsBySeat)}`);
    for (const f of res.failures) console.log(`FAIL seed ${f.seed} (${f.players} players): ${f.error}`);
  }
  return res.failures.length ? 1 : 0;
}

function cmdFuzz(opt) {
  const t0 = Date.now();
  const res = fuzz({
    games: num(opt.games, 30),
    seed: num(opt.seed, 1),
    players: list(opt.players, [2, 3, 4]),
    maxSteps: num(opt.steps, 3000),
    botShare: num(opt['bot-share'], 0.5),
    compareEvery: num(opt.compare, 0),
    offers: !opt['no-offers'],
    chaos: num(opt.chaos, 0),
  });
  console.log(`${res.games} games, ${res.steps} actions, ${res.ended} reached a winner, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (!res.failures.length) {
    console.log('no failures');
    return 0;
  }
  const f = res.failures[0];
  const out = resolve(opt.out && opt.out !== true ? opt.out : join(root, '.scratch/harness/fuzz-failure.json'));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(f.trace));
  console.log(`FAIL game ${f.game} (seed ${f.seed}, ${f.players} players) at step ${f.step}:\n  ${f.error.replace(/\n/g, '\n  ')}`);
  console.log(`\nTrace written to ${out}`);
  console.log(`Reproduce: npm run harness -- fuzz --games 1 --seed ${f.seed} --players ${f.players}${opt.compare ? ` --compare ${opt.compare}` : ''}${opt.chaos ? ` --chaos ${opt.chaos}` : ''}`);
  console.log(`Inspect:   npm run harness -- replay "${out}" --steps`);
  return 1;
}

function cmdReplay(pos, opt) {
  if (!pos[0]) throw new Error('replay needs a trace file');
  const trace = JSON.parse(readFileSync(pos[0], 'utf8'));
  const g = Game.replay(trace, { upTo: num(opt['up-to'], Infinity), invariants: false });
  if (opt.steps) {
    const acts = trace.steps.filter((s) => !s.state);
    const shown = acts.slice(0, g.history.length);
    shown.forEach((s, i) => console.log(`${String(i + 1).padStart(5)}  p${s.p} ${JSON.stringify(s.action)}`));
    console.log('');
  }
  console.log(`Replayed ${g.history.length} actions`);
  console.log(g.summary());
  const next = trace.steps.filter((s) => !s.state)[g.history.length];
  if (next) console.log(`\nNext action in trace: p${next.p} ${JSON.stringify(next.action)}`);
  return 0;
}

const { pos, opt } = parseArgs(process.argv.slice(2));
const cmd = pos.shift();
let code = 0;
try {
  switch (cmd) {
    case 'board': code = cmdBoard(opt); break;
    case 'scenario': case 'scenarios': code = cmdScenario(pos, opt); break;
    case 'state': code = cmdState(pos, opt); break;
    case 'sim': code = cmdSim(opt); break;
    case 'fuzz': code = cmdFuzz(opt); break;
    case 'replay': code = cmdReplay(pos, opt); break;
    case undefined: case 'help': case '--help': console.log(HELP); break;
    default: console.log(`Unknown command ${cmd}\n\n${HELP}`); code = 1;
  }
} catch (e) {
  console.error(e.message);
  code = 1;
}
process.exitCode = code;
