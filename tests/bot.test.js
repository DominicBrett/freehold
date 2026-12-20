import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from './harness/game.js';
import { GEO } from '../src/game/board.js';
import { TERRAIN, handTotal } from '../src/game/constants.js';

const players = (...levels) => levels.map(difficulty => ({ difficulty }));

test('Rookie still has to pay, and every other bot refuses a net loss in either direction', () => {
  for (let level = 1; level <= 5; level++) {
    const game = new Game({ players: players(3, level) })
      .withHand(0, { wool: 1 }).withHand(1, { ore: 8 })
      .startPlay({ sub: 'main' });
    game.do({ type: 'offerTrade', give: { wool: 1 }, want: { ore: 9 } });
    const unaffordable = game.botMove(1);
    assert.notEqual(unaffordable.accept, true);
    game.act(1, unaffordable);
    game.do('cancelTrade');
    game.do({ type: 'offerTrade', give: { wool: 1 }, want: { ore: 2 } });
    const reply = game.botMove(1);
    assert.equal(reply.accept === true, level === 1);
    if (reply.type === 'counterTrade') assert.ok(handTotal(reply.give) <= handTotal(reply.want));
    game.act(1, reply);
    game.do('cancelTrade');
    game.do('endTurn');
    game.roll(2);
    game.do({ type: 'offerTrade', give: { ore: 1 }, want: { wool: 1 } });
    game.act(0, { type: 'counterTrade', id: 3, give: { wool: 1 }, want: { ore: 2 } });
    const decision = game.botMove(1);
    assert.equal(decision.type, level === 1 ? 'confirmTrade' : 'cancelTrade');
    game.act(1, decision);
  }
});

test('Skilled and above protect a nearly complete city but will trade spare goods to finish it', () => {
  for (const level of [3, 4, 5]) {
    const game = new Game({ players: players(3, level) })
      .withSettlement(1, 5)
      .withHand(0, { wool: 2, grain: 1 }).withHand(1, { ore: 3, grain: 1, timber: 3 })
      .startPlay({ sub: 'main' });
    game.do({ type: 'offerTrade', give: { wool: 2 }, want: { ore: 1 } });
    const reply = game.botMove(1);
    assert.notEqual(reply.accept, true);
    assert.ok(!reply.give?.ore);
    game.do('cancelTrade');
    game.do({ type: 'offerTrade', give: { grain: 1 }, want: { timber: 1 } });
    assert.deepEqual(game.botMove(1), { type: 'respondTrade', id: 2, accept: true });
  }
});

test('bots check who accepted their offer and skip a rival two points from victory', () => {
  for (const level of [2, 3, 4, 5]) {
    const game = new Game({ players: players(level, 3, 3), winPoints: 5 })
      .withCity(1, 5).withSettlement(1, 53)
      .withHand(0, { timber: 3 }).withHand(1, { ore: 1 }).withHand(2, { ore: 1 })
      .startPlay({ sub: 'main' });
    game.do({ type: 'offerTrade', give: { timber: 1 }, want: { ore: 1 } });
    for (const p of [1, 2]) game.act(p, { type: 'respondTrade', id: 1, accept: true });
    assert.deepEqual(game.botMove(0), { type: 'confirmTrade', id: 1, with: 2 });
  }
});

test('Master rejects a leader’s even swap that would help both players build', () => {
  const game = new Game({ players: players(3, 5) })
    .withCity(0, 5).withSettlement(1, 53)
    .withHand(0, { ore: 1 }).withHand(1, { ore: 2, grain: 2, timber: 3 })
    .startPlay({ sub: 'main' });
  game.do({ type: 'offerTrade', give: { ore: 1 }, want: { timber: 1 } });
  assert.deepEqual(game.botMove(1), { type: 'respondTrade', id: 1, accept: false });
});

test('Expert and Master will not supply a whole road for two identical cards', () => {
  for (const level of [4, 5]) {
    const game = new Game({ players: players(3, level) })
      .withSettlement(0, 5)
      .withHand(0, { wool: 2 }).withHand(1, { timber: 3, clay: 3, ore: 1, grain: 1 })
      .startPlay({ sub: 'main' });
    game.do({ type: 'offerTrade', give: { wool: 2 }, want: { timber: 1, clay: 1 } });
    const reply = game.botMove(1);
    assert.notEqual(reply.accept, true);
    if (reply.type === 'counterTrade') assert.equal(handTotal(reply.give), 1);
    game.act(1, reply);
  }
});

test('strong bots keep a complete city when discarding, including off turn', () => {
  for (const level of [4, 5]) {
    const game = new Game({ players: players(3, level) }).withSettlement(1, 5)
      .withHand(1, { ore: 3, grain: 2, wool: 2, clay: 2, timber: 1 }).startPlay({ sub: 'roll' });
    game.roll(7);
    game.act(1, game.botMove(1));
    assert.deepEqual(game.handOf(1), { timber: 0, clay: 0, wool: 0, grain: 2, ore: 3 });
  }
});

test('Master combines Year of Plenty and a bank trade to win before buying another card', () => {
  const game = new Game({ players: players(5, 3), winPoints: 5 })
    .withCity(0, 53).withSettlement(0, 5).withSettlement(0, 22)
    .withHand(0, { grain: 1, ore: 1, wool: 4 }).withDev(0, 'yearOfPlenty')
    .startPlay({ sub: 'main', turn: 8 });
  const actions = [];
  for (let i = 0; i < 3; i++) {
    const move = game.botMove(0);
    actions.push(move.card ?? move.type);
    game.act(0, move);
  }
  assert.deepEqual(actions, ['yearOfPlenty', 'bankTrade', 'placeCity']);
  assert.equal(game.state.winner, 0);
});

test('opening production improves from Rookie to Casual to Skilled across seeded maps', () => {
  const totals = [0, 0, 0];
  for (let seed = 1; seed <= 12; seed++) {
    for (const level of [1, 2, 3]) {
      const game = new Game({ players: players(level, 3), seed });
      const { vertex } = game.botMove(0);
      for (const id of GEO.vertices[vertex].hexes) {
        const roll = game.state.board.hexes[id].number;
        if (roll) totals[level - 1] += 6 - Math.abs(roll - 7);
      }
    }
  }
  assert.ok(totals[0] < totals[1] && totals[1] < totals[2], totals.join(', '));
});

test('Rookie openings are poor but never single-tile, and the second adds a resource', () => {
  let covered = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const game = new Game({ players: players(1, 1), seed });
    game.runBots({ until: g => g.state.phase === 'play' });
    for (const p of [0, 1]) {
      const sites = Object.entries(game.state.buildings).filter(([, b]) => b.owner === p).map(([v]) => Number(v));
      const types = sites.map(v => GEO.vertices[v].hexes
        .map(h => TERRAIN[game.state.board.hexes[h].terrain].resource).filter(Boolean));
      for (const t of types) assert.ok(t.length >= 2, `seed ${seed} p${p}: a site touches ${t.length} producing tile(s)`);
      covered += new Set(types.flat()).size;
    }
  }
  assert.ok(covered / 24 >= 3, `Rookie openings cover ${(covered / 24).toFixed(2)} resources on average`);
});

test('all levels play seeded games legally, including mixed tables', () => {
  for (const levels of [[1, 1], [2, 2], [1, 2, 3, 5], [3, 4, 5], [4, 5, 4, 5]]) {
    const game = new Game({ players: players(...levels), seed: 20 + levels[0], winPoints: 8 });
    game.playToEnd();
    assert.ok(game.vp(game.state.winner) >= 8);
  }
});
