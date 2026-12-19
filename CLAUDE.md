# FREEHOLD

## Testing game logic

Use the rules harness in `tests/harness/`. Its README is `tests/harness/README.md`.

- To reproduce or check a rules situation, add a JSON scenario to `tests/scenarios/`.
  `npm test` runs every scenario. Run a single one with
  `npm run harness -- scenario <file> --verbose`.
- Board ids: `npm run harness -- board --seed 1 --full`. Corner refs like `"13:N"`
  work on every seed.
- Scenarios live in topic folders (`setup/`, `trading/`, `robustness/`...).
- After changing `src/game/rules.js` or `src/game/bot.js`, run `npm test` and
  `npm run harness -- fuzz --games 50 --compare 20 --chaos 0.3`. A fuzz failure writes a trace;
  inspect it with `npm run harness -- replay <trace> --steps`, then turn it into a
  regression scenario.
- Bots take `memo.rng` and `memo.now` so seeded runs are reproducible. Keep new
  randomness in `bot.js` behind `memo.rng`.
