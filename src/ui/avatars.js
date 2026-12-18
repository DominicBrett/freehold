// Unique SVG character portraits for players.

export const AVATARS = [
  { name: 'The Captain', skin: '#e9b98f', hair: '#3b2a1e', style: 'short', hat: 'tricorn', beard: 'full', eyes: 'patch' },
  { name: 'The Shepherdess', skin: '#f3d1b2', hair: '#c9772f', style: 'long', hat: 'straw', beard: null, eyes: 'normal', blush: true },
  { name: 'The Miner', skin: '#c98e62', hair: '#2a2420', style: 'short', hat: 'miner', beard: 'mustache', eyes: 'normal' },
  { name: 'The Monarch', skin: '#f0c9a5', hair: '#e8c45a', style: 'long', hat: 'crown', beard: null, eyes: 'normal', blush: true },
  { name: 'The Sage', skin: '#e8c0a0', hair: '#e8e8ee', style: 'long', hat: 'wizard', beard: 'long', eyes: 'normal' },
  { name: 'The Farmer', skin: '#d9a57c', hair: '#6b4426', style: 'short', hat: 'cap', beard: 'goatee', eyes: 'normal' },
  { name: 'The Woodcutter', skin: '#e0aa82', hair: '#8a3b1c', style: 'short', hat: 'beanie', beard: 'full', eyes: 'normal' },
  { name: 'The Merchant', skin: '#8d5a3b', hair: '#1c1714', style: 'short', hat: 'turban', beard: 'mustache', eyes: 'monocle' },
  { name: 'The Scholar', skin: '#f2d4bc', hair: '#5b3b28', style: 'bun', hat: null, beard: null, eyes: 'glasses' },
  { name: 'The Ranger', skin: '#c48a5e', hair: '#3a2a1c', style: 'short', hat: 'hood', beard: null, eyes: 'normal' },
  { name: 'The Bard', skin: '#f0c4a0', hair: '#a04a2a', style: 'curly', hat: 'feather', beard: null, eyes: 'normal', blush: true },
  { name: 'The Warden', skin: '#d6a27a', hair: '#2a2420', style: 'none', hat: 'helmet', beard: 'goatee', eyes: 'normal' },
  { name: 'The Fisher', skin: '#5c3a24', hair: '#111', style: 'short', hat: 'bandana', beard: 'full', eyes: 'normal' },
  { name: 'The Herbalist', skin: '#7a4b30', hair: '#2b1b12', style: 'curly', hat: 'flowers', beard: null, eyes: 'normal', blush: true },
  { name: 'The Smith', skin: '#e2b08a', hair: '#2a2420', style: 'none', hat: null, beard: 'mustache', eyes: 'normal', scarf: true },
  { name: 'The Explorer', skin: '#f1cfae', hair: '#7a5232', style: 'short', hat: 'pith', beard: null, eyes: 'glasses' },
];

export const AVATAR_COUNT = AVATARS.length;

function shade(hex, f) {
  const n = parseInt(hex.replace('#', ''), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, Math.round(r * f)));
  g = Math.max(0, Math.min(255, Math.round(g * f)));
  b = Math.max(0, Math.min(255, Math.round(b * f)));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

let uid = 0;

export function avatarSVG(index, bg = '#5a7bd8') {
  const a = AVATARS[((index % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT];
  const id = `av${uid++}`;
  const skin = a.skin, skinD = shade(a.skin, 0.82), hair = a.hair, hairD = shade(a.hair, 0.75);
  const parts = [];
  // background
  parts.push(`<defs><radialGradient id="${id}g" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="${shade(bg, 1.35)}"/><stop offset="1" stop-color="${shade(bg, 0.7)}"/></radialGradient><clipPath id="${id}c"><circle cx="60" cy="60" r="58"/></clipPath></defs>`);
  parts.push(`<circle cx="60" cy="60" r="58" fill="url(#${id}g)"/>`);
  parts.push(`<g clip-path="url(#${id}c)">`);
  // back hair
  if (a.style === 'long') parts.push(`<path d="M30 52 Q28 98 40 112 L80 112 Q92 98 90 52 Z" fill="${hairD}"/>`);
  if (a.style === 'curly') parts.push(`<g fill="${hairD}"><circle cx="34" cy="62" r="12"/><circle cx="86" cy="62" r="12"/><circle cx="36" cy="80" r="11"/><circle cx="84" cy="80" r="11"/></g>`);
  // shoulders / clothing
  const cloth = a.scarf ? '#7a2e2e' : shade(bg, 0.55);
  parts.push(`<path d="M18 120 Q22 92 60 90 Q98 92 102 120 Z" fill="${cloth}"/>`);
  parts.push(`<path d="M50 88 L60 100 L70 88 Z" fill="${skinD}"/>`);
  if (a.scarf) parts.push(`<path d="M40 90 Q60 102 80 90 L82 98 Q60 110 38 98 Z" fill="#c9a23a"/>`);
  // neck + head
  parts.push(`<rect x="51" y="74" width="18" height="18" rx="6" fill="${skinD}"/>`);
  parts.push(`<ellipse cx="60" cy="58" rx="23" ry="26" fill="${skin}"/>`);
  parts.push(`<ellipse cx="37" cy="60" rx="4" ry="6" fill="${skinD}"/><ellipse cx="83" cy="60" rx="4" ry="6" fill="${skinD}"/>`);
  // hair front
  if (a.style === 'short') parts.push(`<path d="M37 52 Q38 30 60 30 Q82 30 83 52 Q76 40 60 40 Q44 40 37 52 Z" fill="${hair}"/>`);
  if (a.style === 'long') parts.push(`<path d="M36 58 Q34 30 60 30 Q86 30 84 58 Q80 42 66 38 Q58 46 40 48 Z" fill="${hair}"/>`);
  if (a.style === 'bun') parts.push(`<circle cx="60" cy="26" r="10" fill="${hair}"/><path d="M37 54 Q38 31 60 31 Q82 31 83 54 Q78 40 60 40 Q42 40 37 54 Z" fill="${hair}"/>`);
  if (a.style === 'curly') parts.push(`<g fill="${hair}"><circle cx="42" cy="40" r="9"/><circle cx="53" cy="33" r="9"/><circle cx="66" cy="33" r="9"/><circle cx="77" cy="40" r="9"/><circle cx="38" cy="50" r="7"/><circle cx="82" cy="50" r="7"/></g>`);
  // brows + eyes
  parts.push(`<path d="M45 50 Q50 47 55 50" stroke="${hairD}" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M65 50 Q70 47 75 50" stroke="${hairD}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`);
  const eye = (x) => `<ellipse cx="${x}" cy="57" rx="3.2" ry="3.8" fill="#fff"/><circle cx="${x + 0.5}" cy="57.5" r="2.2" fill="#2a1f18"/><circle cx="${x + 1.2}" cy="56.6" r="0.7" fill="#fff"/>`;
  if (a.eyes === 'patch') {
    parts.push(eye(70));
    parts.push(`<path d="M38 46 L82 62" stroke="#1a1a1a" stroke-width="2"/><ellipse cx="50" cy="57" rx="6" ry="5" fill="#1a1a1a"/>`);
  } else {
    parts.push(eye(50) + eye(70));
  }
  if (a.eyes === 'glasses') parts.push(`<g stroke="#3a2a1a" stroke-width="2" fill="rgba(200,230,255,0.25)"><circle cx="50" cy="57" r="7"/><circle cx="70" cy="57" r="7"/><path d="M57 57 L63 57" fill="none"/></g>`);
  if (a.eyes === 'monocle') parts.push(`<circle cx="70" cy="57" r="7" stroke="#d8b040" stroke-width="2" fill="rgba(255,255,255,0.15)"/><path d="M76 61 Q80 74 76 86" stroke="#d8b040" stroke-width="1.2" fill="none"/>`);
  // nose + mouth
  parts.push(`<path d="M60 58 Q57 66 60 68 Q62 68 63 67" stroke="${skinD}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`);
  if (a.blush) parts.push(`<ellipse cx="45" cy="66" rx="4.5" ry="2.6" fill="#f08a8a" opacity="0.45"/><ellipse cx="75" cy="66" rx="4.5" ry="2.6" fill="#f08a8a" opacity="0.45"/>`);
  if (a.beard !== 'full' && a.beard !== 'long') parts.push(`<path d="M52 73 Q60 79 68 73" stroke="#8a3a2a" stroke-width="2.4" fill="none" stroke-linecap="round"/>`);
  // beards
  if (a.beard === 'full') parts.push(`<path d="M37 60 Q38 90 60 92 Q82 90 83 60 Q78 74 70 72 Q60 78 50 72 Q42 74 37 60 Z" fill="${hair}"/><path d="M53 75 Q60 79 67 75" stroke="#5a2a1a" stroke-width="2" fill="none"/>`);
  if (a.beard === 'long') parts.push(`<path d="M38 62 Q40 112 60 116 Q80 112 82 62 Q76 76 68 72 Q60 78 52 72 Q44 76 38 62 Z" fill="${hair}"/><path d="M52 72 Q60 66 68 72" stroke="${hairD}" stroke-width="3" fill="none"/>`);
  if (a.beard === 'mustache') parts.push(`<path d="M48 71 Q54 66 60 70 Q66 66 72 71 Q66 72 60 72 Q54 72 48 71 Z" fill="${hair}"/>`);
  if (a.beard === 'goatee') parts.push(`<path d="M54 78 Q60 90 66 78 Q60 81 54 78 Z" fill="${hair}"/>`);
  // hats
  switch (a.hat) {
    case 'tricorn':
      parts.push(`<path d="M24 40 Q60 8 96 40 Q80 34 60 38 Q40 34 24 40 Z" fill="#232028"/><path d="M28 40 Q60 30 92 40 Q60 46 28 40 Z" fill="#33303a"/><circle cx="60" cy="28" r="4" fill="#e9e2d0"/><path d="M57 25 L63 31 M63 25 L57 31" stroke="#232028" stroke-width="1.5"/>`);
      break;
    case 'straw':
      parts.push(`<ellipse cx="60" cy="38" rx="38" ry="9" fill="#e3c06a"/><path d="M40 38 Q42 18 60 18 Q78 18 80 38 Z" fill="#edcf7c"/><path d="M41 33 L79 33" stroke="#c0503a" stroke-width="4"/>`);
      break;
    case 'miner':
      parts.push(`<path d="M34 46 Q34 20 60 20 Q86 20 86 46 Z" fill="#e2b324"/><rect x="30" y="42" width="60" height="6" rx="3" fill="#c49616"/><circle cx="60" cy="33" r="6" fill="#fff6c0" stroke="#8a6a10" stroke-width="2"/>`);
      break;
    case 'crown':
      parts.push(`<path d="M38 36 L38 18 L48 28 L60 14 L72 28 L82 18 L82 36 Z" fill="#f2c94c" stroke="#b8901c" stroke-width="2"/><circle cx="60" cy="28" r="3.5" fill="#d8433a"/><circle cx="46" cy="32" r="2.5" fill="#3a7bd8"/><circle cx="74" cy="32" r="2.5" fill="#2fae6b"/>`);
      break;
    case 'wizard':
      parts.push(`<path d="M30 40 Q60 30 90 40 Q60 48 30 40 Z" fill="#3a2f72"/><path d="M38 40 Q52 20 64 -2 Q70 20 82 40 Z" fill="#4a3c8c"/><path d="M58 18 l2 5 5 1 -4 3 1 5 -4 -3 -4 3 1 -5 -4 -3 5 -1z" fill="#f2d14c"/>`);
      break;
    case 'cap':
      parts.push(`<path d="M36 44 Q36 22 60 22 Q84 22 84 44 Z" fill="#3f7a3a"/><path d="M58 42 Q86 38 96 46 Q80 48 58 46 Z" fill="#2f6a2a"/>`);
      break;
    case 'beanie':
      parts.push(`<path d="M35 46 Q35 18 60 18 Q85 18 85 46 Z" fill="#b83a2a"/><rect x="33" y="40" width="54" height="9" rx="4" fill="#902a1e"/><circle cx="60" cy="16" r="6" fill="#e8e0d0"/>`);
      break;
    case 'turban':
      parts.push(`<path d="M34 48 Q30 18 60 16 Q90 18 86 48 Q60 38 34 48 Z" fill="#e8e2d0"/><path d="M38 40 Q60 22 84 36" stroke="#cfc6ae" stroke-width="4" fill="none"/><circle cx="60" cy="34" r="4.5" fill="#2fae6b" stroke="#d8b040" stroke-width="1.5"/>`);
      break;
    case 'hood':
      parts.push(`<path d="M26 110 Q22 40 40 26 Q60 10 80 26 Q98 40 94 110 L84 112 Q86 60 80 46 Q60 30 40 46 Q34 60 36 112 Z" fill="#3c5a34"/><path d="M40 46 Q60 32 80 46" stroke="#2a4224" stroke-width="3" fill="none"/>`);
      break;
    case 'feather':
      parts.push(`<path d="M34 42 Q36 24 60 24 Q84 24 86 42 Z" fill="#2b6a8a"/><path d="M76 30 Q100 6 104 10 Q92 22 80 36 Z" fill="#e85a3a"/><path d="M78 33 Q92 18 102 11" stroke="#a83a20" stroke-width="1.2" fill="none"/>`);
      break;
    case 'helmet':
      parts.push(`<path d="M34 54 Q32 20 60 20 Q88 20 86 54 L80 54 Q80 32 60 32 Q40 32 40 54 Z" fill="#9aa3ad"/><rect x="57" y="20" width="6" height="34" fill="#7f8891"/><path d="M60 20 Q60 6 72 4 Q66 12 66 20 Z" fill="#d8433a"/>`);
      break;
    case 'bandana':
      parts.push(`<path d="M36 46 Q36 22 60 22 Q84 22 84 46 Q60 38 36 46 Z" fill="#c0392b"/><circle cx="48" cy="34" r="2" fill="#fff"/><circle cx="62" cy="30" r="2" fill="#fff"/><circle cx="74" cy="36" r="2" fill="#fff"/><path d="M82 42 L94 50 L88 54 Z" fill="#a93226"/>`);
      break;
    case 'flowers':
      parts.push(`<path d="M38 40 Q60 30 82 40" stroke="#4f8a4a" stroke-width="3" fill="none"/>`);
      for (const [x, y, c] of [[40, 40, '#f6d24b'], [50, 35, '#e86a9a'], [60, 33, '#ffffff'], [70, 35, '#b38df0'], [80, 40, '#ff8f4a']]) {
        parts.push(`<g transform="translate(${x} ${y})"><circle r="3" cx="0" cy="-3" fill="${c}"/><circle r="3" cx="3" cy="0" fill="${c}"/><circle r="3" cx="0" cy="3" fill="${c}"/><circle r="3" cx="-3" cy="0" fill="${c}"/><circle r="2" fill="#f2c94c"/></g>`);
      }
      break;
    case 'pith':
      parts.push(`<ellipse cx="60" cy="40" rx="34" ry="7" fill="#c8b48a"/><path d="M38 40 Q38 18 60 18 Q82 18 82 40 Z" fill="#dcc99c"/><path d="M38 36 L82 36" stroke="#7a5a32" stroke-width="3"/>`);
      break;
  }
  parts.push(`</g>`);
  parts.push(`<circle cx="60" cy="60" r="57" fill="none" stroke="${shade(bg, 0.5)}" stroke-width="3"/>`);
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" class="avatar-svg">${parts.join('')}</svg>`;
}
