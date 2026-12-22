import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FESTIVE, TRACKS, Soundtrack, playlist } from '../src/audio/soundtrack.js';

const assets = new URL('../src/audio/assets/', import.meta.url);
const files = list => list.map(([file]) => file);

test('both programmes play every piece once and open with their own theme', () => {
  for (const [festive, tracks, first] of [[false, TRACKS, 'into-the-wilds'], [true, FESTIVE, 'christmas-overture']]) {
    assert.equal(files(playlist(true, festive))[0], first);
    for (let i = 0; i < 20; i++) assert.deepEqual(files(playlist(false, festive)).sort(), files(tracks).sort());
  }
});

test('every piece is on disk and credited, and nothing else is shipped', () => {
  const credits = fs.readFileSync(new URL('CREDITS.md', assets), 'utf8');
  const shipped = fs.readdirSync(new URL('music/', assets)).map(name => name.replace('.ogg', ''));
  assert.deepEqual(shipped.sort(), [...new Set(files([...TRACKS, ...FESTIVE]))].sort());
  for (const [, title] of [...TRACKS, ...FESTIVE]) assert.ok(credits.includes(`[${title}`), `${title} needs a credit`);
});

test('Christmas crossfades to carols and back without cutting off a shared piece', () => {
  const played = [];
  const track = Object.assign(Object.create(Soundtrack.prototype), {
    festive: false, queue: playlist(true), current: { media: { paused: false } }, file: 'clarion',
    next() { this.file = this.queue.shift()[0]; played.push(this.file); },
  });
  track.setFestive(true);
  assert.deepEqual(played, ['christmas-overture']);
  track.setFestive(true);
  assert.equal(played.length, 1, 'setting it twice changes nothing');
  track.file = 'winter-waltz'; // on both programmes
  track.setFestive(false);
  assert.equal(played.length, 1);
  assert.ok(!files(track.queue).includes('winter-waltz') && files(track.queue)[0] === 'into-the-wilds');
  track.current.media.paused = true;
  track.file = 'clarion';
  track.setFestive(true);
  assert.equal(track.current, null, 'a muted game picks up the new programme when music returns');
  assert.equal(played.length, 1);
});
