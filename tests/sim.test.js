// Runs every example through the simulator core (no browser needed) and checks
// the cycle count and final register values against tests/expected.json.
// Run: node tests/sim.test.js        Update the expected values: node tests/sim.test.js --update
const fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
eval(src('prelude.js') + src('examples.js') + src('core.js') + '\nglobalThis.SIM={parse,init,step,EXAMPLES,archVal,REGS};}');
const { parse, init, step, EXAMPLES, archVal, REGS } = SIM;
const BASE = { w: 2, rob: 16, iq: 3, prf: 32, ooo: 1, eb: 0, btb: 8, ras: 8, bp: '2bit', miss: 12 };
const run = (e, extra = {}) => {
  const P = parse(e.src);
  if (P.errs.length) throw new Error(`${e.name}: ${P.errs.join('; ')}`);
  const S = init(P, { ...BASE, ...e.cfg, ...extra });
  while (!S.done && S.cycle < 2000) step(S);
  return { cycles: S.cycle, done: S.done, regs: Array.from({ length: REGS - 1 }, (_, i) => archVal(S, i + 1)) };
};
const file = path.join(__dirname, 'expected.json');
const got = Object.fromEntries(EXAMPLES.map(e => [e.name, run(e)]));
if (process.argv.includes('--update')) { fs.writeFileSync(file, JSON.stringify(got, null, 1) + '\n'); console.log('wrote', file); process.exit(0) }
const want = JSON.parse(fs.readFileSync(file, 'utf8'));
let bad = 0;
const fail = m => { bad++; console.log('FAIL', m) };
for (const e of EXAMPLES) {
  const g = got[e.name], w = want[e.name];
  if (!w) { fail(`${e.name}: no expected values (run with --update)`); continue }
  if (!g.done) fail(`${e.name}: did not finish`);
  if (g.cycles !== w.cycles) fail(`${e.name}: ${g.cycles} cycles, expected ${w.cycles}`);
  if (g.regs.join() !== w.regs.join()) fail(`${e.name}: registers ${g.regs} expected ${w.regs}`);
  // the answer must not depend on how the core is built, only how fast it gets there
  for (const extra of [{ ooo: 0 }, { w: 1 }, { w: 4 }, { eb: e.cfg?.eb ? 0 : 1 }, { btb: 0 }, { btb: 4 }, { ras: 0 }, { ras: 2 }, { bp: 't' }, { rob: 4 }, { prf: 24 }]) {
    const r = run(e, extra);
    if (r.regs.join() !== g.regs.join()) fail(`${e.name} with ${JSON.stringify(extra)}: registers differ`);
  }
}
for (const n of Object.keys(want)) if (!got[n]) fail(`expected example "${n}" is missing`);
console.log(bad ? `${bad} failure(s)` : `all ${EXAMPLES.length} examples pass`);
process.exit(bad ? 1 : 0);
