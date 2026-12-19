// FREEHOLD rules test harness. See tests/harness/README.md.
export { Game } from './game.js';
export {
  HarnessError, CORNERS, vertexId, edgeId, hexId, normalizeAction, pips, resourceOf,
  findHexes, findHex, findVertices, findVertex, edgesAt, otherEnd, pathFrom,
} from './refs.js';
export { scriptedRng, diceFor, faceValue, stealValue } from './rng.js';
export { findViolations, findLeaks, assertSound } from './invariants.js';
export { legalActions, bruteForceLegal, compareLegal, isLegal, discardOptions, actors } from './legal.js';
export { botGame, simulate, fuzz, corrupt } from './sim.js';
export { runScenario, loadScenario, scenarioFiles, applySetup, checkExpect, match, getPath } from './scenario.js';
export { stateText, boardText, logText, handText } from './describe.js';
