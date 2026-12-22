import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { GEO } from '../src/game/board.js';
import { Fireworks } from '../src/render/fireworks.js';

test('the victory volley launches only from friendly towns and does not restart on another snapshot', () => {
  const show = new Fireworks(new Group());
  const state = { phase: 'ended', board: { seed: 2 }, winner: 0, buildings: {
    1: { owner: 0, type: 'city' }, 20: { owner: 1, type: 'settlement' }, 34: { owner: 0, type: 'settlement' },
  } };
  show.sync(state, '#18191e');
  assert.equal(show.launches.length, 2);
  for (const [i, id] of [1, 34].entries()) {
    const shell = show.launches[i];
    assert.equal(shell.origin.x, GEO.vertices[id].x);
    assert.equal(shell.origin.z, GEO.vertices[id].y);
    assert.equal(shell.team.getHexString(), '18191e');
  }
  show.update(1.35);
  assert.ok(show.group.visible && show.live.length >= 2 && show.dusk);
  show.sync(structuredClone(state), '#18191e');
  assert.equal(show.elapsed, 1.35);
  // Every shell is fired from a winning town, and the finale is the loudest part.
  const towns = [1, 34].map(id => GEO.vertices[id]);
  assert.ok(show.shots.every(s => towns.some(v => s.origin.x === v.x && s.origin.z === v.y)));
  let peak = 0;
  for (let i = 0; i < 170; i++) {
    show.update(0.1);
    peak = Math.max(peak, show.live.length);
  }
  assert.ok(peak >= 8 && peak < 30, `${peak} shells`);
  assert.ok(show.pool.length < 30);
  assert.equal(show.group.visible, false);
  assert.equal(show.dusk, false);
  assert.ok(show.lamps.every(lamp => lamp.intensity === 0));
  show.sync(structuredClone(state), '#18191e');
  assert.equal(show.shots.length, 0, 'a later snapshot must not restart the show');
  show.sync({ phase: 'setup' });
  assert.equal(show.winner, null);
});
