// Smoke test in a real browser: loads index.html, plays every example to the end,
// checks the stage notes show the behaviour each example is about, then checks the
// phone layout. Needs Playwright with Chromium.
// Run: node tests/browser.test.js
const { chromium } = require('playwright');
const path = require('path');
const page_url = 'file://' + path.resolve(__dirname, '..', 'index.html');
const WANT = { // stage-note text an example must produce at some cycle
  'Out of order: skip a slow divide': /out-of-order execution/, 'One divider: wait for the unit': /busy|not pipelined/i,
  'Reorder buffer fills up': /reorder buffer is full/, 'Out of physical registers': /No free physical/,
  'Divide by zero, with a handler': /raised an exception/, 'Bad memory address': /raised an exception/,
  'Store, then load (forwarding)': /took the value .*from store/, 'Branch misprediction': /guessed wrong/,
  'Equality branch checked in decode': /decode checks the branch/,
  'Unconditional jump': /decode sees that it is a jump/, 'Function call and return': /pops 0x[0-9a-f]+ off the return address stack/,
  'Nested calls overflow the stack': /guessed wrong/, 'Cache hits and misses': /L1 hit in set .*read 8/, 'Branch target buffer learns a jump': /is in the branch target buffer, so fetch continues/,
};
(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1300, height: 900 } });
  const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await pg.goto(page_url);
  await pg.waitForSelector('#dia g');
  const names = await pg.$$eval('#ex option', o => o.map(x => x.textContent));
  let bad = 0;
  for (let i = 0; i < names.length; i++) {
    await pg.selectOption('#ex', String(i));
    await pg.click('#reset');
    const seen = new Set();
    for (let k = 0; k < 400 && !(await pg.isDisabled('#step')); k++) {
      await pg.click('#step');
      seen.add(await pg.textContent('#stages'));
    }
    const all = [...seen].join(' '), re = WANT[names[i]];
    const ok = !re || re.test(all);
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', names[i], '·', await pg.textContent('#cyc'), 'cycles');
  }
  for (const w of [390, 820]) {
    await pg.setViewportSize({ width: w, height: 900 });
    await pg.waitForTimeout(300);
    const sw = await pg.evaluate(() => document.documentElement.scrollWidth);
    if (sw > w) { bad++; console.log(`FAIL page is ${sw}px wide at a ${w}px window`) }
  }
  if (errs.length) { bad++; console.log('FAIL script errors:', errs) }
  await b.close();
  console.log(bad ? `${bad} failure(s)` : 'browser test passed');
  process.exit(bad ? 1 : 0);
})();
