// Responsive matrix: 9 viewports x 8 states, with automated layout and accessibility checks.
// Usage: node capture.js <baseURL> <outDir> <repoDir> [strategy-json]
// Static states (start, lesson, practice) first, on a server with no season; then playtest.js drives one season
// and every viewport observes it read-only (planning, season, blackout, settlement, report).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const [BASE, OUT, REPO, STRAT] = process.argv.slice(2); const STATIC_ONLY = process.env.STATIC_ONLY === '1';
const AXE = fs.readFileSync(path.join(__dirname, 'tools/node_modules/axe-core/axe.min.js'), 'utf8');
const VIEWS = [['320x568', 320, 568, 1], ['390x844', 390, 844, 1], ['430x932', 430, 932, 1], ['768x1024', 768, 1024, 1], ['1024x768', 1024, 768, 1],
  ['1366x768', 1366, 768, 1], ['1920x1080', 1920, 1080, 1], ['2560x1440', 2560, 1440, 1], ['3440x1440', 3440, 1440, 1]];
fs.mkdirSync(OUT, { recursive: true });
const results = []; const wait = ms => new Promise(r => setTimeout(r, ms));

async function check(page) {
  return page.evaluate(() => {
    const vw = innerWidth, vh = innerHeight, vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('[hidden]') && !(e.closest('details:not([open])') && !e.matches('summary')); };
    const modal = document.querySelector('#learn:not([hidden])');
    const ctl = [...document.querySelectorAll('button, a[href], input, select, summary, [role=button]')].filter(vis).filter(e => !e.closest('[inert]') && (!modal || modal.contains(e)));
    const sticky = e => { for (let x = e; x; x = x.parentElement) if (getComputedStyle(x).position === 'sticky') return true; return false; };
    const box = e => e.getBoundingClientRect();
    const overflowX = document.documentElement.scrollWidth > vw + 1;
    // controls whose boxes overlap another control's (neither inside the other)
    const ov = []; for (let i = 0; i < ctl.length; i++) for (let j = i + 1; j < ctl.length; j++) { const a = ctl[i], b = ctl[j]; if (a.contains(b) || b.contains(a) || sticky(a) !== sticky(b)) continue; // a sticky action bar over scrolling content is by design
      const p = box(a), q = box(b), w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 2 && h > 2) ov.push(`${(a.innerText || a.getAttribute('aria-label') || a.tagName).trim().slice(0, 24)} × ${(b.innerText || b.getAttribute('aria-label') || b.tagName).trim().slice(0, 24)}`); }
    // controls cut by the viewport edge horizontally (cannot be scrolled to)
    const clippedX = ctl.filter(e => { const r = box(e); return r.right > vw + 1 || r.left < -1; }).map(e => (e.innerText || e.tagName).trim().slice(0, 24));
    // targets under 44 x 44 (inline text links excluded: WCAG 2.5.8 exempts them; reported separately)
    const inline = e => e.tagName === 'A' && getComputedStyle(e).display === 'inline';
    const small = ctl.filter(e => !inline(e) && (box(e).width < 44 - 0.5 || box(e).height < 44 - 0.5)).map(e => `${(e.innerText || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 20)} ${Math.round(box(e).width)}x${Math.round(box(e).height)}`);
    const smallInline = ctl.filter(e => inline(e) && box(e).height < 24).length;
    // the primary action: can it be reached and is it uncovered once scrolled to?
    const pick = sel => [...document.querySelectorAll(sel)].find(vis);
    const learn = document.querySelector('#learn:not([hidden])');
    const prim = learn ? pick('#learn .primary') : pick('#confirm, #settleGo') || pick('.next .primary, .entry-card.primary') || pick('#sheet .primary, button.primary');
    let primary = null;
    if (prim && vis(prim)) { prim.scrollIntoView({ block: 'nearest' }); const r = box(prim), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y); primary = { text: prim.innerText.trim().slice(0, 40), inView: r.top >= -1 && r.bottom <= vh + 1 && r.left >= -1 && r.right <= vw + 1, covered: !(top && (top === prim || prim.contains(top))) }; }
    // nested scroll containers (a scroll area inside another scrolling area)
    const scrollers = [...document.querySelectorAll('*')].filter(e => { const s = getComputedStyle(e); return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 2; });
    const nested = scrollers.filter(e => scrollers.some(o => o !== e && o.contains(e))).length;
    const docScroll = document.documentElement.scrollHeight > vh + 2;
    return { overflowX, overlaps: ov.slice(0, 8), overlapCount: ov.length, clippedX, small: small.slice(0, 10), smallCount: small.length, smallInline, primary, scrollers: scrollers.length, nested, docScroll };
  });
}
async function axe(page) {
  try { await page.evaluate(AXE); return await page.evaluate(async () => { const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] });
    return r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, ex: v.nodes.slice(0, 2).map(n => n.target.join(' ')) })); }); } catch (e) { return [{ id: 'axe-error', n: 0, ex: [String(e).slice(0, 120)] }]; }
}
async function snap(name, view, page, errs) {
  await wait(400); await page.evaluate(() => scrollTo(0, 0)); const sheet = await page.$('#sheet'); if (sheet) await sheet.evaluate(e => (e.scrollTop = 0));
  await page.screenshot({ path: `${OUT}/${view}-${name}.jpg`, type: 'jpeg', quality: 70 });
  const c = await check(page), a = await axe(page);
  results.push({ view, state: name, ...c, axe: a, consoleErrors: errs.splice(0) });
  console.log(view, name, c.overflowX ? 'OVERFLOW' : '', c.overlapCount ? `overlaps:${c.overlapCount}` : '', c.smallCount ? `small:${c.smallCount}` : '', c.primary && (!c.primary.inView || c.primary.covered) ? 'PRIMARY-UNREACHABLE' : '', c.nested ? `nested:${c.nested}` : '', `axe:${a.map(v => v.id).join(',')}`);
}
async function newPage(b, [name, w, h, dsf]) {
  const mobile = w <= 430; const ctx = await b.newContext({ bypassCSP: true, viewport: { width: w, height: h }, deviceScaleFactor: dsf, isMobile: mobile, hasTouch: mobile || w <= 1024 });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text())); return { p, errs };
}
(async () => {
  const b = await chromium.launch();
  if (process.env.LIVE_ONLY !== '1') for (const v of VIEWS) { // static states
    const { p, errs } = await newPage(b, v); await p.goto(BASE); await wait(1500); await snap('1-start', v[0], p, errs);
    const lb = (await p.$('#learnGo')) || (await p.$('#learnBtn')); if (lb) { await lb.click(); await wait(900); await snap('2-lesson', v[0], p, errs); }
    await p.goto(BASE + 'practice.html'); await wait(1200); await snap('3-practice', v[0], p, errs); await p.context().close();
  }
  if (STATIC_ONLY) { fs.writeFileSync(`${OUT}/matrix-static.json`, JSON.stringify(results, null, 1)); await b.close(); return; }
  const obs = []; for (const v of VIEWS) { const o = await newPage(b, v); await o.p.goto(BASE); obs.push({ v, ...o }); }
  const drv = spawn('node', [path.join(REPO, 'scripts/playtest.js'), path.join(OUT, 'drive'), STRAT || '{"build":3,"side":"yes","stake":25,"hedge":"long","size":40,"deposit":15,"react":true,"trim":10}'],
    { cwd: REPO, env: { ...process.env, WK_PLAY_URL: BASE }, stdio: ['ignore', fs.openSync(path.join(OUT, 'drive.log'), 'w'), 'inherit'] });
  let done = false; drv.on('exit', c => { done = true; console.log('driver exit', c); });
  const seen = new Set(); const t0 = Date.now(); let fresh = false; // ignore the previous season's report until the new one starts
  while (Date.now() - t0 < 1100000) {
    const s = await fetch(BASE + 'api/state').then(r => r.json()).catch(() => null); if (!s) { await wait(1000); continue; }
    if (!fresh) { if (['reported', 'none', 'failed'].includes(s.phase)) { await wait(1000); continue; } fresh = true; }
    const st = await obs[0].p.evaluate(() => (document.querySelector('#stage') || {}).dataset ? document.querySelector('#stage').dataset.state : '').catch(() => '');
    const k = s.phase === 'pre-season' ? '4-planning' : s.phase === 'season' && st === 'blackout' ? '6-blackout' : s.phase === 'season' && s.ticks && s.ticks.length >= 2 ? '5-season' : s.phase === 'settlement' ? '7-settlement' : s.phase === 'reported' ? '8-report' : null;
    if (k && !seen.has(k)) { seen.add(k); await wait(2500); for (const o of obs) await snap(k, o.v[0], o.p, o.errs); }
    if (seen.has('8-report') || (done && s.phase === 'reported')) { if (!seen.has('8-report')) continue; break; }
    await wait(1000);
  }
  fs.writeFileSync(`${OUT}/${process.env.LIVE_ONLY === '1' ? 'matrix-live' : 'matrix'}.json`, JSON.stringify(results, null, 1)); console.log('states:', [...seen].join(' ')); await b.close();
  if (!done) await new Promise(r => drv.on('exit', r));
})();
