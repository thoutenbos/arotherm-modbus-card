// The real card in a real browser, with a stand-in for Home Assistant.
//   node tests/browser_test.mjs [folder for screenshots]
// Needs playwright: npm install, then npx playwright install chromium.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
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

/** history: a list like DAY, or 'broken'. Without it the bar stays hidden. */
async function open(states, { width = 480, dark = false, config = {}, extra, history } = {}) {
  const context = await browser.newContext({ viewport: { width: width + 24, height: 900 }, deviceScaleFactor: out ? 2 : 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('http://card.test/**', (route) => (route.request().url().endsWith('.js')
    ? route.fulfill({ contentType: 'text/javascript', body: readFileSync(cardPath) })
    : route.fulfill({ contentType: 'text/html', body: PAGE })));
  await page.goto('http://card.test/');
  await page.evaluate(async ([type, style, hass, cfg, past]) => {
    document.documentElement.style.cssText = style;
    window.asked = [];
    // Answers like Home Assistant: only changes, and first the state at the start.
    if (past) {
      const start = Date.now();
      hass.callWS = async (query) => {
        window.asked.push(query);
        await new Promise((done) => { setTimeout(done, 40); });
        if (past === 'broken' || window.offline) throw new Error('no history');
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
  }, [TAG, dark ? DARK : LIGHT, hassOf(states, extra), config, Array.isArray(history) ? history.map(([ago, name]) => [ago, moment(name)]) : history]);
  await page.waitForTimeout(history ? 250 : 150);
  return page;
}
const text = (page, id) => page.evaluate((i) => window.card.shadowRoot.getElementById(i).textContent, id);
const moment = (name) => toStates(data, data.moments[name]);
const lookBack = async (page, minutes) => {
  await page.locator('#slider').evaluate((el, ago) => { el.value = 1440 - ago; el.dispatchEvent(new Event('input')); }, minutes);
  await page.waitForTimeout(350);
};

/** Labels and part names that run into each other, over a pipe or out of the card. */
const collisions = (page) => page.evaluate(() => {
  const root = window.card.shadowRoot;
  const edge = root.getElementById('stage').getBoundingClientRect();
  const boxes = [];
  for (const el of root.querySelectorAll('.value > *, .hot')) {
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
  const solid = [...root.querySelectorAll('#coil, #hx, #comp, #fan-ring, #home')].map((el) => [el.id, el.getBoundingClientRect()]);
  for (const el of root.querySelectorAll('.hot')) {
    const range = document.createRange();
    range.selectNodeContents(el);
    for (const r of range.getClientRects()) for (const [id, q] of solid) if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2) found.push(`${el.textContent} is behind ${id}`);
  }
  // The time bar: the clock beside the buttons, and the hours under the bar.
  const inBar = [...root.querySelectorAll('#clock, .keys button, .ticks span')].filter((el) => el.getClientRects().length).map((el) => [el.id || el.textContent, el.getBoundingClientRect(), el.scrollWidth > el.clientWidth + 1]);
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
    const names = ['plus: Heating frost', 'plus: Defrosting 7', 'plus: Hot water', 'plus: Off', 'split-plus: Defrosting 7'];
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
    const wrong = await page.evaluate(() => [...window.card.shadowRoot.querySelectorAll('.value, .kpi, .row, #water')].filter((el) => !el.closest('[hidden]')).flatMap((el) => {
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
    await page.locator('#play').click();
    assert.equal(await page.locator('#play').getAttribute('aria-label'), 'Play');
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
    await page.context().close();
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

const only = process.env.ONLY;
let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  if (only && !name.includes(only)) continue;
  try { await run(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message.slice(0, 2500)}`); }
}
if (errors.length) { failed += 1; console.log('FAIL errors in the browser\n    ', [...new Set(errors)].join('\n     ')); }
if (out) {
  for (const [name, width, dark] of [['plus: Heating frost', 1200], ['plus: Defrosting 7', 1000, true], ['plus: Hot water', 366], ['plus: Off', 366, true], ['split-plus: Heating', 700], ['plus: Fault', 480]]) {
    const page = await open(moment(name), { width, dark, history: DAY });
    await page.locator(TAG).screenshot({ path: join(out, `${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`) });
    await page.context().close();
  }
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
