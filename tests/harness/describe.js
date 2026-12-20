// Plain-text views of a game for logs, failure messages and agents.
import { GEO, vertexHarbors } from '../../src/game/board.js';
import { RESOURCES, TERRAIN, handTotal } from '../../src/game/constants.js';
import { totalVP, publicVP, piecesLeft, describeSub, tradeRatios, playableDev } from '../../src/game/rules.js';
import { pips, CORNERS } from './refs.js';

const SHORT = { forest: 'FOR', hills: 'HIL', pasture: 'PAS', fields: 'FLD', mountains: 'MTN', desert: 'DES' };
const RES_SHORT = { timber: 'T', clay: 'C', wool: 'W', grain: 'G', ore: 'O' };

export function handText(h) {
  if (!h) return '(hidden)';
  const parts = RESOURCES.filter((r) => h[r] > 0).map((r) => `${h[r]} ${r}`);
  return `${parts.join(', ') || 'nothing'} [${handTotal(h)}]`;
}

/** Hex layout plus tables of tiles and harbors. full=true adds the vertex table. */
export function boardText(state, { full = false } = {}) {
  const lines = [];
  const rows = new Map();
  for (const h of GEO.hexes) {
    if (!rows.has(h.r)) rows.set(h.r, []);
    rows.get(h.r).push(h);
  }
  lines.push('Map (hex id, terrain, number; R = robber):');
  for (const [r, hs] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    const cells = hs.map((h) => {
      const t = state.board.hexes[h.id];
      const raid = state.raider === h.id ? 'R' : ' ';
      return `#${String(h.id).padStart(2)} ${SHORT[t.terrain]} ${String(t.number ?? '--').padStart(2)}${raid}`;
    });
    lines.push(' '.repeat(Math.abs(r) * 6) + cells.join(' '));
  }
  lines.push('');
  lines.push(`Hexes (corners ${CORNERS.join(' ')}):`);
  for (const h of GEO.hexes) {
    const t = state.board.hexes[h.id];
    const res = TERRAIN[t.terrain].resource || '-';
    lines.push(`  #${String(h.id).padStart(2)} ${t.terrain.padEnd(9)} ${res.padEnd(6)} ${String(t.number ?? '--').padStart(2)} (${pips(t.number)} pips)  corners [${h.vertices.join(', ')}]`);
  }
  lines.push('');
  lines.push('Harbors:');
  for (const hb of state.board.harbors) {
    const e = GEO.edges[hb.edge];
    lines.push(`  ${hb.type === 'any' ? '3:1 any ' : `2:1 ${hb.type.padEnd(4)}`} edge ${String(hb.edge).padStart(2)} vertices ${e.a}-${e.b}  (hex #${e.hexes[0]})`);
  }
  if (full) {
    const vh = vertexHarbors(state.board);
    lines.push('');
    lines.push('Vertices (id: bordering hexes as id:resource+number, neighbours, harbor):');
    for (const v of GEO.vertices) {
      const hs = v.hexes.map((h) => {
        const t = state.board.hexes[h];
        const r = TERRAIN[t.terrain].resource;
        return `#${h}:${r ? RES_SHORT[r] : '-'}${t.number ?? ''}`;
      });
      const b = state.buildings[v.id];
      const occ = b ? `  <${b.type} p${b.owner}>` : '';
      lines.push(`  v${String(v.id).padStart(2)}: ${hs.join(' ').padEnd(24)} nb [${v.neighbors.join(',')}]${vh[v.id] ? `  harbor ${vh[v.id]}` : ''}${occ}`);
    }
  }
  return lines.join('\n');
}

/** Compact multi-line summary of a full state. */
export function stateText(s) {
  const lines = [];
  const dice = s.dice ? ` · dice ${s.dice[0]}+${s.dice[1]}=${s.dice[0] + s.dice[1]}` : '';
  const status = s.phase === 'ended' ? `ENDED, winner p${s.winner}` : `${s.phase}/${s.sub} (${describeSub(s)})`;
  lines.push(`turn ${s.turnNumber} · ${status} · current p${s.current}${dice} · Robber #${s.raider} · seq ${s.seq}`);
  lines.push(`bank: ${RESOURCES.map((r) => `${r} ${s.bank[r]}`).join(', ')} · dev deck ${s.devDeck?.length ?? s.devDeckCount}`);
  const awards = `grand road ${s.longestRoad == null ? '-' : `p${s.longestRoad}`} · mightiest guard ${s.largestArmy == null ? '-' : `p${s.largestArmy}`} · road lengths [${s.roadLengths.join(', ')}]`;
  lines.push(awards);
  s.players.forEach((pl, i) => {
    const left = piecesLeft(s, i);
    const playable = new Set(s.players[i].hand ? playableDev(s, i) : []);
    const dev = pl.dev.map((d) => `${d.type}${playable.has(d.type) ? '' : '*'}`).join(', ');
    const set = [], city = [];
    for (const [v, b] of Object.entries(s.buildings)) if (b.owner === i) (b.type === 'city' ? city : set).push(v);
    const roads = Object.entries(s.roads).filter(([, o]) => o === i).map(([e]) => e);
    const ratios = pl.hand ? tradeRatios(s, i) : null;
    const ports = ratios ? RESOURCES.filter((r) => ratios[r] < 4).map((r) => `${r} ${ratios[r]}:1`).join(', ') : '';
    lines.push(`p${i} ${pl.name}: ${totalVP(s, i)} VP (public ${publicVP(s, i)}) · hand ${handText(pl.hand)}`);
    lines.push(`    dev [${dev}] · knights ${pl.knights} · left s${left.settlement} c${left.city} r${left.road}${ports ? ` · ports ${ports}` : ''}`);
    lines.push(`    settlements [${set.join(', ')}] cities [${city.join(', ')}] roads [${roads.join(', ')}]`);
  });
  if (Object.keys(s.discards || {}).length) lines.push(`discards owed: ${JSON.stringify(s.discards)}`);
  if (s.trade) lines.push(`trade #${s.trade.id} from p${s.trade.from}: gives ${handText(s.trade.give)} for ${handText(s.trade.want)} · responses ${JSON.stringify(s.trade.responses)}`);
  lines.push('(* = development card not playable right now)');
  return lines.join('\n');
}

/** Log lines with {pN} placeholders replaced by player names. */
export function logText(s, last = 10) {
  return s.log.slice(-last).map((l) => l.replace(/\{p(\d+)\}/g, (_, i) => s.players[i]?.name ?? `p${i}`));
}
