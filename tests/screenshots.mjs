// Makes the pictures in the README, of a made-up home (see home.mjs):
//   node tests/screenshots.mjs [name …]
// The moving one, replay.gif, needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { answer } from './averages.mjs';
import { averagesOf, home, NOW, statesOf } from './home.mjs';
import { cardPath, toStates } from './test_card.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const images = join(here, '..', 'images');
const recorded = JSON.parse(readFileSync(join(here, 'states.json'), 'utf8'));
const moment = (name) => toStates(recorded, recorded.moments[name]);

const minutes = home();
const averages = averagesOf(minutes);
const live = statesOf(minutes.at(-1), moment);
live['sensor.arotherm_modbus_status'].last_changed = new Date(NOW - minutes.at(-1).since * 60000).toISOString();
live['sensor.room_temperature'] = { state: '20.4', attributes: { unit_of_measurement: '°C' } };
averages.hour['sensor.room_temperature'] = averages.hour['sensor.arotherm_modbus_air_inlet_temp'].map((row, i) => ({ ...row, mean: 20.5 - 0.03 * row.mean + 0.4 * Math.sin(i / 19) }));

/** The changes of every sensor in the last day, in the form of Home Assistant's history. */
const history = {};
for (const m of minutes.slice(-1500)) {
  for (const [id, { state }] of Object.entries(statesOf(m, moment))) {
    const rows = (history[id] ??= []);
    if (rows.at(-1)?.s !== state) rows.push({ s: state, lu: m.time / 1000 });
  }
}

const font = (file) => `data:font/woff2;base64,${readFileSync(join(here, '..', 'node_modules', '@fontsource-variable', 'roboto', 'files', file)).toString('base64')}`;
const FONT = `@font-face{font-family:Roboto;font-weight:100 900;src:url(${font('roboto-latin-wght-normal.woff2')})}@font-face{font-family:Roboto;font-weight:100 900;src:url(${font('roboto-math-wght-normal.woff2')});unicode-range:U+0302-0303,U+0394,U+2190-21FF,U+2200-22FF}`;
const LIGHT = '--primary-text-color:#141414;--secondary-text-color:#5e5e5e;--divider-color:#e0e0e0;--card-background-color:#fff;--page:#fafafa';
const DARK = '--primary-text-color:#e1e1e1;--secondary-text-color:#9b9b9b;--divider-color:#3a3a3a;--card-background-color:#1c1c1c;--page:#111';
const PAGE = `<!doctype html><meta charset="utf-8"><style>${FONT}body{margin:0;padding:16px;background:var(--page);font:14px/1.4 Roboto,sans-serif}</style><div id="at"></div>
<script>customElements.define('ha-card', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;background:var(--card-background-color);border-radius:12px;border:1px solid var(--divider-color)}</style><slot></slot>'; } });</script>`;

const browser = await chromium.launch();

/** The card in a page, at a time of the last day if `at` is given. */
async function open({ width, style = LIGHT, at, sections, scale = 2, animation = false, room = false }) {
  const context = await browser.newContext({ viewport: { width: width + 32, height: 900 }, deviceScaleFactor: scale, timezoneId: 'Europe/Berlin' });
  const page = await context.newPage();
  page.on('pageerror', (error) => { throw error; });
  await page.route('http://card.test/**', (route) => (route.request().url().endsWith('.js')
    ? route.fulfill({ contentType: 'text/javascript', body: readFileSync(cardPath) })
    : route.fulfill({ contentType: 'text/html', body: PAGE })));
  await page.clock.install({ time: new Date(NOW) });
  await page.goto('http://card.test/');
  await page.evaluate(async ([css, past, states, config, averaged, reply]) => {
    const answered = new Function(`return ${reply}`)();
    document.documentElement.style.cssText = css;
    await document.fonts.load('400 14px Roboto');
    await import('/card.js');
    const callWS = async (query) => {
      if (query.type === 'recorder/statistics_during_period') return answered(averaged, query);
      const [from, to] = [Date.parse(query.start_time) / 1000, Date.parse(query.end_time) / 1000];
      const rows = (id) => {
        const before = past[id].filter((row) => row.lu <= from).at(-1);
        return [...(before ? [{ ...before, lu: from }] : []), ...past[id].filter((row) => row.lu > from && row.lu <= to)];
      };
      return Object.fromEntries(query.entity_ids.filter((id) => past[id]).map((id) => [id, rows(id)]));
    };
    window.card = document.createElement('arotherm-modbus-card');
    window.card.setConfig(config);
    document.getElementById('at').append(window.card);
    window.card.hass = { states, callWS, locale: { language: 'en', number_format: 'language', time_format: '24' }, config: { unit_system: { temperature: '°C' } } };
  }, [style, history, live, { animation, ...(sections && { sections }), ...(room && { room_temperature: 'sensor.room_temperature' }) }, averages, answer.toString()]);
  const settle = async () => {
    await page.clock.runFor(500);
    await page.waitForTimeout(300);
    await page.clock.runFor(300);
  };
  await settle();
  if (at) {
    await page.evaluate((time) => window.card._go(time), at);
    await settle();
    await settle();
  }
  // The last blocks load when they come near.
  for (const id of ['s-frost', 's-efficiency', 's-house']) {
    await page.evaluate((block) => window.card.shadowRoot.getElementById(block).scrollIntoView(), id);
    await page.waitForTimeout(100);
    await page.clock.runFor(300);
  }
  // The time bar stays in view while looking back, and would cover the part below it.
  await page.evaluate(() => { window.card.shadowRoot.querySelector('#s-time').style.position = 'static'; });
  return page;
}

/** A minute of the last day: the nth of a kind, `into` it. */
const during = (kind, n, into) => minutes.slice(-1430).filter((m) => m.kind === kind && m.since === into)[n].time;

const PICTURES = {
  overview: { width: 1000, room: true },
  efficiency: { width: 1000, only: '#s-efficiency' },
  house: { width: 1000, only: '#s-house', room: true },
  frost: { width: 1000, only: '#s-frost' },
  defrost: { width: 1000, style: DARK, at: during('Defrosting', 1, 4), sections: ['time', 'status', 'temperatures', 'running', 'circuit'], without: 's-time' },
  phone: { width: 366, at: during('Hot water', 0, 25), sections: ['time', 'numbers', 'status'] },
  'phone-circuit': { width: 366, at: during('Hot water', 0, 25), only: '#s-circuit' },
};

/** The banner: the energy flow of the card, drawn large, with the card in the middle of it. */
async function banner(name, dark) {
  const style = dark ? DARK : LIGHT;
  const [wide, phone] = await Promise.all([open({ width: 1000, style }), open({ width: 366, style, sections: ['time', 'efficiency'] })]);
  const picture = async (page, only) => `data:image/png;base64,${(await page.locator(only).screenshot()).toString('base64')}`;
  const [circuit, dots] = await Promise.all([picture(wide, '#s-circuit'), picture(phone, 'body')]);
  const [ink, soft, page, line, box] = dark ? ['#f2f2f2', '#a6a6a6', '#111', '#3a3a3a', '#1c1c1c'] : ['#141414', '#5e5e5e', '#fafafa', '#dcdcdc', '#fff'];
  const band = (d, colour, width) => `<path d="${d}" stroke="${colour}" stroke-width="${width}"/><path d="${d}" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 33"/>`;
  const context = await browser.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 2 });
  const canvas = await context.newPage();
  await canvas.setContent(`<!doctype html><meta charset="utf-8"><style>${FONT}
*{box-sizing:border-box;margin:0}body{width:1280px;height:640px;overflow:hidden;position:relative;background:${page};color:${ink};font-family:Roboto,sans-serif}
svg{position:absolute;inset:0}h1{position:absolute;left:64px;top:44px;font-size:46px;line-height:1.1;font-weight:750;letter-spacing:-.022em}p{position:absolute;left:66px;top:104px;font-size:21px;color:${soft}}
.card,.phone{position:absolute;box-shadow:0 18px 50px rgb(0 0 0/${dark ? 0.6 : 0.2})}.card{left:196px;top:178px;width:716px;border-radius:12px;display:block}
.phone{left:952px;top:120px;width:236px;height:490px;border-radius:34px;border:8px solid ${dark ? '#3c3c3c' : '#141414'};background:${page};overflow:hidden}.phone img{display:block;width:100%;margin-top:10px}</style>
<svg viewBox="0 0 1280 640" fill="none">${band('M-20 330C90 330 130 380 260 380', '#5b9bdd', 118)}${band('M-20 520C90 520 130 459 260 459', '#f2a600', 40)}${band('M860 398H1320', '#f47230', 158)}</svg>
<h1>See what your heat pump is doing, and why</h1><p>aroTHERM Modbus card for Home Assistant</p>
<img class="card" src="${circuit}"><div class="phone"><img src="${dots}"></div>`);
  await canvas.evaluate(() => document.fonts.ready);
  await canvas.screenshot({ path: join(images, `${name}.png`) });
  await Promise.all([wide, phone, canvas].map((one) => one.context().close()));
}

/** The last day in a quarter of a minute, slower where the circuit turns round. */
async function replay(name) {
  const times = [];
  for (let i = minutes.length - 1425; i < minutes.length - 1;) {
    const near = minutes.slice(Math.max(0, i - 3), i + 6).some((m) => m.kind === 'Defrosting');
    times.push(minutes[Math.floor(i)].time + (i % 1) * 60000);
    i += near ? 0.5 : 7;
  }
  times.push(...Array(30).fill(null));
  const folder = mkdtempSync(join(tmpdir(), 'replay-'));
  const file = (i) => join(folder, `${String(i).padStart(4, '0')}.png`);
  const part = Math.ceil(times.length / 4);
  await Promise.all([0, 1, 2, 3].map(async (n) => {
    const page = await open({ width: 760, sections: ['time', 'numbers'], scale: 1, animation: true });
    const [from, to] = [n * part, Math.min(times.length, (n + 1) * part)];
    for (let i = from; i < to; i += 1) {
      await page.evaluate((time) => window.card._go(time), times[i]);
      // The first frame of each hour waits for its history.
      do {
        await page.clock.runFor(60);
        await page.evaluate(() => Promise.resolve());
      } while (await page.evaluate(() => window.card._waiting));
      // The dots move by the clock of the browser, so they are put in place for each frame.
      await page.evaluate((at) => window.card.shadowRoot.getAnimations().forEach((one) => { one.pause(); one.currentTime = at; }), i * 50);
      // One size for all: at rest, the card has a line more.
      await page.screenshot({ path: file(i), clip: { x: 0, y: 0, width: 792, height: 688 } });
    }
    await page.context().close();
  }));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '20', '-i', join(folder, '%04d.png'),
    '-vf', 'split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', join(images, `${name}.gif`)]);
  rmSync(folder, { recursive: true });
  console.log(`${name}: ${times.length} frames`);
}

const wanted = process.argv.slice(2);
const make = (name) => !wanted.length || wanted.includes(name);
await Promise.all([
  ...Object.entries(PICTURES).filter(([name]) => make(name)).map(async ([name, { only = 'body', without, ...options }]) => {
    const page = await open(options);
    if (without) await page.evaluate((id) => { window.card.shadowRoot.getElementById(id).style.display = 'none'; }, without);
    await page.locator(only).screenshot({ path: join(images, `${name}.png`) });
    await page.context().close();
  }),
  make('banner') && banner('banner', false),
  make('banner-dark') && banner('banner-dark', true),
]);
if (make('replay')) await replay('replay');
await browser.close();
