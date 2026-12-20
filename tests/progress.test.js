import test from 'node:test';
import assert from 'node:assert/strict';
import { startMatch, countEvents, matchRecord, summarize } from '../src/game/matches.js';
import { TutorialSession, lessons } from '../src/net/tutorial.js';
import { loadMatches, saveResult } from '../src/renderer/history.js';
import { totalVP } from '../src/game/rules.js';

const profile = { name: 'Odessa', color: 'crimson', avatar: 15 };

function finishTutorial() {
  const s = new TutorialSession(profile);
  for (const step of lessons) {
    const before = s.view;
    const action = { ...step.action, id: s.state.trade?.id };
    assert.equal(s.lesson, step);
    s.act({ type: 'setTradeOpen', open: false });
    assert.equal(s.view, before, 'unrelated actions do not skip lessons');
    s.act(action);
    const after = s.view;
    s.back();
    assert.deepEqual(s.view, before);
    s.act(action);
    assert.deepEqual(s.view, after, 'repeatable lesson');
  }
  return s;
}

test('tutorial reaches six points by connecting the two routes and never saves a result', () => {
  const s = finishTutorial();
  assert.equal(s.view.phase, 'ended');
  assert.equal(s.view.winner, 0);
  assert.equal(totalVP(s.view, 0), 6);
  assert.equal(s.view.longestRoad, 0);
  assert.equal(s.view.roadLengths[0], 5);
  assert.notEqual(s.view.players[1].color, profile.color);
  assert.notEqual(s.view.players[1].avatar, profile.avatar);
  assert.notEqual(s.view.players[1].name, profile.name);
  assert.equal(matchRecord(s, s.view), null);
  saveResult(s, s.view, {}); // No storage access for a lesson.
});

test('production excludes setup, counts other turns and tracks a route even after it is cut', () => {
  const match = startMatch('sample', { players: [{}, {}] });
  const gain = { timber: 2, clay: 0, grain: 0, wool: 1, ore: 0 };
  const gains = [gain, { ...gain, timber: 1 }];
  countEvents(match, { roadLengths: [6, 3], events: [
    { type: 'produce', gains, roll: null },
    { type: 'roll', player: 1, dice: [6, 6] }, { type: 'produce', gains, roll: 12 },
    { type: 'buyDev', player: 1, secret: { card: 'knight' } },
  ] });
  countEvents(match, { roadLengths: [3, 4], events: [
    { type: 'roll', player: 0, dice: [3, 4] }, { type: 'discard', player: 1, count: 5 },
    { type: 'steal', player: 0, target: 1, secret: { resource: 'ore' } },
  ] });
  assert.equal(match.players[0].bestRoad, 6);
  assert.equal(match.players[1].bestRoad, 4);
  assert.equal(match.players[1].discarded, 5);
  assert.equal(match.players[1].bought, 1);
  assert.equal(match.players[0].steals, 1);
  assert.equal(match.players[1].robbed, 1);
  assert.deepEqual(match.players[0].production, gain);
  assert.equal(match.players[1].production.timber, 1);
  assert.deepEqual(match.rolls, [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  assert.equal(JSON.stringify(match).includes('secret'), false);
});

test('local history skips damaged rows and derives wins and streaks in finish order', () => {
  const { view } = finishTutorial();
  const session = { online: false, isHost: true, mySeat: 0, lobby: { id: 'practice' } };
  const match = startMatch('a', view);
  match.players[0].production.ore = 7;
  const record = matchRecord(session, { ...view, match });
  assert.equal(record.mode, 'practice');
  const data = new Map([
    ['freehold.profile', JSON.stringify(record)],
    ['freehold.match.v1.bad', '{incomplete'],
    ['freehold.match.v1.invalid', '{}'],
  ]);
  for (const [i, winner] of [1, 0, 0, 0, 1, 0, 0].entries()) {
    data.set('freehold.match.v1.' + i, JSON.stringify({ ...record, id: String(i), endedAt: i, winner }));
  }
  const history = loadMatches({length: data.size, key: i => [...data.keys()][i], getItem: k => data.get(k)});
  assert.equal(history.length, 7);
  assert.equal(history[0].endedAt, 6);
  const stats = summarize(history);
  assert.equal(stats.wins, 5);
  assert.equal(stats.winRate, 500 / 7);
  assert.equal(stats.streak, 2);
  assert.equal(stats.bestStreak, 3);
  assert.equal(stats.grandRoad, 7);
  assert.equal(stats.production.ore, 49);
  assert.equal(summarize([]).winRate, null);
});
