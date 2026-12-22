import test from 'node:test';
import assert from 'node:assert/strict';
import { Updates, newer } from '../src/renderer/updates.js';

// Stands in for GitHub and the installer behind the preload bridge.
function setup({ current = '1.3.0', latest = '1.3.0', stored = new Map(), portable = false } = {}) {
  const github = { latest, down: false, checks: 0, installed: 0, opened: 0, download: Promise.withResolvers() };
  const clock = { now: 0 };
  const bridge = {
    async check() {
      github.checks++;
      if (github.down) throw new Error('offline');
      return { latest: github.latest, portable };
    },
    onProgress(fn) { github.progress = fn; },
    download: () => github.download.promise,
    async install() { github.installed++; },
    async open() { github.opened++; },
  };
  const storage = { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) };
  const start = version => new Updates({ current: version, bridge, storage, now: () => clock.now });
  return { github, clock, stored, start, updates: start(current) };
}

test('releases compare by number, not by text', () => {
  assert.equal(newer('1.10.0', '1.9.3'), true);
  assert.equal(newer('2.0.0', '1.9.9'), true);
  assert.equal(newer('1.3.0', '1.3.0'), false);
  assert.equal(newer('1.2.9', '1.3.0'), false);
});

test('the latest version can play online', async () => {
  const { updates } = setup();
  assert.equal(await updates.check(), 'current');
  assert.equal(updates.version, null);
  assert.equal(updates.shouldAsk, false);
});

test('a build ahead of the latest release can play online', async () => {
  const { updates } = setup({ current: '1.4.0' });
  assert.equal(await updates.check(), 'current');
});

test('an older version is locked out of online play and asked to update', async () => {
  const { updates } = setup({ latest: '1.4.0' });
  assert.equal(await updates.check(), 'outdated');
  assert.equal(updates.version, '1.4.0');
  assert.equal(updates.shouldAsk, true);
});

test('online play stays locked when GitHub cannot be reached', async () => {
  const { updates, github } = setup();
  github.down = true;
  assert.equal(await updates.check(), 'unknown');
  assert.equal(updates.shouldAsk, false);
});

test('a failed check is tried again at once', async () => {
  const { updates, github } = setup();
  github.down = true;
  await updates.check();
  github.down = false;
  assert.equal(await updates.check(), 'current');
});

test('a release with an unreadable version keeps online play locked', async () => {
  const { updates } = setup({ latest: null });
  assert.equal(await updates.check(), 'unknown');
});

test('declining is remembered after a restart, even without a connection', async () => {
  const { updates, github, start } = setup({ latest: '1.4.0' });
  await updates.check();
  updates.decline();
  assert.equal(updates.shouldAsk, false);
  github.down = true;
  const next = start('1.3.0');
  assert.equal(next.version, '1.4.0', 'the notice shows before the first check');
  assert.equal(await next.check(), 'unknown');
  assert.equal(next.version, '1.4.0');
  assert.equal(next.shouldAsk, false);
});

test('a declined version asks again only when a newer one is out', async () => {
  const { updates, github, clock } = setup({ latest: '1.4.0' });
  await updates.check();
  updates.decline();
  clock.now += 3600000;
  assert.equal(await updates.check(), 'outdated');
  assert.equal(updates.shouldAsk, false);
  github.latest = '1.4.1';
  clock.now += 3600000;
  await updates.check();
  assert.equal(updates.shouldAsk, true);
});

test('installing the update clears the notice', async () => {
  const { updates, start } = setup({ latest: '1.4.0' });
  await updates.check();
  updates.decline();
  const installed = start('1.4.0');
  assert.equal(installed.version, null);
  assert.equal(await installed.check(), 'current');
});

test('a good answer is reused for a minute, then checked again', async () => {
  const { updates, github, clock } = setup();
  await Promise.all([updates.check(), updates.check()]);
  clock.now += 59000;
  await updates.check();
  assert.equal(github.checks, 1);
  github.latest = '1.4.0';
  clock.now += 1000;
  assert.equal(await updates.check(), 'outdated');
});

test('a download reports progress, then waits for a restart', async () => {
  const { updates, github } = setup({ latest: '1.4.0' });
  await updates.check();
  let changes = 0;
  updates.onChange = () => changes++;
  const done = updates.download();
  assert.equal(updates.phase, 'downloading');
  assert.equal(updates.shouldAsk, false, 'no second popup while it downloads');
  github.progress(41.7);
  assert.equal(updates.percent, 41);
  github.download.resolve();
  await done;
  assert.equal(updates.phase, 'ready');
  assert.equal(changes, 3);
  assert.equal(github.installed, 0);
  updates.install();
  assert.equal(github.installed, 1);
});

test('a failed download can be retried', async () => {
  const { updates, github } = setup({ latest: '1.4.0' });
  await updates.check();
  github.download.reject(new Error('404'));
  await updates.download();
  assert.equal(updates.phase, 'failed');
  github.download = Promise.withResolvers();
  github.download.resolve();
  await updates.download();
  assert.equal(updates.phase, 'ready');
});

test('a release that arrives after the download has to be downloaded too', async () => {
  const { updates, github, clock } = setup({ latest: '1.4.0' });
  await updates.check();
  github.download.resolve();
  await updates.download();
  github.latest = '1.5.0';
  clock.now += 60000;
  await updates.check();
  assert.equal(updates.phase, 'idle');
  assert.equal(updates.shouldAsk, true);
});

test('the portable edition is sent to its download instead of installing', async () => {
  const { updates, github } = setup({ latest: '1.4.0', portable: true });
  await updates.check();
  assert.equal(updates.portable, true);
  await updates.open();
  assert.equal(github.opened, 1);
});

test('a page outside the desktop app has nothing to update', async () => {
  const updates = new Updates({ current: '1.3.0', bridge: undefined });
  assert.equal(await updates.check(), 'current');
});
