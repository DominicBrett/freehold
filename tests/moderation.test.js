import test from 'node:test';
import assert from 'node:assert/strict';
import { chatText, safeName } from '../src/game/moderation.js';
import { BANTER, banterFor } from '../src/game/banter.js';

test('profile and chat filters detect disguised language without rejecting ordinary game talk', () => {
  for (const text of ['FuuuCK', 'F.U.C.K', 'f u c k', 'fu\u200bck', 'FυсＫ', 's.h.1.t', 'sh it',
    'b!tch', 'n1gg3r', 'a$$hole', 'kys', 'c*nt', 'kill yourself', 'f**k', 'ｆüсｋ']) {
    assert.equal(chatText(text), '', text);
    assert.equal(safeName(text), 'Settler', text);
  }
  for (const name of ['Cassidy', 'Dickens', 'Hancock', 'Scunthorpe', 'Essex', 'Piñata', 'Émilie', 'Bramble']) {
    assert.equal(safeName(name), name);
  }
  for (const text of ['Class act!', 'Let me finish it.', 'A knight for my army', 'Can I trade a sheep for a brick?',
    'Pass the dice', 'Who has ore?', 'Two wool for grain?', ...Object.values(BANTER).flat()])
    assert.equal(chatText(text), text);
  assert.equal(chatText({}), '');
  assert.equal(chatText(' '.repeat(5)), '');
  assert.equal(chatText('x'.repeat(210)).length, 200);
});

test('bots never insert an offensive name into a theft, award or victory line', () => {
  const events = [
    { type: 'steal', player: 0, target: 1 },
    { type: 'award', award: 'road', player: 0 },
    { type: 'win', player: 0 },
  ];
  const lines = banterFor({ longestRoad: 1 }, { events, players: [{}, {}] }, {
    name: () => 's.h.1.t', isBot: i => i === 1, pick: (_, options) => options[0],
  });
  assert.equal(lines.length, 3);
  for (const line of lines) {
    assert.match(line.text, /my rival/);
    assert.equal(chatText(line.text), line.text);
  }
});
