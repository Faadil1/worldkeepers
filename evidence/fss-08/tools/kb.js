// Keyboard-only season + live resizing. No mouse clicks: Tab, Shift+Tab, Enter, Space, Escape.
// Usage: node kb.js <baseURL> <outDir>
const { chromium } = require('playwright'); const fs = require('fs');
const [BASE, OUT] = process.argv.slice(2); fs.mkdirSync(OUT, { recursive: true });
const log = []; const ok = (name, pass, info = '') => { log.push({ name, pass, info }); console.log(pass ? 'PASS' : 'FAIL', name, info); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const SIZES = [[320, 568], [390, 844], [844, 390], [430, 932], [768, 1024], [1024, 768], [1366, 768], [683, 384], [1920, 1080], [2560, 1440], [3440, 1440], [390, 844]];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } }); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  const focused = () => p.evaluate(() => { const e = document.activeElement; return e ? (e.getAttribute('aria-label') || e.id || e.innerText || e.tagName).trim().slice(0, 50) : ''; });
  // Tab until the focused element matches; returns the number of presses (or -1)
  const tabTo = async (test, max = 80, arg) => { for (let i = 0; i < max; i++) { await p.keyboard.press('Tab'); if (await p.evaluate(test, arg)) return i + 1; } return -1; };
  await p.goto(BASE); await wait(1500);
  // 1. skip link is the first stop and moves focus to the decisions
  await p.keyboard.press('Tab'); ok('first Tab reaches the skip link', (await focused()) === 'Skip to decisions', await focused());
  // 2. lessons dialog: open with Enter, focus moves in, Escape closes and returns focus
  // first visit shows "Learn the three tools first"; after a season, lessons open from "How it works" in the menu
  const opener = (await p.$('#learnGo')) ? 'learnGo' : 'learnBtn';
  let n = await tabTo(id => document.activeElement.id === id, 80, opener); ok(`lesson button (#${opener}) reachable by Tab`, n > 0, `${n} presses`);
  await p.keyboard.press('Enter'); await wait(500);
  ok('dialog takes focus', await p.evaluate(() => document.querySelector('#learn').contains(document.activeElement)));
  n = await tabTo(() => (document.activeElement.getAttribute('aria-label') || '') === 'More grid units', 20);
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await wait(300);
  ok('lesson stepper operable, focus kept', (await focused()) === 'More grid units', await p.$eval('#learn .stepper output', e => e.textContent));
  n = await tabTo(() => !document.querySelector('#learn').contains(document.activeElement) && !!document.activeElement.closest('#app'), 30);
  ok('Tab stays inside the dialog (app is inert)', n === -1);
  await p.keyboard.press('Escape'); await wait(300);
  ok('Escape closes the dialog and returns focus', (await p.evaluate(() => document.querySelector('#learn').hidden)) && (await p.evaluate(id => document.activeElement && document.activeElement.id === id, opener)), await focused());
  // 3. start the live season by keyboard
  n = await tabTo(() => document.activeElement.id === 'again'); await p.keyboard.press('Enter'); ok('Live World started by keyboard', n > 0);
  await p.waitForSelector('#confirm', { timeout: 60000 }); await wait(800);
  n = await tabTo(() => (document.activeElement.getAttribute('aria-label') || '') === 'More grid units');
  for (let i = 0; i < 4; i++) { await p.keyboard.press('Enter'); await wait(150); }
  ok('plan: 4 units by keyboard, focus kept on the button', (await p.$eval('[data-id="units"] output', e => e.textContent)) === '4' && (await focused()) === 'More grid units');
  n = await tabTo(() => document.activeElement.dataset.ins === 'yes'); await p.keyboard.press('Space'); await wait(300);
  ok('heat cover chosen with Space, state exposed', await p.$eval('[data-ins="yes"]', e => e.getAttribute('aria-pressed') === 'true'));
  ok('focus kept after the choice', (await focused()).startsWith('Cover me'), await focused());
  const sum = await tabTo(() => document.activeElement.tagName === 'SUMMARY'); await p.keyboard.press('Enter'); await wait(300);
  ok('details open by keyboard', await p.evaluate(() => document.activeElement.parentElement.open === true));
  // 4. live resizing and orientation changes keep the draft
  for (const [w, h] of SIZES) { await p.setViewportSize({ width: w, height: h }); await wait(350);
    const st = await p.evaluate(() => ({ units: document.querySelector('[data-id="units"] output') && document.querySelector('[data-id="units"] output').textContent, ox: document.documentElement.scrollWidth > innerWidth + 1, confirm: !!document.querySelector('#confirm') }));
    ok(`resize ${w}x${h}: draft kept, no horizontal overflow`, st.units === '4' && !st.ox && st.confirm, JSON.stringify(st)); }
  await p.setViewportSize({ width: 390, height: 844 }); await wait(300);
  n = await tabTo(() => document.activeElement.id === 'confirm'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => Number((document.querySelector('#landed') || {}).dataset?.seq || 0) > 0, null, { timeout: 120000 });
  ok('plan confirmed by keyboard and recorded', true, await p.$eval('#landed', e => e.innerText.replace(/\s+/g, ' ')));
  const heard = await p.waitForFunction(() => /recorded/.test(document.querySelector('#announce').textContent), null, { timeout: 3000 }).then(() => true, () => false); // the live region is cleared, then set 60 ms later
  ok('the recording was announced', heard, await p.$eval('#announce', e => e.textContent));
  // 5. during the season: resize again, the season and the announcements follow
  await p.waitForFunction(() => document.body.dataset.phase === 'season' && /Day \d/.test(document.querySelector('#announce').textContent), null, { timeout: 150000 });
  ok('a revealed day was announced', true, await p.$eval('#announce', e => e.textContent));
  const ann = []; await p.exposeFunction('pushAnn', t => ann.push(t)); await p.evaluate(() => new MutationObserver(() => pushAnn(document.querySelector('#announce').textContent)).observe(document.querySelector('#announce'), { childList: true, characterData: true, subtree: true }));
  for (const [w, h] of [[844, 390], [390, 844], [1920, 1080], [768, 1024]]) { await p.setViewportSize({ width: w, height: h }); await wait(500);
    ok(`season survives resize to ${w}x${h}`, await p.evaluate(() => document.body.dataset.phase === 'season' && !!document.querySelector('#sheet h2'))); }
  await wait(20000);
  ok('countdowns are not announced (20 s window)', !ann.some(t => /\d:\d\d/.test(t)), JSON.stringify(ann));
  // 6. settle by keyboard
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.waitForSelector('#settleGo', { timeout: 480000 }); await wait(800);
  n = await tabTo(() => document.activeElement.id === 'settleGo', 120); await p.keyboard.press('Enter'); ok('settle reached and pressed by keyboard', n > 0, `${n} presses`);
  await p.waitForFunction(() => document.body.dataset.phase === 'reported' && document.querySelector('h2.outcome'), null, { timeout: 120000 }); await wait(1500);
  ok('report reached; outcome announced', /Season settled/.test(await p.$eval('#announce', e => e.textContent)), await p.$eval('#announce', e => e.textContent));
  n = await tabTo(() => /Practice Challenge/.test(document.activeElement.innerText || ''), 60); ok('next action reachable by keyboard from the report', n > 0, `${n} presses`);
  await p.screenshot({ path: `${OUT}/kb-report.png` });
  // 7. practice challenge end to end by keyboard
  await p.goto(BASE + 'practice.html'); await wait(1200);
  for (let i = 0; i < 3; i++) { n = await tabTo(() => document.activeElement.id === 'go' || document.activeElement.dataset.close !== undefined, 40); if (n < 0) break; await p.keyboard.press('Enter'); await wait(400); }
  ok('practice played to its result by keyboard', !!(await p.$('#again')));
  ok('no console errors', errs.length === 0, JSON.stringify(errs));
  fs.writeFileSync(`${OUT}/kb.json`, JSON.stringify(log, null, 1)); console.log(`${log.filter(x => x.pass).length}/${log.length} passed`); await b.close();
})();
