// Core game data for FREEHOLD.

export const RESOURCES = ['timber', 'clay', 'wool', 'grain', 'ore'];

export const RESOURCE_INFO = {
  timber: { name: 'Timber', icon: '🌲', color: '#3f7a3a' },
  clay: { name: 'Clay', icon: '🧱', color: '#b5562f' },
  wool: { name: 'Wool', icon: '🐑', color: '#9ccf63' },
  grain: { name: 'Grain', icon: '🌾', color: '#e6bf3c' },
  ore: { name: 'Ore', icon: '⛰️', color: '#8a8f9c' },
};

// Terrain -> resource produced
export const TERRAIN = {
  forest: { name: 'Timberland', resource: 'timber' },
  hills: { name: 'Clay Pits', resource: 'clay' },
  pasture: { name: 'Meadow', resource: 'wool' },
  fields: { name: 'Fields', resource: 'grain' },
  mountains: { name: 'Peaks', resource: 'ore' },
  desert: { name: 'Dunes', resource: null },
};

// Standard 19-tile island distribution
export const TERRAIN_POOL = [
  ...Array(4).fill('forest'),
  ...Array(4).fill('pasture'),
  ...Array(4).fill('fields'),
  ...Array(3).fill('hills'),
  ...Array(3).fill('mountains'),
  'desert',
];

export const NUMBER_POOL = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];

// 4 generic 3:1 harbors + one 2:1 harbor per resource
export const HARBOR_POOL = ['any', 'any', 'any', 'any', 'timber', 'clay', 'wool', 'grain', 'ore'];

export const COSTS = {
  road: { timber: 1, clay: 1 },
  settlement: { timber: 1, clay: 1, wool: 1, grain: 1 },
  city: { grain: 2, ore: 3 },
  dev: { wool: 1, grain: 1, ore: 1 },
};

export const PIECE_LIMITS = { road: 15, settlement: 5, city: 4 };

export const BANK_PER_RESOURCE = 19;

export const DEV_DECK = [
  ...Array(14).fill('knight'),
  ...Array(2).fill('roadBuilding'),
  ...Array(2).fill('yearOfPlenty'),
  ...Array(2).fill('monopoly'),
  'university', 'market', 'greatHall', 'chapel', 'library',
];

const VP_TEXT = 'One hidden victory point. It counts immediately and is revealed automatically when the game ends.';

// kind: 'knight' | 'progress' | 'vp'
export const DEV_INFO = {
  knight: { name: 'Knight', kind: 'knight', count: 14, icon: '🛡️', text: 'Move the Robber. Steal one resource from the owner of a settlement or city adjacent to the Robber’s new hex.' },
  roadBuilding: { name: 'Road Building', kind: 'progress', count: 2, icon: '🛤️', text: 'Place up to two roads for free. You still need road pieces and open routes.' },
  yearOfPlenty: { name: 'Year of Plenty', kind: 'progress', count: 2, icon: '🌾', text: 'Take any two resources from the bank. They can be two of the same resource or two different resources.' },
  monopoly: { name: 'Monopoly', kind: 'progress', count: 2, icon: '⚖️', text: 'Announce one type of resource. All other players must give you all of their resources of that type.' },
  university: { name: 'University', kind: 'vp', count: 1, icon: '🎓', text: VP_TEXT },
  market: { name: 'Market', kind: 'vp', count: 1, icon: '🏪', text: VP_TEXT },
  greatHall: { name: 'Great Hall', kind: 'vp', count: 1, icon: '🏰', text: VP_TEXT },
  chapel: { name: 'Chapel', kind: 'vp', count: 1, icon: '⛪', text: VP_TEXT },
  library: { name: 'Library', kind: 'vp', count: 1, icon: '📚', text: VP_TEXT },
};

export const DEV_KINDS = {
  knight: { name: 'Knight', total: 14 },
  progress: { name: 'Progress', total: 6 },
  vp: { name: 'Victory Point', total: 5 },
};

export function isVPCard(type) {
  return DEV_INFO[type]?.kind === 'vp';
}

export const WIN_POINTS = 10;
export const LONGEST_ROAD_MIN = 5;
export const LARGEST_ARMY_MIN = 3;

export const PLAYER_COLORS = [
  { id: 'crimson', name: 'Crimson', hex: '#d8433a' },
  { id: 'azure', name: 'Azure', hex: '#3a7bd8' },
  { id: 'ivory', name: 'Ivory', hex: '#efe8d8' },
  // Preserve the existing colour ID for saved profiles.
  { id: 'amber', name: 'Orange', hex: '#ff790a' },
  { id: 'black', name: 'Black', hex: '#18191e' },
  { id: 'jade', name: 'Jade', hex: '#2fae6b' },
  { id: 'violet', name: 'Violet', hex: '#8a55d6' },
  { id: 'pink', name: 'Pink', hex: '#ff6fae' },
];

export const DEFAULT_COLORS = ['azure', 'crimson', 'amber', 'black'];

export const BOT_LEVELS = [
  { level: 1, name: 'Rookie', description: 'Picks poor sites and accepts any trade it can pay for.' },
  { level: 2, name: 'Casual', description: 'Often misses good moves, but expects a fair number of cards.' },
  { level: 3, name: 'Skilled', description: 'Builds on productive tiles and protects resources for its next build.' },
  { level: 4, name: 'Expert', description: 'Plans expansions, competes for awards and avoids helping the leader.' },
  { level: 5, name: 'Master', description: 'Looks several moves ahead for wins and weighs what rivals gain from a trade.' },
];
export const DEFAULT_BOT_DIFFICULTY = 3;
export function botLevel(difficulty) {
  return BOT_LEVELS.find(b => b.level === difficulty) ?? BOT_LEVELS[DEFAULT_BOT_DIFFICULTY - 1];
}

export function emptyHand() {
  return { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 };
}

export function handTotal(h) {
  return RESOURCES.reduce((s, r) => s + (h[r] || 0), 0);
}
