// A clean context per viewport. Set BASE_URL for the real Pages deployment.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { serve } from './serve.js';

const publicUrl = 'https://loaff123.github.io/melbourne-bus-bridge/';
const repo = 'https://github.com/loaff123/melbourne-bus-bridge';
const remote = !!process.env.BASE_URL;
const server = remote ? null : serve(0, '127.0.0.1');
if (server) await once(server, 'listening');
const base = process.env.BASE_URL || 'http://127.0.0.1:' + server.address().port + '/melbourne-bus-bridge/';
const out = remote ? 'runs/public' : 'runs/local';
await mkdir(out, { recursive: true });
const executablePath =
  process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const browser = await chromium.launch({ executablePath });
const readme = existsSync('README.md') ? await readFile('README.md', 'utf8') : '';
if (readme) assert.ok(readme.slice(0, 450).includes(publicUrl));
console.log('Signed-out Chromium', browser.version(), base);

async function check(width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: 1,
    locale: 'en-AU',
  });
  assert.equal((await context.cookies()).length, 0);
  const page = await context.newPage();
  page.setDefaultTimeout(8500);
  const issues = [],
    assets = [];
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text());
  });
  page.on('requestfailed', (r) => issues.push(r.url() + ' ' + r.failure()?.errorText));
  page.on('response', (r) => {
    if (r.status() >= 400) issues.push(r.status() + ' ' + r.url());
    assets.push(r.url());
  });
  const el = (s) => page.locator(s),
    act = (a) => el('[data-act="' + a + '"]').first();
  const press = async (locator) => (mobile ? locator.tap() : locator.click());
  const click = (a) => press(act(a));
  const shot = async (label) => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
    });
    const fit = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert.ok(fit, 'no horizontal overflow at ' + width + ' ' + label);
    await page.screenshot({ path: out + '/' + label + '-' + width + '.png' });
  };
  const pause = async () => {
    if ((await act('play').getAttribute('aria-label')) === 'Pause') await click('play');
    assert.equal(await act('play').getAttribute('aria-label'), 'Play');
  };
  const scrub = async (t) =>
    el('#scrub').evaluate((input, v) => {
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, t);
  const score = async () => parseInt(await el('#onTime').textContent());
  const start = await page.goto(base, { waitUntil: 'load', timeout: 35000 });
  assert.equal(start.status(), 200);
  await el('canvas').first().waitFor();
  assert.equal(new URL(page.url()).pathname, '/melbourne-bus-bridge/');
  assert.equal(await score(), 99);
  assert.equal(await el('#source').getAttribute('href'), repo);
  assert.equal(
    await el('.provenance').innerText(),
    'Published timetables · Simulated passengers and buses',
  );
  for (const file of ['style.css', 'app.js', 'inter.woff2'])
    assert.ok(assets.includes(new URL(file, base).href), file + ' loaded via project subpath');
  await shot('normal');
  await click('cut');
  await pause();
  await scrub(26100);
  assert.equal(await score(), 12);
  assert.equal(await el('#waiting').innerText(), '56');
  await shot('closed');
  // Tap the queue at platform 17873, using the displayed geographic projection.
  const canvas = el('canvas'),
    rect = await canvas.boundingBox();
  const scale = Math.min(rect.width / (rect.width < 545 ? 0.03 : 0.036), rect.height / 0.026);
  const x = rect.width * 0.5 + (144.96173476 - 144.964) * scale - 32;
  const y = rect.height * 0.485 + (-37.8145 + 37.81101433) * scale * 1.266 - 26;
  if (mobile) await canvas.tap({ position: { x, y } });
  else await canvas.click({ position: { x, y } });
  await el('dialog[open]').waitFor();
  assert.match(await el('dialog').innerText(), /17873/);
  assert.equal(await el('dialog .people').first().locator('.person').count(), 24);
  await press(el('dialog .person').first());
  assert.ok((await el('.itinerary li').count()) > 2);
  await click('dismiss');
  await click('compare');
  await pause();
  await scrub(25860);
  assert.equal(await el('canvas').count(), 2);
  assert.match(await el('.conclusion').textContent(), /33 more on time/);
  assert.equal(await score(), 19);
  await shot('compare');
  const wasWaiting = await el('#waiting').innerText();
  await click('follow');
  const original = await el('.itinerary').innerText();
  assert.match(original, /full/i);
  assert.match(original, /Missed/);
  assert.match(original, /Walk/);
  await shot('journey');
  await el('#journey').selectOption('normal');
  const normal = await el('.itinerary').innerText();
  assert.notEqual(original, normal);
  await el('#journey').selectOption('cut');
  assert.notEqual(normal, await el('.itinerary').innerText());
  await click('dismiss');
  await el('#route0').selectOption('express');
  await el('#slot0').selectOption('25920');
  assert.notEqual(await score(), 19);
  assert.notEqual(await el('#waiting').innerText(), wasWaiting);
  await click('follow');
  assert.notEqual(await el('.itinerary').innerText(), original);
  await click('dismiss');
  const edited = await score(),
    initial = await el('#scrub').inputValue();
  await click('lang');
  assert.equal(await el('html').getAttribute('lang'), 'zh-Hans');
  assert.equal(await score(), edited);
  assert.equal(await el('#route0').inputValue(), 'express');
  assert.equal(await el('#slot0').inputValue(), '25920');
  assert.equal(await el('#scrub').inputValue(), initial);
  assert.equal(await el('canvas').count(), 2);
  await page.evaluate(() => scrollTo(0, 0));
  await shot('zh');
  await click('lang');
  const before = await act('speed').innerText();
  await click('speed');
  assert.notEqual(await act('speed').innerText(), before);
  await click('play');
  await page.waitForFunction((t) => Number(document.querySelector('#scrub').value) > Number(t), initial);
  await pause();
  await press(el('.context [data-act=stops]'));
  assert.equal(await el('.stopline').count(), 95);
  await el('#find').fill('19685');
  await press(el('.stopline:visible'));
  assert.match(await el('dialog').innerText(), /19685/);
  assert.equal(await el('.stopstats').count(), 5);
  await click('dismiss');
  await el('#profile').selectOption('dispersed');
  await click('reset');
  assert.equal(await el('#profile').inputValue(), 'peak');
  assert.equal(await el('#route0').inputValue(), 'north');
  assert.equal(await el('#slot0').inputValue(), '26400');
  assert.equal(await score(), 99);
  await click('in');
  await click('home');
  await el('canvas').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await el('#time').innerText(), '07:16');
  await click('reset');
  const getting = page.waitForEvent('download');
  await click('export');
  const download = await getting;
  const json = JSON.parse(await readFile(await download.path(), 'utf8'));
  for (const [k, n] of Object.entries({ normal: 99, cut: 12, mine: 19, best: 52, busy: 56 })) {
    const r = json.policies[k];
    const hits = new Set(
      r.events
        .filter(
          (e) => e.state === 'arrived' && e.time <= json.passengers.find((p) => p.id === e.id).deadline,
        )
        .map((e) => e.id),
    );
    assert.equal(hits.size, n);
    assert.equal(r.stats.onTime, n);
  }
  await click('cutoff');
  assert.match(await el('dialog').innerText(), /19685/);
  await click('dismiss');
  await press(el('#exercise summary'));
  await el('#toy-score').waitFor();
  assert.match(await el('#toy-score').innerText(), /2 \/ 4/);
  await el('#toy1').selectOption('2');
  assert.match(await el('#toy-score').innerText(), /4 \/ 4.*200/);
  await el('#toy').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await shot('toy');
  assert.deepEqual(issues, []);
  if (remote && base === publicUrl) {
    const gettingSource = context.waitForEvent('page', { timeout: 30000 });
    await press(el('#source'));
    const github = await gettingSource;
    await github.waitForLoadState('domcontentloaded', { timeout: 30000 });
    assert.equal(github.url(), repo);
    const backlink = github.locator('article a[href="' + publicUrl + '"]').first();
    await backlink.waitFor({ timeout: 20000 });
    assert.equal(await backlink.getAttribute('href'), publicUrl);
    await backlink.click({ timeout: 15000 });
    await github.waitForURL(publicUrl, { timeout: 25000 });
    await github.locator('canvas').first().waitFor();
    assert.equal(parseInt(await github.locator('#onTime').innerText()), 99);
    console.log('Public source link and README return link verified.');
  }
  console.log(
    width +
      'x' +
      height +
      ': queue, itinerary, replanning, language, timing, profiles, reset and exported arrival counts passed. Edited score',
    edited,
  );
  await context.close();
}
try {
  await check(1440, 900);
  await check(390, 844);
} finally {
  await browser.close();
  server?.close();
}
