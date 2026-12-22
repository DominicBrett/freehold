// Run after npm run build with electron tests/scenery-ui.cjs [--shots].
// Click everything on the island that reacts, through the real canvas.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '..');
const scratch = path.join(root, '.scratch');
const shots = process.argv.includes('--shots');
app.setPath('userData', path.join(scratch, 'scenery-ui-profile'));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => { console.error('Timed out'); app.exit(2); }, 80000);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1280, height: 800, useContentSize: true,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  const web = win.webContents;
  web.setAudioMuted(true);
  web.setFrameRate(30);
  const errors = [];
  web.on('console-message', e => { if (e.level === 'error') errors.push(e.message); });
  await web.session.clearStorageData({ storages: ['localstorage'] });
  await win.loadFile(path.join(root, 'dist/index.html'));
  const run = code => web.executeJavaScript(`(async () => {
    const a = window.__freehold, b = a.board, s = a.session, T = window.__scenery;
    const check = (ok, msg) => { if (!ok) throw new Error(msg); };
    const click = sel => { const e = document.querySelector(sel); check(e && !e.disabled, 'Missing ' + sel); e.click(); };
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    ${code}
  })()`);
  const shot = async name => {
    if (shots) fs.writeFileSync(path.join(scratch, 'scenery-' + name + '.png'), (await web.capturePage()).toPNG());
  };

  await run(`click('[data-act=practice]'); click('[data-go]');`);
  await run(`
    clearTimeout(s.botTimer);
    s.scheduleBots = () => {};
    const g = s.state;
    Object.assign(g, { current: 0, turnNumber: 9, phase: 'play', sub: 'main' });
    const V = b.camera.position.constructor;
    window.__scenery = {
      heard: [], V,
      hear(kind) { this.heard.push(kind); },
      // Frame a spot from the sea, or from the first side with no tree in the way.
      look(p, distance, clear = false) {
        const height = 0.62;
        b.gliding = (b.gliding ?? 0) + 1;
        const c = b.controls, out = new V(p.x, 0, p.z);
        if (out.length() < 0.5) out.set(0, 0, 1);
        out.normalize();
        c.minDistance = 0.3;
        c.enableDamping = false;
        c.target.set(p.x, p.y, p.z);
        for (const turn of clear ? [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1] : [0]) {
          const x = out.x * Math.cos(turn) - out.z * Math.sin(turn), z = out.x * Math.sin(turn) + out.z * Math.cos(turn);
          b.camera.position.set(p.x + x * distance * Math.cos(height), p.y + distance * Math.sin(height), p.z + z * distance * Math.cos(height));
          c.update();
          b.camera.updateMatrixWorld(true);
          b.raycaster.setFromCamera({ x: 0, y: 0 }, b.camera);
          const { ray } = b.raycaster;
          if (!clear || (!b.grove.pick(ray, distance) && b.groundDepth(ray) > distance - 0.05)) break;
        }
      },
      // Let any bird that crosses the line of sight fly on.
      clearSky(p) {
        const q = new V(p.x, p.y, p.z).project(b.camera);
        for (let i = 0; i < 400; i++) {
          b.raycaster.setFromCamera(q, b.camera);
          if (!b.traffic.birds.pick(b.raycaster.ray)) return;
          b.traffic(b.time.value, 0.05, b.ports, b.board.seed);
        }
      },
      press(p) {
        b.camera.updateMatrixWorld(true);
        const q = new V(p.x, p.y, p.z).project(b.camera), r = b.canvas.getBoundingClientRect();
        const at = { clientX: r.left + (q.x + 1) / 2 * r.width, clientY: r.top + (1 - q.y) / 2 * r.height, button: 0, pointerId: 1, bubbles: true };
        const before = this.heard.length;
        b.canvas.dispatchEvent(new PointerEvent('pointerdown', at));
        b.canvas.dispatchEvent(new PointerEvent('pointerup', at));
        return this.heard.slice(before);
      },
    };
    b.canvas.setPointerCapture = b.canvas.releasePointerCapture = () => {}; // These pointers are not real ones.
    const nudge = a.audio.nudge.bind(a.audio);
    a.audio.nudge = kind => { window.__scenery.hear(kind); nudge(kind); };
    b.setMode(null);
    s.broadcastState();
  `);
  // A road all the way round the middle tile, with a town at either end. The
  // ids live inside the bundle, so work them out from where the board puts them.
  await run(`
    const g = s.state, roads = {};
    const vertexAt = v => { const m = { position: { set(x, y, z) { this.x = x; this.z = z; } }, rotation: {}, userData: {} }; b.placeVertexMesh(m, v); return m.position; };
    const edgeAt = e => { const m = { position: { set(x, y, z) { this.x = x; this.z = z; } }, rotation: {} }; b.placeEdgeMesh(m, e); return m.position; };
    const V = Array.from({ length: 54 }, (_, v) => vertexAt(v)), E = Array.from({ length: 72 }, (_, e) => edgeAt(e));
    const ringV = V.map((p, v) => [Math.hypot(p.x, p.z), v]).filter(([d]) => d < 1.1).map(([, v]) => v);
    const ringE = E.map((p, e) => [Math.hypot(p.x, p.z), e]).filter(([d]) => d < 1.0).map(([, e]) => e);
    check(ringV.length === 6 && ringE.length === 6, 'middle tile ' + ringV + ' / ' + ringE);
    for (const e of ringE) roads[e] = 0;
    const [first] = ringV, last = ringV.reduce((m, v) => Math.hypot(V[v].x - V[first].x, V[v].z - V[first].z) > Math.hypot(V[m].x - V[first].x, V[m].z - V[first].z) ? v : m, first);
    g.roads = roads;
    g.buildings = { [first]: { owner: 0, type: 'settlement' }, [last]: { owner: 0, type: 'settlement' } };
    s.broadcastState();
    b.setMode(null);
    check(b.traders.trips.length, 'no convoy');
    // Nothing should wander on or off while it is being clicked.
    b.wildlife.nextHunt = b.angler.nextBite = 1e9;
    window.__state = JSON.stringify(g);
  `);

  // Each entry finds a target, frames it, and reports what the click did.
  const targets = {
    tree: [`b.grove.trees.filter(t => t.type === 0).sort((p, q) => q.h - p.h)[0]`, 1.7, `p.h * 0.55`],
    bush: [`b.grove.trees.filter(t => t.type === 3).sort((p, q) => Math.hypot(q.x, q.z) + q.h * 6 - Math.hypot(p.x, p.z) - p.h * 6)[0]`, 1.1, `p.h * 0.5`],
    sheep: [`[...b.wildlife.herds.values()].flat().find(x => x.root.visible).root.position`, 1.1, `0.08`],
    horse: [`b.traders.trips[0].wagon.members[0].root.position`, 1.1, `0.12`],
    cattle: [`b.traders.trips[0].herd.members[0].root.position`, 1.1, `0.11`],
    driver: [`b.traders.trips[0].wagon.members[1].driver.getWorldPosition(new T.V())`, 0.8, `0.04`],
    drover: [`b.traders.trips[0].herd.members[3].root.position`, 0.8, `0.12`],
    fisher: [`b.angler.at`, 0.8, `0.07`],
    gull: [`b.traffic.birds.flock.find(x => x.kind === 'gull').bird.position`, 1.6, `0`],
    goose: [`b.traffic.birds.flock.find(x => x.kind === 'goose' && x.bird.visible && x.bird.scale.x > 1.2).bird.position`, 2.4, `0`],
  };
  const results = [];
  for (const [kind, [find, distance, rise]] of Object.entries(targets)) {
    results.push(await run(`
      const find = () => { try { const p = ${find}; return p && { x: p.x, y: p.y, z: p.z, h: p.h }; } catch { return null; } };
      const shown = ${JSON.stringify(kind)} !== 'cattle' && ${JSON.stringify(kind)} !== 'drover' ? () => true
        : () => b.traders.trips[0].herd.members[${kind === 'drover' ? 3 : 0}].root.scale.x > 0.75;
      // Bring on whoever is still out of sight without waiting for them.
      for (let i = 0; i < 1200 && !(find() && shown()); i++) {
        if ('${kind}' === 'goose') b.traffic(b.time.value, 0.05, b.ports, b.board.seed);
        else b.traders.update(0.05);
      }
      let p = find();
      check(p, 'Cannot find a ${kind}');
      T.look({ ...p, y: p.y + ${rise} }, ${distance}, ${!['tree', 'bush'].includes(kind)});
      await sleep(60);
      p = find();
      const spot = { x: p.x, y: p.y + ${rise}, z: p.z };
      if (${!['gull', 'goose'].includes(kind)}) T.clearSky(spot);
      const heard = T.press(spot);
      check(heard.length === 1 && heard[0] === '${kind}', 'Clicked a ${kind}, heard ' + JSON.stringify(heard));
      return '${kind}';
    `));
    await sleep(!shots ? 60 : ['driver', 'drover', 'fisher'].includes(kind) ? 900 : 420);
    await shot(kind);
  }

  // Water, with a real mouse this time.
  await run(`
    const port = b.ports[2], out = Math.hypot(port.dock.x, port.dock.z), k = 1 + 1.1 / out;
    T.sea = { x: port.dock.x * k + 0.5, y: 0, z: port.dock.z * k };
    T.look(T.sea, 2.2);
  `);
  await sleep(100);
  await run(`T.clearSky(T.sea);`);
  const [x, y] = [640, 400];
  const mouse = (type, dx = 0) => web.sendInputEvent({ type, x: x + dx, y, button: 'left', clickCount: 1 });
  mouse('mouseMove'); mouse('mouseDown'); mouse('mouseUp');
  for (const wait of [120, 260, 500]) { await sleep(wait); await shot('water-' + wait); }
  results.push(await run(`
    check(T.heard.at(-1) === 'water', 'No splash, heard ' + T.heard.at(-1));
    check(b.ripples.uniform.value.some(r => r.w > 0), 'No ripples');
    T.count = T.heard.length;
    return 'water';
  `));
  // Turning the camera is not a click.
  mouse('mouseDown'); mouse('mouseMove', 60); mouse('mouseUp', 60);
  await sleep(80);
  await run(`check(T.heard.length === T.count, 'Dragging the camera splashed');`);

  const summary = await run(`
    // Water behind a ship or a pier stays dry.
    const boat = b.traffic.hulls().map(h => h.getWorldPosition(new T.V())).sort((p, q) => p.length() - q.length())[0];
    T.look({ x: boat.x, y: 0.15, z: boat.z }, 2.4);
    check(!T.press({ x: boat.x, y: 0.12, z: boat.z }).includes('water'), 'Splashed through a ship');
    // Christmas: bushes and trees both drop snow.
    b.setChristmas(true, true);
    const bush = b.grove.trees.filter(t => t.type === 3 && !t.awake).sort((p, q) => Math.hypot(q.x, q.z) + q.h * 6 - Math.hypot(p.x, p.z) - p.h * 6)[1];
    T.look({ x: bush.x, y: bush.y + bush.h / 2, z: bush.z }, 1.1);
    await sleep(80);
    T.clearSky({ x: bush.x, y: bush.y + bush.h / 2, z: bush.z });
    check(T.press({ x: bush.x, y: bush.y + bush.h / 2, z: bush.z })[0] === 'snow', 'No snow from a bush, heard ' + T.heard.at(-1));
    // Sound comes out of the speakers, and one voice replaces the last.
    const node = a.audio.ctx.createAnalyser(), data = new Float32Array(node.fftSize = 8192);
    a.audio.sfxBus.connect(node);
    const loud = () => { node.getFloatTimeDomainData(data); return Math.max(...data.map(Math.abs)); };
    const levels = {};
    for (const kind of ['tree', 'bush', 'snow', 'water', 'sheep', 'lamb', 'cattle', 'horse', 'driver', 'drover', 'fisher', 'gull', 'goose']) {
      a.audio.nudge(kind);
      let most = 0;
      for (let i = 0; i < 5; i++) { await sleep(50); most = Math.max(most, loud()); }
      check(most > 0.01, kind + ' is silent');
      levels[kind] = +most.toFixed(2);
    }
    a.audio.nudge('sheep'); await sleep(120);
    const first = a.audio.voices.get('sheep').source;
    let ended = false; first.onended = () => { ended = true; };
    a.audio.nudge('sheep'); await sleep(420);
    check(ended && a.audio.voices.get('sheep').source !== first, 'Voices pile up');
    // Clicking never touches the game. The title screen does not react at all.
    check(JSON.stringify(s.state) === window.__state, 'The game changed');
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) b.screened(12);
    const cost = (performance.now() - t0) / 10;
    b.running = false;
    check(!T.press(T.sea).length, 'The title screen reacts');
    b.running = true;
    return JSON.stringify(levels) + ', water check ' + cost.toFixed(1) + ' ms';
  `);
  await shot('snow');
  if (shots) {
    for (const [name, snow] of [['overview', false], ['ice', true]]) {
      await run(`b.setChristmas(${snow}, true); b.focusOverview(false); await sleep(900);`);
      await run(`for (const k of [0, 1]) { const p = b.ports[1 + 4 * k].dock, o = Math.hypot(p.x, p.z), f = 1 + 1.2 / o; T.press({ x: p.x * f, y: 0, z: p.z * f }); await sleep(260); }`);
      await shot(name);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(results.length + ' kinds of scenery react in Electron: ' + results.join(', ') + '. Peak levels ' + summary);
  win.destroy();
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
