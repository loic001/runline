// The whole page in a real browser, on the demo. Skipped where there is no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { needsAdapter } from '../../src/adapters/needs.js';
import { DEMO_PROJECTS, demoAdapters, demoFleet, demoProjectAdapters, demoWork } from '../../src/demo/index.js';
import { withProject } from '../../src/projects/adapters.js';
import { loadFiles } from '../../src/server/files.js';
import { serve } from '../../src/server/index.js';
import { chrome, chromePath } from './chrome.js';

// The page reads the time from the server. The server's clock runs at the real pace from noon
// today, so what the page says of a finish an hour or two away never depends on when the suite runs.
const NOON = new Date().setHours(12, 0, 0, 0);
const BEGUN = Date.now();
const now = () => NOON + Date.now() - BEGUN;

const SRC = join(import.meta.dirname, '../../src');
const files = () => loadFiles([['/web/', join(SRC, 'web')], ['/core/', join(SRC, 'core')], ['/work/core/', join(SRC, 'work/core')]]);
const bar = (label, n = 0) => `[...document.querySelectorAll('.bar')].filter((b) => b.getAttribute('aria-label').startsWith(${JSON.stringify(label)}))[${n}]`;
const DRAWER = "!document.getElementById('drawer').hidden && document.querySelector('.entry') && document.getElementById('drawer-title').textContent";

test('the page', { skip: !chromePath && 'no Chrome here' }, async (t) => {
  const browser = await chrome();
  t.after(() => browser.close());
  const opened = []; // also closed when a step fails
  t.afterEach(async () => { for (const done of opened.splice(0)) await done(); });
  // Most steps work on the timeline and what stopped: they open them by the address.
  const OPEN = 'open=stopped,timeline';
  async function open(options, { adapters = demoAdapters(now()), hash = '', folds = true, root = '/', readOnly = false, fleet = null, projects = null, before = null, ready = "document.querySelectorAll('.bar').length > 10 && !document.body.innerText.includes(' reading')" } = {}) {
    if (folds && !hash.includes('open=')) hash = hash ? `${hash}&${OPEN}` : `#${OPEN}`;
    const server = await serve({ adapters, ctx: { root, home: '/', now }, title: 'Demo', files: files(), port: 0, every: 300, tick: 200, beat: 500, readOnly, fleet, projects });
    const page = await browser.page(options);
    opened.push(async () => { await page.close(); await server.close(); });
    if (before) await page.on('Page.addScriptToEvaluateOnNewDocument', { source: before });
    await page.go(server.address + hash);
    await page.until(ready);
    await page.run('new Promise((r) => setTimeout(r, 400))');
    return { server, page };
  }
  const step = (name, fn) => t.test(name, fn);
  const at = (page, expression) => page.run(`(() => { const b = (${expression}).getBoundingClientRect(); return { x: b.left + Math.min(8, b.width / 2), y: b.top + b.height / 2 }; })()`);
  const clickOn = async (page, expression) => {
    await page.run(`(${expression}).scrollIntoView({ block: 'center' })`);
    const { x, y } = await at(page, expression);
    await page.mouse(['mouseMoved', x, y], ['mousePressed', x, y], ['mouseReleased', x, y]);
  };

  await step('the board: work first, what waits beside the machines, agents, then what stopped and the timeline, closed until asked', async () => {
    const ready = "document.querySelectorAll('.mrow').length === 3 && !document.querySelector('.mrow.reading') && document.querySelectorAll('.live .row').length === 5";
    const { page } = await open({ width: 1440, height: 900 }, { fleet: demoFleet(now(), now), folds: false, ready });
    assert.deepEqual(await page.run("[...document.querySelectorAll('#app > *')].map((n) => n.className.split(' ').slice(0, 2).join(' '))"),
      ['head', 'summary', 'plans', 'columns', 'live', 'fold stopped', 'fold timeline', 'foot']);
    assert.deepEqual(await page.run("[...document.querySelectorAll('.columns > *')].map((n) => n.className)"), ['needs', 'machines']);
    // Closed: no bar, a button that says so; the top fits one screen.
    assert.deepEqual(await page.run("[document.querySelectorAll('.bar').length, [...document.querySelectorAll('.fold-button')].map((b) => b.getAttribute('aria-expanded'))]"), [0, ['false', 'false']]);
    assert.ok(await page.run("document.querySelector('.live').getBoundingClientRect().top < 900"));
    assert.match(await page.run("document.querySelector('.summary').innerText"), /Tasks done\s+\d+ \/ 12[\s\S]*Finishes\s+~\d\d:\d\d[\s\S]*P90 \d\d:\d\d[\s\S]*At work\s+3[\s\S]*Stuck\s+2\s+no sign[\s\S]*Waits for you\s+2\s+questions/);
    // A need's detail is two lines at most until it is opened.
    assert.ok(await page.run("[...document.querySelectorAll('.need-begin')].every((n) => n.getBoundingClientRect().height <= 2 * parseFloat(getComputedStyle(n).lineHeight) + 1)"));
    // Opened by keyboard, kept in the address and after a reload.
    await page.run("document.querySelectorAll('.fold-button')[1].focus()");
    await page.key('Enter');
    await page.until("document.querySelectorAll('.bar').length > 10 && location.hash.includes('open=timeline')");
    await page.run('location.reload()');
    await page.until("document.readyState === 'complete' && document.querySelectorAll('.bar').length > 10 && document.querySelector('.fold.stopped .fold-button').getAttribute('aria-expanded') === 'false'");
    // Stuck: the figure shows only those agents, and the address keeps it.
    await clickOn(page, "document.querySelector('.figure.stuck button')");
    await page.until("document.querySelectorAll('.live .row').length === 2 && location.hash.includes('agents=stuck')");
    assert.ok(await page.run("[...document.querySelectorAll('.live .row-sign')].every((n) => n.textContent.startsWith('stuck'))"));
    // The search key opens the timeline and takes the focus there.
    await page.run("document.querySelectorAll('.fold-button')[1].click()");
    await page.until("!document.querySelector('.bar')");
    await page.run('document.activeElement.blur()');
    await page.key('/');
    await page.until("document.activeElement.id === 'search'");
    assert.deepEqual(page.problems, []);
  });

  await step('a click opens the agent: result, attempts, log, one entry; the address keeps it; Back closes', async () => {
    const { page } = await open();
    await clickOn(page, bar('tide store, attempt 2'));
    assert.equal(await page.until(DRAWER), 'tide store');
    assert.match(await page.run("document.querySelector('.drawer-body').innerText"), /cut, stopped by a person[\s\S]*24 tests pass[\s\S]*src\/tides\/store\.js/);
    await page.click('button.line');
    assert.match(await page.until("document.querySelector('.opened pre')?.innerText"), /\w/);
    await page.until("location.hash.includes('attempt=demo-agents%3Atide-store.2')");
    await page.run('location.reload()');
    await page.until("document.readyState === 'complete' && document.querySelector('.entry')");
    assert.equal(await page.run("document.getElementById('drawer-title').textContent"), 'tide store');
    await page.run('history.back()');
    await page.until("document.getElementById('drawer')?.hidden");
    assert.deepEqual(page.problems, []);
  });

  await step('keyboard alone: Enter opens and goes in, arrows change agent, Esc closes and comes back', async () => {
    const { page } = await open();
    await page.run(`${bar('contract')}.focus()`);
    await page.key('ArrowDown');
    assert.notEqual(await page.run('document.activeElement.dataset.bar'), 'demo-agents:contract.1');
    const on = await page.run('document.activeElement.dataset.bar');
    await page.key('Enter');
    await page.until(DRAWER);
    await page.until("document.activeElement.id === 'drawer-title'");
    const name = await page.run("document.getElementById('drawer-title').textContent");
    await page.key('ArrowRight');
    await page.until(`document.getElementById('drawer-title').textContent !== ${JSON.stringify(name)} && document.querySelector('.entry')`);
    await page.key('ArrowLeft');
    await page.until(`document.getElementById('drawer-title').textContent === ${JSON.stringify(name)}`);
    await page.key('Escape');
    await page.until(`document.getElementById('drawer').hidden && document.activeElement.dataset.bar === ${JSON.stringify(on)}`);
    await page.key('/');
    await page.until("document.activeElement.id === 'search'");
    for (const c of 'ferry') await page.key(c);
    await page.until("document.querySelectorAll('.bar').length === 4 && document.querySelectorAll('.lane').length === 2");
    await page.key('Escape');
    await page.until("document.querySelectorAll('.bar').length > 10");
    await page.key('Escape');
    await page.until('document.activeElement === document.body');
    await page.key('1');
    await page.until("location.hash.includes('span=1800000')");
    assert.deepEqual(page.problems, []);
  });

  await step('wheel with Ctrl zooms, wheel sideways leaves now, f comes back, a drawn period becomes the window', async () => {
    const { page } = await open();
    await page.run("document.querySelector('.lane-rows').scrollIntoView({ block: 'center', behavior: 'instant' })");
    const lanes = await page.run("(() => { const b = document.querySelector('.lane-rows').getBoundingClientRect(); return { x: b.left, y: b.top + 2, w: b.width }; })()");
    const pressed = "document.querySelector('.follow').getAttribute('aria-pressed')";
    const ticks = () => page.run("[...document.querySelectorAll('.tick')].map((n) => n.textContent).join()");
    const before = await ticks();
    await page.mouse(['mouseWheel', lanes.x + 600, lanes.y, { deltaY: -50, modifiers: 2 }]);
    await page.until(`[...document.querySelectorAll('.tick')].map((n) => n.textContent).join() !== ${JSON.stringify(before)}`);
    await page.mouse(['mouseWheel', lanes.x + 300, lanes.y, { deltaX: -300 }]);
    await page.until(`${pressed} === 'false'`);
    await page.key('f');
    await page.until(`${pressed} === 'true'`);
    await page.key('3');
    await page.until("document.querySelectorAll('.bar').length > 10");
    const y = lanes.y + 3;
    await page.mouse(['mouseMoved', lanes.x + 100, y], ['mousePressed', lanes.x + 100, y], ['mouseMoved', lanes.x + 300, y, { buttons: 1 }]);
    await page.until("document.querySelector('.pick')");
    await page.mouse(['mouseReleased', lanes.x + 300, y]);
    await page.until(`!document.querySelector('.pick') && ${pressed} === 'false'`);
    assert.deepEqual(page.problems, []);
  });

  await step('updates keep nodes, scroll, focus and what is open', async () => {
    const { page } = await open({ height: 600 });
    await clickOn(page, bar('map search'));
    await page.until(DRAWER);
    await page.click('button.line');
    await page.until("document.querySelector('.opened pre')");
    await page.run('new Promise((r) => setTimeout(r, 400))'); // the bar was brought into view
    await page.run(`window.kept = [...document.querySelectorAll('.bar, .entry, .lane, .plan')]; document.querySelector('.drawer-scroll').scrollTop = 150; scrollTo(0, 120); window.added = 0; window.seen = document.querySelector('.entry:nth-child(3)').getBoundingClientRect().top;
      new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.matches('.tick, .hour')) window.added += 1; }).observe(document.body, { childList: true, subtree: true });`);
    const clockBefore = await page.run("document.querySelector('.clock').textContent");
    await page.until(`document.querySelector('.clock').textContent !== ${JSON.stringify(clockBefore)}`);
    await page.run('new Promise((r) => setTimeout(r, 3500))');
    assert.deepEqual(await page.run("[window.added, window.kept.every((n) => n.isConnected), document.querySelector('.drawer-scroll').scrollTop, scrollY, Boolean(document.querySelector('.opened pre'))]"), [0, true, 150, 120, true]);
  });

  await step('new entries on top do not move what is read', async () => {
    const { page } = await open();
    const moved = await page.run(`(async () => {
      const { h, render } = await import(new URL('lib/h.js', location.href));
      const { holdPlace } = await import(new URL('lib/place.js', location.href));
      const box = document.createElement('div');
      Object.assign(box.style, { height: '100px', overflow: 'auto' });
      box.style.setProperty('overflow-anchor', 'none');
      document.body.append(box);
      const rows = (ids) => ids.map((id) => h('p', { key: id, class: 'entry', style: { height: '30px' } }, id));
      render(box, rows(['a', 'b', 'c', 'd', 'e', 'f']));
      box.scrollTop = 70;
      const c = box.children[2], before = c.getBoundingClientRect().top;
      const keep = holdPlace(box, '.entry');
      render(box, rows(['x', 'y', 'a', 'b', 'c', 'd', 'e', 'f']));
      keep();
      return c.getBoundingClientRect().top - before;
    })()`);
    assert.equal(moved, 0);
  });

  await step('when the server stops, nobody is shown at work', async () => {
    const { page, server } = await open();
    assert.ok(await page.run("document.querySelectorAll('.bar.running').length"));
    await server.close();
    await page.until("document.querySelector('.clock').innerText.includes('Reading stopped')");
    assert.deepEqual(await page.run("[document.querySelectorAll('.bar.running, .bar.quiet, .phase.active').length, document.title]"), [0, 'Reading stopped, Demo']);
  });

  await step('machines: a row each, chips on agents, a row opens its machine, m filters, the address keeps both', async () => {
    const ready = "document.querySelectorAll('.mrow').length === 3 && !document.querySelector('.mrow.reading') && document.querySelectorAll('.bar').length > 10";
    const { page } = await open({}, { fleet: demoFleet(now(), now), ready });
    assert.deepEqual(await page.run("[...document.querySelectorAll('.mrow')].map((c) => c.className)"), ['mrow busy', 'mrow ok', 'mrow unreachable']);
    assert.match(await page.run("document.querySelector('.next').textContent"), /^Next task: beta has the most room/);
    assert.ok(await page.run("[...document.querySelectorAll('.live .mchip')].some((c) => c.textContent === 'beta')"));
    assert.ok(await page.run("[...document.querySelectorAll('.lane-name .mchip')].some((c) => c.textContent === 'beta')"));
    await clickOn(page, "document.querySelectorAll('.machine-open')[1]");
    await page.until("!document.getElementById('drawer').hidden && document.getElementById('drawer-title').textContent === 'beta'");
    assert.match(await page.run("document.querySelector('.drawer-body').innerText"), /Read over ssh as demo@beta[\s\S]*Load by core[\s\S]*At work \(1\)[\s\S]*e2e suite/);
    await page.until("location.hash.includes('machine=beta')");
    await page.key('Escape');
    await page.until("document.getElementById('drawer').hidden");
    await page.run('document.activeElement.blur()');
    await page.key('m');
    await page.key('m');
    await page.until("[...document.querySelectorAll('.bar')].length === 3 && location.hash.includes('only=beta')");
    assert.equal(await page.run("document.querySelectorAll('.mrow.only').length"), 1);
    // The agents at work follow the same choice.
    assert.deepEqual(await page.run("[...document.querySelectorAll('.live .row .mchip')].map((c) => c.textContent)"), ['beta', 'beta']);
    await page.run('location.reload()');
    await page.until("document.readyState === 'complete' && document.querySelectorAll('.bar').length === 3");
    await clickOn(page, "[...document.querySelectorAll('.bar')].find((b) => b.getAttribute('aria-label').startsWith('e2e suite'))");
    await page.until("document.querySelector('.drawer-body') && document.querySelector('.drawer-body').innerText.includes('Its log stays on beta')");
    assert.match(await page.run("document.querySelector('.facts').innerText"), /Machine\s+beta/);
    assert.deepEqual(page.problems, []);
  });

  await step('after a reload, a bar is first drawn where it stays: nothing is placed before the timeline knows its width', async () => {
    // Where each bar was when it first appeared, and on every later draw.
    const before = `window.places = new Map(); new MutationObserver(() => { for (const b of document.querySelectorAll('.bar')) {
      const at = [parseFloat(b.style.left), parseFloat(b.style.width)];
      if (!places.has(b.dataset.bar)) places.set(b.dataset.bar, { first: at, last: at }); else places.get(b.dataset.bar).last = at;
    } }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });`;
    const { page } = await open({}, { before });
    // Read already, the server gives every bar in its first message.
    await page.run('window.old = true; location.reload()');
    await page.until('!window.old && places.size > 10');
    await page.run('new Promise((r) => setTimeout(r, 400))');
    const moved = await page.run("[...places].filter(([, p]) => Math.abs(p.first[0] - p.last[0]) > 2 || Math.abs(p.first[1] - p.last[1]) > 2).map(([id, p]) => `${id} ${p.first} then ${p.last}`)");
    assert.ok(await page.run('places.size') > 10);
    assert.deepEqual(moved, []);
  });

  await step('the work of a fleet: slots, items, leases and pace of each machine, the stage of each merge, limited by usage; a silent coordinator says so; nothing to start, stop or move', async () => {
    const at = now();
    const ready = "document.querySelectorAll('.mrow').length === 3 && !document.querySelector('.mrow.reading') && document.querySelectorAll('.live .row').length === 7 && document.querySelectorAll('.work-item').length === 5";
    const { page } = await open({ width: 1440, height: 900 }, { adapters: [...demoAdapters(at), demoWork(at)], fleet: demoFleet(at, now), folds: false, ready });
    assert.deepEqual(await page.run("[...document.querySelectorAll('#app > *')].map((n) => n.className.split(' ').slice(0, 2).join(' '))"),
      ['head', 'summary', 'plans', 'columns', 'work', 'live', 'fold stopped', 'fold timeline', 'foot']);
    assert.match(await page.run("document.querySelector('.mrow.busy .mwork').innerText"), /1 of 3 slots, half pace/);
    assert.match(await page.run("[...document.querySelectorAll('.mrow')].find((r) => r.innerText.includes('beta')).querySelector('.mwork').innerText"), /1 of 2 slots, drained by maya, half pace/);
    assert.match(await page.run("document.querySelector('.figure.finish .limited').innerText"), /^limited by usage: main is at half pace: 85 % of its week used$/);
    const items = await page.run("[...document.querySelectorAll('.work-item')].map((n) => n.innerText.replace(/\\s+/g, ' '))");
    assert.match(items[0], /Spring tide colours\s*harbour\/tide-tables\/1\.10\s*running on alpha, attempt 1/);
    assert.match(items[2], /Search\s*harbour\/harbour-map\/1\.2\s*ready, the account is at its limit/);
    assert.match(await page.run("document.querySelector('.work-merged').innerText.replace(/\\s+/g, ' ')"), /harbour\/tide-tables\/1\.2\s*merged \d\d:\d\d, live in development.*harbour\/tide-tables\/1\.1\s*merged \d\d:\d\d, live in production/);
    // The agents of the work, each on the machine where it runs, with its item and attempt.
    assert.match(await page.run("[...document.querySelectorAll('.live .row')].find((r) => r.innerText.includes('Layers')).innerText.replace(/\\s+/g, ' ')"), /^beta\s*1\.1 Layers\s*Item harbour\/harbour-map\/1\.1, attempt 2 on beta/);
    // A machine opened: its slots, pace, who drained it, items and leases.
    await clickOn(page, "document.querySelectorAll('.machine-open')[1]");
    await page.until("!document.getElementById('drawer').hidden && document.getElementById('drawer-title').textContent === 'beta'");
    assert.match(await page.run("document.querySelector('.work-facts').innerText.replace(/\\s+/g, ' ')"), /Slots 1 of 2 in use, none free.*Pace half pace: 85 % of its week used.*Drained by maya: its disk is nearly full.*Leases harbour\/harbour-map\/1\.1\/a2 until \d\d:\d\d:\d\d/);
    await page.key('Escape');
    // A witness: no form, no field, no button of the work, and no button anywhere that acts on it.
    assert.deepEqual(await page.run("[document.querySelectorAll('.work button, .work form, .work input, .work select, .work textarea, .work [onclick]').length, document.querySelectorAll('form, textarea, input').length]"), [0, 0], 'no field at all on the board: the timeline is closed');
    assert.deepEqual(await page.run("[...document.querySelectorAll('#app button, #drawer button')].map((b) => b.innerText + ' ' + (b.getAttribute('aria-label') ?? '')).filter((t) => /\\b(start|stop|move|drain|retry|pause|resume|hold|requeue|cancel|kill)\\b/i.test(t))"), []);
    assert.deepEqual(page.problems, []);
  });

  await step('a status older than a minute: the page says the coordinator is not answering, and shows its machines and agents as before', async () => {
    const at = now();
    const ready = "document.querySelectorAll('.mrow').length === 3 && !document.querySelector('.mrow.reading') && document.querySelectorAll('.live .row').length === 5 && document.querySelector('.coordinator-down')";
    const { page } = await open({ width: 1440, height: 900 }, { adapters: [...demoAdapters(at), demoWork(at, { age: 5 * 60_000 })], fleet: demoFleet(at, now), folds: false, ready });
    assert.match(await page.run("document.querySelector('.coordinator-down').innerText"), /^The coordinator is not answering\. Its last status is from \d\d:\d\d:\d\d, 5 min ago\.$/);
    assert.deepEqual(await page.run("[document.querySelectorAll('.work').length, document.querySelectorAll('.mwork').length, document.querySelectorAll('.limited').length, [...document.querySelectorAll('.mrow')].map((c) => c.className)]"), [0, 0, 0, ['mrow busy', 'mrow ok', 'mrow unreachable']]);
    assert.deepEqual(page.problems, []);
  });

  await step('machines at phone width: no sideways scroll', async () => {
    const { page } = await open({ width: 360, height: 740, touch: true }, { fleet: demoFleet(now(), now), ready: "document.querySelectorAll('.mrow').length === 3 && document.querySelectorAll('.bar').length > 10" });
    assert.equal(await page.run('document.documentElement.scrollWidth'), 360);
    await clickOn(page, "document.querySelectorAll('.machine-open')[2]");
    await page.until("!document.getElementById('drawer').hidden && document.activeElement.id === 'drawer-title'");
    assert.equal(await page.run('document.documentElement.scrollWidth'), 360);
    assert.deepEqual(page.problems, []);
  });

  await step('small screens: no sideways scroll, the drawer is a dialog over an inert board', async () => {
    const { page } = await open({ width: 360, height: 740, touch: true });
    assert.equal(await page.run('document.documentElement.scrollWidth'), 360);
    await page.run(`${bar('assemble')}.click()`);
    await page.until(DRAWER);
    assert.deepEqual(await page.run("[document.getElementById('drawer').getAttribute('role'), document.getElementById('app').inert, document.documentElement.scrollWidth]"), ['dialog', true, 360]);
    await page.run("document.querySelector('[aria-label^=Close]').click()");
    await page.until("document.getElementById('drawer').hidden && !document.getElementById('app').inert");
    assert.deepEqual(page.problems, []);
  });

  await step('small screens: a tap moves the focus in, Close brings it back, the timeline is shown without the drawer', async () => {
    const { page } = await open({ width: 360, height: 740, touch: true });
    const row = "document.querySelectorAll('.stopped .row')[0]";
    await clickOn(page, row);
    await page.until(`${DRAWER} && document.activeElement.id === 'drawer-title'`);
    await clickOn(page, "document.querySelector('[aria-label^=Close]')");
    await page.until(`document.getElementById('drawer').hidden && document.activeElement === ${row}`);
    await clickOn(page, row);
    await page.until(DRAWER);
    const id = await page.run("location.hash.length && new URLSearchParams(location.hash.slice(1)).get('attempt')") || 'demo-agents:tide-alerts.1';
    await page.run("[...document.querySelectorAll('#drawer button')].find((b) => b.textContent === 'Show in timeline').click()");
    await page.until(`document.getElementById('drawer').hidden && document.activeElement.dataset.bar === ${JSON.stringify(id)}`);
    await page.run('new Promise((r) => setTimeout(r, 400))');
    const box = await page.run("(() => { const b = document.activeElement.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; })()");
    assert.ok(box.top >= 0 && box.bottom <= 740, JSON.stringify(box));
    const lefts = await page.run("[...document.querySelectorAll('.tag')].map((n) => n.getBoundingClientRect().left)");
    assert.ok(Math.min(...lefts) >= 0, JSON.stringify(lefts.filter((l) => l < 0)));
    assert.deepEqual(page.problems, []);
  });

  await step('what opens is said on a wide page too', async () => {
    const { page } = await open();
    await clickOn(page, "document.querySelectorAll('.stopped .row')[0]");
    await page.until("document.getElementById('said').textContent === 'Opened: tide alerts'");
    assert.equal(await page.run("document.getElementById('said').getAttribute('role')"), 'status');
    await page.key('Escape');
    await page.until("document.getElementById('said').textContent === ''");
  });

  await step('a run filter of the address can be seen and taken away', async () => {
    const { page } = await open({}, { hash: '#run=demo-agents%3Aferry', ready: "document.querySelectorAll('.bar').length === 4" });
    await page.run("[...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Only Ferry times')).click()");
    await page.until("document.querySelectorAll('.bar').length > 10");
  });

  await step('lists keep their place: opening, the next one, and Esc', async () => {
    const { page } = await open({ height: 700 });
    const rows = "document.querySelectorAll('.live .row, .stopped .row')";
    assert.ok(await page.run(`${rows}.length`) > 4);
    const top = () => page.run(`[scrollY, Math.round(${rows}[1].getBoundingClientRect().top)]`);
    const before = await top();
    for (const i of [1, 2, 4]) {
      await page.run(`${rows}[${i}].click()`);
      await page.until(DRAWER);
      await page.run('new Promise((r) => setTimeout(r, 500))');
      assert.equal((await top())[0], before[0], `row ${i}`);
    }
    await page.run("[...document.querySelectorAll('#drawer button')].find((b) => b.textContent === 'Show in timeline').click()");
    await page.until('scrollY > 50');
    await page.key('Escape');
    await page.until("document.getElementById('drawer').hidden && scrollY === 0");
    assert.deepEqual(await top(), before);
    assert.deepEqual(page.problems, []);
  });

  await step('interruptions and commits with the keyboard alone', async () => {
    const { page } = await open();
    await page.run("document.querySelector('[data-mark][tabindex=\"0\"]').focus()");
    const name = () => page.run("document.activeElement.getAttribute('aria-label')");
    for (let i = 0; i < 12 && !(await name()).includes('3 agents cut'); i += 1) await page.key('ArrowLeft');
    assert.match(await name(), /3 agents cut: stopped by a person/);
    await page.key('Enter');
    await page.until("!document.getElementById('drawer').hidden && document.activeElement.id === 'drawer-title'");
    assert.match(await page.run("document.getElementById('drawer').innerText"), /tide store[\s\S]*offline copy/);
    await page.run("[...document.querySelectorAll('#drawer .link')].find((b) => b.textContent.includes('offline copy')).click()");
    await page.until("document.getElementById('drawer-title').textContent === 'offline copy' && document.querySelector('.entry')");
    assert.match(await page.run("document.getElementById('drawer').innerText"), /Cut at the same time as/);
    await page.key('Escape');
    await page.until("document.getElementById('drawer').hidden");
    assert.deepEqual(page.problems, []);
  });

  await step('a filter whose matches are older shows them, and all entries open at once', async () => {
    const { page } = await open();
    await page.key('1');
    await page.until("location.hash.includes('span=1800000')");
    await page.run("[...document.querySelectorAll('.chip')].find((b) => b.textContent.startsWith('cut')).click()");
    await page.until("document.querySelectorAll('.bar.cut').length === 5");
    await page.run(`${bar('offline copy')}.click()`);
    await page.until(DRAWER);
    await page.run("[...document.querySelectorAll('#drawer .link')].find((b) => b.textContent === 'Open all').click()");
    await page.until("document.querySelectorAll('.opened pre').length >= 4");
    assert.deepEqual(page.problems, []);
  });

  await step('before anything is read, nothing is stated', async () => {
    const never = { id: 'slow', label: 'Slow', detect: () => new Promise(() => {}), read: async () => ({}) };
    const { page } = await open({}, { adapters: [never], ready: "document.querySelector('.needs')" });
    assert.doesNotMatch(await page.run('document.body.innerText'), /Nothing\.|No agent/);
  });

  await step('nothing in the folder, and a source that cannot be read', async () => {
    const adapters = [{ id: 'none', label: 'Nothing', detect: () => false, read: async () => ({}) }, demoAdapters(now()).at(-1)];
    const { page } = await open({}, { adapters, ready: "document.querySelectorAll('.sources li').length === 2 && document.body.innerText.includes('Notes cannot be read')" });
    assert.match(await page.run('document.body.innerText'), /Not known: Notes cannot be read/);
    assert.doesNotMatch(await page.run('document.body.innerText'), /Nothing\.|No agent/);
    assert.deepEqual(page.problems, []);
  });

  await step('another port of this machine never gets the cookie', async () => {
    const { page, server } = await open();
    const seen = [];
    const other = createServer((req, res) => { seen.push(req.headers.cookie ?? ''); res.end('<!doctype html>'); });
    await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
    opened.push(() => new Promise((resolve) => { other.close(resolve); other.closeAllConnections(); }));
    await page.go(`http://127.0.0.1:${other.address().port}/`);
    for (let i = 0; i < 50 && !seen.length; i += 1) await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual([...new Set(seen)], ['']);
    await page.go(server.address);
    await page.until("document.querySelectorAll('.live .row').length > 2");
    assert.match(await page.run('location.pathname'), /^\/[\w-]{43}\/web\/$/);
  });

  await step('a broken address opens the board', async () => {
    const { page } = await open({}, { hash: '#agent=nobody&span=-3&show=x' });
    await page.until("document.getElementById('drawer').innerText.includes('no longer')");
    assert.deepEqual(page.problems.filter((p) => !p.includes('404')), []);
  });

  await step('what waits is answered from the page: a choice by mouse, words by keyboard, saved in runline.answers.md', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'runline-answer-')));
    opened.push(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(join(root, 'runline.needs.md'), '- Lamp\n  Green or white.\n  ? Green | White\n- Pier\n');
    const { page } = await open({}, { adapters: [needsAdapter()], root, ready: "document.querySelectorAll('form.answer').length === 2" });
    assert.match(await page.run("document.querySelector('.needs').innerText"), /Waits for you \(2\)[\s\S]*Lamp[\s\S]*Green[\s\S]*White[\s\S]*In my words[\s\S]*Apply/);
    await clickOn(page, "[...document.querySelectorAll('.answer-choice')].find((l) => l.textContent === 'White')");
    await clickOn(page, "document.querySelector('form.answer .apply')");
    await page.until("document.querySelector('.answer-said')?.textContent.startsWith('Saved')");
    await page.until("document.querySelector('.need-answer')?.textContent.startsWith('answered: White at ')");
    assert.match(readFileSync(join(root, 'runline.answers.md'), 'utf8'), /## Lamp\n- id: needs:\S+\n- question: [0-9a-f]{16}\n- choice: White\n/);
    assert.equal(statSync(join(root, 'runline.answers.md')).mode & 0o777, 0o600);

    // Keyboard only: the field of the second need, words, Enter.
    await page.run("document.querySelectorAll('.answer-words')[1].focus()");
    for (const c of 'North') await page.key(c);
    assert.equal(await page.run("location.hash.includes('text=')"), false);
    await page.key('Enter');
    await page.until("document.querySelectorAll('.need-answer')[1]?.textContent.startsWith('answered: North at ')");
    assert.equal(await page.run("document.querySelectorAll('.answer-words')[1].value"), '');
    // Apply with nothing chosen is said, and nothing is sent.
    await page.run("document.querySelector('form.answer .apply').focus()");
    await page.key('Enter');
    await page.until("document.querySelector('.answer-said.bad')?.textContent === 'Not saved: Pick an answer, or write one.'");
    assert.equal(readFileSync(join(root, 'runline.answers.md'), 'utf8').match(/^## /gm).length, 2);
    assert.deepEqual(page.problems, []);
  });

  await step('a late or lost stream keeps the form, what is written in it and the focus', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'runline-answer-')));
    opened.push(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(join(root, 'runline.needs.md'), '- Lamp\n  ? Green | White\n');
    // The stream can be muted from the test, and told that it broke.
    const before = `window.mute = false; window.sources = []; const Real = EventSource;
      window.EventSource = class extends Real {
        constructor(url) { super(url); sources.push(this); }
        addEventListener(name, fn, more) { super.addEventListener(name, (e) => mute || fn(e), more); }
      };`;
    const { page } = await open({}, { adapters: [needsAdapter()], root, before, ready: "document.querySelectorAll('form.answer').length === 1" });
    await page.run("window.field = document.querySelector('.answer-words'); field.focus()");
    for (const c of 'Blue, later') await page.key(c);
    await page.run('mute = true; sources.at(-1).onerror()');
    await page.until("document.body.classList.contains('stale')");
    await page.run('new Promise((r) => setTimeout(r, 300))');
    assert.equal(await page.run("document.querySelector('.answer-words') === field && document.activeElement === field && field.value"), 'Blue, later');
    assert.equal(await page.run("document.querySelector('.answer-said').textContent"), 'Not connected, your answer is kept.');
    await page.run('mute = false');
    await page.until("!document.body.classList.contains('stale')");
    assert.equal(await page.run("document.querySelector('.answer-words') === field && document.activeElement === field && field.value"), 'Blue, later');
    assert.equal(await page.run("document.querySelector('input[value=\"own\"]').checked"), true);
    assert.deepEqual(page.problems, []);
  });

  await step('projects: a switcher reached by keyboard filters every view, the address keeps it, plans tell their finish', async () => {
    const adapters = demoAdapters(now()).map((a) => withProject(a, a.id === 'demo-git' ? 'ferry' : a.id === 'demo-notes' ? null : 'harbour'));
    const projects = { list: [{ id: 'harbour', label: 'harbour' }, { id: 'ferry', label: 'ferry' }], people: [] };
    const { page } = await open({}, { adapters, projects });
    const pressed = "[...document.querySelectorAll('.project')].map((b) => b.getAttribute('aria-pressed') + ' ' + b.querySelector('b').textContent).join(', ')";
    assert.equal(await page.run(pressed), 'true All projects, false harbour, false ferry');
    assert.match(await page.run("document.querySelector('.project').innerText"), /at work · \d+ open/);
    assert.match(await page.run("document.querySelector('.plans').innerText"), /Tide tables\s+harbour\s+1 waits for a person\s+2\/5\s[\s\S]*~\d\d:\d\d \(P90 \d\d:\d\d\)/);
    assert.match(await page.run("document.querySelector('.summary').innerText"), /Tasks done\s+5 \/ 12[\s\S]*Finishes\s+~\d\d:\d\d/);
    await page.run("document.querySelectorAll('.project')[2].focus()");
    await page.key('Enter');
    await page.until("location.hash.includes('p=ferry') && document.querySelectorAll('.bar').length === 0");
    assert.equal(await page.run(pressed), 'false All projects, false harbour, true ferry');
    assert.equal(await page.run("document.querySelector('.plans')"), null);
    await page.run('location.reload()');
    await page.until("document.readyState === 'complete' && document.querySelectorAll('.project').length === 3 && document.querySelectorAll('.project')[2].getAttribute('aria-pressed') === 'true'");
    await page.run("document.querySelectorAll('.project')[1].focus()");
    await page.key(' ');
    await page.until("location.hash.includes('p=harbour') && document.querySelectorAll('.bar').length > 10");
    await page.click('.how summary');
    assert.match(await page.until("document.querySelector('.how[open]')?.innerText"), /95th percentile/);
    assert.deepEqual(page.problems, []);
  });

  await step('machines and projects together: cards and switcher, the address keeps project, filter and open machine', async () => {
    const ready = "document.querySelectorAll('.mrow').length === 3 && !document.querySelector('.mrow.reading') && document.querySelectorAll('.project').length === 3 && document.querySelectorAll('.bar').length > 10";
    const { page } = await open({}, { adapters: demoProjectAdapters(now(), { work: false }), projects: DEMO_PROJECTS, fleet: demoFleet(now(), now, { projects: true }), ready });
    assert.ok(await page.run("[...document.querySelectorAll('.lane-name .mchip')].some((c) => c.textContent === 'beta')"));
    await page.run("document.querySelectorAll('.project')[1].focus()");
    await page.key('Enter');
    await page.until("location.hash.includes('p=harbour')");
    // beta tells its project: its agents stay in harbour, and count in its finish.
    assert.ok(await page.run("[...document.querySelectorAll('.lane-name .mchip')].some((c) => c.textContent === 'beta')"));
    assert.match(await page.run("document.querySelector('.summary').innerText"), /Tasks done\s+\d+ \/ 12/);
    await page.run('document.activeElement.blur()');
    await page.key('m');
    await page.key('m');
    await page.until("location.hash.includes('only=beta') && location.hash.includes('p=harbour') && document.querySelectorAll('.bar').length === 3");
    await clickOn(page, "document.querySelectorAll('.machine-open')[1]");
    await page.until("location.hash.includes('machine=beta')");
    await page.run('location.reload()');
    await page.until("document.readyState === 'complete' && document.querySelectorAll('.project')[1]?.getAttribute('aria-pressed') === 'true' && document.querySelectorAll('.mrow.only').length === 1 && document.getElementById('drawer-title')?.textContent === 'beta'");
    assert.deepEqual(page.problems, []);
  });

  await step('read only: no form', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'runline-answer-')));
    opened.push(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(join(root, 'runline.needs.md'), '- Lamp\n  ? Green | White\n');
    const { page } = await open({}, { adapters: [needsAdapter()], root, readOnly: true, ready: "document.querySelector('.need')" });
    await page.run('new Promise((r) => setTimeout(r, 300))');
    assert.equal(await page.run("document.querySelectorAll('form.answer').length"), 0);
    assert.deepEqual(page.problems, []);
  });
});
