import { DEV_INFO, DEV_KINDS } from '../game/constants.js';
import { tilePosition } from './icons.js';

const art = ['knight', 'roadBuilding', 'yearOfPlenty', 'monopoly', 'university', 'market', 'greatHall', 'chapel', 'library'];

const escHTML = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The card face. Size it via the --cw custom property on .devcard (default 180px).
export function devCardHTML(type, { cls = '', attrs = '', badge = '' } = {}) {
  const d = DEV_INFO[type];
  if (!d) return '';
  return `<div class="devcard k-${d.kind} ${cls}" ${attrs}>
    <div class="dc-frame">
      <div class="dc-art" style="background-position:${tilePosition(7 + art.indexOf(type))}"></div>
      ${d.kind === 'vp' ? '<div class="dc-vp" title="Worth 1 victory point">1</div>' : ''}
      <div class="dc-name"><span>${escHTML(d.name)}</span></div>
      <div class="dc-text"><p>${escHTML(d.text)}</p></div>
      <div class="dc-kind">${DEV_KINDS[d.kind].name}</div>
    </div>
    ${badge}
  </div>`;
}
