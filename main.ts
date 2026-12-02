// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
//
// Approach (written from scratch, plain JavaScript in a .ts file — erasable
// syntax only, no TypeScript-only syntax, Node built-ins only):
//   1. Exact line solving: for every row/column, a forward/backward DP over
//      the clue finds which cells can be filled / must stay empty across ALL
//      placements consistent with the cells already known. Cells forced by
//      every placement are fixed; propagate to a fixed point (worklist, only
//      lines touched by a change are re-solved).
//   2. When line solving stalls, depth-first search branching on whole line
//      placements: pick the row/column with the fewest consistent placements
//      (among the lines with the fewest unknown cells) and try each placement
//      in turn, propagating incrementally after every choice.
//   3. All budgets are counted in deterministic work units (search nodes),
//      never wall-clock time, so two runs produce byte-identical output.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Puzzle parsing
// ---------------------------------------------------------------------------
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

// ---------------------------------------------------------------------------
// Exact line solver.
//
// solveLine(line, clue, out) writes into out[i]: FILLED if every consistent
// placement fills cell i, EMPTY if none does, UNKNOWN otherwise. Returns false
// when no placement is consistent with the known cells (contradiction).
//
// fwd[j][i]: blocks 0..j-1 fit inside cells [0, i), covering every FILLED
// cell there. bwd[j][i]: blocks j..k-1 fit inside cells [i, L), covering
// every FILLED cell there. Both are built with prefix sums of EMPTY/FILLED
// so each transition is O(1); the whole line solve is O(k*L).
// ---------------------------------------------------------------------------
const MAXL = 256;
const MAXK = 256;
const fwdBuf = new Uint8Array((MAXK + 1) * (MAXL + 1));
const bwdBuf = new Uint8Array((MAXK + 1) * (MAXL + 1));
const ePref = new Int32Array(MAXL + 1);
const fPref = new Int32Array(MAXL + 1);
const fillDiff = new Int32Array(MAXL + 1);

function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  for (let i = 0; i < L; i++) {
    ePref[i + 1] = ePref[i] + (line[i] === EMPTY ? 1 : 0);
    fPref[i + 1] = fPref[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => ePref[b] - ePref[a] === 0;
  const noFilled = (a, b) => fPref[b] - fPref[a] === 0;
  const W = L + 1;
  // fwd[0][i]: no FILLED cell in [0, i).
  for (let i = 0; i <= L; i++) fwdBuf[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W;
    const prev = (j - 1) * W;
    fwdBuf[base] = 0; // j blocks cannot fit in zero cells
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      // Cell i-1 left empty; the first j blocks already fit before it.
      if (fwdBuf[base + i - 1] && line[i - 1] !== FILLED) ok = 1;
      else {
        // Block j-1 ends exactly at i, covering [i-len, i).
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          if (j === 1) ok = fwdBuf[s];
          else if (s >= 1 && line[s - 1] !== FILLED && fwdBuf[prev + s - 1]) ok = 1;
        }
      }
      fwdBuf[base + i] = ok;
    }
  }
  if (!fwdBuf[k * W + L]) return false;
  // bwd[k][i]: no FILLED cell in [i, L).
  for (let i = 0; i <= L; i++) bwdBuf[k * W + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W;
    const next = (j + 1) * W;
    bwdBuf[base + L] = 0; // blocks j.. cannot fit in zero cells
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      // Cell i left empty; blocks j.. fit after it.
      if (bwdBuf[base + i + 1] && line[i] !== FILLED) ok = 1;
      else {
        // Block j starts exactly at i, covering [i, i+len).
        const e = i + len;
        if (e <= L && noEmpty(i, e)) {
          if (j === k - 1) ok = bwdBuf[next + e];
          else if (e < L && line[e] !== FILLED && bwdBuf[next + e + 1]) ok = 1;
        }
      }
      bwdBuf[base + i] = ok;
    }
  }
  // Fillable cells: mark every feasible block start with a difference array.
  for (let i = 0; i <= L; i++) fillDiff[i] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    const next = (j + 1) * W;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const pre = j === 0 ? fwdBuf[s] : s >= 1 && line[s - 1] !== FILLED && fwdBuf[j * W + s - 1];
      if (!pre) continue;
      const e = s + len;
      const post =
        j === k - 1 ? bwdBuf[k * W + e] : e < L && line[e] !== FILLED && bwdBuf[next + e + 1];
      if (!post) continue;
      fillDiff[s]++;
      fillDiff[e]--;
    }
  }
  let running = 0;
  const canFillArr = new Uint8Array(L);
  for (let i = 0; i < L; i++) {
    running += fillDiff[i];
    canFillArr[i] = running > 0 ? 1 : 0;
  }
  for (let i = 0; i < L; i++) {
    if (line[i] !== UNKNOWN) {
      out[i] = line[i];
      continue;
    }
    const canFill = canFillArr[i] === 1;
    // Can cell i stay empty? Some split of the blocks around it.
    let canEmpty = 0;
    for (let j = 0; j <= k; j++) {
      if (fwdBuf[j * W + i] && bwdBuf[j * W + i + 1]) {
        canEmpty = 1;
        break;
      }
    }
    if (!canEmpty && !canFill) return false;
    out[i] = !canEmpty ? FILLED : !canFill ? EMPTY : UNKNOWN;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Propagation to a fixed point, starting from the seeded lines only.
// seedRows / seedCols are arrays of line indices to solve first; every line
// a change touches is queued in turn. Returns 'solved' | 'stuck' |
// 'contradiction'.
// ---------------------------------------------------------------------------
function propagate(p, grid, seedRows, seedCols) {
  const W = p.width;
  const H = p.height;
  const q = [];
  let qHead = 0;
  const inQ = new Uint8Array(W + H);
  const enqueue = (id) => {
    if (!inQ[id]) {
      inQ[id] = 1;
      q.push(id);
    }
  };
  for (const y of seedRows) enqueue(y);
  for (const x of seedCols) enqueue(H + x);
  const line = new Int8Array(Math.max(W, H));
  const out = new Int8Array(Math.max(W, H));
  while (qHead < q.length) {
    const id = q[qHead++];
    inQ[id] = 0;
    if (id < H) {
      const y = id;
      for (let x = 0; x < W; x++) line[x] = grid[y * W + x];
      if (!solveLine(line.subarray(0, W), p.rows[y], out)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (out[x] !== UNKNOWN && out[x] !== grid[y * W + x]) {
          grid[y * W + x] = out[x];
          enqueue(H + x);
        }
      }
    } else {
      const x = id - H;
      for (let y = 0; y < H; y++) line[y] = grid[y * W + x];
      if (!solveLine(line.subarray(0, H), p.cols[x], out)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (out[y] !== UNKNOWN && out[y] !== grid[y * W + x]) {
          grid[y * W + x] = out[y];
          enqueue(y);
        }
      }
    }
  }
  for (let i = 0; i < W * H; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return 'solved';
}

// ---------------------------------------------------------------------------
// Placement enumeration for one line (used for branching).
// Returns an array of placements (Int8Array, FILLED/EMPTY per cell), or null
// when the count exceeds `cap`.
// ---------------------------------------------------------------------------
function enumeratePlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const placements = [];
  const cur = new Int8Array(L).fill(EMPTY);
  let over = false;
  // minLen[j]: cells needed from block j onward (blocks + mandatory gaps).
  const minLen = new Int32Array(k + 1);
  for (let j = k - 1; j >= 0; j--) minLen[j] = minLen[j + 1] + clue[j] + 1;
  const rec = (j, pos) => {
    if (over) return;
    if (j === k) {
      // Cells after the last block (including its separator cell) must hold
      // no FILLED cell: pos is one past that separator cell.
      const start = pos > 0 ? pos - 1 : 0;
      for (let i = start; i < L; i++) if (line[i] === FILLED) return;
      placements.push(cur.slice());
      if (placements.length > cap) over = true;
      return;
    }
    const len = clue[j];
    const rest = minLen[j] - 1; // last block needs no trailing gap
    for (let s = pos; s + rest <= L; s++) {
      // Gap [pos, s) must hold no FILLED cell.
      let ok = true;
      for (let i = pos; i < s; i++) {
        if (line[i] === FILLED) {
          ok = false;
          break;
        }
      }
      if (!ok) break; // a wider gap keeps that FILLED cell uncovered
      for (let i = s; i < s + len; i++) {
        if (line[i] === EMPTY) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      // Separator after the block (unless last) must not be FILLED.
      if (j < k - 1 && line[s + len] === FILLED) continue;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      rec(j + 1, s + len + 1);
      for (let i = s; i < s + len; i++) cur[i] = EMPTY;
      if (over) return;
    }
  };
  rec(0, 0);
  return over ? null : placements;
}

// Pick the branching line: among the 8 lines with the fewest unknown cells,
// the one with the fewest consistent placements (> 1). Returns
// {isRow, idx, placements, short} or null when no line has 2..128 placements
// (then the caller falls back to single-cell branching on short[0]).
function chooseBranchLine(p, grid) {
  const W = p.width;
  const H = p.height;
  const rowUnk = new Int32Array(H);
  const colUnk = new Int32Array(W);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        rowUnk[y]++;
        colUnk[x]++;
      }
    }
  }
  const cands = [];
  for (let y = 0; y < H; y++) if (rowUnk[y] > 0) cands.push({ isRow: true, idx: y, unk: rowUnk[y] });
  for (let x = 0; x < W; x++) if (colUnk[x] > 0) cands.push({ isRow: false, idx: x, unk: colUnk[x] });
  cands.sort((a, b) => a.unk - b.unk || (a.isRow ? 0 : 1) - (b.isRow ? 0 : 1) || a.idx - b.idx);
  const short = cands.slice(0, 8);
  const lineBuf = new Int8Array(Math.max(W, H));
  let best = null;
  for (const c of short) {
    let clue;
    let L;
    if (c.isRow) {
      L = W;
      clue = p.rows[c.idx];
      for (let x = 0; x < W; x++) lineBuf[x] = grid[c.idx * W + x];
    } else {
      L = H;
      clue = p.cols[c.idx];
      for (let y = 0; y < H; y++) lineBuf[y] = grid[y * W + c.idx];
    }
    const pls = enumeratePlacements(lineBuf.subarray(0, L), clue, 128);
    if (pls && pls.length > 1 && (!best || pls.length < best.placements.length)) {
      best = { isRow: c.isRow, idx: c.idx, placements: pls };
      if (pls.length === 2) break;
    }
  }
  return best ? { ...best, short } : { short };
}

// Probe one line: try every placement of `best` with propagation.
// - a placement that contradicts is eliminated;
// - a placement that solves the puzzle ends the search;
// - cells that agree (and are known) across all surviving placements are
//   forced into `grid`, which is then propagated to a fixed point.
// Returns 'solved' | 'contradiction' | 'progress' | 'none'. Each placement
// tried counts as one node of work, so budgets stay deterministic.
function fullProbe(p, grid, budget, counter) {
  const W = p.width;
  const H = p.height;
  const N = W * H;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < N; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (counter.nodes >= budget) return 'stuck';
      const y = Math.floor(cell / W);
      const x = cell % W;
      counter.nodes++;
      const gF = grid.slice();
      gF[cell] = FILLED;
      const stF = propagate(p, gF, [y], [x]);
      if (stF === 'solved') {
        grid.set(gF);
        return 'solved';
      }
      if (counter.nodes >= budget) return 'stuck';
      counter.nodes++;
      const gE = grid.slice();
      gE[cell] = EMPTY;
      const stE = propagate(p, gE, [y], [x]);
      if (stE === 'solved') {
        grid.set(gE);
        return 'solved';
      }
      if (stF === 'contradiction' && stE === 'contradiction') return 'contradiction';
      if (stF === 'contradiction') {
        grid.set(gE);
        moved = true;
        continue;
      }
      if (stE === 'contradiction') {
        grid.set(gF);
        moved = true;
        continue;
      }
      // Both trials survive: force the cells they agree on.
      const forcedRows = [];
      const forcedCols = [];
      const rowSeen = new Uint8Array(H);
      const colSeen = new Uint8Array(W);
      let changed = false;
      for (let i = 0; i < N; i++) {
        if (grid[i] === UNKNOWN && gF[i] !== UNKNOWN && gF[i] === gE[i]) {
          grid[i] = gF[i];
          changed = true;
          const cy = Math.floor(i / W);
          const cx = i % W;
          if (!rowSeen[cy]) {
            rowSeen[cy] = 1;
            forcedRows.push(cy);
          }
          if (!colSeen[cx]) {
            colSeen[cx] = 1;
            forcedCols.push(cx);
          }
        }
      }
      if (changed) {
        moved = true;
        const st = propagate(p, grid, forcedRows, forcedCols);
        if (st === 'solved') return 'solved';
        if (st === 'contradiction') return 'contradiction';
      }
    }
  }
  return 'stuck';
}

// Probe unknown cells: for each candidate cell, try it FILLED and EMPTY with
// propagation. A value that contradicts is ruled out, so the cell is forced
// to the other value. Returns 'solved' | 'contradiction' | 'progress' |
// 'none'. Each trial propagation counts as one node of work, so budgets
// stay deterministic. Candidates are the unknown cells of the most
// constrained lines, in deterministic order.
function search(p, grid, budget, counter, seedRows, seedCols) {
  counter.nodes++;
  if (counter.nodes > budget) return false;
  const st = propagate(p, grid, seedRows, seedCols);
  if (st === 'solved') return true;
  if (st === 'contradiction') return false;
  if (counter.nodes >= budget) return false;

  const pst = fullProbe(p, grid, budget, counter);
  if (pst === 'solved') return true;
  if (pst === 'contradiction') return false;
  if (counter.nodes >= budget) return false;

  const W = p.width;
  const H = p.height;
  const pick = chooseBranchLine(p, grid);
  const best = pick.placements ? pick : null;
  const short = pick.short;

  if (best) {
    for (const pl of best.placements) {
      const g2 = grid.slice();
      const changed = [];
      if (best.isRow) {
        for (let x = 0; x < W; x++) {
          if (pl[x] !== g2[best.idx * W + x]) {
            g2[best.idx * W + x] = pl[x];
            changed.push(x);
          }
        }
        if (search(p, g2, budget, counter, [], changed)) {
          grid.set(g2);
          return true;
        }
      } else {
        for (let y = 0; y < H; y++) {
          if (pl[y] !== g2[y * W + best.idx]) {
            g2[y * W + best.idx] = pl[y];
            changed.push(y);
          }
        }
        if (search(p, g2, budget, counter, changed, [])) {
          grid.set(g2);
          return true;
        }
      }
      if (counter.nodes >= budget) return false;
    }
    return false;
  }

  // Fallback: branch on a single unknown cell of the most constrained line.
  const c = short[0];
  let cell = -1;
  if (c.isRow) {
    for (let x = 0; x < W; x++) {
      if (grid[c.idx * W + x] === UNKNOWN) {
        cell = c.idx * W + x;
        break;
      }
    }
  } else {
    for (let y = 0; y < H; y++) {
      if (grid[y * W + c.idx] === UNKNOWN) {
        cell = y * W + c.idx;
        break;
      }
    }
  }
  if (cell < 0) return false;
  const cy = Math.floor(cell / W);
  const cx = cell % W;
  for (const v of [FILLED, EMPTY]) {
    const g2 = grid.slice();
    g2[cell] = v;
    if (search(p, g2, budget, counter, [cy], [cx])) {
      grid.set(g2);
      return true;
    }
    if (counter.nodes >= budget) return false;
  }
  return false;
}

// Work budget per puzzle, counted in deterministic work units (search nodes
// + probe trials; ~0.06-0.09 ms per unit on this VM). Scaled by area: large
// puzzles get enough for a full root probe (which sometimes collapses them
// outright) plus a little search, mediums get room for harder draws.
function nodeBudget(p) {
  const area = p.width * p.height;
  if (area <= 900) return 40000;
  if (area <= 2500) return 120000;
  return 60000;
}

// Global work cap for the whole set, in the same deterministic units:
// 200,000 units is ~18 s on this VM, leaving a wide margin under the 60 s
// wall even on a slower server. Puzzles run in id order; each puzzle's
// budget is its cap or what is left of the global cap, whichever is less.
const GLOBAL_BUDGET = 200000;

function countUnknown(grid) {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
  return n;
}

function solvePuzzle(p, cap) {
  const grid = new Int8Array(p.width * p.height);
  const counter = { nodes: 0 };
  const allRows = [];
  for (let y = 0; y < p.height; y++) allRows.push(y);
  const allCols = [];
  for (let x = 0; x < p.width; x++) allCols.push(x);
  if (cap <= 0) {
    // No work left: answer with plain line solving so the output is still
    // the best-effort grid in the stated format.
    propagate(p, grid, allRows, allCols);
    return { grid, ok: false, nodes: 0, budget: 0 };
  }
  // Phase 1: line solve + one full probe.
  counter.nodes++;
  const st0 = propagate(p, grid, allRows, allCols);
  if (st0 === 'solved') return { grid, ok: true, nodes: counter.nodes, budget: cap };
  if (st0 === 'contradiction') return { grid, ok: false, nodes: counter.nodes, budget: cap };
  const before = countUnknown(grid);
  const pst = fullProbe(p, grid, cap, counter);
  if (pst === 'solved') return { grid, ok: true, nodes: counter.nodes, budget: cap };
  if (pst === 'contradiction') return { grid, ok: false, nodes: counter.nodes, budget: cap };
  // A large puzzle whose root probe barely moves it is futile to search:
  // on practice, hopeless larges move <10% of cells while collapsible ones
  // move >95%. Stop here so the global budget stays available for the next
  // puzzle's own root probe. Small/medium puzzles always continue: their
  // search trees are small enough to be worth it.
  const after = countUnknown(grid);
  const area = p.width * p.height;
  if (area > 2500 && before - after < 0.15 * area) {
    return { grid, ok: false, nodes: counter.nodes, budget: cap };
  }
  // Phase 2: full DFS with probing at every node.
  const ok = search(p, grid, cap, counter, allRows, allCols);
  return { grid, ok, nodes: counter.nodes, budget: cap };
}

function gridText(p, grid) {
  const rows = [];
  for (let y = 0; y < p.height; y++) {
    let s = '';
    for (let x = 0; x < p.width; x++) s += grid[y * p.width + x] === FILLED ? '#' : '.';
    rows.push(s);
  }
  return rows.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
let globalRemaining = GLOBAL_BUDGET;
for (const id of readdirSync(I).sort()) {
  const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const cap = Math.min(nodeBudget(p), globalRemaining);
  const { grid, ok, nodes, budget } = solvePuzzle(p, cap);
  globalRemaining -= nodes;
  if (process.env.MAKEFUN_DEBUG) {
    let unk = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) unk++;
    console.error(id, p.width + 'x' + p.height, 'ok=' + ok, 'nodes=' + nodes + '/' + budget, 'unknown=' + unk, 'globalLeft=' + globalRemaining);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(p, grid));
}
