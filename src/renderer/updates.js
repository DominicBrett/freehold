// Decides whether this copy may play online and when to ask about an update.
// The main process talks to GitHub. This side only sees the latest version.
const DECLINED = 'freehold.declinedUpdate';
const FRESH_MS = 60000;
const VERSION = /^\d+\.\d+\.\d+$/;

export function newer(a, b) {
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

export class Updates {
  constructor({ current, bridge, storage = globalThis.localStorage, now = Date.now }) {
    Object.assign(this, { current, bridge, storage, now });
    this.phase = 'idle'; // idle, downloading, ready or failed
    this.percent = 0;
    this.portable = false;
    this.onChange = null;
    let declined = null;
    try { declined = storage?.getItem(DECLINED); } catch { /* Ask again without local storage. */ }
    this.declined = VERSION.test(declined) && newer(declined, current) ? declined : null;
    // Keep showing a declined update until a check says otherwise.
    this.version = this.declined;
    bridge?.onProgress(percent => {
      this.percent = Math.floor(percent);
      this.onChange?.();
    });
  }

  // Resolves to 'current', 'outdated' or 'unknown'. Only 'current' may play online.
  check() {
    if (!this.bridge) return Promise.resolve('current');
    if (this.checkedAt != null && this.now() - this.checkedAt < FRESH_MS) {
      return Promise.resolve(this.version ? 'outdated' : 'current');
    }
    return this.checking ??= this.#ask().finally(() => { this.checking = null; });
  }

  async #ask() {
    try {
      const { latest, portable } = await this.bridge.check();
      if (!VERSION.test(latest)) return 'unknown';
      this.portable = portable;
      const version = newer(latest, this.current) ? latest : null;
      if (version !== this.version && this.phase !== 'downloading') this.phase = 'idle';
      this.version = version;
      this.checkedAt = this.now();
      this.onChange?.();
      return version ? 'outdated' : 'current';
    } catch {
      return 'unknown';
    }
  }

  get shouldAsk() {
    return !!this.version && this.phase === 'idle' && this.declined !== this.version;
  }

  decline() {
    this.declined = this.version;
    try { this.storage?.setItem(DECLINED, this.version); } catch { /* It still holds until the game closes. */ }
  }

  async download() {
    if (this.phase === 'downloading') return;
    const { version } = this;
    this.percent = 0;
    this.phase = 'downloading';
    this.onChange?.();
    try {
      await this.bridge.download();
      this.phase = this.version === version ? 'ready' : 'idle';
    } catch {
      this.phase = 'failed';
    }
    this.onChange?.();
  }

  install() { return this.bridge.install(); }

  // Opens the download in the browser, for the portable edition or a failed download.
  open() { return this.bridge.open(); }
}
