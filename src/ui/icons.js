// A single set of line icons for the menu, roster and action bar.
const paths = {
  continue: 'M4 10a8 8 0 1 1 1 7M4 4v6h6m1-2 6 4-6 4Z',
  save: 'M5 3h14v18l-7-5-7 5ZM9 7h6',
  lock: 'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  menu: 'M3 5h18M3 12h18M3 19h18',
  online: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2c-6 6-6 14 0 20 6-6 6-14 0-20Z',
  practice: 'M2 20 10 5l8 15ZM6 13l3 1 2-2 3 1M14 8l2-4 7 16h-3',
  rules: 'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15',
  tutorial: 'm2 9 10-5 10 5-10 5ZM6 11v6q6 5 12 0v-6m4-2v8',
  stats: 'M3 20h18M5 17v-6h3v6m3 0V4h3v13m3 0V8h3v9',
  history: 'M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v6l4 2',
  settings:
    'm9 4 1-2h4l1 2 2 1 2-.2 2 3.4-1.4 2.2v3.2l1.4 2.2-2 3.4L17 19l-2 1-1 2h-4l-1-2-2-1-2 .2-2-3.4 1.4-2.2v-3.2L3 8.2l2-3.4L7 5ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
  quit: 'M10 4H3v16h7m-2-8h14m-5-5 5 5-5 5',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  play: 'M7 4v16l13-8Z',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 6 0 0 1 16 0',
  edit: 'M4 16 17 3l4 4L8 20l-5 1ZM14 6l4 4',
  mute: 'M3 9h4l6-5v16l-6-5H3ZM17 9l6 6m-6 0 6-6',
  sound: 'M3 9h4l6-5v16l-6-5H3ZM16 8q4 4 0 8m3-11q7 7 0 14',
  emote: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM8 9v1m8-1v1m-8 5q4 4 8 0',
  costs: 'm3 21 11-11M8 7l5-5 9 9-5 5ZM4 13l7 7m2-8 7 7',
  focus: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  snow: 'M12 2v20M3.3 7l17.4 10m0-10L3.3 17M9 4l3 3 3-3M9 20l3-3 3 3M4 10.500l4-1-1-4m13 5-4-1 1-4M4 13.500l4 1-1 4m13-5-4 1 1 4',
  hide: 'M1 12Q12-4 23 12 12 28 1 12ZM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  road: 'M3 21 9 3m6 0 6 18M12 4v2m0 4v3m0 4v4',
  settlement: 'M2 12 12 3l10 9m-17-2v11h14V10M10 21v-7h4v7',
  city: 'M3 3v5l2 2v11h14V10l2-2V3h-3v3h-3V3H9v3H6V3ZM10 21v-5a2 2 0 1 1 4 0v5M9 10v1m6-1v1',
  knight: 'M12 2q4 3 9 3c0 8-2 13-9 17C5 18 3 13 3 5q5 0 9-3ZM12 6v11',
  dev: 'M7 3h13a2 2 0 0 1 2 2v3h-4M4 17V6a3 3 0 0 1 3-3m13 0q-2 0-2 3v12a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-1h10q0 4 3 4M8 8h6m-6 4h4',
  cards: 'M7 17 5 18 2 6l11-3 1 3M9 9h12v12H9Z',
  trade: 'M3 8h18l-5-5m5 13H3l5 5',
  end: 'M3 12h15m-7-7 7 7-7 7m10-15v16',
  roll: 'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM7 7h.5m9 0h.5M12 12h.5M7 17h.5m9 0h.5',
  log: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  chat: 'M3 4h18v13H9l-6 4ZM7 9h10M7 13h6',
  chatOff: 'M3 3l18 18M8 4h13v11M3 8v13l6-4h5M13 9h4',
  credits: 'M12 3c-4 5-7 10-6 14l9-2c4-3 6-9 6-13L12 3ZM3 21 16 7M11 13h5M10 14v-4M11 21h10',
  crown: 'M3 6l5 4 4-7 4 7 5-4-2 11H5ZM5 21h14',
  down: 'm5 9 7 7 7-7',
  update: 'M12 3v12m-5-5 5 5 5-5M4 20h16',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
};
export const icon = (name) =>
  `<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;

export function tilePosition(index) {
  return `${((index % 4) * 100) / 3}% ${(Math.floor(index / 4) * 100) / 3}%`;
}

export const hourglass = `<svg class="hourglass" viewBox="0 0 36 44" aria-hidden="true">
  <path fill="#81451f" d="M3 4h4v36H3zm26 0h4v36h-4z"/>
  <path stroke="#edb965" stroke-width="2" d="M4 5v34M30 5v34"/>
  <path stroke="#ffe3a1" stroke-width="2" d="M2 9h5m21 0h5M2 35h5m21 0h5"/>
  <path fill="#185061" stroke="#8ac4c4" stroke-width="1.6" d="M9 5c0 13 7 13 7 17s-7 4-7 17h18c0-13-7-13-7-17s7-4 7-17Z"/>
  <g fill="currentColor">
    <path class="sand-top" d="M10 9h16c-1 8-6 8-8 13-2-5-7-5-8-13Z"/>
    <path class="sand-bottom" d="M10 37q1-7 8-11 7 4 8 11Z"/>
    <path class="sand-stream" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 1" d="M18 21v15"/>
  </g>
  <path stroke="#fff7d6" stroke-width="1.6" fill="none" d="M11 8q0 5 3 8m-3 18q0-4 3-6"/>
  <path fill="#9e602b" d="M1 2h34v3l-4 2H5L1 5ZM1 39l4-2h26l4 2v4H1Z"/>
  <path fill="#ecae52" d="M4 1h28l3 3H1zM1 41l3-3h28l3 3Z"/>
  <path stroke="#fff1b6" stroke-width="2" d="M4 2h21M4 39h21"/>
</svg>`;

export const crest = `<svg class="crest" viewBox="0 0 120 65" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
<path d="M30 49a30 30 0 1 1 60 0M4 49h29m54 0h29M15 45h13m64 0h13M60 2v45M41 55h38m-33 5h28m-18 4h8"/>
<path fill="currentColor" stroke="none" d="M58 14Q56 28 37 44l21-2ZM63 11Q82 28 83 44l-20-2q8-13 0-31M31 46q29 4 58-1l-10 8H41ZM61 1l17 5-17 2Z"/>
<path d="m29 18 5 5m-16 8 8 3m65-16-5 5m16 8-8 3M42 8l3 6m33-6-3 6"/></svg>`;
