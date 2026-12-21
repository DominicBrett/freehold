// Bots remark in chat on a few game moments (thefts, discards, awards, the end of the game), in the voice of old statesmen.
// banterFor() is pure: it compares the state before and after one action and
// returns the lines bot seats should say. The session decides when to send them.

import { safeName } from './moderation.js';

export const BANTER = {
  robbed: [
    'You insolent fool, {thief}. I shall remember this at the next treaty.',
    'Unhand my purse, {thief}! Have you no breeding?',
    'Thievery, {thief}? How very common of you.',
    'History will not be kind to you, {thief}. I shall see to it personally.',
    '{thief}, I have exiled lesser rogues for less. Admittedly, it was a different century.',
    'A pickpocket in a statesman\'s coat. Charming, {thief}.',
    'Take it, {thief}. I trust your conscience will charge interest.',
    'Mark my words, {thief}: the bill for that card will come due.',
  ],
  discard: [
    'Half my treasury, gone. I have not been so fleeced since the last tax reform.',
    'A wise ruler keeps a modest purse. I, evidently, am not a wise ruler.',
    'Into the sea with it, then. The fish may govern it better than I did.',
    'Austerity. How I loathe the word, and how often I am forced to say it.',
    'Let the record show I discarded these cards under protest.',
    'One cannot hoard forever, they told me. I chose not to listen.',
  ],
  roadGained: [
    'All roads lead to me, as they always should have.',
    'The Grand Road is mine. Do try to keep to the left, everyone.',
    'I did not build an empire. I built a very long driveway.',
    'Behold: civil engineering, the true art of conquest.',
    'Rome was not built in a day. My road, on the other hand, took about four turns.',
    'Infrastructure, my friends. It wins wars and, apparently, board games.',
  ],
  roadLost: [
    '{rival} has stolen my road? I paved that with my own two hands. Well, my labourers\' hands.',
    'A longer road, {rival}? Compensating for something, I expect.',
    'Enjoy the Grand Road, {rival}. Mind the potholes I left for you.',
    'Usurped by a cartographer. The indignity of it all.',
    'They took my road, but they shall never take my sense of direction.',
  ],
  armyGained: [
    'Speak softly and carry a very large army.',
    'My knights outnumber your excuses.',
    'Peace through superior numbers, I always say.',
    'An army marches on its stomach. Mine marches on yours.',
    'One does not simply haggle with a sovereign of so many knights.',
    'I come in peace. All of us. Every last one of us.',
  ],
  armyLost: [
    '{rival} has the larger army? Quantity has a quality all its own, I suppose.',
    'My knights have defected to {rival}. Ungrateful wretches, the lot of them.',
    'Outnumbered by {rival}. I shall retire to write my memoirs and blame the weather.',
    'The Mightiest Guard, lost to {rival}. Fetch my fainting couch.',
    'A temporary strategic withdrawal. Very temporary. Very strategic.',
  ],
  victory: [
    'Veni, vidi, vici. I came, I saw, I built a modest number of settlements.',
    'Victory! Do send my regards to the history books.',
    'I accept your surrender graciously and your resources greedily.',
    'Ladies and gentlemen, it has been an honour. Mostly mine.',
    'And so the island bows to its rightful sovereign. Hold the applause. No, continue.',
    'I should like to thank my knights, my roads and, above all, myself.',
  ],
  defeat: [
    'Well played, {winner}. I let you win, naturally. Diplomacy, you see.',
    'Defeated by {winner}. I shall draft a strongly worded letter.',
    'This is not a defeat. It is a victory postponed indefinitely.',
    'History is written by the victors, so I shall write a rebuttal.',
    'Congratulations, {winner}. Enjoy it, for my revenge will be orderly and well funded.',
    'I demand a recount. And a better island.',
    'Exile it is, then. I hear the next island over has lovely weather.',
  ],
};

// Lines for one action, as [{ seat, kind, text }] in the order they should be said.
// isBot(seat) says which seats may speak; name(seat) gives a player's display name;
// pick(kind, lines) chooses one line, by default at random.
export function banterFor(prev, next, { isBot, name, pick = (kind, lines) => lines[Math.floor(Math.random() * lines.length)] }) {
  const out = [];
  if (!prev || !next) return out;
  const say = (seat, kind, vars = {}) => {
    if (seat == null || !isBot(seat)) return;
    const text = pick(kind, BANTER[kind]).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? safeName(vars[k], 'my rival') : m));
    out.push({ seat, kind, text });
  };
  for (const e of next.events || []) {
    if (e.type === 'steal') say(e.target, 'robbed', { thief: name(e.player) });
    else if (e.type === 'discard') say(e.player, 'discard');
    else if (e.type === 'award') {
      const road = e.award === 'road';
      const before = road ? prev.longestRoad : prev.largestArmy;
      say(e.player, road ? 'roadGained' : 'armyGained');
      if (before != null && before !== e.player) say(before, road ? 'roadLost' : 'armyLost', { rival: name(e.player) });
    } else if (e.type === 'win') {
      say(e.player, 'victory');
      for (let i = 0; i < next.players.length; i++) if (i !== e.player) say(i, 'defeat', { winner: name(e.player) });
    }
  }
  return out;
}
