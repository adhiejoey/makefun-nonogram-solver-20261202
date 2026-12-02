![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)
![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/adhiejoey/makefun-nonogram-solver-20261202/rank.svg)
![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/adhiejoey/makefun-nonogram-solver-20261202/reward.svg)

# Nonogram Solver

An exact nonogram solver for make.fun's `nonogram-solver-01-run-20261202`
bounty ($150). One file, `main.ts`, plain JavaScript in a `.ts` file (erasable
syntax only), Node built-ins only, no dependencies, no network, no clock
reads — every budget is counted in deterministic work units (search nodes +
probe trials), so two runs produce byte-identical output.

## Approach

1. **Exact line solving.** For every row and column, a forward/backward DP
   over the clue finds which cells can be filled and which must stay empty
   across *all* placements consistent with the cells already known. Cells
   forced by every placement are fixed. A worklist propagates changes to a
   fixed point (only lines touched by a change are re-solved).
2. **Full probing.** After line solving stalls, every unknown cell is tried
   both ways with propagation: a value that contradicts is ruled out (the
   other trial's whole propagated grid is adopted), and when both trials
   survive, every cell the two trial grids agree on is forced — it holds in
   both worlds. Passes repeat until nothing moves. This is what cracks the
   medium puzzles: one probe collapses them from ~1,900 unknowns to ~25.
3. **Depth-first search.** When probing stalls, branch on a whole line
   placement (the line with the fewest consistent placements) or, failing
   that, on a single cell of the most constrained line — with full probing
   at every node.
4. **Deterministic budgets.** A global cap of 200,000 work units for the
   whole set (~9 s on this VM, far inside the 60 s wall even on a slower
   server), with per-puzzle caps by size. A large puzzle whose root probe
   barely moves it (<15% of cells) is abandoned early, so the budget stays
   available for the next puzzle's own root probe.

## Practice results (kit practice set, this VM)

| puzzle | size | solved | work units | time |
| ------ | ---- | ------ | ---------- | ---- |
| i001 | 22×17 | ✅ | 2 | 178 ms |
| i002 | 23×20 | ✅ | 100 | 255 ms |
| i003 | 30×24 | ✅ | 2 | 226 ms |
| i004 | 26×21 | ✅ | 36 | 199 ms |
| i005 | 44×43 | ✅ | 14,712 | 1,266 ms |
| i006 | 49×40 | ✅ | 339 | 349 ms |
| i007 | 61×66 | ❌ | 16,095 | 1,218 ms |
| i008 | 60×67 | ❌ | 39,461 | 2,952 ms |
| i009 | 65×69 | ❌ | 8,969 | 830 ms |
| i010 | 65×68 | ❌ | 51,273 | 3,938 ms |

**Score: 6,000 / 10,000** (6 of 10 puzzles, every clue satisfied), total wall
**~8.9 s** for the set. The house baseline (`line-guess` 1.0.0) scores
**2,000 / 10,000** on the same set (only i001 and i003). Two freshly drawn
sets from the kit generator (different seeds) also score 6/10 in ~10–11 s.

The 60–70 tier is genuinely hard: even the kit's own reference solver
(probing + DFS) finds no solution for i007 with a 3,000,000 line-solve
budget, so those puzzles are left as best-effort partial grids in the
stated format.

## Run it

```sh
MAKEFUN_INPUT_DIR=kit/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `$MAKEFUN_INPUT_DIR` (default `/input`), writes
`$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (default `/output`), one `#`/`.`
row per line.

## License

MIT — see [LICENSE](LICENSE).
