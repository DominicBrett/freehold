// Development card faces: painted SVG art + a framed, Hearthstone-style card.
import { DEV_INFO, DEV_KINDS } from '../game/constants.js';

const W = 200, H = 150;

const sky = (id, top, bot) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bot}"/></linearGradient>`;
const glow = (id, c) =>
  `<radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity="0.9"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;

const ART = {
  knight: `
    <defs>${sky('s', '#f7b267', '#7b3f61')}${glow('g', '#ffe9a8')}
      <linearGradient id="steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9eef5"/><stop offset="1" stop-color="#7d8796"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    <circle cx="150" cy="52" r="46" fill="url(#g)"/><circle cx="150" cy="52" r="16" fill="#fff2c9"/>
    <path d="M0 108 Q40 84 80 100 T160 92 T200 98 V150 H0Z" fill="#4a2a4a"/>
    <path d="M0 122 Q60 104 110 118 T200 112 V150 H0Z" fill="#2c1a33"/>
    <rect x="34" y="40" width="3" height="80" fill="#3a2414"/>
    <path d="M37 42 L68 50 L37 60Z" fill="#c0392b"/><path d="M37 42 L68 50 L37 60Z" fill="none" stroke="#ffd978" stroke-width="1"/>
    <g transform="translate(96 44)">
      <path d="M-14 34 Q-20 74 -16 98 H16 Q20 74 14 34Z" fill="#3b4a66"/>
      <path d="M-18 30 Q0 20 18 30 L16 60 Q0 66 -16 60Z" fill="url(#steel)" stroke="#2a3140" stroke-width="1.5"/>
      <ellipse cx="0" cy="12" rx="14" ry="16" fill="url(#steel)" stroke="#2a3140" stroke-width="1.5"/>
      <rect x="-10" y="9" width="20" height="4" rx="1" fill="#1b1f29"/>
      <path d="M0 -4 Q10 -18 4 -26 Q14 -14 6 -2Z" fill="#d84a3a"/>
      <path d="M-40 30 Q-40 66 -20 78 Q0 66 0 30 Q-20 24 -40 30Z" fill="#c0392b" stroke="#ffd978" stroke-width="2.5"/>
      <path d="M-20 34 V72 M-34 48 H-6" stroke="#ffd978" stroke-width="4"/>
      <rect x="22" y="-22" width="4" height="96" fill="#d7dde6" stroke="#5b6372" stroke-width="1" transform="rotate(12 24 40)"/>
      <rect x="14" y="44" width="20" height="4" fill="#b8862a" transform="rotate(12 24 46)"/>
    </g>`,

  roadBuilding: `
    <defs>${sky('s', '#8fd3ff', '#e6f5ff')}</defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    <circle cx="40" cy="30" r="14" fill="#fff6c8"/>
    <path d="M0 70 Q50 50 100 66 T200 60 V150 H0Z" fill="#7cbf5a"/>
    <path d="M0 90 Q60 74 120 88 T200 82 V150 H0Z" fill="#5ea343"/>
    <path d="M96 66 Q90 80 112 92 Q140 108 80 124 Q40 136 56 150 H118 Q102 140 134 128 Q190 104 128 86 Q104 76 104 66Z" fill="#d9b27a" stroke="#a37b45" stroke-width="1.5"/>
    <path d="M100 74 Q100 82 116 90 M118 100 Q130 108 104 118 M86 130 Q72 138 84 150" stroke="#fff3d6" stroke-width="2" stroke-dasharray="5 5" fill="none"/>
    <g fill="#2e6b2a"><circle cx="30" cy="84" r="12"/><circle cx="18" cy="92" r="10"/><circle cx="172" cy="74" r="11"/><circle cx="186" cy="82" r="9"/></g>
    <g transform="translate(150 96)">
      <rect x="-2" y="0" width="4" height="40" fill="#6b4527"/>
      <path d="M-26 4 H18 L26 10 L18 16 H-26Z" fill="#c48f2c" stroke="#6b4527" stroke-width="1.5"/>
      <path d="M26 20 H-18 L-26 26 L-18 32 H26Z" fill="#b8862a" stroke="#6b4527" stroke-width="1.5"/>
    </g>
    <g transform="translate(40 112)"><rect x="-14" y="-10" width="28" height="14" rx="2" fill="#8a5a33"/>
      <circle cx="-8" cy="6" r="6" fill="#4a2f1a"/><circle cx="8" cy="6" r="6" fill="#4a2f1a"/>
      <rect x="-12" y="-16" width="8" height="6" fill="#a8703f"/><rect x="0" y="-18" width="10" height="8" fill="#c08850"/></g>`,

  yearOfPlenty: `
    <defs>${sky('s', '#ffcf6b', '#fff1c2')}${glow('g', '#fff7d6')}</defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    <circle cx="100" cy="60" r="70" fill="url(#g)"/><circle cx="100" cy="56" r="20" fill="#fff8de"/>
    <path d="M0 86 Q100 70 200 86 V150 H0Z" fill="#e3a83c"/>
    <g stroke="#b97d1c" stroke-width="2">${Array.from({ length: 12 }, (_, i) => `<path d="M${8 + i * 17} 150 Q${4 + i * 17} 110 ${12 + i * 17} 92"/>`).join('')}</g>
    <g fill="#f4d064">${Array.from({ length: 12 }, (_, i) => `<ellipse cx="${12 + i * 17}" cy="92" rx="3.5" ry="9"/>`).join('')}</g>
    <g transform="translate(100 118)">
      <path d="M-46 -8 Q-50 30 0 32 Q50 30 46 -8Z" fill="#8a5a33" stroke="#4a2f1a" stroke-width="2"/>
      <path d="M-44 0 H44 M-40 12 H40 M-32 22 H32" stroke="#6b4527" stroke-width="2"/>
      <circle cx="-22" cy="-14" r="11" fill="#d8433a"/><circle cx="-4" cy="-18" r="12" fill="#e8b64a"/>
      <circle cx="16" cy="-14" r="11" fill="#7cbf5a"/><circle cx="32" cy="-8" r="8" fill="#a3a8b5"/>
      <ellipse cx="-36" cy="-6" rx="6" ry="12" fill="#f4d064" transform="rotate(-30 -36 -6)"/>
      <path d="M-4 -30 Q0 -36 6 -32" stroke="#4a7a2a" stroke-width="3" fill="none"/>
    </g>`,

  monopoly: `
    <defs>${sky('s', '#2a1a3a', '#5a2f3a')}${glow('g', '#ffcf6b')}</defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    <circle cx="100" cy="62" r="70" fill="url(#g)" opacity="0.55"/>
    <path d="M0 0 H200 V20 Q150 34 100 22 Q50 34 0 20Z" fill="#7a1f2a"/>
    <path d="M0 0 H200 V12 Q150 24 100 14 Q50 24 0 12Z" fill="#a8323e"/>
    <rect x="0" y="112" width="${W}" height="38" fill="#4a2f1a"/><rect x="0" y="112" width="${W}" height="5" fill="#6b4527"/>
    <g transform="translate(100 38)" stroke="#e8b64a" stroke-width="3" fill="none">
      <path d="M0 0 V72"/><path d="M-44 10 H44"/><path d="M-16 74 H16"/>
      <path d="M-44 10 L-58 42 M-44 10 L-30 42 M44 10 L30 42 M44 10 L58 42" stroke-width="1.5"/>
      <path d="M-62 42 Q-44 56 -26 42Z M26 42 Q44 56 62 42Z" fill="#c48f2c"/>
      <circle cx="0" cy="-2" r="5" fill="#ffd978"/>
    </g>
    <g fill="#ffd978" stroke="#8a5a10" stroke-width="1">
      ${[0, 1, 2, 3].map((i) => `<ellipse cx="56" cy="${78 - i * 4}" rx="9" ry="3.5"/>`).join('')}
      ${[0, 1, 2, 3, 4].map((i) => `<ellipse cx="144" cy="${78 - i * 4}" rx="9" ry="3.5"/>`).join('')}
      ${[0, 1].map((i) => `<ellipse cx="160" cy="${108 - i * 4}" rx="9" ry="3.5"/>`).join('')}
    </g>
    <g transform="translate(40 104)"><path d="M0 0 H50 Q56 8 50 16 H0 Q-6 8 0 0Z" fill="#f6ecd4"/><circle cx="44" cy="16" r="6" fill="#c0392b"/></g>`,

  university: `
    <defs>${sky('s', '#6fb6ff', '#d8ecff')}</defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    <g fill="#fff" opacity="0.8"><ellipse cx="40" cy="30" rx="22" ry="7"/><ellipse cx="160" cy="22" rx="18" ry="6"/></g>
    <rect y="120" width="${W}" height="30" fill="#6aa84f"/>
    <g transform="translate(100 0)">
      <path d="M-30 52 A30 30 0 0 1 30 52Z" fill="#8fb4d8" stroke="#3f5f80" stroke-width="2"/>
      <rect x="-3" y="14" width="6" height="10" fill="#3f5f80"/><circle cx="0" cy="12" r="4" fill="#ffd978"/>
      <path d="M-66 64 L0 42 L66 64Z" fill="#efe8d8" stroke="#8a7a5a" stroke-width="2"/>
      <rect x="-62" y="64" width="124" height="8" fill="#e2d6bb"/>
      ${[-52, -32, -12, 8, 28, 48].map((x) => `<rect x="${x}" y="72" width="8" height="44" fill="#f6efe2" stroke="#b9ad98"/>`).join('')}
      <rect x="-66" y="116" width="132" height="8" fill="#d4c6a6"/>
      <path d="M-8 116 V96 A8 8 0 0 1 8 96 V116Z" fill="#4a2f1a"/>
    </g>
    <g transform="translate(26 112)"><rect x="0" y="0" width="22" height="6" fill="#c0392b"/><rect x="2" y="-6" width="20" height="6" fill="#3a7bd8"/><rect x="1" y="-12" width="18" height="6" fill="#2fae6b"/></g>
    <g transform="translate(166 92) rotate(-12)"><rect x="-14" y="0" width="28" height="4" fill="#222"/><path d="M-10 4 H10 V12 Q0 16 -10 12Z" fill="#333"/><path d="M12 2 V14" stroke="#e8b64a" stroke-width="2"/></g>`,

  market: `
    <defs>${sky('s', '#ffd59e', '#fff4dd')}</defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    <rect y="118" width="${W}" height="32" fill="#c9a96a"/>
    <path d="M0 118 H200" stroke="#a88a50" stroke-width="2"/>
    ${[[16, '#d8433a'], [110, '#3a7bd8']].map(([x, c]) => `
      <g transform="translate(${x} 34)">
        <rect x="4" y="20" width="4" height="66" fill="#6b4527"/><rect x="66" y="20" width="4" height="66" fill="#6b4527"/>
        <path d="M0 0 H74 L80 24 H-6Z" fill="${c}"/>
        ${[0, 1, 2, 3].map((i) => `<path d="M${i * 20 + 2} 0 H${i * 20 + 12} L${i * 20 + 12} 24 H${i * 20}Z" fill="#fff6e6"/>`).join('')}
        ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<path d="M${-6 + i * 12.3} 24 q6 8 12.3 0" fill="${i % 2 ? c : '#fff6e6'}"/>`).join('')}
        <rect x="0" y="62" width="74" height="24" fill="#8a5a33" stroke="#4a2f1a" stroke-width="1.5"/>
      </g>`).join('')}
    <g><circle cx="30" cy="92" r="6" fill="#d8433a"/><circle cx="42" cy="92" r="6" fill="#e05a3a"/><circle cx="36" cy="86" r="6" fill="#c0392b"/>
      <ellipse cx="66" cy="90" rx="10" ry="6" fill="#e8b64a"/><rect x="128" y="84" width="16" height="12" fill="#a3a8b5"/>
      <path d="M152 96 L160 80 L168 96Z" fill="#7cbf5a"/><circle cx="174" cy="90" r="6" fill="#efe8d8"/></g>
    <g transform="translate(100 104)"><circle r="9" fill="#d6a27a"/><path d="M-12 8 Q0 2 12 8 V46 H-12Z" fill="#2fae6b"/><path d="M-10 -4 Q0 -16 10 -4Z" fill="#4a2f1a"/></g>`,

  greatHall: `
    <defs>${sky('s', '#3a2a24', '#6b4527')}${glow('g', '#ffb347')}</defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    <path d="M20 150 V40 L100 6 L180 40 V150Z" fill="#5a3a24"/>
    <path d="M20 40 L100 6 L180 40" stroke="#2a1b0c" stroke-width="6" fill="none"/>
    ${[50, 100, 150].map((x) => `<path d="M${x} 12 V150" stroke="#3a2414" stroke-width="5"/>`).join('')}
    ${[[34, '#c0392b'], [74, '#3a7bd8'], [124, '#2fae6b'], [164, '#e8b64a']].map(([x, c]) => `
      <path d="M${x - 10} 34 H${x + 10} V70 L${x} 62 L${x - 10} 70Z" fill="${c}" stroke="#ffd978" stroke-width="1.2"/>`).join('')}
    ${[[14, 76], [186, 76]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="20" fill="url(#g)"/><rect x="${x - 2}" y="${y}" width="4" height="14" fill="#2a1b0c"/><path d="M${x - 4} ${y} Q${x} ${y - 14} ${x + 4} ${y}Z" fill="#ffd34a"/>`).join('')}
    <path d="M24 112 L176 112 L190 130 L10 130Z" fill="#8a5a33" stroke="#4a2f1a" stroke-width="2"/>
    <g fill="#e8b64a"><rect x="40" y="104" width="6" height="9"/><rect x="80" y="104" width="6" height="9"/><rect x="118" y="104" width="6" height="9"/><rect x="154" y="104" width="6" height="9"/></g>
    <ellipse cx="100" cy="108" rx="16" ry="5" fill="#d8433a"/>
    <g fill="#2a1b0c">${[40, 70, 100, 130, 160].map((x) => `<rect x="${x - 6}" y="130" width="12" height="20"/>`).join('')}</g>`,

  chapel: `
    <defs>${sky('s', '#ff9a6b', '#5a3a7a')}${glow('g', '#ffe9a8')}</defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    <g fill="#fff" opacity="0.8"><circle cx="30" cy="20" r="1.2"/><circle cx="170" cy="16" r="1.4"/><circle cx="150" cy="34" r="1"/><circle cx="56" cy="40" r="1"/></g>
    <path d="M0 116 Q100 100 200 116 V150 H0Z" fill="#3b2a4a"/>
    <g transform="translate(100 0)">
      <path d="M-12 10 L0 -2 L12 10 V44 H-12Z" fill="#efe8d8" stroke="#6b5a7a" stroke-width="1.5"/>
      <path d="M-16 44 L0 6 L16 44Z" fill="#8a3a4a"/>
      <path d="M0 -10 V4 M-5 -5 H5" stroke="#ffd978" stroke-width="2.5"/>
      <rect x="-40" y="62" width="80" height="54" fill="#efe8d8" stroke="#6b5a7a" stroke-width="2"/>
      <path d="M-46 64 L0 36 L46 64Z" fill="#8a3a4a" stroke="#5a2030" stroke-width="2"/>
      <rect x="-12" y="44" width="24" height="20" fill="#efe8d8"/>
      <circle cx="0" cy="78" r="22" fill="url(#g)"/>
      <circle cx="0" cy="78" r="10" fill="#ffd978" stroke="#6b5a7a" stroke-width="2"/>
      <path d="M0 68 V88 M-10 78 H10" stroke="#c0392b" stroke-width="2"/>
      <path d="M-8 116 V100 A8 8 0 0 1 8 100 V116Z" fill="#4a2f1a"/>
    </g>
    <g fill="#2a1d36"><circle cx="30" cy="110" r="14"/><circle cx="174" cy="108" r="12"/></g>`,

  library: `
    <defs>${sky('s', '#4a2f1a', '#2a1b0c')}${glow('g', '#ffcf6b')}</defs>
    <rect width="${W}" height="${H}" fill="url(#s)"/>
    ${[18, 48, 78].map((y) => `<rect x="0" y="${y + 24}" width="${W}" height="5" fill="#6b4527"/>`).join('')}
    ${[18, 48, 78].map((y, row) => Array.from({ length: 22 }, (_, i) => {
      const cs = ['#8a2a2a', '#2a4a7a', '#2a6a3a', '#7a5a1a', '#5a2a6a', '#a86a2a'];
      const h = 18 + ((i * 7 + row * 3) % 6);
      return `<rect x="${2 + i * 9}" y="${y + 24 - h}" width="8" height="${h}" fill="${cs[(i + row * 2) % cs.length]}"/>`;
    }).join('')).join('')}
    <circle cx="140" cy="112" r="46" fill="url(#g)" opacity="0.7"/>
    <rect x="0" y="118" width="${W}" height="32" fill="#5a3a24"/><rect x="0" y="116" width="${W}" height="4" fill="#8a5a33"/>
    <g transform="translate(84 112)">
      <path d="M-40 0 Q-20 -10 0 0 Q20 -10 40 0 V14 Q20 4 0 14 Q-20 4 -40 14Z" fill="#f6ecd4" stroke="#8a7a5a" stroke-width="1.5"/>
      <path d="M0 0 V14" stroke="#8a7a5a"/>
      <path d="M-32 3 H-8 M-32 7 H-8 M8 3 H32 M8 7 H32" stroke="#b9ad98" stroke-width="1"/>
    </g>
    <g transform="translate(150 96)"><rect x="-5" y="0" width="10" height="20" fill="#efe8d8"/><path d="M0 -14 Q6 -6 0 0 Q-6 -6 0 -14Z" fill="#ffd34a"/><rect x="-10" y="20" width="20" height="4" fill="#b8862a"/></g>
    <path d="M30 118 L52 100" stroke="#efe8d8" stroke-width="2"/><path d="M50 102 Q60 90 56 104Z" fill="#efe8d8"/>`,
};

const artCache = {};
export function cardArtURL(type) {
  if (!artCache[type]) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${ART[type] || ''}</svg>`;
    artCache[type] = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  return artCache[type];
}

const KIND_GEM = { knight: '⚔️', progress: '✦', vp: '★' };

const escHTML = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The card face. Size it via the --cw custom property on .devcard (default 180px).
export function devCardHTML(type, { cls = '', attrs = '', badge = '' } = {}) {
  const d = DEV_INFO[type];
  if (!d) return '';
  return `<div class="devcard k-${d.kind} ${cls}" ${attrs}>
    <div class="dc-frame">
      <div class="dc-art" style="background-image:url('${cardArtURL(type)}')"></div>
      <div class="dc-gem" title="${DEV_KINDS[d.kind].name} card">${KIND_GEM[d.kind]}</div>
      ${d.kind === 'vp' ? '<div class="dc-vp" title="Worth 1 victory point">1</div>' : ''}
      <div class="dc-name"><span>${escHTML(d.name)}</span></div>
      <div class="dc-text"><p>${escHTML(d.text)}</p></div>
      <div class="dc-kind">${DEV_KINDS[d.kind].name}</div>
    </div>
    ${badge}
  </div>`;
}
