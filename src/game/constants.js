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
  ...Array(5).fill('vp'),
  ...Array(2).fill('roadBuilding'),
  ...Array(2).fill('yearOfPlenty'),
  ...Array(2).fill('monopoly'),
];

export const DEV_INFO = {
  knight: { name: 'Warden', icon: '🛡️', text: 'Move the Raider, then steal 1 resource from a player next to its new tile.' },
  vp: { name: 'Monument', icon: '🏛️', text: '1 Victory Point. Kept hidden until it wins you the game.' },
  roadBuilding: { name: 'Pathfinders', icon: '🛤️', text: 'Build 2 roads for free.' },
  yearOfPlenty: { name: 'Bountiful Harvest', icon: '🎁', text: 'Take any 2 resources from the bank.' },
  monopoly: { name: 'Guild Decree', icon: '📜', text: 'Name a resource. Every other player gives you all of theirs.' },
};

export const WIN_POINTS = 10;
export const LONGEST_ROAD_MIN = 5;
export const LARGEST_ARMY_MIN = 3;

export const PLAYER_COLORS = [
  { id: 'crimson', name: 'Crimson', hex: '#d8433a' },
  { id: 'azure', name: 'Azure', hex: '#3a7bd8' },
  { id: 'ivory', name: 'Ivory', hex: '#efe8d8' },
  { id: 'amber', name: 'Amber', hex: '#f08c1e' },
  { id: 'jade', name: 'Jade', hex: '#2fae6b' },
  { id: 'violet', name: 'Violet', hex: '#8a55d6' },
];

export function emptyHand() {
  return { timber: 0, clay: 0, wool: 0, grain: 0, ore: 0 };
}

export function handTotal(h) {
  return RESOURCES.reduce((s, r) => s + (h[r] || 0), 0);
}
