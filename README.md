# MicroSimulator

An interactive, cycle-by-cycle simulator of a modern **out-of-order, superscalar processor**, drawn as a textbook-style schematic. Step the clock and watch each instruction travel through the core: paths light up when they are used, every instruction keeps its own colour, and each stage says in one line what it did this cycle.

**Live site:** https://yashgyy.github.io/MicroSimulator/

## What it models

- **8 stages:** fetch, decode, rename & dispatch, issue, execute, memory, write back (common data bus), commit
- **Superscalar:** 1 to 4 instructions per cycle (2 by default)
- **Out-of-order issue** from per-unit reservation stations, with **in-order commit** through a reorder buffer
- **Register renaming** with a physical register file and a free list
- **Execution units:** two integer ALUs, a multiply/divide unit (divide is not pipelined) and a load/store unit
- **Memory:** a 4-set, 2-way L1 data cache with LRU replacement and a set miss penalty; loads wait for older store addresses; store-to-load forwarding. Every access is spelled out: which set and way it used, whether it hit, when a missing line arrives from memory, and where each load's data came from
- **Speculative loads** (optional): a load can go ahead of older stores whose address isn't known yet. If a store then turns out to write the address the load already read, the load and everything after it are replayed, and that load waits from then on. A memory table shows every word the program uses and lights up when a store commits
- **Branch prediction** with 2-bit counters (or always taken / not taken). A wrong guess flushes the younger instructions and redirects fetch. `beq`/`bne` can optionally be checked in decode when both values are already known
- **Branch target buffer** (4, 8 or 16 entries, or perfect) that tells fetch where the branches and jumps are. A jump it doesn't know is caught in decode, which throws away what was fetched behind it; the fetch slots behind a jump or a branch guessed taken are shown as dropped
- **Function calls:** `call label` saves the return address in `x1` and `ret` jumps back to it. A **return address stack** (2 or 8 entries, or off) guesses where each `ret` goes, so fetch doesn't wait for `x1`
- **Precise exceptions:** divide by zero and bad addresses are taken at commit, with an optional `handler:` label

Views: the schematic (it turns into a vertical layout on phones), a stage-by-stage description, the selected instruction's details, hover tracing of inputs and dependents, a pipeline timeline (F D R I E W C), a "where the time went" chart, and a comparison with an in-order and a 1-wide core.

It comes with 52 small example programs (including floating point, with its own registers, renaming tables and units), an instruction reference page (`isa.html`), and pages explaining two of the settings (`spec.html`, `decode-branch.html`), and you can write your own in a small RISC-V-like assembly language (the syntax is listed on the page).

## Running it

It is a single static page with no dependencies: open `index.html` in a browser.

## Project layout

| Path | What it holds |
| --- | --- |
| `src/head.html` | Page markup and styles |
| `src/prelude.js` | Instruction set, latencies and shared helpers |
| `src/examples.js` | The example programs (`g` group, `name`, `cyc` starting cycle, `tip`, optional `cfg`, `src`) |
| `src/core.js` | The simulator: parser, pipeline state and `step()` |
| `src/view.js` | Drawing the schematic, the panels and the controls |
| `build.sh` | Joins the files in `src/` into `index.html` |
| `tests/` | `sim.test.js` (results of every example, no browser), `fuzz.test.js` (random programs against a reference) and `browser.test.js` (smoke test with Playwright) |

`index.html` is built: edit the files in `src/`, then run `./build.sh` and commit both.

## Tests

```bash
node tests/sim.test.js
```

The simulator test runs every example and checks its cycle count and final registers against `tests/expected.json`. It also checks that the registers come out the same on other core layouts (in-order, 1-wide, 4-wide, a small reorder buffer, and so on), because the layout should change only the speed, never the answer. After an intended timing change, refresh the expected values with `node tests/sim.test.js --update` and check the diff.

```bash
node tests/fuzz.test.js 3000
```

The fuzz test writes random programs (arithmetic, copies, zero idioms, loads and stores, branches, loops, calls, exceptions and FP) and runs each on a random core setup. It checks the result against a plain interpreter that runs one instruction at a time: the registers, the memory and the exact order of committed instructions must match. Every cycle it also checks the bookkeeping: free lists, the count of each physical register, and the reorder buffer and queue limits. Pass a seed as a second number to try other programs.

```bash
node tests/browser.test.js
```

The browser test needs Playwright with Chromium. All three tests run on GitHub Actions on every push.

## Adding an example

Add an entry to `EXAMPLES` in `src/examples.js`, run `./build.sh` and `node tests/sim.test.js --update`, then check that the new entry in `tests/expected.json` has the right register values.
