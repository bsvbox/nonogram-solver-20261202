// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Written from scratch in this session: exact DP line solver, fixed-point
// propagation, probing, and depth-first search with a deterministic work
// budget (line solves counted, never the wall clock, so two runs agree
// byte for byte). Solves every instance of a set in one run.
//
// Input:  /input/<id>/puzzle.txt  (MAKEFUN_INPUT_DIR, default /input)
// Output: /output/<id>/solution.txt (MAKEFUN_OUTPUT_DIR, default /output)
//   one line a row, '#' filled, '.' empty, newline after each line.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------- puzzle

function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ------------------------------------------------------------ line solver
//
// One line solved exactly: `line` (cells) against `clue`, every arrangement
// of the blocks consistent with it weighed. Writes the cells every
// arrangement agrees on into `out`, answers true; answers false when no
// arrangement fits (a contradiction).
//
// fwd[j][i]: first j blocks fit in [0, i). bwd[j][i]: blocks j..k-1 fit in
// [i, L). A cell can be empty when some split j has fwd[j][c] and
// bwd[j][c+1]; it can be filled when some block placement covers it.
// A cell filled in no placement and empty in no placement is a contradiction.
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  const canEmpty = new Uint8Array(L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  const fillMark = new Int32Array(L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ------------------------------------------------------- fixed-point solve
//
// Line solving to a fixed point on `grid` (changed in place). Only lines
// with a changed cell are re-solved (dirty flags). `work` counts the line
// solves spent; it stops at `budget` with status 'stuck'.
// Returns {status: 'solved'|'stuck'|'contradiction', work}.
function lineSolve(puzzle, grid, budget, dirtyRows, dirtyCols) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, rows[y], rowOut)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, cols[x], colOut)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction', work };
}

/** Whether a grid with no unknown cell satisfies every clue. */
function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  for (let y = 0; y < H; y++) {
    if (!sameClue(lineClue(grid, y * W, W), rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    const col = new Int8Array(H);
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!sameClue(lineClue(col, 0, H), cols[x])) return false;
  }
  return true;
}

function lineClue(cells, start, len) {
  const out = [];
  let run = 0;
  for (let i = 0; i < len; i++) {
    if (cells[start + i] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function sameClue(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ------------------------------------------------------------------ probe
//
// Line solving, then each unknown cell tried both ways on a copy; a value
// that contradicts is ruled out (the other is set), and the cells both
// trials agree on are set; it goes on until a full pass moves nothing.
// `budget` caps the line solves spent (shared work counter via `spent`).
function probe(puzzle, grid, budget, spent) {
  let work = 0;
  let r = lineSolve(puzzle, grid, budget - work);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) {
    spent.used += work;
    return { status: r.status, work };
  }
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (work >= budget) {
        spent.used += work;
        return { status: 'stuck', work };
      }
      const a = trial(puzzle, grid, cell, FILLED, budget - work);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        spent.used += work;
        return { status: 'solved', work };
      }
      const b = trial(puzzle, grid, cell, EMPTY, budget - work);
      work += b.work;
      if (work > budget) {
        spent.used += work;
        return { status: 'stuck', work };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        spent.used += work;
        return { status: 'contradiction', work };
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
        if (changed) {
          r = lineSolve(puzzle, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') {
            spent.used += work;
            return { status: r.status, work };
          }
        }
      }
      if (changed) moved = true;
    }
  }
  spent.used += work;
  return { status: 'stuck', work };
}

/** Line solving with one cell set, on a copy: the copy and its status. */
function trial(puzzle, grid, cell, value, budget) {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const r = lineSolve(puzzle, g, budget, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

// ------------------------------------------------------------------ search
//
// Depth-first search: at each node, settle the grid (probe at the root,
// line solving deeper), then branch on the first unknown cell of the line
// with the fewest unknown cells, filled first (these puzzles are dense).
// `budget` caps the line solves spent for the whole search; `spent` tracks
// it. Returns {grid|null, solved, work, complete}.
function search(puzzle, budget, spent) {
  const { width: W, height: H } = puzzle;
  let work = 0;
  let out = false;
  let solution = null;
  const settle = (grid, depth) => {
    // Full probing at every node: line solving, then each unknown cell tried
    // both ways. A probe that forces cells or finds a contradiction prunes
    // the tree far harder than line solving alone (the kit's reference
    // search solves i005 this way where a lineSolve-only DFS fails).
    const spentObj = { used: 0 };
    const r = probe(puzzle, grid, budget - work, spentObj);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const branchCell = (grid) => {
    let best = -1;
    let bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0;
      let first = -1;
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
      if (n > 0 && n < bestCount) {
        bestCount = n;
        best = first;
      }
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      let first = -1;
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
      if (n > 0 && n < bestCount) {
        bestCount = n;
        best = first;
      }
    }
    return best;
  };
  const visit = (grid, depth) => {
    if (out || solution) return;
    const status = settle(grid, depth);
    if (out || status === 'contradiction') return;
    if (status === 'solved') {
      solution = grid;
      return;
    }
    const cell = branchCell(grid);
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g, depth + 1);
      if (out || solution) return;
    }
  };
  visit(new Int8Array(W * H), 0);
  spent.used += work;
  return { grid: solution, solved: solution !== null, work, complete: !out };
}

// ------------------------------------------------------------- solve one
//
// Depth-first search with full probing at every node, starting from an
// empty grid (the search's root probe is the line solving + probing).
// If it does not solve within budget, return a partial grid from a cheap
// line solve, so the output is still a valid grid. Returns
// {grid, solved, work}.
function solvePuzzle(puzzle, budget) {
  const spent = { used: 0 };
  const s = search(puzzle, budget, spent);
  if (s.solved) return { grid: s.grid, solved: true, work: spent.used };
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const r = lineSolve(puzzle, grid, Math.min(2000, Math.max(0, budget - spent.used)));
  spent.used += r.work;
  return { grid, solved: false, work: spent.used };
}

// ------------------------------------------------------------------- main
//
// One wall budget of 60 s for the whole set; keep the slowest execution
// near a third of it. Work is counted in line solves, never the clock, so
// two runs on one set agree. TOTAL_WORK is calibrated so the practice set
// runs in about 15 s on this machine; the per-puzzle cap stops one hard
// puzzle from starving the rest, and unused budget rolls over.
const TOTAL_WORK = 400000;
const PER_PUZZLE_CAP = 80000;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
let remaining = TOTAL_WORK;
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const budget = Math.min(remaining, PER_PUZZLE_CAP);
  const { grid, solved, work } = solvePuzzle(puzzle, budget);
  remaining -= work;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
