import { tilePosition } from './icons.js';

// Row-major order in portraits.png. Indices are part of the lobby protocol.
export const AVATARS = [
  { name: 'The Captain' },
  { name: 'The Shepherdess' },
  { name: 'The Miner' },
  { name: 'The Monarch' },
  { name: 'The Sage' },
  { name: 'The Farmer' },
  { name: 'The Woodcutter' },
  { name: 'The Merchant' },
  { name: 'The Scholar' },
  { name: 'The Ranger' },
  { name: 'The Bard' },
  { name: 'The Warden' },
  { name: 'The Fisher' },
  { name: 'The Herbalist' },
  { name: 'The Smith' },
  { name: 'The Explorer' },
];

export const AVATAR_COUNT = AVATARS.length;

export function portrait(index) {
  return `<span class="portrait" style="background-position:${tilePosition(index)}"></span>`;
}
