// Scriptable random number source for the rules engine.
//
// applyAction draws from rng() for dice (two draws per roll) and for steals
// (one draw indexing the victim's cards, ordered timber, clay, wool, grain, ore).
// A ScriptedRng hands out queued values first, then falls back to a seeded stream,
// and can record every value drawn so a step can be replayed exactly.
import { makeRng } from '../../src/game/board.js';
import { RESOURCES } from '../../src/game/constants.js';
import { HarnessError } from './refs.js';

/** Raw rng value that makes rollDice produce face `f` (1-6). */
export const faceValue = (f) => (f - 0.5) / 6;

/** Canonical dice for a sum: 7 -> [3, 4], 2 -> [1, 1], 12 -> [6, 6]. Arrays pass through. */
export function diceFor(dice) {
  if (Array.isArray(dice)) {
    const [a, b] = dice;
    if (![a, b].every((f) => Number.isInteger(f) && f >= 1 && f <= 6)) throw new HarnessError(`Bad dice ${JSON.stringify(dice)}`);
    return [a, b];
  }
  if (!Number.isInteger(dice) || dice < 2 || dice > 12) throw new HarnessError(`Dice sum must be 2-12, got ${JSON.stringify(dice)}`);
  const a = Math.max(1, Math.min(6, Math.floor(dice / 2)));
  return [a, dice - a];
}

/** Raw rng value that makes a steal from `hand` take `resource`. */
export function stealValue(hand, resource) {
  if (!RESOURCES.includes(resource)) throw new HarnessError(`Unknown resource ${resource}`);
  const total = RESOURCES.reduce((s, r) => s + hand[r], 0);
  if (!hand[resource]) throw new HarnessError(`Cannot force a steal of ${resource}: the victim has none`);
  let idx = 0;
  for (const r of RESOURCES) {
    if (r === resource) break;
    idx += hand[r];
  }
  return (idx + 0.5) / total;
}

/** Returns a function usable as the engine's rng, with queue/record controls attached. */
export function scriptedRng(seed = 1) {
  let base = makeRng(seed);
  const queue = [];
  let recording = null;
  const rng = () => {
    const v = queue.length ? queue.shift() : base();
    if (recording) recording.push(v);
    return v;
  };
  rng.push = (...vals) => {
    for (const v of vals) {
      if (typeof v !== 'number' || !(v >= 0 && v < 1)) throw new HarnessError(`rng values must be in [0, 1), got ${v}`);
      queue.push(v);
    }
    return rng;
  };
  rng.dice = (dice) => {
    const [a, b] = diceFor(dice);
    return rng.push(faceValue(a), faceValue(b));
  };
  rng.pending = () => queue.length;
  rng.clear = () => {
    queue.length = 0;
    return rng;
  };
  rng.record = () => {
    recording = [];
  };
  rng.stop = () => {
    const r = recording || [];
    recording = null;
    return r;
  };
  rng.reseed = (s) => {
    base = makeRng(s);
  };
  return rng;
}
