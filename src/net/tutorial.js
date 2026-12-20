import { BaseSession } from './session.js';
import { createGame, applyAction, redactFor } from '../game/rules.js';
import { RESOURCES } from '../game/constants.js';
import { makeRng } from '../game/board.js';
import { AVATAR_COUNT } from '../ui/avatars.js';

// One short, playable game on map 111. The two opening roads point towards
// each other along 30–29–19–18–21–20. All moves go through the normal rules.
export const lessons = [
  {
    title: 'Your first settlement', symbol: 'settlement',
    text: 'Race to 6 victory points (VP) in this short game. Normally you need 10. This corner touches three resources, including timber on 8. Red 6s and 8s produce most often.',
    task: 'Hover over the marked corner to see its tiles. Click to settle for free.',
    action: { type: 'placeSettlement', vertex: 30 },
  },
  {
    title: 'Choose a direction', symbol: 'road',
    text: 'Your settlement is worth 1 VP. A road lets you reach new corners. This first road is free and must touch the settlement you just placed.',
    task: 'Click the marked edge to build towards the centre.',
    action: { type: 'placeRoad', edge: 37 },
    rivalSetup: true,
  },
  {
    title: 'Cover all five goods', symbol: 'settlement',
    text: 'The order reverses after everyone builds once, so your rival placed two pairs in a row. Your second site adds wool and clay to your timber, grain and ore.',
    task: 'Settle at the marked corner. Collect one card from each adjoining productive tile.',
    action: { type: 'placeSettlement', vertex: 20 },
  },
  {
    title: 'Plan a connection', symbol: 'road',
    text: 'Your hand at the bottom left now holds timber, clay and wool. Point this free road towards the first one. Connecting the two could earn you 2 bonus VP.',
    task: 'Build the marked road to finish setup.',
    action: { type: 'placeRoad', edge: 25 },
  },
  {
    title: 'Roll for income', symbol: 'roll',
    text: 'Check the numbers on your tiles. When the dice match, every settlement there earns one card, even on another player’s turn. The Dunes produce nothing.',
    task: 'Choose Roll dice or press R. The tutorial uses fixed rolls.',
    button: 'roll', action: { type: 'roll' }, roll: 8,
  },
  {
    title: 'Spend your first cards', symbol: 'road',
    text: 'An 8 pays you timber and clay from two different tiles. That’s exactly the price of a road. A red ring under a button shows a missing card.',
    task: 'Choose Road (1), then click the marked edge to extend your route.',
    button: 'road', action: { type: 'placeRoad', edge: 36 },
  },
  {
    title: 'Pass the dice', symbol: 'end',
    text: 'You can trade and build in any order after rolling. You’re one grain short of a new settlement. Keep the rest of your hand for the next turn.',
    task: 'Choose End turn (E). Watch for income from your rival’s roll.',
    button: 'end', action: { type: 'endTurn' }, skip: [5],
  },
  {
    title: 'Income between turns', symbol: 'roll',
    text: 'Your rival rolled a 5. The Fields paid you one grain, so you can afford a settlement. First you need to roll for this turn.',
    task: 'Roll the dice again.',
    button: 'roll', action: { type: 'roll' }, roll: 7,
  },
  {
    title: 'The Robber strikes', symbol: 'knight',
    text: 'A 7 pays nobody. Anyone holding more than 7 resource cards discards half, rounded down. Your four are safe. The Robber blocks production on his new tile.',
    task: 'Move him to the marked Fields to steal a random card from your rival.',
    action: { type: 'moveRaider', hex: 0 },
  },
  {
    title: 'Claim new land', symbol: 'settlement',
    text: 'You stole grain. Spend one timber, clay, wool and grain for another VP. A new settlement needs your road and at least one empty corner between buildings.',
    task: 'Choose Settle (2) and click the end of your longer road.',
    button: 'settlement', action: { type: 'placeSettlement', vertex: 19 },
  },
  {
    title: 'Save for a city', symbol: 'city',
    text: 'You’re halfway to 6 VP. An upgrade needs 2 grain and 3 ore. We’ll play through five rolls so you can see how your new settlement helps.',
    task: 'End your turn to skip ahead.',
    button: 'end', action: { type: 'endTurn' }, skip: [9, 3, 9, 9, 9],
  },
  {
    title: 'Read your hand', symbol: 'cards',
    text: 'Four 9s paid four wool and four timber. A 3 paid two ore because two of your settlements touch the same Peaks. You still need grain and ore.',
    task: 'Roll for your next harvest.',
    button: 'roll', action: { type: 'roll' }, roll: 5,
  },
  {
    title: 'Trade with the bank', symbol: 'trade',
    text: 'You have the grain. The bank swaps four identical cards for one other card. Settle on a harbor for a better rate of three for one, or two for one for a specific resource.',
    task: 'Open Trade (T). Give 4 wool for 1 ore at the bank.',
    button: 'trade', action: { type: 'bankTrade', give: 'wool', get: 'ore' },
  },
  {
    title: 'Upgrade a settlement', symbol: 'city',
    text: 'A city replaces a settlement. It counts for 2 VP in total and collects two cards instead of one each time a neighboring tile produces.',
    task: 'Choose City (3) and upgrade your first settlement.',
    button: 'city', action: { type: 'placeCity', vertex: 30 },
  },
  {
    title: 'Double the harvest', symbol: 'end',
    text: 'You now have 4 VP. Your city stands by the Fields marked 5. Look at your grain supply after the next roll.',
    task: 'End your turn to let your rival roll.',
    button: 'end', action: { type: 'endTurn' }, skip: [5],
  },
  {
    title: 'Aim for a card', symbol: 'dev',
    text: 'Your city earned two grain on a single 5. A development card costs a grain, an ore and a wool. Your rival has wool to spare.',
    task: 'Roll first, then we’ll make an offer.',
    button: 'roll', action: { type: 'roll' }, roll: 3,
  },
  {
    title: 'Make an offer', symbol: 'trade',
    text: 'The city and settlement earned three ore together. You can negotiate with other players for a better exchange than the bank offers.',
    task: 'Choose Trade, then Players. Offer 1 ore for 1 wool.',
    button: 'trade', action: { type: 'offerTrade', give: { ore: 1 }, want: { wool: 1 } },
  },
  {
    title: 'Close the deal', symbol: 'trade',
    text: 'Your rival accepted. Other players can also decline or send a counteroffer. Only the player taking the turn can pick a reply and confirm the exchange.',
    task: 'Select the accepted reply and choose Confirm trade.',
    action: { type: 'confirmTrade', with: 1 },
  },
  {
    title: 'Draw a card', symbol: 'dev',
    text: 'You can now buy a development card. Knights move the Robber, Progress cards grant special moves and landmarks give a hidden VP immediately.',
    task: 'Choose Develop (4) to draw your first card.',
    button: 'dev', action: { type: 'buyDev' },
  },
  {
    title: 'Prepare a big turn', symbol: 'cards',
    text: 'You drew Road Building. Knights and Progress cards must wait until your next turn. You can play one per turn, before or after rolling.',
    task: 'End your turn to make Road Building playable.',
    button: 'end', action: { type: 'endTurn' }, skip: [8],
  },
  {
    title: 'Play Road Building', symbol: 'dev',
    text: 'Road Building lets you place two roads for free. You need just two more to link your settlements into a continuous route of five.',
    task: 'Click the Road Building card in your hand before rolling.',
    action: { type: 'playDev', card: 'roadBuilding' },
  },
  {
    title: 'Join your roads', symbol: 'road',
    text: 'The first route of five roads earns Grand Road and 2 VP. Count one continuous path without reusing edges. A rival can cut it by settling along it.',
    task: 'Click the marked edge for your first free road.',
    action: { type: 'placeRoad', edge: 22 },
  },
  {
    title: 'Take Grand Road', symbol: 'crown',
    text: 'You have 4 VP from buildings. Connecting these roads adds 2 more. You win as soon as you reach the target on your turn.',
    task: 'Place the last free road to reach 6 VP.',
    action: { type: 'placeRoad', edge: 26 },
  },
];

function dice(sum) {
  const first = Math.floor(sum / 2);
  const values = [first, sum - first];
  return () => (values.shift() - 0.5) / 6;
}

export function matchesLesson(expected, action) {
  if (!expected || action.type !== expected.type) return false;
  return Object.entries(expected).every(([key, value]) => {
    if (typeof value === 'object') return RESOURCES.every(r => (action[key]?.[r] ?? 0) === (value[r] ?? 0));
    return action[key] === value;
  });
}

export class TutorialSession extends BaseSession {
  constructor(profile) {
    super();
    this.tutorial = true;
    this.online = false;
    this.mySeat = 0;
    this.lobby = { started: true, seats: [{ kind: 'human', connected: true }, { kind: 'bot' }] };
    this.past = [];
    const rival = {
      name: profile.name === 'Odessa' ? 'Bramble' : 'Odessa', avatar: (profile.avatar + 1) % AVATAR_COUNT,
      color: profile.color === 'crimson' ? 'azure' : 'crimson', isBot: true,
    };
    this.state = createGame({ players: [profile, rival], seed: 111, rng: makeRng(111), startingPlayer: 0, winPoints: 6 });
    const deck = this.state.devDeck;
    deck.push(...deck.splice(deck.indexOf('roadBuilding'), 1));
    this.view = redactFor(this.state, 0);
  }

  get lesson() { return lessons[this.past.length]; }

  publish(state) {
    this.state = state;
    this.view = redactFor(state, 0);
    this.emit('state', this.view);
  }

  back() {
    if (this.past.length) this.publish(this.past.pop());
  }

  act(action) {
    const step = this.lesson;
    if (action.type === 'cancelTrade' && step?.action.type === 'confirmTrade') return this.back();
    if (!matchesLesson(step?.action, action)) {
      this.emit('error', step?.task || 'Tutorial complete');
      return;
    }
    let next = applyAction(this.state, 0, action, step.roll ? dice(step.roll) : () => 0.99);
    if (step.rivalSetup) {
      for (const [vertex, edge] of [[34, 43], [2, 1]]) {
        next = applyAction(next, 1, { type: 'placeSettlement', vertex });
        next = applyAction(next, 1, { type: 'placeRoad', edge });
      }
    }
    for (const sum of step.skip || []) {
      next = applyAction(next, next.current, { type: 'roll' }, dice(sum));
      const rolled = next.events;
      next = applyAction(next, next.current, { type: 'endTurn' });
      next.events.unshift(...rolled);
    }
    if (action.type === 'offerTrade') {
      next = applyAction(next, 1, { type: 'respondTrade', id: next.trade.id, accept: true });
    }
    this.past.push(this.state);
    this.publish(next);
  }

  leave() { this.past = []; }
}
