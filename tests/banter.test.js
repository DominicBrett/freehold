import test from 'node:test';
import assert from 'node:assert/strict';
import { banterFor, BANTER } from '../src/game/banter.js';

const names = ['Ann', 'Bramble', 'Odessa'];
const opts = (bots) => ({ isBot: (i) => bots.includes(i), name: (i) => names[i], pick: (kind, lines) => lines[0] });
const st = (events, extra = {}) => ({ players: names.map(() => ({})), longestRoad: null, largestArmy: null, events, ...extra });

test('a robbed bot names the thief; a human victim says nothing', () => {
  const out = banterFor(st([]), st([{ type: 'steal', player: 0, target: 1 }]), opts([1, 2]));
  assert.deepEqual(out.map((l) => [l.seat, l.kind]), [[1, 'robbed']]);
  assert.match(out[0].text, /Ann/);
  assert.equal(banterFor(st([]), st([{ type: 'steal', player: 1, target: 0 }]), opts([1, 2])).length, 0);
});

test('discards from the robber', () => {
  const out = banterFor(st([]), st([{ type: 'discard', player: 2, count: 4 }]), opts([1, 2]));
  assert.deepEqual(out.map((l) => [l.seat, l.kind]), [[2, 'discard']]);
});

test('award gained, and lost only when someone overtakes the holder', () => {
  let out = banterFor(st([]), st([{ type: 'award', award: 'road', player: 1 }]), opts([1, 2]));
  assert.deepEqual(out.map((l) => [l.seat, l.kind]), [[1, 'roadGained']]);
  out = banterFor(st([], { largestArmy: 2 }), st([{ type: 'award', award: 'army', player: 0 }]), opts([1, 2]));
  assert.deepEqual(out.map((l) => [l.seat, l.kind]), [[2, 'armyLost']]);
  assert.match(out[0].text, /Ann/);
  assert.equal(banterFor(st([], { longestRoad: 1 }), st([]), opts([1, 2])).length, 0, 'no overtake, no lament');
});

test('trades stay quiet', () => {
  assert.equal(banterFor(st([]), st([{ type: 'trade', player: 0, with: 1 }]), opts([1, 2])).length, 0);
  assert.equal(banterFor(st([]), st([{ type: 'trade', player: 1, with: 2 }]), opts([1, 2])).length, 0);
});

test('victory and defeat', () => {
  const out = banterFor(st([]), st([{ type: 'win', player: 1 }]), opts([1, 2]));
  assert.deepEqual(out.map((l) => [l.seat, l.kind]), [[1, 'victory'], [2, 'defeat']]);
  for (const l of out) assert.doesNotMatch(l.text, /[{}]/);
});

test('every line fills its placeholders', () => {
  const vars = { robbed: 'thief', roadLost: 'rival', armyLost: 'rival', defeat: 'winner' };
  for (const [kind, lines] of Object.entries(BANTER)) {
    assert.ok(lines.length >= 5, `${kind} has several lines`);
    for (const l of lines) for (const [, k] of l.matchAll(/\{(\w+)\}/g)) assert.equal(k, vars[kind], `${kind}: ${l}`);
  }
});
