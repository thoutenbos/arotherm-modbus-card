// Makes the pictures in the README from made-up readings:
//   node tests/screenshots.mjs
// The day and the numbers are invented, so they show nobody's household.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { cardPath, toStates } from './test_card.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(here, 'states.json'), 'utf8'));
const moment = (name) => toStates(data, data.moments[name]);

const clock = (h, m = 0) => h * 60 + m; // minutes since midnight; the day before is negative
const YESTERDAY = -1440;
const NOW = clock(15);
const DAY = [
  [YESTERDAY + clock(15), 'Heating'], [YESTERDAY + clock(18), 'Heating frost'], [YESTERDAY + clock(18, 40), 'Defrosting 7'], [YESTERDAY + clock(18, 48), 'Heating'],
  [YESTERDAY + clock(20), 'Hot water'], [YESTERDAY + clock(20, 50), 'Heating'], [YESTERDAY + clock(23), 'Off'],
  [clock(2), 'Heating'], [clock(3, 20), 'Heating frost'], [clock(4), 'Defrosting 7'], [clock(4, 8), 'Heating'], [clock(5, 50), 'Heating frost'], [clock(6, 30), 'Defrosting 7'], [clock(6, 38), 'Heating'],
  [clock(8), 'Hot water'], [clock(8, 45), 'Heating'], [clock(11), 'Off'], [clock(13), 'Heating'],
];

/** One of the recorded moments, with round numbers that belong together. */
const invent = (name, numbers) => {
  const states = moment(`plus: ${name}`);
  for (const [key, value] of Object.entries(numbers)) {
    const id = `sensor.arotherm_modbus_${key}`;
    if (!states[id]) throw new Error(`no ${id}`);
    states[id].state = String(value);
  }
  return states;
};
const PAST = Object.fromEntries([...new Set(DAY.map(([, name]) => name))].map((name) => [name, moment(`plus: ${name}`)]));
PAST['Defrosting 7'] = invent('Defrosting 7', {
  outside_temp: 1, air_inlet_temp: 0.5, flow_temp: 27, return_temp: 31, building_circuit_flow: 1100, building_circuit_flow_split: 1100, building_circuit_flow_target: 1200, building_pump_power: 100,
  heat_output: 5100, electric_power_consumption: 1400, mains_current: 6.1, compressor_speed: 80, compressor_speed_target: 80,
});
PAST['Hot water'] = invent('Hot water', {
  outside_temp: 1, air_inlet_temp: 0.5, flow_temp: 48, return_temp: 43, building_circuit_flow: 1200, building_circuit_flow_split: 1200, building_circuit_flow_target: 1200, building_pump_power: 100,
  heat_output: 7000, electric_power_consumption: 2200, heat_pump_cop: 3.2, mains_current: 9.6, water_pressure: 1.6, compressor_speed: 60, compressor_speed_target: 60, compressor_speed_command: 60, fan1_speed: 640, fan_speed_target: 640,
  condensing_temp: 50, condenser_outlet_temp: 45.5, high_pressure: 16.8, evaporating_temp: -7, low_pressure: 2.8, eev_outlet_temp: -6, compressor_inlet_temp: -6, compressor_outlet_temp: 68, subcooling: 4.5, superheat: 1, eev_position: 124,
});
const HEATING = invent('Heating frost', {
  outside_temp: 2, air_inlet_temp: 1.5, flow_temp: 35, return_temp: 30, requested_flow_temp: 35, building_circuit_flow: 800, building_circuit_flow_split: 800, building_circuit_flow_target: 800, building_pump_power: 62,
  heat_output: 4600, electric_power_consumption: 1150, heat_pump_cop: 4, mains_current: 5, water_pressure: 1.6, compressor_speed: 52, compressor_speed_target: 52, compressor_speed_command: 52, fan1_speed: 580, fan_speed_target: 580,
  condensing_temp: 36.5, condenser_outlet_temp: 32, high_pressure: 11.7, evaporating_temp: -5, low_pressure: 3, eev_outlet_temp: -4, compressor_inlet_temp: -4, compressor_outlet_temp: 52, subcooling: 4.5, superheat: 1, eev_position: 118,
  defrost_capacity_loss: 7.5, defrost_capacity_loss_threshold: 15, defrost_temp_difference_threshold: 17, time_since_defrost: 30120,
});

const LIGHT = '--primary-text-color:#141414;--secondary-text-color:#5e5e5e;--divider-color:#e0e0e0;--card-background-color:#fff;--page:#fafafa';
const DARK = '--primary-text-color:#e1e1e1;--secondary-text-color:#9b9b9b;--divider-color:#3a3a3a;--card-background-color:#1c1c1c;--page:#111';
const PAGE = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:16px;background:var(--page);font:14px/1.4 Roboto,"Noto Sans",sans-serif}</style><div id="at"></div>
<script>customElements.define('ha-card', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;background:var(--card-background-color);border-radius:12px;border:1px solid var(--divider-color)}</style><slot></slot>'; } });</script>`;
const PICTURES = {
  overview: { width: 1000, style: LIGHT },
  defrost: { width: 1000, style: DARK, back: NOW - clock(6, 34), sections: ['time', 'numbers', 'circuit'] },
  phone: { width: 366, style: LIGHT, back: NOW - clock(8, 20), sections: ['time', 'numbers', 'status'] },
  'phone-circuit': { width: 366, style: LIGHT, back: NOW - clock(8, 20), only: '#s-circuit' },
};

const browser = await chromium.launch();
await Promise.all(Object.entries(PICTURES).map(async ([name, { width, style, back, sections, only = 'body' }]) => {
  const context = await browser.newContext({ viewport: { width: width + 32, height: 900 }, deviceScaleFactor: 2, timezoneId: 'Europe/Berlin' });
  const page = await context.newPage();
  page.on('pageerror', (error) => { throw error; });
  await page.route('http://card.test/**', (route) => (route.request().url().endsWith('.js')
    ? route.fulfill({ contentType: 'text/javascript', body: readFileSync(cardPath) })
    : route.fulfill({ contentType: 'text/html', body: PAGE })));
  await page.clock.install({ time: new Date('2027-01-15T15:00:00+01:00') });
  await page.goto('http://card.test/');
  await page.evaluate(async ([css, plan, live, config]) => {
    document.documentElement.style.cssText = css;
    await import('/card.js');
    const history = plan.map(([ago, states]) => [Date.now() - ago * 60000, states]);
    for (const state of Object.values(live)) state.last_changed = new Date(Date.now() - 72 * 60000).toISOString();
    const callWS = async (query) => {
      const [from, to] = [Date.parse(query.start_time), Date.parse(query.end_time)];
      const answer = {};
      for (const id of query.entity_ids) {
        const rows = [];
        for (const [time, states] of history) {
          if (time > to || !states[id]) continue;
          if (time <= from) rows.length = 0;
          if (states[id].state !== rows.at(-1)?.s) rows.push({ s: states[id].state, lu: Math.max(time, from) / 1000 });
        }
        if (rows.length) answer[id] = rows;
      }
      return answer;
    };
    window.card = document.createElement('arotherm-modbus-card');
    window.card.setConfig({ animation: false, ...config });
    document.getElementById('at').append(window.card);
    window.card.hass = { states: live, callWS, locale: { language: 'en', number_format: 'language', time_format: '24' }, config: { unit_system: { temperature: '°C' } } };
  }, [style, DAY.map(([at, state]) => [NOW - at, PAST[state]]), HEATING, sections ? { sections } : {}]);
  await page.clock.runFor(500);
  await page.waitForTimeout(400);
  if (back) {
    await page.evaluate((ago) => window.card._go(Date.now() - ago * 60000), back);
    await page.clock.runFor(500);
    await page.waitForTimeout(400);
    await page.clock.runFor(500);
  }
  // The time bar stays in view while looking back, and would cover the part below it.
  if (only !== 'body') await page.evaluate(() => { window.card.shadowRoot.querySelector('#s-time').style.position = 'static'; });
  await page.locator(only).screenshot({ path: join(here, '..', 'images', `${name}.png`) });
  await context.close();
}));
await browser.close();
