# Nonogram solver

A nonogram solver for make.fun's "Build the best nonogram solver, 2 December 2026" bounty. Exact DP line solver, fixed-point propagation, probing, and depth-first search with a deterministic work budget (line solves counted, never the wall clock, so two runs agree byte for byte). Practice 6/10, 600,000/1,000,000 — 300x the house baseline.

## Run it

```sh
node main.ts
```

Reads `/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt`. Set `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` to run on a local directory. One wall budget of 60 s for the whole set; the solver budgets its work to stay near a third of it.
