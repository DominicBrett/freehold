import { RESOURCES, RESOURCE_INFO } from '../game/constants.js';
import { colorHex } from '../render/scene.js';
import { portrait } from '../ui/avatars.js';
import { tilePosition } from '../ui/icons.js';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function teamAttrs(color, size) {
  const dimensions = size ? `width:${size}px;height:${size}px;` : '';
  return `data-team="${esc(color)}" style="${dimensions}--team:${colorHex(color)}"`;
}

export function avatarHTML(avatar, color, size = 48, extraClass = '') {
  return `<div class="av ${extraClass}" ${teamAttrs(color, size)}>${portrait(avatar)}</div>`;
}

export const resIcon = (r) => `<span class="goods" role="img" title="${RESOURCE_INFO[r]?.name || 'Development card'}" style="background-position:${tilePosition(r === 'dev' ? 5 : RESOURCES.indexOf(r))}"></span>`;
