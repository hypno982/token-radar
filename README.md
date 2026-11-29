# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hypno982/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hypno982/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A pre-token launch radar. It reads the sealed DeFiLlama snapshot and ranks every protocol whose record
carries no token by the value its launch would carry, and gives each one a farm plan with its cost and
its time.

The board is not a list of names with hand-set multiples. Two models are fitted on the snapshot at run
time and both are scored on rows held out of the fit:

- the **multiple**: what a token has been worth per dollar of TVL, a log-linear size curve fitted on the
  128 protocols whose token trades, worth x0.16 at $100M of TVL with a slope of -0.48 across size, and a
  median miss of x3.4 in leave-one-out;
- the **odds**: a logistic model of whether a record carries a token, over every protocol in the
  snapshot, on its size, its age and its seven-day growth, with a held-out Brier of 0.225 against the
  base rate's 0.250 and 66% of records called right against 52%.

`implied = TVL x m(V) x (0.35 + 0.65 x odds)`. Every protocol in the snapshot is accounted for in one
lane: 40 on the watchlist (the floor), 198 early rows below it, the protocols whose token trades kept in
their own ledger, and the house rule's own exclusions counted. The page prints its own checks — 238 rows,
ranks 1-238 contiguous, values never rising with rank, a checksum over the implied total.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=fttdhcaf&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
