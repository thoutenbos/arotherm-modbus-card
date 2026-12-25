// The real card in a real browser, with a stand-in for Home Assistant.
//   node tests/browser_test.mjs [folder for screenshots]
// Needs playwright: npm install, then npx playwright install chromium.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { answer, hourly, recent } from './averages.mjs';
import { cardPath, toStates } from './test_card.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(here, 'states.json'), 'utf8'));
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });

const LIGHT = '--primary-text-color:#141414;--secondary-text-color:#5e5e5e;--divider-color:#e0e0e0;--card-background-color:#fff;--primary-color:#009ac7;--page:#fafafa';
const DARK = '--primary-text-color:#e1e1e1;--secondary-text-color:#9b9b9b;--divider-color:#3a3a3a;--card-background-color:#1c1c1c;--primary-color:#009ac7;--page:#111';
const PAGE = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:12px;background:var(--page);font:14px/1.4 Roboto,sans-serif}</style><div id="at"></div>
<script>customElements.define('ha-card', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;background:var(--card-background-color);border-radius:12px;border:1px solid var(--divider-color)}</style><slot></slot>'; } });</script>`;
const TAG = 'arotherm-modbus-card';

const browser = await chromium.launch();
const hassOf = (states, extra = {}) => ({ states, locale: { language: 'en', number_format: 'language', time_format: '24', time_zone: 'local' }, config: { unit_system: { temperature: '°C' }, time_zone: 'UTC' }, ...extra });
const errors = [];

// The day in the stand-in's history: minutes ago, and what happened.
const DAY = [[1500, 'plus: Off'], [1290, 'plus: Heating'], [935, 'plus: Defrosting 7'], [927, 'plus: Heating'], [420, 'plus: Off'], [260, 'plus: Hot water'], [212, 'plus: Off'], [66, 'plus: Heating']];

/** history: a list like DAY, or 'broken'. Without it the bar stays hidden.
 *  With it, the averages of 45 made-up days are there too, or those in extra. */
async function open(states, { width = 480, dark = false, config = {}, extra, history, days = 45 } = {}) {
  const context = await browser.newContext({ viewport: { width: width + 24, height: 900 }, deviceScaleFactor: out ? 2 : 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('http://card.test/**', (route) => (route.request().url().endsWith('.js')
    ? route.fulfill({ contentType: 'text/javascript', body: readFileSync(cardPath) })
    : route.fulfill({ contentType: 'text/html', body: PAGE })));
  await page.goto('http://card.test/');
  await page.evaluate(async ([type, style, hass, cfg, past, averages, reply]) => {
    document.documentElement.style.cssText = style;
    window.asked = [];
    window.averaged = [];
    const answered = new Function(`return ${reply}`)();
    // Answers like Home Assistant: only changes, and first the state at the start.
    if (past) {
      const start = Date.now();
      hass.callWS = async (query) => {
        const average = query.type === 'recorder/statistics_during_period';
        window[average ? 'averaged' : 'asked'].push(query);
        await new Promise((done) => { setTimeout(done, 40); });
        if (past === 'broken' || window.offline) throw new Error('no history');
        if (average) return answered(averages, query);
        const [from, to] = [Date.parse(query.start_time), Date.parse(query.end_time)];
        const answer = {};
        for (const id of query.entity_ids) {
          const rows = [];
          for (const [ago, was] of past) {
            const time = start - ago * 60000;
            if (time > to || !was[id]) continue;
            if (time <= from) rows.length = 0;
            if (was[id].state !== rows.at(-1)?.s) rows.push({ s: was[id].state, lu: Math.max(time, from) / 1000 });
          }
          if (rows.length) answer[id] = rows;
        }
        return answer;
      };
    }
    await import('/card.js');
    const card = document.createElement(type);
    card.setConfig({ type: `custom:${type}`, ...cfg });
    card.hass = hass;
    document.getElementById('at').append(card);
    window.card = card;
    window.events = [];
    document.addEventListener('hass-more-info', (e) => window.events.push(e.detail.entityId));
  }, [TAG, dark ? DARK : LIGHT, hassOf(states, extra), config, Array.isArray(history) ? history.map(([ago, name]) => [ago, moment(name)]) : history, history && { hour: days ? hourly(Date.now(), { days }) : {}, '5minute': recent(Date.now(), DAY.map(([ago, name]) => [ago, name.replace(/^.*: | (\d+|frost)$/g, '')])) }, answer.toString()]);
  await page.waitForTimeout(history ? 250 : 150);
  return page;
}
const text = (page, id) => page.evaluate((i) => window.card.shadowRoot.getElementById(i).textContent, id);
const moment = (name) => toStates(data, data.moments[name]);
const lookBack = async (page, minutes) => {
  await page.locator('#slider').evaluate((el, ago) => { el.value = 1440 - ago; el.dispatchEvent(new Event('input')); }, minutes);
  await page.waitForTimeout(350);
};

const comeTo = (id) => async (page) => {
  await page.evaluate((block) => window.card.shadowRoot.getElementById(block).scrollIntoView(), id);
  await page.waitForTimeout(250);
};
const toDots = comeTo('s-efficiency');
const toHouse = comeTo('s-house');

/** Words in the two graphs that run into each other or out of the graph. */
const spills = (page) => page.evaluate(() => {
  const root = window.card.shadowRoot;
  const found = [];
  for (const id of ['spots', 'scene']) {
    const edge = root.getElementById(id).getBoundingClientRect();
    const words = [...root.querySelectorAll(`#${id} text`)].filter((el) => el.textContent && getComputedStyle(el).display !== 'none').map((el) => [el.textContent, el.getBoundingClientRect()]);
    if (words.length < 10) found.push(`${id} has only ${words.length} words`);
    for (const [t, r] of words) if (r.left < edge.left - 1 || r.right > edge.right + 1 || r.top < edge.top - 1 || r.bottom > edge.bottom + 1) found.push(`${t} runs out of ${id}`);
    words.forEach(([a, r], i) => words.slice(i + 1).forEach(([b, q]) => { if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2) found.push(`${a} / ${b} in ${id}`); }));
  }
  return found;
});

/** Labels and part names that run into each other, over a pipe or out of the card. */
const collisions = (page) => page.evaluate(() => {
  const root = window.card.shadowRoot;
  const edge = root.getElementById('stage').getBoundingClientRect();
  const boxes = [];
  for (const el of root.querySelectorAll('#stage .value > *, .hot')) {
    if (!el.textContent || el.closest('[hidden]')) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    for (const r of range.getClientRects()) if (r.width > 1) boxes.push([el.textContent, r]);
  }
  const found = boxes.filter(([, r]) => r.left < edge.left - 1 || r.right > edge.right + 1).map(([t]) => `${t} runs out of the drawing`);
  boxes.forEach(([a, r], i) => boxes.slice(i + 1).forEach(([b, q]) => {
    if (a !== b && Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 3) found.push(`${a} / ${b}`);
  }));
  const svg = root.getElementById('svg').getBoundingClientRect();
  const pipes = [...root.querySelectorAll('[id^="p-"], #w0, #w1')].filter((p) => p.tagName === 'path' && getComputedStyle(p).display !== 'none');
  for (const [t, r] of boxes) {
    for (const pipe of pipes) {
      let hit = false;
      for (let x = r.left + 1; x < r.right && !hit; x += 3) for (let y = r.top + 3; y < r.bottom - 2 && !hit; y += 3) hit = pipe.isPointInStroke(new DOMPoint(x - svg.left, y - svg.top));
      if (hit) found.push(`${t} runs over pipe ${pipe.id}`);
    }
  }
  // Beside the wide drawing there is room for one line, not for two.
  for (const el of root.querySelectorAll('.wide .value > *')) if (el.textContent && el.getClientRects().length && el.getBoundingClientRect().height > 1.6 * parseFloat(getComputedStyle(el).fontSize)) found.push(`${el.textContent} takes two lines`);
  // Names must not disappear behind the drawing either.
  const solid = [...root.querySelectorAll('#coil, #hx, #comp, #rv, #fan-ring, #home')].map((el) => [el.id, el.getBoundingClientRect()]);
  for (const el of root.querySelectorAll('.hot')) {
    const range = document.createRange();
    range.selectNodeContents(el);
    for (const r of range.getClientRects()) for (const [id, q] of solid) if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2) found.push(`${el.textContent} is behind ${id}`);
  }
  // The energy flow: the numbers around the bands.
  const texts = [...root.querySelectorAll('#day, #energy .kpi > *, .lead .big, .lead .small, .limits .kpi > *:not(.meter), #bands, .lead svg')].filter((el) => el.textContent.trim() || el.tagName === 'svg').filter((el) => el.getClientRects().length).flatMap((el) => {
    if (el.tagName === 'svg') return [[el.id || 'coil', el.getBoundingClientRect()]];
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].map((r) => [el.textContent, r]);
  });
  texts.forEach(([a, r], i) => texts.slice(i + 1).forEach(([b, q]) => {
    if (a !== b && Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 3) found.push(`${a} / ${b}`);
  }));
  // The climb: its labels, the headline beside it and the figures under it.
  const block = root.getElementById('s-temperatures').getBoundingClientRect();
  const climb = [...root.querySelectorAll('#s-temperatures h3, #lift, #climb .value > *, #lift-note, .water .kpi > *')].filter((el) => el.textContent.trim() && el.getClientRects().length).flatMap((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].map((r) => [el.textContent, r]);
  });
  const ramp = root.getElementById('ramp').getBoundingClientRect();
  climb.forEach(([a, r], i) => {
    if (r.left < block.left + 8 || r.right > block.right - 8) found.push(`${a} runs out of the climb`);
    for (const [b, q] of climb.slice(i + 1)) if (a !== b && Math.min(r.right, q.right) - Math.max(r.left, q.left) > -3 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 3) found.push(`climb: ${a} / ${b}`);
    for (const path of ['ramp-path', 'ramp-tip'].map((id) => root.getElementById(id))) {
      let hit = false;
      for (let x = r.left + 1; x < r.right && !hit; x += 3) for (let y = r.top + 3; y < r.bottom - 2 && !hit; y += 3) hit = path.id === 'ramp-tip' ? path.isPointInFill(new DOMPoint(x - ramp.left, y - ramp.top)) : path.isPointInStroke(new DOMPoint(x - ramp.left, y - ramp.top));
      if (hit) found.push(`${a} runs over the climb`);
    }
  });
  // The dots: the numbers along the axes.
  const marks = [...root.querySelectorAll('#spots text')].map((el) => [el.textContent, el.getBoundingClientRect()]);
  const plot = root.getElementById('plot').getBoundingClientRect();
  marks.forEach(([a, r], i) => {
    if (r.left < plot.left - 1 || r.right > plot.right + 1) found.push(`${a} runs out of the plot`);
    for (const [b, q] of marks.slice(i + 1)) if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > -2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) found.push(`axis: ${a} / ${b}`);
  });
  // The time bar: the clock beside the buttons, and the hours under the bar.
  const inBar = [...root.querySelectorAll('#clock, .keys button, #ticks span')].filter((el) => el.getClientRects().length).map((el) => [el.id || el.textContent, el.getBoundingClientRect(), el.scrollWidth > el.clientWidth + 1]);
  inBar.forEach(([a, r, tight], i) => {
    if (tight && a === 'clock') found.push('the clock is cut off');
    for (const [b, q] of inBar.slice(i + 1)) if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) found.push(`${a} / ${b}`);
  });
  for (const card of root.querySelectorAll('ha-card')) if (card.scrollWidth > Math.ceil(card.getBoundingClientRect().width)) found.push(`${card.id || 'card'}: wider than the card`);
  for (const el of root.querySelectorAll('.kpi b, .row b, .big')) if (!el.closest('[hidden]') && el.scrollWidth > el.clientWidth + 1) found.push(`${el.textContent} doesn't fit`);
  return found;
});

const tests = {
  async 'nothing overlaps, at any width'() {
    const names = ['plus: Heating frost', 'plus: Defrosting 7', 'plus: Hot water', 'plus: Off', 'split-plus: Defrosting 7', 'split-plus: Hot water'];
    const wrong = [];
    const jobs = [296, 342, 480, 640, 780, 1000, 1240];
    const worker = async () => {
      for (let width = jobs.shift(); width; width = jobs.shift()) {
        const page = await open(moment(names[0]), { width });
        for (const name of names) {
          for (const unit of ['°C', '°F']) {
            await page.evaluate((hass) => { window.card.hass = hass; }, hassOf(moment(name), { config: { unit_system: { temperature: unit } } }));
            await page.waitForTimeout(50);
            for (const hit of await collisions(page)) wrong.push(`${width} px, ${name}, ${unit}: ${hit}`);
          }
        }
        await page.context().close();
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    assert.deepEqual(wrong, []);
  },
  async 'nothing overlaps while the card grows from a phone to a wide screen'() {
    const wrong = [];
    const sweep = async (name) => {
      const page = await open(moment(name), { width: 296 });
      for (let width = 296; width <= 1300; width += 12) {
        await page.setViewportSize({ width: width + 24, height: 900 });
        await page.waitForTimeout(50);
        for (const hit of await collisions(page)) wrong.push(`${width} px, ${name}: ${hit}`);
      }
      await page.context().close();
    };
    await Promise.all(['plus: Heating frost', 'plus: Defrosting 7'].map(sweep));
    assert.deepEqual(wrong, []);
  },
  async 'tapping a part explains it, tapping a reading opens its history'() {
    for (const width of [342, 1000]) {
      const page = await open(moment('plus: Heating'), { width });
      for (const [part, name] of [['fan', 'Fan'], ['coil', 'Outdoor coil'], ['valve', 'Reversing valve'], ['expansion', 'Expansion valve'], ['exchanger', 'Heat exchanger'], ['water', 'Water circuit'], ['compressor', 'Compressor']]) {
        // In a corner, because there are readings on top of the parts.
        await page.locator(`#hot-${part}`).click({ position: { x: 5, y: 8 } });
        await page.waitForTimeout(60);
        assert.equal((await text(page, 'about-name')).replace('.', ''), name);
        const box = await page.locator(`#hot-${part}`).boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, `${part} is ${box.width} x ${box.height}`);
      }
      await page.locator('#v-speed').click();
      assert.deepEqual(await page.evaluate(() => window.events), ['sensor.arotherm_modbus_compressor_speed']);
      await page.context().close();
    }
  },
  async 'every number opens its own history'() {
    const page = await open(moment('plus: Heating frost'), { width: 1000 });
    const wrong = await page.evaluate(() => [...window.card.shadowRoot.querySelectorAll('.value, .kpi, .row')].filter((el) => !el.closest('[hidden]')).flatMap((el) => {
      window.events.length = 0;
      el.click();
      return window.events.length === 1 && window.events[0] in window.card.hass.states ? [] : [el.textContent];
    }));
    assert.deepEqual(wrong, []);
    await page.context().close();
  },
  async 'the bar takes the whole card back in time'() {
    const page = await open(moment('plus: Heating'), { width: 1000, history: DAY });
    const see = async () => ({ clock: await text(page, 'clock'), note: await text(page, 'clock-note'), now: await text(page, 'now'), since: await text(page, 'since'), chip: await text(page, 'chip'), out: await text(page, 'v-out-value') });
    const live = await see();
    assert.deepEqual([live.clock, live.now, live.chip], ['Now', 'Heating', 'Running']);
    assert.match(await text(page, 'legend'), /^Heating 1\d h \d+ min.*Hot water 48 min.*Defrost 1×, 8 min.*Idle/);
    await lookBack(page, 930);
    const then = await see();
    assert.match(then.clock, /^\d\d:\d\d$/);
    assert.match(then.note, /^(Today|Yesterday), 15 h 30 min ago: defrosting$/);
    assert.match(then.since, /, [45] min$/);
    assert.deepEqual([then.now, then.chip, then.out], ['Defrosting', 'Reversed', '20.9\u00a0°C']);
    // A day of only the few sensors the bar needs, then one hour of all.
    const asked = () => page.evaluate(() => window.asked.map((q) => [q.entity_ids.length, Math.round((Date.parse(q.end_time) - Date.parse(q.start_time)) / 60000)]));
    const [day, hour, ...more] = await asked();
    assert.deepEqual([day, hour[1], more], [[7, 1440], 60, []]);
    assert.ok(hour[0] > 40);
    // New readings must not disturb the past, and going back costs nothing.
    await page.evaluate((states) => { window.card.hass = { ...window.card.hass, states }; }, moment('plus: Off'));
    await page.waitForTimeout(80);
    assert.equal(await text(page, 'now'), 'Defrosting');
    // A minute later or earlier, whichever is in the same hour.
    await lookBack(page, new Date(Date.now() - 930 * 60000).getMinutes() < 30 ? 929 : 931);
    assert.equal((await asked()).length, 2);
    await page.locator('#live').click();
    await page.waitForTimeout(80);
    assert.deepEqual([await text(page, 'clock'), await text(page, 'now')], ['Now', 'Off']);
    await page.context().close();
  },
  async 'the bar shows the heat, and at rest the flow shows the whole day'() {
    const page = await open(moment('plus: Heating'), { width: 1000, history: DAY });
    const fills = () => page.locator('#strip path').evaluateAll((all) => all.map((el) => el.getAttribute('fill')).sort());
    assert.deepEqual(await fills(), ['#00b894', '#257de0', '#f2a600', '#f47230', 'var(--c-idle)']);
    const bars = () => page.locator('#strip path[fill="#f47230"]').getAttribute('d').then((d) => d.split('M').length - 1);
    // Every five minutes, or a quarter of an hour on a phone.
    const wide = await bars();
    assert.match((await text(page, 'clock-note')).replace(/\s/g, ' '), /^A higher bar is more heat, 6\.1 kW at most\. Drag to look back/);
    assert.ok(await page.locator('#day').isHidden());
    const veil = () => page.locator('#veil').evaluate((el) => Math.round(el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width * 100));
    assert.equal(await veil(), 0);
    await lookBack(page, 330);
    assert.deepEqual([await veil(), await text(page, 'now')], [23, 'Off']);
    assert.equal(await text(page, 'day'), 'The compressor was off. These are the totals of the last 24 hours.');
    const value = async (id) => Number((await text(page, `k-${id}-value`)).split(/\s/)[0]);
    const [air, heat, tank, power, cop] = await Promise.all(['air', 'heat', 'flow', 'electricity', 'cop'].map(value));
    assert.equal(await text(page, 'k-flow-name'), 'Into the hot water tank');
    assert.ok(Math.abs(tank - 4.9) < 0.11 && Math.abs(air + power - heat - tank) < 0.16 && Math.abs((heat + tank) / power - cop) < 0.1, `${[air, heat, tank, power, cop]}`);
    assert.ok(await page.locator('#b-tank-tip').isVisible());
    await page.locator('#live').click();
    await page.setViewportSize({ width: 366, height: 900 });
    await page.waitForTimeout(150);
    assert.equal(await text(page, 'k-flow-name'), 'Water flow');
    const small = await bars();
    assert.ok(wide > 160 && small < wide / 2.5 && small > 50, `${wide} and ${small} bars`);
    await page.context().close();
    // Without averages the bar still has its colours, and there are no bands to draw.
    const none = await open(moment('plus: Off'), { width: 1000, history: 'broken' });
    assert.ok(await none.locator('#bands').isHidden() && await none.locator('#day').isHidden());
    assert.equal(await none.locator('#strip path').count(), 0);
    await none.context().close();
  },
  async 'the buttons jump between changes and play'() {
    const page = await open(moment('plus: Heating'), { width: 342, history: DAY });
    const press = async (id) => { await page.locator(`#${id}`).click(); await page.waitForTimeout(350); return text(page, 'now'); };
    assert.ok(await page.locator('#later').isDisabled());
    const seen = [];
    for (let i = 0; i < 6; i += 1) seen.push(await press('earlier'));
    assert.deepEqual(seen, ['Heating', 'Off', 'Hot water', 'Off', 'Heating', 'Defrosting']);
    assert.equal(await press('later'), 'Heating');
    await lookBack(page, 936);
    assert.equal(await text(page, 'now'), 'Heating');
    assert.equal(await page.locator('#play').getAttribute('aria-label'), 'Play');
    await page.locator('#play').click();
    await page.waitForTimeout(1600);
    assert.equal(await page.locator('#play').getAttribute('aria-label'), 'Pause');
    assert.equal(await text(page, 'now'), 'Defrosting');
    await page.locator('#play').click();
    const stopped = await text(page, 'clock');
    await page.waitForTimeout(700);
    assert.equal(await text(page, 'clock'), stopped);
    // It ends at now, and stops there.
    await lookBack(page, 1);
    await page.locator('#play').click();
    await page.waitForTimeout(1500);
    assert.equal(await text(page, 'clock'), 'Now');
    assert.equal(await page.evaluate(() => window.card._timer), null);
    for (const id of ['earlier', 'play', 'later', 'live', 'slider']) {
      const box = await page.locator(`#${id}`).boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, `${id} is ${box.width} x ${box.height}`);
    }
    await page.context().close();
  },
  async 'the bar stays in view while you look back, and only then'() {
    const page = await open(moment('plus: Heating'), { width: 342, history: DAY });
    const top = async () => { await page.evaluate(() => window.scrollTo(0, 1200)); return Math.round((await page.locator('#s-time').boundingBox()).y); };
    assert.ok(await top() < -500);
    await lookBack(page, 930);
    assert.equal(await top(), 4);
    // The bar gives up its legend for that, the other sections keep theirs.
    await toDots(page);
    assert.deepEqual([await page.locator('#legend').isVisible(), await page.locator('#eff-legend').isVisible()], [false, true]);
    await page.context().close();
  },
  async 'the dots are loaded when they come into view, and only once'() {
    const page = await open(moment('plus: Heating'), { width: 342, history: DAY });
    const asked = (period) => page.evaluate((p) => window.averaged.filter((q) => q.period === p).length, period);
    assert.deepEqual([await asked('hour'), await page.locator('#spots circle').count()], [0, 0]);
    await toDots(page);
    const count = await page.locator('#spots circle').count();
    assert.ok(count > 700, `${count} dots`);
    assert.match(await text(page, 'eff-value'), /^COP \d\.\d$/);
    assert.match(await text(page, 'eff-note'), /^over \d+ hours of heating in the last 24 hours\. That is .+\. Hot water: COP \d\.\d\.$/);
    const iced = await page.locator('#spots circle.ice').count();
    const tank = await page.locator('#spots circle.tank').count();
    assert.ok(iced > 10 && tank > 30 && iced + tank + await page.locator('#spots circle.plain').count() === count, `${iced} with a defrost, ${tank} with hot water`);
    // Another button shows other hours, from what is there already.
    const big = () => page.locator('#spots circle[r="5.5"]').count();
    const day = await big();
    await page.locator('#pick-week').click();
    await page.waitForTimeout(80);
    assert.ok(day > 10 && await big() > 5 * day);
    await page.locator('#pick-all').click();
    await page.waitForTimeout(80);
    assert.equal(await big(), 0);
    assert.match(await text(page, 'eff-note'), /^over \d+ hours of heating since /);
    assert.equal(await page.locator('#pick-all').getAttribute('aria-pressed'), 'true');
    // Home Assistant makes a new card each time the view opens.
    await page.evaluate(() => {
      const { hass } = window.card;
      window.card.remove();
      window.card = document.createElement(window.card.localName);
      window.card.setConfig({});
      window.card.hass = hass;
      document.getElementById('at').append(window.card);
    });
    await page.waitForTimeout(150);
    await toDots(page);
    assert.equal(await page.locator('#spots circle').count(), count);
    assert.deepEqual([await asked('hour'), await asked('5minute')], [1, 1]);
    await page.context().close();
  },
  async 'a dot says which hour it is, also after a tap'() {
    const page = await open(moment('plus: Heating'), { width: 1000, history: DAY });
    await toDots(page);
    const dot = page.locator('#spots circle[r="5.5"]').first();
    await dot.hover({ force: true });
    await page.waitForTimeout(60);
    const tip = (await text(page, 'tip')).replace(/[\u202f\u00a0]/g, ' ');
    assert.match(tip, /^COP \d\.\d.+\d\d:00 to \d\d:00[-−]?\d+\.\d °C outside(with a defrost|(\d+ min of )?hot water)?$/);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(60);
    assert.ok(await page.locator('#tip').isHidden());
    await dot.click({ force: true });
    assert.ok(await page.locator('#tip').isVisible());
    // It never leaves the plot.
    for (const [x, y] of [[0.99, 0.1], [0.05, 0.9], [0.5, 0.5]]) {
      const box = await page.locator('#plot').boundingBox();
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      if (await page.locator('#tip').isHidden()) continue;
      const at = await page.locator('#tip').boundingBox();
      assert.ok(at.x >= box.x - 1 && at.x + at.width <= box.x + box.width + 1 && at.y >= box.y - 1 && at.y + at.height <= box.y + box.height + 1);
    }
    await page.context().close();
  },
  async 'the landscape shows what the house needs, and W/K only with a room temperature'() {
    const plain = (s) => s.replace(/\s/g, ' ');
    const page = await open(moment('plus: Heating frost'), { width: 1000, history: DAY });
    await toHouse(page);
    assert.match(plain(await text(page, 'house-value')), /^\d\.\d kW$/);
    assert.match(plain(await text(page, 'house-note')), /^of heat on average at [-−]?\d+\.\d °C outside$/);
    assert.match(plain(await text(page, 'house-more')), /^Of the \d\.\d kW, \d\.\d kW comes from the outside air and \d\.\d kW is electricity\. .*The last 24 hours took \d\.\d kW at [-−]?\d+\.\d °C, (\d\.\d kW (more|less) than|as) usual\.$/);
    assert.ok(await page.locator('#land').isVisible() && await page.locator('#k-loss-rate').isHidden());
    assert.doesNotMatch(await page.locator('#s-house').innerText(), /W\/K/);
    // The house, its pipe, the last 24 hours and the figures go along with the time bar.
    const seen = async () => [await page.locator('#house-mark').getAttribute('transform'), await page.locator('#pipe-air').getAttribute('d'), plain(await text(page, 'house-now')), await text(page, 'house-note'), await page.locator('#last-heat').getAttribute('d'), plain(await text(page, 'house-more'))];
    const [mark, pipe, now, note, last, more] = await seen();
    assert.match(now, /°C now$/);
    // The temperature stands on the axis, clear of the hill, its lines and the other degrees.
    const axis = async (one) => one.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const root = window.card.shadowRoot;
      const [chip, words, land, power] = ['house-chip', 'house-now', 'land', 'pipe-power'].map((id) => box(root.getElementById(id)));
      const shown = [...root.querySelectorAll('#scene-all .degree')].filter((el) => getComputedStyle(el).display !== 'none').map(box);
      return { chip, words, land, power, degrees: shown.length, apart: shown.every((d) => d.right < chip.left - 3 || d.left > chip.right + 3) };
    });
    const spot = await axis(page);
    assert.ok(spot.apart && spot.degrees >= 3, JSON.stringify(spot));
    assert.ok(spot.chip.top >= spot.power.bottom - 1 && spot.chip.bottom <= spot.land.bottom && spot.chip.left >= spot.land.left && spot.chip.right <= spot.land.right, JSON.stringify(spot));
    assert.ok(spot.words.left > spot.chip.left + 3 && spot.words.right < spot.chip.right - 3, JSON.stringify(spot));
    const [, across, up] = mark.match(/^translate\(([\d.]+) ([\d.]+)\)/);
    assert.ok(pipe.startsWith(`M${across} `) && pipe.endsWith(`V${up}`), `${mark} ${pipe}`);
    // The dots move while it heats the house.
    assert.ok(await page.locator('#house-dots').evaluate((el) => getComputedStyle(el).display === 'inline' && getComputedStyle(el).animationName === 'run'));
    await lookBack(page, 60 * 20 + 5);
    const then = await seen();
    assert.match(then[2], /°C at \d\d:\d\d$/);
    assert.ok(then.every((part, i) => part !== [mark, pipe, now, note, last, more][i]), JSON.stringify(then));
    assert.match(then[5], /The 24 hours until \d\d:\d\d took /);
    await page.locator('#live').click();
    await page.waitForTimeout(80);
    assert.deepEqual(await seen(), [mark, pipe, now, note, last, more]);
    // The label follows the pointer and stays inside.
    await page.locator('#land').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    for (const [x, y] of [[0.01, 0.5], [0.42, 0.05], [0.99, 0.95]]) {
      const box = await page.locator('#land').boundingBox();
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      await page.waitForTimeout(40);
      assert.match(plain(await text(page, 'house-tip')), /^\d\.\d kWon average at [-−]?\d+\.\d °C\d\.\d kW from outside air\d\.\d kW of electricity(an estimate|(days: \d\.\d to \d\.\d kW)?last on (\d+ \w+|\w+ \d+))$/);
      const at = await page.locator('#house-tip').boundingBox();
      assert.ok(at.x >= box.x - 1 && at.x + at.width <= box.x + box.width + 1 && at.y >= box.y - 1 && at.y + at.height <= box.y + box.height + 1, JSON.stringify([x, y, at, box]));
    }
    // The hill fills the block, and the words in it stay inside.
    const [land, scene] = await page.evaluate(() => ['land', 'scene-all'].map((id) => window.card.shadowRoot.getElementById(id).getBoundingClientRect().toJSON()));
    assert.ok(land.height === 440 && scene.bottom > land.bottom - 12 && scene.bottom <= land.bottom + 1, JSON.stringify([land, scene]));
    // Not over the figures in the corner, which leave the hill free.
    const figs = await page.locator('#figs').boundingBox();
    await page.mouse.move(figs.x + 60, figs.y + 30);
    await page.waitForTimeout(40);
    assert.ok(await page.locator('#house-tip').isHidden());
    await page.mouse.move(5, 5);
    await page.waitForTimeout(60);
    assert.ok(await page.locator('#house-tip').isHidden() && await page.locator('#house-cross').isHidden());
    await page.context().close();

    const room = 'sensor.room_temperature';
    const inside = { ...moment('plus: Heating'), [room]: { state: '20.1', attributes: { unit_of_measurement: '°C' } } };
    const warm = await open(inside, { width: 1000, history: DAY, config: { room_temperature: room } });
    await toHouse(warm);
    await toDots(warm);
    assert.match(plain(await text(warm, 'k-loss-rate-value')), /^[1-4]\d[05] W\/K$/);
    assert.match(await text(warm, 'k-loss-rate-note'), /for each degree between inside and outside/);
    // One question for both graphs, with the room in it.
    const asked = await warm.evaluate(() => window.averaged.filter((q) => q.period === 'hour').map((q) => q.statistic_ids));
    assert.ok(asked.length === 1 && asked[0].includes(room), JSON.stringify(asked));
    await warm.locator('#k-loss-rate').click();
    assert.deepEqual(await warm.evaluate(() => window.events), [room]);
    await warm.context().close();

    // A sensor of which there are no averages, or that is not there.
    for (const [id, states] of [['sensor.new', { ...inside, 'sensor.new': { state: '20', attributes: {} } }], ['sensor.gone', inside]]) {
      const without = await open(states, { history: DAY, config: { room_temperature: id } });
      await toHouse(without);
      assert.ok(await without.locator('#k-loss-rate').isHidden() && await without.locator('#land').isVisible());
      assert.match(await text(without, 'house-about'), new RegExp(`no averages of ${id} yet, so the heat per degree \\(W/K\\) is not known\\.$`));
      await without.context().close();
    }
  },
  async 'the frost curve and the dots follow the bar'() {
    const page = await open(moment('plus: Heating frost'), { width: 1000, history: DAY });
    await page.evaluate(() => window.card.shadowRoot.getElementById('s-frost').scrollIntoView());
    await page.waitForTimeout(250);
    const at = () => page.evaluate(() => { const el = window.card.shadowRoot.getElementById('f-at'); return [getComputedStyle(el).display !== 'none', Math.round(parseFloat(el.getAttribute('d').slice(1)))]; });
    assert.ok(await page.locator('#curve').isVisible());
    assert.match(await page.locator('#f-line').getAttribute('d'), /^M\d/);
    assert.match(await page.locator('#f-bands').getAttribute('d'), /^M50\d\.\d 0H51\d/);
    assert.equal((await at())[0], false);
    await toDots(page);
    const ring = page.locator('#spots circle[r="8"]');
    assert.equal(await ring.count(), 0);
    // The line shows the temperature outside: now, or at the moment you look at.
    const line = async () => [Number((await page.locator('#oat').getAttribute('d')).match(/^M(\d+\.\d) 20V\d+$/)[1]), (await text(page, 'oat-text')).replace(/\s/g, ' ')];
    const [here, says] = await line();
    assert.match(says, /^[-−]?\d+\.\d °C now$/);
    const ago = 60 * 20 + 5;
    await lookBack(page, ago);
    assert.deepEqual(await at(), [true, 1440 - ago]);
    const [there, said] = await line();
    assert.match(said, /^[-−]?\d+\.\d °C at \d\d:\d\d$/);
    assert.ok(there !== here && there >= 24);
    assert.ok(await ring.count() <= 1);
    let rings = 0;
    for (const hours of [15, 16, 17, 18]) { await lookBack(page, hours * 60); rings += await ring.count(); }
    assert.ok(rings >= 2, `${rings} rings`);
    await page.locator('#live').click();
    await page.waitForTimeout(80);
    assert.deepEqual([(await at())[0], await ring.count()], [false, 0]);
    assert.deepEqual(await line(), [here, says]);
    await page.context().close();
  },
  async 'without enough averages it says so'() {
    const young = await open(moment('plus: Heating'), { history: DAY, days: 0 });
    await toDots(young);
    assert.match(await text(young, 'eff-note'), /once Home Assistant has statistics of ten hours/);
    assert.ok(await young.locator('#plot').isHidden());
    assert.match(await text(young, 'house-note'), /after about a week of heating/);
    assert.ok(await young.locator('#land').isHidden() && await young.locator('#house-value').isHidden());
    await young.context().close();
    const none = await open(moment('plus: Heating'), { history: 'broken' });
    await toDots(none);
    assert.match(await text(none, 'eff-note'), /can't be loaded now/);
    // Not again and again.
    await none.waitForTimeout(300);
    assert.equal(await none.evaluate(() => window.averaged.length), 2);
    assert.equal(await text(none, 'now'), 'Heating');
    await none.context().close();
  },
  async 'the graphs and the frost curve fit, at any width'() {
    const wrong = [];
    await Promise.all(['°C', '°F'].map(async (temperature) => {
      const page = await open(moment('plus: Heating frost'), { width: 296, history: DAY, extra: { config: { unit_system: { temperature } } } });
      await toDots(page);
      for (const width of [296, 320, 342, 366, 480, 600, 760, 899, 900, 1000, 1240]) {
        await page.setViewportSize({ width: width + 24, height: 900 });
        await page.waitForTimeout(90);
        assert.ok(await page.locator('#spots circle').count() > 700);
        for (const hit of await spills(page)) wrong.push(`${width} px, ${temperature}: ${hit}`);
        for (const hit of await collisions(page)) wrong.push(`${width} px, ${temperature}: ${hit}`);
      }
      await page.context().close();
    }));
    assert.deepEqual(wrong, []);
  },
  async 'without history the card still works'() {
    const none = await open(moment('plus: Heating'), { history: 'broken' });
    assert.match(await text(none, 'clock-note'), /no history/);
    assert.ok(await none.locator('#play').isDisabled());
    assert.equal(await text(none, 'now'), 'Heating');
    await none.context().close();
    const lost = await open(moment('plus: Heating'), { history: DAY });
    await lost.evaluate(() => { window.offline = true; });
    await lookBack(lost, 930);
    assert.match(await text(lost, 'clock-note'), /can't be loaded/);
    await lost.waitForTimeout(300);
    assert.equal(await lost.evaluate(() => window.asked.length), 2);
    await lost.evaluate(() => { window.offline = false; });
    await lookBack(lost, 929);
    assert.equal(await text(lost, 'now'), 'Defrosting');
    await lost.context().close();
  },
  async 'every id is used once'() {
    const page = await open(moment('plus: Heating'));
    assert.deepEqual(await page.evaluate(() => { const ids = [...window.card.shadowRoot.querySelectorAll('[id]')].map((el) => el.id); return ids.filter((id, i) => ids.indexOf(id) !== i); }), []);
    await page.context().close();
  },
  async 'the time bar fits, also with AM and PM'() {
    const wrong = [];
    await Promise.all(['12', '24'].map(async (time_format) => {
      const page = await open(moment('plus: Heating'), { width: 296, history: DAY, extra: { locale: { language: 'en', number_format: 'language', time_format, time_zone: 'local' } } });
      for (const width of [296, 320, 342, 366, 480, 599, 640, 1000, 1240]) {
        await page.setViewportSize({ width: width + 24, height: 900 });
        for (const ago of [0, 200, 290, 640, 930, 1300]) {
          await lookBack(page, ago);
          for (const hit of await collisions(page)) wrong.push(`${width} px, ${time_format} h, ${ago} min ago: ${hit}`);
        }
      }
      await page.context().close();
    }));
    assert.deepEqual(wrong, []);
  },
  async 'only the chosen sections are shown'() {
    const page = await open(moment('plus: Heating'), { config: { sections: ['numbers', 'circuit'] } });
    const shown = await page.evaluate(() => [...window.card.shadowRoot.querySelectorAll('ha-card')].filter((el) => el.getBoundingClientRect().height > 0).map((el) => el.id));
    assert.deepEqual(shown, ['s-numbers', 's-circuit']);
    assert.deepEqual(await collisions(page), []);
    await page.context().close();
    // The frost curve shows the defrosts, also without the time bar.
    const frost = await open(moment('plus: Heating frost'), { config: { sections: ['frost'] }, history: DAY });
    assert.match(await frost.locator('#f-bands').getAttribute('d'), /^M50\d\.\d 0H51\d/);
    assert.deepEqual(await frost.evaluate(() => [window.asked.length, window.averaged.length]), [1, 1]);
    await frost.context().close();
  },
  async 'it follows the sensors, and ignores the rest of the house'() {
    const page = await open(moment('plus: Heating'));
    assert.equal(await text(page, 'now'), 'Heating');
    const drawn = await page.evaluate(async ([states]) => {
      let count = 0;
      const draw = window.card._draw.bind(window.card);
      window.card._draw = () => { count += 1; draw(); };
      const { hass } = window.card;
      const wait = () => new Promise((done) => { setTimeout(done, 60); });
      for (let i = 0; i < 20; i += 1) window.card.hass = { ...hass, states: { ...hass.states, 'light.kitchen': { state: String(i) } } };
      await wait();
      const others = count;
      window.card.hass = { ...hass, states };
      await wait();
      return [others, count];
    }, [moment('plus: Defrosting 7')]);
    assert.deepEqual(drawn, [0, 1]);
    assert.equal(await text(page, 'now'), 'Defrosting');
    await page.context().close();
  },
  async 'without sensors it says what to do, and recovers when they appear'() {
    const page = await open({}, { config: { prefix: 'wrong' } });
    assert.match(await text(page, 'empty'), /start with sensor\.wrong_/);
    await page.evaluate(([states]) => { window.card.setConfig({ title: 'Heat pump' }); window.card.hass = { ...window.card.hass, states }; }, [moment('plus: Off')]);
    await page.waitForTimeout(100);
    assert.equal(await text(page, 'now'), 'Off');
    assert.equal(await text(page, 'title'), 'Heat pump');
    await page.context().close();
  },
  async 'an old firmware gets a notice, and a card that works'() {
    const states = moment('plus: Heating');
    const page = await open(states);
    assert.ok(await page.locator('#old').isHidden());
    for (const name of ['defrost_active', 'silent_mode_active']) {
      states[`sensor.arotherm_modbus_${name}`] = { state: '0.0', attributes: {} };
      delete states[`binary_sensor.arotherm_modbus_${name}`];
    }
    await page.evaluate((now) => { window.card.hass = { ...window.card.hass, states: now }; }, states);
    await page.waitForTimeout(100);
    assert.match(await text(page, 'old'), /v0\.11\.0 or newer, and yours is older/);
    assert.ok(await page.locator('#old').isVisible());
    assert.equal(await text(page, 'now'), 'Heating');
    await page.context().close();
  },
  async 'since when'() {
    const states = moment('plus: Heating');
    states['sensor.arotherm_modbus_status'].last_changed = new Date(Date.now() - 200000).toISOString();
    const page = await open(states);
    assert.match(await text(page, 'since'), /^Since (.*, )?\d\d:\d\d, 3 min$/);
    await page.context().close();
    states['sensor.arotherm_modbus_status'].last_changed = `${new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10)}T09:04:00Z`;
    const at = async (locale) => {
      const other = await open(states, { extra: { locale: { number_format: 'language', time_zone: 'server', ...locale } } });
      const got = await text(other, 'since');
      await other.context().close();
      return got.replace(/[\u202f\u00a0]/g, ' ');
    };
    assert.match(await at({ language: 'en', time_format: 'language' }), /, 9:04 AM, /);
    assert.match(await at({ language: 'nl', time_format: 'language' }), /, 09:04, /);
    assert.match(await at({ language: 'nl', time_format: '12' }), /, 9:04 a\.?m\.?, /i);
    assert.match(await at({ language: 'en', time_format: '24' }), /, 09:04, /);
  },
  async 'animation can be turned off'() {
    const running = (page) => page.evaluate(() => window.card.shadowRoot.getAnimations().filter((a) => a.playState === 'running').length);
    const on = await open(moment('plus: Heating'));
    const off = await open(moment('plus: Heating'), { config: { animation: false } });
    assert.ok(await running(on) > 5);
    assert.equal(await running(off), 0);
    await on.context().close();
    await off.context().close();
  },
};

// ONLY=text runs the tests with that text in their name, PART=2/3 every third test.
const only = process.env.ONLY;
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number);
let failed = 0;
for (const [i, [name, run]] of Object.entries(tests).entries()) {
  if ((only && !name.includes(only)) || i % parts !== part - 1) continue;
  try { await run(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message.slice(0, 2500)}`); }
}
if (errors.length) { failed += 1; console.log('FAIL errors in the browser\n    ', [...new Set(errors)].join('\n     ')); }
if (out) {
  for (const [name, width, dark] of [['plus: Heating frost', 1200], ['plus: Defrosting 7', 1000, true], ['plus: Hot water', 366], ['plus: Off', 366, true], ['split-plus: Heating', 700], ['plus: Fault', 480]]) {
    const page = await open(moment(name), { width, dark, history: DAY });
    await toDots(page);
    await page.locator(TAG).screenshot({ path: join(out, `${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`) });
    await page.context().close();
  }
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
