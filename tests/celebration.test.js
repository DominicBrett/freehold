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
  assert.ok(show.points.visible && show.count > 100);
  show.sync(structuredClone(state), '#18191e');
  assert.equal(show.elapsed, 1.35);
  show.update(17);
  assert.equal(show.points.visible, false);
  show.sync({ phase: 'setup' });
  assert.equal(show.winner, null);
});
