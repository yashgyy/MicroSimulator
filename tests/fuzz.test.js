// Random programs, checked against a plain reference interpreter that runs one
// instruction at a time. For every program and a random core setup, the
// simulator must end with the same registers and memory, commit exactly the
// instructions the reference ran, in the same order, and keep its bookkeeping
// right every cycle (free lists, register counts, queue limits, program order).
// Run: node tests/fuzz.test.js [programs=3000] [seed=1]
const fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
eval(src('prelude.js') + src('core.js') + '\nglobalThis.SIM={parse,init,step,archVal,REGS,OPS,MEMTOP,elimOf};}');
const { parse, init, step, archVal, REGS, OPS, MEMTOP } = SIM;

let seed = +(process.argv[3] || 1);
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
const ri = n => Math.floor(rnd() * n), pick = a => a[ri(a.length)];

// ---- reference: one instruction at a time ----
function ref(P, limit = 400) {
  const r = Array(2 * REGS).fill(0), mem = { ...P.mem }, trace = [];
  const bad = a => a < 0 || a >= MEMTOP || a % 4 !== 0, h = P.labels.handler;
  let pc = 0, n = 0;
  while (pc < P.prog.length) {
    if (++n > limit) return null;
    const I = P.prog[pc], D = OPS[I.op], a = r[I.rs1] ?? 0, b = r[I.rs2] ?? 0;
    let v, next = pc + 1, exc = false;
    switch (I.t) {
      case 'R': if ((I.op === 'div' || I.op === 'fdiv') && b === 0) exc = true; else v = D[2](a, b); break;
      case 'I': v = D[2](a, I.imm); break;
      case 'LI': v = I.imm; break;
      case 'MV': v = a; break;
      case 'CV': v = I.rd >= REGS ? a : Math.trunc(a) | 0; break;
      case 'B': if (D[2](a, b)) next = I.target; break;
      case 'J': next = I.target; break;
      case 'C': v = (pc + 1) * 4; next = I.target; break;
      case 'RT': { const t = a / 4; if (a % 4 || t < 0 || t > P.prog.length) exc = true; else next = t; break }
      case 'L': { const ad = a + I.imm; if (bad(ad)) exc = true; else v = I.op === 'flw' ? (+mem[ad] || 0) : mem[ad] | 0; break }
      case 'S': { const ad = a + I.imm; if (bad(ad)) exc = true; else mem[ad] = b; break }
    }
    if (exc) { trace.push('!' + pc); pc = h != null ? h : P.prog.length; continue }
    if (v !== undefined && I.rd) r[I.rd] = v;
    r[0] = 0; trace.push(pc); pc = next;
  }
  return { r, mem, trace };
}

// ---- random programs ----
const X = () => 'x' + ri(8), Xw = () => 'x' + (2 + ri(6)), F = () => 'f' + ri(5);
function gen() {
  const L = [], fp = rnd() < .3, n = 6 + ri(22);
  L.push('    li x1, 0x100');                       // a base address for memory
  if (rnd() < .6) L.push('.data 0x100, ' + Array.from({ length: 6 }, () => ri(20) - 5).join(', '));
  if (fp && rnd() < .5) L.push('.data 0x200, 1.5, 2.25, -3, 4');
  let lab = 0, loops = 0;
  for (let i = 0; i < n; i++) {
    const k = rnd();
    if (k < .30) L.push(`    ${pick(['add', 'sub', 'and', 'or', 'xor', 'slt', 'sll', 'mul', 'div'])} ${Xw()}, ${X()}, ${pick([X(), 'x0'])}`);
    else if (k < .42) L.push(`    ${pick(['addi', 'slli'])} ${Xw()}, ${X()}, ${pick([0, 0, 1, 2, -3, 7])}`);
    else if (k < .50) L.push(`    li ${Xw()}, ${pick([0, 0, 1, 5, -2, 9, 0x104])}`);
    else if (k < .58) L.push(`    mv ${Xw()}, ${pick([X(), 'x0'])}`);
    else if (k < .62) L.push(`    ${pick(['xor', 'sub', 'or', 'and', 'add', 'slt'])} ${(r => `${Xw()}, ${r}, ${r}`)(X())}`);
    else if (k < .72) L.push(`    lw ${Xw()}, ${pick([0, 4, 8, 12, 16, 20])}(x1)`);
    else if (k < .80) L.push(`    sw ${X()}, ${pick([0, 4, 8, 12, 2, 0x10000])}(x1)`);
    else if (k < .86) { const l = 'L' + lab++; L.push(`    ${pick(['beq', 'bne', 'blt', 'bge'])} ${X()}, ${X()}, ${l}`); L.push(`    addi ${Xw()}, ${X()}, 1`); L.push(`${l}:`) }
    else if (k < .89 && loops < 2) { const l = 'W' + lab++; loops++; L.push(`    li x7, ${1 + ri(4)}`); L.push(`${l}:`); L.push(`    add ${Xw()}, ${X()}, x7`); if (rnd() < .5) L.push(`    sw x7, ${pick([0, 4, 8])}(x1)`); L.push(`    addi x7, x7, -1`); L.push(`    bne x7, x0, ${l}`) }
    else if (k < .91) { L.push('    call fn'); L.push('    li x1, 0x100') }
    else if (fp) {
      const q = rnd();
      if (q < .3) L.push(`    ${pick(['fadd', 'fsub', 'fmul', 'fdiv'])} ${F()}, ${F()}, ${F()}`);
      else if (q < .5) L.push(`    fli ${F()}, ${pick([0, 1.5, -2, 3.25])}`);
      else if (q < .7) L.push(`    flw ${F()}, ${pick([0, 4, 8])}(${pick(['x1', 'x1'])})`.replace('(x1)', rnd() < .5 ? '(x1)' : '(x1)'));
      else if (q < .8) L.push(`    fsw ${F()}, ${pick([0, 4, 8])}(x1)`);
      else L.push(`    fcvt ${rnd() < .5 ? `${F()}, ${X()}` : `${Xw()}, ${F()}`}`);
    } else L.push(`    addi ${Xw()}, ${X()}, ${ri(5)}`);
  }
  if (L.some(s => /call fn/.test(s))) { L.push('    j end'); L.push('fn:'); L.push(`    addi x6, x6, 3`); L.push('    ret'); L.push('end:') }
  if (rnd() < .3) { L.push('    j fin'); L.push('handler:'); L.push('    li x5, 77'); L.push('fin:') }
  return L.join('\n') + '\n';
}

const OPT = { w: [1, 2, 3, 4], rob: [4, 8, 16, 32], iq: [2, 3, 4, 6], lsq: [2, 3, 4, 8], prf: [24, 32, 48], fprf: [24, 32, 48], ooo: [1, 1, 0], eb: [0, 1], btb: [4, 8, 16, 0], ras: [2, 8, 0], spec: [0, 1], bp: ['2bit', 'nt', 't'], miss: [6, 12, 24, 40] };
const N = +(process.argv[2] || 3000);
let bad = 0, ran = 0, skipped = 0, elim = 0, zero = 0, exc = 0, cyc = 0;
const fail = (m, s, cfg) => { if (bad++ < 8) console.log('FAIL', m, '\n  cfg', JSON.stringify(cfg), '\n' + s.split('\n').map(l => '  | ' + l).join('\n')) };
for (let t = 0; t < N; t++) {
  const s = gen(), P = parse(s);
  if (P.errs.length) { fail('parse: ' + P.errs.join('; '), s, {}); continue }
  const R = ref(P);
  if (!R) { skipped++; continue }
  const cfg = Object.fromEntries(Object.entries(OPT).map(([k, v]) => [k, pick(v)]));
  const S = init(P, cfg);
  const NP = S.cfg.prf, NF = S.cfg.fprf, lastC = [];
  let msg = '';
  while (!S.done && S.cycle < 3000 && !msg) {
    step(S);
    // bookkeeping every cycle
    const fr = [...S.free, ...S.ffree];
    if (new Set(fr).size !== fr.length) msg = 'a register is on the free list twice';
    else if (S.free.some(p => p === 0 || p >= NP) || S.ffree.some(p => p < NP || p >= NP + NF)) msg = 'a register is on the wrong free list';
    else if (fr.some(p => S.map.includes(p) || S.cmap.includes(p))) msg = 'a register in use is on the free list';
    else if (S.rob.length > S.cfg.rob) msg = 'the reorder buffer is over its size';
    else if (S.rob.some((d, i) => i && d.id <= S.rob[i - 1].id)) msg = 'the reorder buffer is out of program order';
    else if (S.rob.filter(d => d.ins.t === 'L').length > S.cfg.lsq || S.rob.filter(d => d.ins.t === 'S').length > S.cfg.lsq) msg = 'a load / store queue is over its size';
    else {
      const want = Array(NP + NF).fill(0); for (const p of S.cmap) want[p]++;
      for (let p = 0; p < NP + NF; p++) if ((S.rc[p] || 0) !== want[p]) { msg = `the count of ${p} is ${S.rc[p]}, but ${want[p]} committed names point at it`; break }
      // every register is free, mapped, or held by an instruction still in flight
      if (!msg) {
        const held = new Set([...S.map, ...S.cmap, ...S.rob.flatMap(d => [d.pd, d.old]).filter(p => p != null)]);
        for (let p = 1; p < NP + NF; p++) if (!held.has(p) && !fr.includes(p)) { msg = `register ${p} was lost: not free and not used`; break }
      }
    }
    for (const d of S.cm) lastC.push(d);
  }
  ran++; cyc += S.cycle;
  if (!msg && !S.done) msg = 'did not finish in 3000 cycles';
  if (!msg) {
    for (let i = 1; i < 2 * REGS; i++) { const g = archVal(S, i), w = R.r[i]; if (!(g === w || (Number.isNaN(g) && Number.isNaN(w)))) { msg = `${i < REGS ? 'x' + i : 'f' + (i - REGS)} = ${g}, the reference says ${w}`; break } }
  }
  if (!msg) {
    const m = o => JSON.stringify(Object.entries(o).filter(([, v]) => v).map(([k, v]) => [+k, v]).sort((a, b) => a[0] - b[0]));
    if (m(S.mem) !== m(R.mem)) msg = `memory ${m(S.mem)}, the reference says ${m(R.mem)}`;
  }
  if (!msg) {
    const got = S.all.filter(d => d.st === 'C' || d.st === 'EXC').sort((a, b) => a.cAt - b.cAt || a.id - b.id).map(d => d.st === 'EXC' ? '!' + d.ins.pc : d.ins.pc);
    if (got.join() !== R.trace.join()) msg = `committed ${got.join(' ')}, the reference ran ${R.trace.join(' ')}`;
  }
  if (msg) fail(msg, s, cfg);
  elim += S.st.elim || 0; zero += S.st.zero || 0; exc += S.st.exc || 0;
}
console.log(`${ran} random programs (${skipped} skipped: too long), ${cyc} cycles, ${elim} copies and ${zero} zero idioms eliminated, ${exc} exceptions`);
console.log(bad ? `${bad} failure(s)` : 'fuzz test passed');
process.exit(bad ? 1 : 0);
