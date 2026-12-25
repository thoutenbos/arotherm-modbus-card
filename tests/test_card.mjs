// Tests for the card's logic. Needs only node 20 or later:
//   node tests/test_card.mjs
//   node tests/test_card.mjs --example FILE   also checks the sensor names in the
//                                             firmware's arotherm-modbus.yaml
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answer, hourly, recent } from './averages.mjs';
import { homes, simulate } from './homes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const cardPath = join(here, '..', 'dist', 'arotherm-modbus-card.js');
const card = await import(cardPath);
const {
  ENTITIES, FIRMWARE, PARTS, SECTIONS, VERSION, entityIds, isOldFirmware, findPrefix, unitsOf, readValues, interpret, explain, formatter, heatColour,
  numbers, statusRows, climb, running, frostPanel, drawing, partText, parseHistory, statesAt, timeline, tidy, blocks, clockOf, ArothermModbusCard,
  energyFlow, dayFlow, dayNumbers, dayTotals, heatPieces, heatBars, heatStrip, parseAverages, workingHours, houseDays, houseNeeds, houseText, lastDayText, landscape, lineThrough, frostLevels, frostCurve, efficiency, efficiencyText, axis, scatter, PICKS,
} = card;

/** Home Assistant's states for one row: [status, value per entity ID]. */
export function toStates({ ids, units }, [status, ...values]) {
  const states = {
    'sensor.arotherm_modbus_status': { state: status, attributes: {} },
    'binary_sensor.arotherm_modbus_bus_connected': { state: 'on', attributes: {} },
    'sensor.arotherm_modbus_fault': { state: status === 'Fault' ? 'F.9998 No communication between indoor and outdoor unit' : 'None', attributes: {} },
  };
  ids.forEach((id, i) => {
    const value = values[i];
    const state = value === null ? 'unknown' : id.startsWith('binary_sensor') ? (value ? 'on' : 'off') : String(value);
    states[id] = { state, attributes: units[i] ? { unit_of_measurement: units[i] } : {} };
  });
  // The example config works this one out itself, but not during a defrost.
  const of = (name) => Number(states[`sensor.arotherm_modbus_${name}`]?.state);
  const cop = of('compressor_speed') > 0 && states['binary_sensor.arotherm_modbus_defrost_sequence']?.state !== 'on' ? of('heat_output') / of('electric_power_consumption') : NaN;
  states['sensor.arotherm_modbus_heat_pump_cop'] = { state: cop > 0 ? cop.toFixed(2) : 'unknown', attributes: {} };
  return states;
}

const metric = formatter({ locale: { language: 'en' }, config: { unit_system: { temperature: '°C' } } });
const see = (states, f = metric) => {
  const m = interpret(readValues(states, entityIds('arotherm_modbus')));
  const widths = [240, 299, 342, 679, 680, 980];
  return {
    m, why: explain(m, f), numbers: numbers(m, f), status: statusRows(m, f), climb: [230, 326, 344, 1140].map((w) => climb(m, w, f)), running: running(m, f), frost: frostPanel(m, f),
    texts: PARTS.map((p) => partText(p, m, f)), draw: widths.map((w) => drawing(m, w, f)), flow: [262, 326, 658, 980].map((w) => energyFlow(m, w)),
  };
};
const broken = /NaN|undefined|null|Infinity|\[object/;
const check = ({ m, ...seen }, name) => {
  // Numbers become null in JSON when they are NaN, so look at the values too.
  JSON.stringify(seen, (key, value) => {
    if (typeof value === 'number') assert.ok(Number.isFinite(value), `${name}: ${key} is ${value}`);
    if (typeof value === 'string') assert.doesNotMatch(value, broken, `${name}: ${key}`);
    return value;
  });
};

const data = JSON.parse(readFileSync(join(here, 'states.json'), 'utf8'));
const moment = (name) => toStates(data, data.moments[name]);
const tests = {
  'every sensor the card reads is one the firmware has'() {
    const states = moment('plus: Heating');
    for (const id of Object.values(entityIds('arotherm_modbus'))) assert.ok(id in states, `${id} is not in states.json`);
  },
  'the changelog starts with this version'() {
    const [, latest] = readFileSync(join(here, '..', 'CHANGELOG.md'), 'utf8').match(/^## \[?v([0-9.]+)/m);
    assert.equal(latest, VERSION);
  },
  'the readme and hacs.json fit the card'() {
    const readme = readFileSync(join(here, '..', 'README.md'), 'utf8');
    assert.ok(readme.includes(FIRMWARE), `README.md does not name the firmware ${FIRMWARE}`);
    for (const name of Object.keys(SECTIONS)) assert.ok(readme.includes(`\`${name}\``), `README.md does not name the section ${name}`);
    for (const [, image] of readme.matchAll(/\((images\/[^)]+)\)/g)) assert.ok(existsSync(join(here, '..', image)), `${image} does not exist`);
    assert.ok(existsSync(join(here, '..', 'dist', JSON.parse(readFileSync(join(here, '..', 'hacs.json'), 'utf8')).filename)));
  },
  'an old firmware is recognised, and one that was just updated is not'() {
    const ids = entityIds('arotherm_modbus');
    const states = moment('plus: Heating');
    assert.equal(isOldFirmware(states, ids), false);
    // Left over from before the update: there, but dead.
    states['sensor.arotherm_modbus_defrost_active'] = { state: 'unavailable', attributes: {} };
    delete states[ids.defrost_active];
    assert.equal(isOldFirmware(states, ids), false);
    states['sensor.arotherm_modbus_defrost_active'].state = '0.0';
    assert.equal(isOldFirmware(states, ids), true);
    check(see(states), 'old firmware');
    // Someone who left these sensors out of their configuration is up to date.
    assert.equal(isOldFirmware({}, ids), false);
  },
  'the status agrees with the one worked out from the registers'() {
    for (const [name, row] of Object.entries(data.moments)) assert.equal(see(toStates(data, row)).m.status, row[0], name);
  },
  'no text or drawing holds a broken value'() {
    for (const [name, row] of Object.entries(data.moments)) check(see(toStates(data, row)), name);
  },
  'any one sensor may be missing'() {
    for (const name of ['plus: Heating frost', 'plus: Defrosting 7', 'split-plus: Hot water']) {
      for (const id of data.ids) {
        const states = moment(name);
        delete states[id];
        check(see(states), `${name} without ${id}`);
        states[id] = { state: 'unavailable', attributes: {} };
        check(see(states), `${name}, ${id} unavailable`);
      }
    }
  },
  'an ESP32 that is offline, and a silent bus'() {
    const states = moment('plus: Heating');
    states['binary_sensor.arotherm_modbus_bus_connected'].state = 'off';
    assert.match(see(states).why[0], /sniffer hears nothing/);
    for (const st of Object.values(states)) st.state = 'unavailable';
    const seen = see(states);
    check(seen, 'offline');
    assert.equal(seen.m.status, 'No data');
    assert.match(seen.why[0], /gets no values/);
  },
  'a fault says what it is, and what to do about it'() {
    const at = (code, text, change = {}) => {
      const states = moment('plus: Fault');
      states['sensor.arotherm_modbus_fault_code'].state = `${code}.0`;
      if (text) states['sensor.arotherm_modbus_fault'].state = text; else delete states['sensor.arotherm_modbus_fault'];
      for (const [name, state] of Object.entries(change)) states[`sensor.arotherm_modbus_${name}`].state = state;
      const seen = see(states);
      check(seen, `F.${code}`);
      return { why: seen.why, row: seen.status.find((x) => x[0] === 'Fault')[1] };
    };
    const low = at(22, 'F.022 Too little heating water, or pressure too low', { water_pressure: '0.4' });
    assert.equal(low.why[0], 'F.022 Too little heating water, or pressure too low.');
    assert.match(low.why[1], /^The pressure is 0\.4\u00a0bar now\. Top up the heating water to about 1\.5\u00a0bar\./);
    assert.equal(low.row, 'F.022');
    // A Split plus has no such sensor and always sends -0.1.
    assert.match(at(22, null, { water_pressure: '-0.1' }).why[1], /^Top up/);
    assert.match(at(22, null, { water_pressure: 'unknown' }).why[1], /^Top up/);
    assert.match(at(739, 'F.739 Too little refrigerant').why[1], /can burn/);
    assert.match(at(9998, null).why[1], /clears in \d+ seconds/);
    assert.match(at(9998, null, { hold_off_countdown: '0' }).why[1], /within about eight minutes/);
    // v0.11.0 has no such sensor. A newer one can lag the code, and names no text for a code it doesn't know.
    for (const text of [null, 'unknown', 'None', 'F.022 Too little heating water, or pressure too low', 'F.517']) {
      assert.equal(at(517, text).why[0], 'The unit reports fault F.517.', String(text));
    }
    assert.match(at(517, null).why[1], /for your installer/);
  },
  'the card names an existing sensor for every value'() {
    for (const [name, row] of Object.entries(data.moments)) {
      const o = see(toStates(data, row));
      const used = [...o.numbers.map((x) => x.entity), ...o.status.map((x) => x[2]), ...o.climb.flatMap((d) => [...Object.values(d.labels).map(([x]) => x[2]), ...d.figures.map((x) => x[3])]), ...o.running.map((x) => x[4]), ...o.frost.items.map((x) => x.entity), ...o.draw.flatMap((d) => Object.values(d.values).map((x) => x[6]))];
      for (const entity of used) assert.ok(entity in ENTITIES, `${name}: ${entity}`);
    }
  },
  'every reading is in the drawing itself, wide and narrow'() {
    const { m, draw } = see(moment('plus: Heating frost'));
    for (const d of draw) {
      const text = Object.values(d.values).map((x) => `${x[4]} ${x[5]}`).join('|');
      for (const value of [m.compressor_speed, m.compressor_outlet_temp, m.compressor_inlet_temp, m.high_pressure, m.low_pressure, m.air_inlet_temp, m.evaporating_temp, m.condensing_temp, m.superheat, m.subcooling, m.eev_outlet_temp, m.condenser_outlet_temp, m.flow_temp, m.return_temp]) {
        const shown = metric.number(value, value === m.compressor_speed ? 0 : 1);
        assert.ok(text.includes(shown), `${shown} is not in the drawing: ${text}`);
      }
      for (const [value, digits] of [[m.fan1_speed, 0], [m.eev_position, 0], [m.flow, 0]]) assert.ok(text.includes(metric.number(value, digits)), `${value} is not in the drawing`);
    }
  },
  'superheat is shown where it boils, subcooling where it condenses'() {
    const at = (name) => see(moment(name)).draw.map((d) => [d.values.at_coil[6], d.values.boil[6], d.values.at_exchanger[6], d.values.condense[6]]);
    for (const got of at('plus: Heating frost')) assert.deepEqual(got, ['superheat', 'evaporating_temp', 'subcooling', 'condensing_temp']);
    for (const got of at('plus: Defrosting 7')) assert.deepEqual(got, ['subcooling', 'condensing_temp', 'superheat', 'evaporating_temp']);
  },
  'the headline numbers in a defrost'() {
    const seen = see(moment('plus: Defrosting 7'));
    const [air, cop, heat] = seen.numbers;
    // In words, not with a minus sign: the bands show which way it goes.
    assert.deepEqual([air.name, heat.name, cop.value], ['Into the ice', 'Taken from the water', '–']);
    assert.match(heat.value, /^\d/);
    assert.ok(Math.abs(parseFloat(air.value) - parseFloat(heat.value) - seen.m.electric_power_consumption / 1000) < 0.02);
    assert.equal(seen.frost.value, 'Now');
    assert.equal(seen.frost.items[2].value, 'now');
  },
  'the bands are as thick as the power they stand for'() {
    const width = ({ wide }) => [wide.air, wide.power, wide.out];
    for (const name of ['plus: Heating', 'plus: Heating frost', 'split-plus: Heating']) {
      const { m, flow } = see(moment(name));
      for (const d of flow) {
        const [air, power, out] = width(d);
        assert.ok(Math.abs(out - m.heat / 125) < 0.01, `${name}: ${out}`);
        assert.ok(Math.abs(air + Math.min(power, m.electric_power_consumption / 125) - out) < 0.01, name);
        assert.ok(d.dots.air && d.dots.out && !d.back);
      }
    }
    const [defrost] = see(moment('plus: Defrosting 7')).flow;
    assert.ok(defrost.back && defrost.wide.air > defrost.wide.out);
    const [off] = see(moment('plus: Off')).flow;
    assert.deepEqual([width(off), off.tip, off.dots], [[2, 2, 2], '', { air: false, out: false }]);
    // A large unit at full power still fits beside the box.
    const [large] = [energyFlow({ ...see(moment('plus: Heating')).m, heat: 18000, electric_power_consumption: 5000 }, 326)];
    assert.ok(large.wide.out <= 84 && Math.abs(large.wide.air + large.wide.power - large.wide.out) < 0.01);
    assert.equal(see(moment('split-plus: Hot water')).flow[0].colour.out, '#257de0');
  },
  'the heat of a day adds up'() {
    const [now, minute] = [Date.parse('2026-12-01T12:00:00Z'), 60000];
    const from = now - 1440 * minute;
    // Heating, a defrost of 7 minutes that starts within a period, hot water and rest.
    const plan = [['Off', 0], ['Heating', 60], ['Defrosting', 122], ['Heating', 129], ['Hot water', 300], ['Heating', 330], ['Stopping', 720], ['Off', 725], ['Heating', 1380]];
    const segments = plan.map(([status, at], i) => ({ status, from: from + at * minute, to: from + (plan[i + 1]?.[1] ?? 1440) * minute }));
    const gives = { Heating: [3000, 600], 'Hot water': [6000, 1500], Defrosting: [5000, 800] };
    const rows = new Map();
    // Home Assistant is always a bit behind: the last ten minutes have no average yet.
    for (let start = from; start < now - 10 * minute; start += 5 * minute) {
      const sum = [0, 0];
      for (let t = start; t < start + 5 * minute; t += minute) segments.filter((s) => s.from <= t && s.to > t).forEach((s) => (gives[s.status] ?? [0, 5]).forEach((x, i) => { sum[i] += x / 5; }));
      rows.set(start, { heat_output: { mean: sum[0] }, electric_power_consumption: { mean: sum[1] } });
    }
    const pieces = heatPieces(rows, segments, now, { heat: 3100, power: 600 });
    assert.equal(pieces.length, 288);
    const day = dayTotals(pieces);
    const near = (is, should, off = 0.01) => assert.ok(Math.abs(is / should - 1) < off, `${is} instead of ${should}`);
    near(day.hours, 24);
    near(day.tank, 3);
    // Where a defrost starts within five minutes, it shares their average.
    near(day.ice, 5 * 7 / 60, 0.15);
    near(day.house, 3 * (62 + 171 + 390 + 60) / 60, 0.02);
    near(day.cop, (day.house + 3 - day.ice) / day.power);
    near(day.air + day.power, day.heat);
    // The bars hold the same heat, however wide they are.
    for (const minutes of [5, 10, 15]) {
      const bars = heatBars(pieces, minutes);
      assert.equal(bars.length, 1440 / minutes);
      const kwh = (value) => bars.reduce((sum, bar) => sum + value(bar) * minutes / 60000, 0);
      near(kwh((bar) => bar.up), day.house + day.tank, 0.001);
      near(kwh((bar) => bar.down), day.ice, 0.001);
      const kinds = new Set(bars.map((bar) => bar.kind));
      assert.ok(['Idle', 'Heating', 'Hot water'].every((kind) => kinds.has(kind)) && !kinds.has('No data'));
      const { svg, peak } = heatStrip(bars, 326, 92);
      near(peak, 6000);
      assert.doesNotMatch(svg, broken);
      for (const [, y] of svg.matchAll(/V([-\d.]+)/g)) assert.ok(y >= 0 && y <= 92, y);
      for (const colour of ['#f47230', '#257de0', '#00b894', '#f2a600']) assert.ok(svg.includes(`fill="${colour}"`), colour);
    }
    // The newest minutes: what it gives now. While it is off, nothing.
    assert.deepEqual(pieces.slice(-2).map((piece) => piece.heat.Heating), [3100, 3100]);
    // A gap is no heat, and also no rest.
    const holes = heatPieces(new Map([...rows].filter(([start]) => start < from + 400 * minute || start > from + 500 * minute)), segments, now);
    assert.ok(holes.filter((piece) => !piece.known).length === 21);
    assert.equal(dayTotals(heatPieces(new Map(), segments, now)), null);
    assert.equal(dayTotals(heatPieces(rows, [{ status: 'No data', from, to: now }], now)), null);
  },
  'at rest it shows the totals of the day'() {
    const ends = (d) => [...`${d}`.matchAll(/-?\d+(\.\d+)?/g)].map(([x]) => Number(x));
    const cases = [{ house: 30, tank: 3, ice: 1.5, power: 6 }, { house: 0, tank: 3, ice: 0, power: 1 }, { house: 30, tank: 0, ice: 0, power: 7 }, { house: 1, tank: 0.3, ice: 1, power: 0.5 }];
    for (const day of cases) {
      const heat = day.house + day.tank - day.ice;
      Object.assign(day, { hours: 24, heat, air: Math.max(0, heat - day.power), cop: heat / day.power });
      const items = dayNumbers(day, metric);
      assert.deepEqual(items.map((item) => item.id), ['air', 'cop', 'heat', 'electricity', 'flow']);
      assert.equal(items[4].hidden, !(day.tank > 0.05));
      assert.doesNotMatch(JSON.stringify(items), broken);
      for (const W of [262, 326, 980]) {
        const d = dayFlow(day, W);
        // In and out are as thick, unless it used more than it gave. Thin bands are drawn a bit thicker.
        if (heat > day.power) assert.ok(Math.abs(d.wide.air + d.wide.power - d.wide.out - d.wide.tank) < 3, JSON.stringify(d.wide));
        assert.ok(d.wide.out + d.wide.tank <= 66);
        for (const path of [d.air, d.power, d.out, d.tank, d.tip, d.tankTip]) assert.ok(ends(path).every((x) => x >= 0 && x <= W), path);
      }
    }
    assert.deepEqual(dayNumbers(cases[0], metric).map((item) => item.value.replace('\u00a0', ' ')), ['25.5 kWh', '5.3', '28.5 kWh', '6.0 kWh', '3.0 kWh']);
  },
  'the climb is as high as the compressor lifts the heat'() {
    for (const name of Object.keys(data.moments)) {
      const { m, climb: drawn } = see(moment(name));
      const lift = m.condensing_temp - m.evaporating_temp;
      for (const d of drawn) {
        assert.ok(d.top <= d.base && d.top >= 48 - 1e-9 && d.base + 12 <= d.height, name);
        assert.equal(d.known, m.on && lift > 0, name);
        if (!d.known) { assert.ok(d.value.startsWith('No climb') && !d.tip && d.up === 0, name); continue; }
        assert.ok(Math.abs(d.up - Math.min(108, lift * 108 / 57)) < 0.01, name);
        assert.equal(d.value, `${metric.delta(lift, 0)} to climb`);
        // The arrow points to where the heat goes: the water, or the ice.
        const [, start] = d.path.match(/^M([\d.]+)/);
        assert.equal(Number(start) > 0, m.reversed, name);
        assert.equal(d.labels.below[0][1], metric.temp(m.evaporating_temp));
        assert.equal(d.labels.above[0][1], metric.temp(m.condensing_temp));
        assert.deepEqual([d.labels.near[2], d.labels.under[2]], m.reversed ? ['right', 'left'] : ['left', 'right']);
      }
      const delta = drawn[0].figures[1];
      assert.equal(delta[2], m.flowing ? metric.delta(m.flow_temp - m.return_temp) : '–', name);
    }
    const [frost, tank] = ['plus: Heating', 'split-plus: Hot water'].map((name) => see(moment(name)).climb[1].up);
    assert.ok(tank > frost);
    assert.match(see(moment('plus: Heating')).climb[0].labels.under[0][0], /to the house$/);
    assert.match(see(moment('plus: Hot water')).climb[0].labels.under[0][0], /to the tank$/);
  },
  'a bar for what has a range'() {
    for (const name of Object.keys(data.moments)) {
      const { m, running: rows } = see(moment(name));
      const range = Object.fromEntries(rows.map((row) => [row[0], row[5]]));
      assert.ok(!range.Fan && !range['Quiet mode'], name);
      if (!m.on) assert.ok(!range.Compressor, name);
      for (const [full, least] of Object.values(range).filter(Boolean)) assert.ok(full > 0 && full <= 1 && least >= 0 && least < 1, name);
    }
    const [full, least] = see(moment('plus: Heating')).running[0][5];
    assert.ok(full > least && least > 0);
  },
  'the frost block is short while there is nothing to measure'() {
    const quiet = (name) => { const { frost } = see(moment(name)); return [frost.quiet, frost.before !== '']; };
    assert.deepEqual([quiet('plus: Off'), quiet('plus: Heating frost'), quiet('plus: Defrosting 7')], [[true, true], [false, true], [true, false]]);
  },
  'the bars of the frost block'() {
    const parts = (name) => see(moment(name)).frost.items.map((x) => x.part);
    const [loss, colder, since] = parts('plus: Heating frost');
    assert.ok(loss > 0 && loss <= 1 && colder > 0 && colder <= 1 && since === undefined);
    // Without a limit there is nothing to fill.
    assert.deepEqual(parts('plus: Off').slice(0, 2), [null, null]);
    assert.equal(see(moment('plus: Defrosting 7')).frost.ice, 1);
  },
  'averages are read in any unit'() {
    const ids = { heat_output: 'sensor.h', flow_temp: 'sensor.t' };
    const live = { 'sensor.h': { attributes: { unit_of_measurement: 'kW' } }, 'sensor.t': { attributes: { unit_of_measurement: '°F' } } };
    const rows = parseAverages({ 'sensor.h': [{ start: 5, mean: 3, min: 2, max: null }], 'sensor.t': [{ start: 5, mean: 86, min: 32, max: 212 }] }, live, ids);
    const { heat_output: heat, flow_temp: temp } = rows.get(5);
    assert.deepEqual([heat.mean, heat.min, Number.isNaN(heat.max)], [3000, 2000, true]);
    for (const [key, value] of Object.entries({ mean: 30, min: 0, max: 100 })) assert.ok(Math.abs(temp[key] - value) < 1e-9);
  },
  'which hours count for the efficiency, and what a defrost and hot water cost'() {
    const H = 3600000;
    const flat = (v) => ({ mean: v, min: v, max: v });
    const hour = (change = {}) => ({
      heat_output: flat(3480), electric_power_consumption: flat(870), air_inlet_temp: flat(3), flow_temp: flat(30), return_temp: flat(27), building_circuit_flow: flat(1000), requested_flow_temp: flat(30), compressor_speed: flat(40), ...change,
    });
    const cop = (rows) => workingHours(new Map(rows.map((r, i) => [i * H, r]))).map((h) => [h.start / H, Number(h.cop.toFixed(2)), h.kind]);
    const usual = [hour(), hour(), hour(), hour()];
    assert.deepEqual(cop(usual), [0, 1, 2, 3].map((i) => [i, 4, 'Heating']));
    // The compressor stood still.
    assert.equal(cop([...usual, hour({ compressor_speed: flat(0), heat_output: flat(0) })]).length, 4);
    // The tank: much warmer water is asked for than it gets, for one or two hours.
    const tank = { requested_flow_temp: { mean: 50, min: 30, max: 58 }, flow_temp: { mean: 45, min: 30, max: 52 }, return_temp: { mean: 41, min: 27, max: 48 } };
    assert.deepEqual(cop([...usual, hour(tank), hour({ ...tank, requested_flow_temp: flat(58) }), hour()]).map((h) => h[2]), [...Array(4).fill('Heating'), 'Hot water', 'Hot water', 'Heating']);
    // Half an hour at 3, and half an hour of heating at 4 as in the hours around it.
    const mixed = (part, change) => hour({ ...tank, requested_flow_temp: { mean: 30 + 28 * part, min: 30, max: 58 }, heat_output: flat(3480 * (1 - part) + 6000 * part), electric_power_consumption: flat(870 * (1 - part) + 2000 * part), ...change });
    assert.deepEqual(cop([...usual, mixed(0.5), hour()])[4], [4, 3, 'Hot water']);
    assert.deepEqual(cop([mixed(0.5), hour(), hour(), hour()])[0], [0, 3, 'Hot water']);
    // A few minutes can't be told apart, and neither can a defrost in the same hour.
    assert.equal(cop([...usual, mixed(0.1), hour()]).length, 5);
    assert.equal(cop([...usual, mixed(0.5, { flow_temp: { mean: 40, min: 20, max: 52 }, return_temp: { mean: 38, min: 24, max: 45 } }), hour()]).length, 5);
    // With a stop in it, the hour is shown as it is.
    assert.deepEqual(cop([...usual, mixed(0.5, { compressor_speed: { mean: 20, min: 0, max: 40 } }), hour()])[4], [4, 3.3, 'Hot water']);
    // A Split plus sends no requested temperature.
    const split = usual.map((r) => ({ ...r, requested_flow_temp: undefined }));
    assert.deepEqual(cop([...split, { ...hour(tank), requested_flow_temp: undefined }]).at(-1), [4, 4, 'Hot water']);
    // Its radiators may just get warm water on a cold day.
    assert.equal(cop([...split, { ...hour({ flow_temp: flat(44), return_temp: flat(41) }), requested_flow_temp: undefined }]).at(-1)[2], 'Heating');
    // An hour with a defrost: the water got only two of the three degrees.
    const defrost = { flow_temp: { mean: 29, min: 20, max: 30 }, return_temp: { mean: 27, min: 24, max: 28 } };
    assert.deepEqual(cop([...usual, hour(defrost)]).at(-1), [4, 2.67, 'Defrost']);
    // With a stop in the same hour that can't be worked out.
    assert.equal(cop([...usual, hour({ ...defrost, compressor_speed: { mean: 30, min: 0, max: 40 } })]).length, 4);
    // A stop without a defrost is an ordinary hour.
    assert.deepEqual(cop([...usual, hour({ compressor_speed: { mean: 30, min: 0, max: 40 }, building_circuit_flow: flat(700) })]).at(-1), [4, 4, 'Heating']);
  },
  'the efficiency block, in both temperature units'() {
    const now = Date.parse('2027-01-15T14:00:00Z');
    const ids = entityIds('arotherm_modbus');
    const states = moment('plus: Heating');
    const names = Object.keys(ids).filter((name) => ids[name] in hourly(now));
    const rows = parseAverages(answer({ hour: hourly(now) }, { period: 'hour', statistic_ids: names.map((n) => ids[n]), start_time: '2020-01-01' }), states, Object.fromEntries(names.map((n) => [n, ids[n]])));
    const all = workingHours(rows);
    assert.ok(all.length > 700 && ['Heating', 'Defrost', 'Hot water'].every((kind) => all.filter((h) => h.kind === kind).length > 10));
    const degrees = { '°C': metric, '°F': formatter({ locale: { language: 'en' }, config: { unit_system: { temperature: '°F' } } }) };
    const got = Object.entries(degrees).map(([unit, f]) => Object.keys(PICKS).map((pick) => {
      const e = efficiency(all, f, pick, now);
      const [value, note] = efficiencyText(e, f, pick, 'Dec 1');
      const { svg, spots, x: across, box } = scatter(e, 360, 300, f, e.picked[0].start, unit === '°F' ? 68 : 20);
      for (const text of [value, note, svg]) assert.doesNotMatch(text, broken, `${unit}, ${pick}`);
      assert.equal(spots.length, all.length);
      assert.ok(spots.every(({ x, y }) => x >= 24 && x <= 352 && y >= 28 && y <= 276));
      // There is room for the temperature now, also when no hour was that warm.
      assert.ok(across(unit === '°F' ? 68 : 20) <= box.right && Math.max(...spots.map(({ x }) => x)) < 260);
      const drawn = (kind) => svg.split(`class="${kind}"`).length - 1;
      assert.equal(drawn('plain') + drawn('ice') + drawn('tank'), all.length);
      assert.equal(drawn('tank'), all.filter((h) => h.kind === 'Hot water').length);
      assert.ok(e.picked.every((h) => h.kind !== 'Hot water') && e.tank < e.cop);
      assert.match(note, / Hot water: COP \d\.\d\.$/);
      return [value, e.picked.length, e.better];
    }));
    // The same hours, so the same efficiency.
    assert.deepEqual(got[0].map(([value, count]) => [value, count]), got[1].map(([value, count]) => [value, count]));
    // A bad day is called that.
    const worse = all.map((h) => (h.start >= now - 24 * 3600000 ? { ...h, heat: h.heat * 0.8, cop: h.cop * 0.8 } : h));
    assert.match(efficiencyText(efficiency(worse, metric, 'day', now), metric, 'day')[1], /^over \d+ hours of heating in the last 24 hours\. That is (1\d|2\d)% worse than usual for that weather\. Hot water: COP \d\.\d\.$/);
    assert.deepEqual(efficiencyText(efficiency(all.filter((h) => h.start < now - 48 * 3600000), metric, 'day', now), metric, 'day'), ['–', 'No hours of heating in the last 24 hours.']);
    // In summer there is only hot water.
    const summer = efficiencyText(efficiency(all.filter((h) => h.start < now - 48 * 3600000 || h.kind === 'Hot water'), metric, 'day', now), metric, 'day');
    assert.match(summer.join(' '), /^COP \d\.\d for hot water in the last 24 hours\. The house got no heat\.$/);
  },
  'the heat for the house, without the hot water'() {
    const H = 3600000;
    const flat = (v) => ({ mean: v, min: v, max: v });
    const hour = (air, heat, change = {}) => ({
      heat_output: flat(heat), electric_power_consumption: flat(heat / 4), air_inlet_temp: flat(air), flow_temp: flat(30), return_temp: flat(27), building_circuit_flow: flat(1000 * heat / 3480), requested_flow_temp: flat(30), compressor_speed: flat(heat ? 40 : 0), room_temperature: flat(20), ...change,
    });
    const days = (list) => { const rows = new Map(list.map((r, i) => [i * H, r])); return houseDays(rows, workingHours(rows)); };
    // On for half of the time gives half of the heat, once there is a whole day.
    const half = days(Array.from({ length: 30 }, (_, i) => hour(5, i % 2 ? 3480 : 0)));
    assert.equal(half.length, 9);
    for (const d of half.slice(2)) assert.deepEqual([d.air, d.heat, d.electricity, d.room], [5, 1740, 435, 20]);
    // Without a value while it stands still, that is no heat.
    assert.equal(days(Array.from({ length: 24 }, (_, i) => hour(5, i % 2 ? 3480 : 0, i % 2 ? {} : { heat_output: undefined }))).at(-1).heat, 1740);
    // An hour with hot water: the half hour of heating in it counts.
    const tank = hour(5, 4740, { electric_power_consumption: flat(1435), requested_flow_temp: { mean: 44, min: 30, max: 58 }, flow_temp: { mean: 45, min: 30, max: 52 }, return_temp: { mean: 41, min: 27, max: 48 } });
    const mixed = days(Array.from({ length: 24 }, (_, i) => (i === 12 ? tank : hour(5, 3480)))).at(-1);
    assert.ok(Math.abs(mixed.heat - (23.5 * 3480) / 24) < 1 && Math.abs(mixed.electricity - (23.5 * 870) / 24) < 1, JSON.stringify(mixed));
    // Too many gaps: no day.
    assert.equal(days(Array.from({ length: 24 }, (_, i) => (i % 5 ? hour(5, 3480) : hour(5, 3480, { air_inlet_temp: undefined })))).length, 0);
  },
  'what the house needs, and the heat per degree in W/K'() {
    const H = 3600000;
    const flat = (v) => ({ mean: v, min: v, max: v });
    // A house that takes 200 W/K, and is a degree warmer on the coldest day.
    const make = (inside, from, to) => {
      const rows = new Map();
      for (let i = 0; i < 40 * 24; i += 1) {
        const air = from + ((to - from) * (1 - Math.cos(i / 80))) / 2;
        const heat = 200 * (inside(air) - air);
        rows.set(i * H, { heat_output: flat(heat), electric_power_consumption: flat(heat * (0.3 - 0.01 * air)), air_inlet_temp: flat(air), flow_temp: flat(30), return_temp: flat(27), building_circuit_flow: flat(heat / 3.48), requested_flow_temp: flat(30), compressor_speed: flat(40), room_temperature: flat(inside(air)) });
      }
      return rows;
    };
    const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
    const warm = (air) => 20.5 - air * 0.1;
    const rows = make(warm, -3, 12);
    const n = houseNeeds(rows, workingHours(rows));
    near(n.perDegree, 200, 1);
    near(n.low, -3, 0.2);
    near(n.high, 12, 0.2);
    for (const air of [-10, -2, 4, 11]) {
      const { heat, electricity, known } = n.at(air);
      near(heat, 200 * (warm(air) - air), 40);
      near(electricity / heat, 0.3 - 0.01 * air, 0.02);
      assert.equal(known, air > -4);
    }
    // Without the room there is a landscape, and no W/K.
    rows.forEach((r) => { delete r.room_temperature; });
    const blind = houseNeeds(rows, workingHours(rows));
    assert.deepEqual([blind.perDegree, blind.rooms], [NaN, 0]);
    near(blind.at(4).heat, n.at(4).heat, 1e-6);
    // The same weather every day says nothing, and neither does a warm summer.
    const same = make(() => 20, 5, 6);
    assert.equal(houseNeeds(same, workingHours(same)), null);
    const summer = make((air) => air + 0.5, 15, 25);
    assert.equal(houseNeeds(summer, workingHours(summer)), null);
    assert.equal(houseNeeds(new Map(), []), null);
    const line = lineThrough([[0, 1], [1, 3], [2, 5]]);
    assert.deepEqual([line.slope, line.at(4), line.fit], [2, 9, 1]);
  },
  'other homes: the hot water, the heat, W/K and the minimum modulation come out right'() {
    for (const [name, home] of Object.entries(homes)) {
      const { rows, tank, needs, slowest } = simulate(home);
      const hours = workingHours(rows);
      const n = houseNeeds(rows, hours);
      const seen = new Map(hours.map((h) => [h.start, h.kind]));
      const wrong = hours.filter((h) => h.kind === 'Hot water' && !tank.has(h.start)).length;
      const mistaken = [...tank].filter(([start, minutes]) => minutes >= 15 && ['Heating', 'Defrost'].includes(seen.get(start))).length;
      const right = [...tank].filter(([start, minutes]) => minutes >= 15 && seen.get(start) === 'Hot water').length;
      assert.equal(wrong, 0, `${name}: ${wrong} hours of heating taken for hot water`);
      // Known: a Split plus with radiators, on cold days.
      const known = home.split && home.water(0) > 40;
      assert.ok(mistaken <= (known ? 0.35 : 0) * tank.size, `${name}: ${mistaken} of ${tank.size} hours of hot water taken for heating`);
      if (tank.size) assert.ok(right > 0.6 * tank.size, `${name}: only ${right} of ${tank.size} hours of hot water found`);
      for (let air = Math.ceil(n.low); air <= n.high; air += 1) {
        const real = needs(air);
        if (real > 600) assert.ok(Math.abs(n.at(air).heat / real - 1) < 0.08, `${name}: ${n.at(air).heat} instead of ${real} W at ${air}`);
      }
      assert.ok(Math.abs(n.perDegree / home.loss - 1) < 0.08, `${name}: ${n.perDegree} instead of ${home.loss} W/K`);
      assert.ok(n.minimum.length > 1, `${name}: no minimum modulation`);
      // Around 5 degrees, the lowest speed changes.
      for (const [air, heat] of n.minimum) if (Math.abs(air - 5) > 0.6) assert.ok(Math.abs(heat / slowest(air) - 1) < 0.05, `${name}: minimum ${heat} instead of ${slowest(air)} W at ${air}`);
    }
  },
  'the landscape, in both temperature units'() {
    const now = Date.parse('2027-01-15T14:00:00Z');
    const ids = { ...entityIds('arotherm_modbus'), room_temperature: 'sensor.room_temperature' };
    const all = hourly(now);
    const names = Object.keys(ids).filter((name) => ids[name] in all);
    const states = { ...moment('plus: Heating'), 'sensor.room_temperature': { state: '20', attributes: { unit_of_measurement: '°C' } } };
    const rows = parseAverages(answer({ hour: all }, { period: 'hour', statistic_ids: names.map((x) => ids[x]), start_time: '2020-01-01' }), states, Object.fromEntries(names.map((x) => [x, ids[x]])));
    const n = houseNeeds(rows, workingHours(rows));
    assert.ok(n.perDegree > 100 && n.perDegree < 400, String(n.perDegree));
    // It gets close to its lowest speed, but not in the coldest weather.
    assert.ok(n.minimum.length > 5 && n.minimum[0][0] > n.low);
    for (const f of [metric, formatter({ locale: { language: 'en' }, config: { unit_system: { temperature: '°F' } } })]) {
      for (const [W, H] of [[260, 300], [342, 300], [1200, 360]]) {
        for (const air of [-20, n.low, 4, n.high, 30, NaN]) {
          const { svg, x, y, back, box, columns, pitch, named } = landscape(n, W, H, f, air);
          for (const word of [svg, ...houseText(n, air, f)]) assert.doesNotMatch(word, broken);
          if (!isNaN(air)) assert.ok(x(air) >= box.left - 0.01 && x(air) <= box.right + 0.01, `${air} at ${x(air)} of ${W}`);
          assert.ok(Math.abs(x(back(100)) - 100) < 1e-6);
          assert.equal((svg.match(/>outside air</g) ?? []).length, named ? 1 : 0);
          assert.ok(!named || W > 600);
          // Every measured day is in one column, at its own temperature.
          assert.equal(columns.reduce((sum, c) => sum + c.days.length, 0), n.days.length);
          assert.ok(columns.length * pitch >= W);
          for (const c of columns) {
            assert.ok(c.electricity <= c.heat && y(c.heat) >= box.top - 0.01, `${c.heat} W at ${y(c.heat)}`);
            for (const d of c.days) assert.ok(Math.abs(x(d.air) - c.middle) <= pitch / 2 + 1e-6);
            // The average of its days, or an estimate.
            assert.ok(Math.abs(c.heat - (c.days.length ? c.days.reduce((sum, d) => sum + d.heat, 0) / c.days.length : n.at(c.air).heat)) < 1e-6);
          }
        }
      }
    }
    // The minimum modulation has its name at the end of its line, clear of the house, and else in the legend.
    let labels = 0;
    for (let air = -12; air <= 18; air += 0.5) {
      const { svg, x, y, box, labelled } = landscape(n, 1200, 440, metric, air, [700, 110]);
      const from = Number(svg.match(/class="least" x="([\d.]+)"/)?.[1]);
      assert.equal(labelled, from > 0);
      if (!labelled) continue;
      labels += 1;
      assert.ok(from + 135 <= box.right && from >= x(n.minimum.at(-1)[0]));
      for (const at of [Math.floor(air), air, Math.ceil(air)]) assert.ok(from + 135 < x(at) - 27 || from > x(at) + 27, `${air}: the name at ${from}, the house at ${x(at)}`);
      assert.ok(from + 135 < 700 || y(n.minimum.at(-1)[1]) - 12 > 110);
    }
    assert.ok(labels > 10, String(labels));
    // The figures in the corner stay free: of the hill, the house on it, and the line.
    for (const clear of [[620, 110], [500, 128], [300, 110]]) {
      const { x, y, columns, box } = landscape(n, 1200, 440, metric, 4, clear);
      for (const c of columns.filter((one) => one.middle > clear[0])) {
        assert.ok(y(c.heat) >= clear[1] + 13 && y(c.need.heat) >= clear[1] + 47, `${c.air}: ${y(c.heat)}, ${y(c.need.heat)}`);
      }
      for (const [air, w] of n.minimum) if (x(air) > clear[0]) assert.ok(y(w) >= clear[1] + 13);
      assert.ok(box.top <= clear[1] + 48.01);
    }
    // The last 24 hours, against what is usual.
    const day = (more) => ({ air: 4, heat: n.at(4).heat + more });
    assert.match(lastDayText(n, day(520), metric), /^The last 24 hours took [\d.]+\skW at 4\.0\s°C, 0\.5\skW more than usual\.$/);
    assert.match(lastDayText(n, day(-300), metric, '14:00'), /^The 24 hours until 14:00 took [\d.]+\skW at 4\.0\s°C, 0\.3\skW less than usual\.$/);
    assert.match(lastDayText(n, day(0), metric), /, as usual\.$/);
    assert.equal(lastDayText(n, undefined, metric), '');
    // The parts add up, and the words fit the picture.
    for (let air = -12; air < 18; air += 0.7) {
      const [value, , note] = houseText(n, air, metric);
      const [whole, a, b] = [value, ...note.match(/[\d.]+(?=\skW comes from|\skW is electricity)/g)].map(parseFloat);
      assert.ok(Math.abs(whole - a - b) < 0.05, `${value} ${note}`);
      assert.equal(note.includes('This is an estimate'), air < n.low || air > n.high);
    }
    assert.match(houseText(n, n.high, metric)[2], /The minimum modulation is [\d.]+\skW, so the heat pump pauses now and then\./);
    assert.match(houseText(n, n.low, metric)[2], /The minimum modulation is [\d.]+\skW, so the heat pump can run without a pause\./);
    assert.match(houseText(n, 30, metric)[2], /needs no heat\.$/);
  },
  'the axes have round steps'() {
    assert.deepEqual(axis(-3.2, 11.8, 9), { from: -4, to: 12, step: 2 });
    assert.deepEqual(axis(2.9, 8.2, 8), { from: 2, to: 9, step: 1 });
    assert.deepEqual(axis(5, 5, 8), { from: 5, to: 6, step: 1 });
  },
  'frost over the last 24 hours'() {
    const now = Date.parse('2027-01-15T14:00:00Z');
    const minute = 60000;
    const all = recent(now, [[1500, 'Heating'], [300, 'Defrosting'], [292, 'Heating']]);
    const ids = entityIds('arotherm_modbus');
    const names = Object.keys(ids).filter((name) => ids[name] in all);
    const rows = parseAverages(all, moment('plus: Heating'), Object.fromEntries(names.map((n) => [n, ids[n]])));
    const segments = [{ status: 'Heating', from: now - 1500 * minute, to: now - 300 * minute }, { status: 'Defrosting', from: now - 300 * minute, to: now - 292 * minute }];
    const levels = frostLevels(rows, segments);
    const at = (ago) => levels.find(([time]) => Math.abs(time - (now - ago * minute)) <= 2.5 * minute)[1];
    assert.equal(at(600), null);
    assert.ok(at(360) < at(330) && at(330) < at(305) && at(305) > 75 && at(305) <= 100);
    assert.equal(at(280), null);
    const { line, area, bands, frosty: seen } = frostCurve(levels, segments, now);
    assert.ok(seen && line.startsWith('M10') && area.endsWith('Z') && bands === 'M1140.0 0H1148V100H1140.0Z');
    // In the reversed circuit the coil is not the cold side, so it holds the last level.
    assert.ok(Math.max(...levels.filter(([, l]) => l !== null).map(([, l]) => l)) <= 100);
    assert.equal(frostCurve(levels.map(([t]) => [t, null]), segments, now).frosty, false);
  },
  'a firmware without the defrost sensors has no defrost block'() {
    const states = moment('plus: Heating');
    for (const id of Object.keys(states)) if (/defrost_(ref|cap|temp)/.test(id)) delete states[id];
    assert.equal(see(states).frost, null);
  },
  'a defrost runs backwards and takes heat from the house'() {
    for (const machine of ['plus', 'split-plus']) {
      const { m, draw } = see(moment(`${machine}: Defrosting 7`));
      assert.ok(m.reversed && m.heat < 0, `${machine}: heat ${m.heat}`);
      assert.match(draw[0].title, /backwards/);
      assert.equal(see(moment(`${machine}: Defrosting 5`)).m.reversed, false);
    }
  },
  'the start programme is recognised at any speed'() {
    for (const machine of ['plus', 'split-plus']) {
      assert.match(see(moment(`${machine}: Heating start`)).why[0], /just started/, machine);
      for (const other of ['Heating', 'Heating frost', 'Heating to water']) assert.doesNotMatch(see(moment(`${machine}: ${other}`)).why[0], /just started/);
    }
  },
  'a Split plus shows its flow, and no requested temperature'() {
    const { m, numbers: shown, why } = see(moment('split-plus: Heating'));
    assert.ok(m.flow > 100 && m.flowing);
    assert.ok(Number.isNaN(m.requested_flow_temp));
    assert.match(why[0], /asks for heat|lowest allowed/);
    assert.equal(shown.find((x) => x.id === 'flow').entity, 'building_circuit_flow_split');
  },
  'a Split plus has no water pressure, and the card says nothing about it'() {
    const names = (name) => see(moment(name)).status.map((x) => x[0]);
    assert.ok(names('plus: Heating').includes('Water pressure'));
    assert.ok(!names('split-plus: Heating').includes('Water pressure'));
  },
  'other units give the same picture'() {
    const convert = {
      '°C': [(x) => x * 1.8 + 32, '°F'], bar: [(x) => x / 0.0689476, 'psi'], K: [(x) => x * 1.8, '°F'], 'L/h': [(x) => x / 60, 'L/min'], W: [(x) => x / 1000, 'kW'], s: [(x) => x / 60, 'min'],
    };
    for (const name of Object.keys(data.moments)) {
      const states = moment(name);
      const plain = see(states).m;
      for (const st of Object.values(states)) {
        const to = convert[st.attributes.unit_of_measurement];
        if (to && st.state !== 'unknown') Object.assign(st, { state: String(to[0](Number(st.state))), attributes: { unit_of_measurement: to[1] } });
      }
      const other = see(states).m;
      for (const [key, value] of Object.entries(plain)) {
        if (typeof value === 'number' && !Number.isNaN(value)) assert.ok(Math.abs(value - other[key]) < 1e-6, `${name}: ${key} ${value} became ${other[key]}`);
        else assert.deepEqual(other[key], value, `${name}: ${key}`);
      }
    }
  },
  'flow and pressure are shown in the unit the user picked'() {
    const states = moment('plus: Heating');
    const plain = readValues(states, entityIds('arotherm_modbus'));
    Object.assign(states['sensor.arotherm_modbus_low_pressure'], { state: String(plain.low_pressure / 0.0689476), attributes: { unit_of_measurement: 'psi' } });
    Object.assign(states['sensor.arotherm_modbus_building_circuit_flow'], { state: String(plain.flow / 60), attributes: { unit_of_measurement: 'L/min' } });
    const ids = entityIds('arotherm_modbus');
    const f = formatter({ locale: { language: 'en' } }, unitsOf(states, ids));
    const v = readValues(states, ids);
    assert.equal(f.pressure(v.low_pressure), `${Math.round(plain.low_pressure / 0.0689476)}\u00a0psi`);
    assert.equal(f.flow(v.flow), `${(plain.flow / 60).toFixed(1)}\u00a0L/min`);
    assert.equal(metric.pressure(3.24), '3.2\u00a0bar');
  },
  'numbers follow the language and the unit system'() {
    const f = (number_format, language = 'en', unit = '°C') => formatter({ locale: { number_format, language }, config: { unit_system: { temperature: unit } } });
    assert.equal(f('language', 'nl').temp(-6.75), '\u22126,8\u00a0°C');
    assert.equal(f('comma_decimal', 'nl').power(1234.5), '1.2\u00a0kW');
    assert.equal(f('language', 'en', '°F').temp(0, 0), '32\u00a0°F');
    assert.equal(f('language', 'en', '°F').delta(10), '18.0\u00a0°F');
    assert.equal(f('none').flow(1205), '1205\u00a0L/h');
    assert.equal(f('language').temp(-0.01), '0.0\u00a0°C');
    assert.equal(f('language').temp(NaN), '–');
  },
  'the prefix is found, and renamed entities can be given'() {
    const states = moment('plus: Heating');
    assert.equal(findPrefix(states), 'arotherm_modbus');
    assert.equal(findPrefix({ 'sensor.other_compressor_speed_target': {} }), null);
    assert.equal(entityIds('x', { flow_temp: 'sensor.mine' }).flow_temp, 'sensor.mine');
    assert.equal(entityIds('x').holdoff_countdown, 'sensor.x_hold_off_countdown');
  },
  'the past is read back as it was'() {
    const ids = { flow_temp: 'sensor.a', return_temp: 'sensor.b', superheat: 'sensor.gone' };
    const live = { 'sensor.a': { state: '9', attributes: { unit_of_measurement: '°F' } }, 'sensor.b': { state: '8', attributes: {} } };
    // As Home Assistant sends it: seconds, and lc only where it differs from lu.
    const rows = parseHistory({ 'sensor.a': [{ s: '1', lu: 10 }, { s: '2', lu: 25, lc: 20 }, { s: 'unavailable', lu: 30 }] });
    const at = (ms) => statesAt(rows, live, ids, ms);
    assert.deepEqual([5000, 10000, 19999, 20000, 29999, 30000, 99000].map((ms) => at(ms)['sensor.a'].state), ['unknown', '1', '1', '2', '2', 'unavailable', 'unavailable']);
    assert.equal(at(20000)['sensor.a'].attributes.unit_of_measurement, '°F');
    assert.equal(at(20000)['sensor.b'].state, 'unknown');
    assert.deepEqual(Object.keys(at(0)), ['sensor.a', 'sensor.b']);
  },
  'the bar shows what the unit did'() {
    const ids = entityIds('x');
    const rows = (changes) => Object.fromEntries(Object.entries(changes).map(([name, list]) => [ids[name], { t: list.map(([t]) => t * 1000), s: list.map(([, v]) => String(v)) }]));
    // Idle, a start, heating and a defrost. The registers never change together.
    const history = rows({
      demand_mode: [[0, 0], [100, 1]], outdoor_mode: [[0, 0], [101, 1], [2000, 5], [2500, 1]], demand_state: [[0, 0], [102, 1], [160, 3], [1998, 5], [2100, 7], [2501, 3]],
      fault_code: [[0, 65535]], holdoff_countdown: [[0, 0]], compressor_speed: [[0, 0], [163, 25], [2499, 40]], bus_connected: [[0, 'on']],
    });
    const list = timeline(history, ids, 0, 3000000);
    assert.deepEqual(list.map(({ status, from, to }) => [status, from / 1000, to / 1000]), [['Off', 0, 100], ['Starting', 100, 160], ['Heating', 160, 1998], ['Defrosting', 1998, 2501], ['Heating', 2501, 3000]]);
    assert.deepEqual(blocks(list, 50000).map(({ kind, from, to }) => [kind, from / 1000, to / 1000]), [['Idle', 50, 160], ['Heating', 160, 1998], ['Defrost', 1998, 2501], ['Heating', 2501, 3000]]);
    assert.deepEqual(timeline({}, ids, 0, 60000), [{ status: 'No data', from: 0, to: 60000 }]);
    // Nothing is known before the first record, and while a sensor is away.
    const gap = timeline(rows({ demand_mode: [[60, 0]], outdoor_mode: [[60, 0]], demand_state: [[60, 0], [200, 'unavailable'], [260, 0]], compressor_speed: [[60, 0]] }), ids, 0, 300000);
    assert.deepEqual(gap.map((g) => g.status), ['No data', 'Off', 'No data', 'Off']);
    // The last one may be short: it has only just begun.
    assert.deepEqual(tidy([{ status: 'Off', from: 0, to: 50000 }, { status: 'Starting', from: 50000, to: 50000 }]).length, 2);
  },
  'the bar and the live card agree on every state'() {
    const ids = entityIds('arotherm_modbus');
    for (const name of Object.keys(data.moments)) {
      const states = moment(name);
      const history = Object.fromEntries(Object.entries(states).map(([id, st]) => [id, { t: [0], s: [st.state] }]));
      assert.equal(timeline(history, ids, 0, 60000)[0].status, states[ids.status].state, name);
      assert.deepEqual(statesAt(history, states, ids, 1000), Object.fromEntries(Object.values(ids).filter((id) => id in states).map((id) => [id, states[id]])));
    }
  },
  'times follow the settings of the user'() {
    const at = Date.parse('2026-12-22T21:04:00Z');
    const show = (locale) => { const c = clockOf({ locale, config: { time_zone: 'Asia/Kolkata' } }); return [c.time(at), c.hour(at), c.plain(at), c.day(at)].map((t) => t.replace(/[\u202f\u00a0]/g, ' ')); };
    assert.deepEqual(show({ language: 'en', time_format: '12', time_zone: 'server' }), ['2:34 AM', '2 AM', '02:34', '2026-12-23']);
    assert.deepEqual(show({ language: 'nl', time_format: 'language', time_zone: 'server' }), ['02:34', '02:34', '02:34', '2026-12-23']);
  },
  'a wrong config is refused with a clear message'() {
    const make = (config) => () => Object.assign(Object.create(ArothermModbusCard.prototype), { _plan() {} }).setConfig(config);
    assert.throws(make({ sections: ['numbers', 'graphs'] }), /Unknown section: graphs\. Known sections: time, numbers/);
    assert.throws(make({ sections: 'numbers' }), /sections must be a list/);
    make({ sections: Object.keys(SECTIONS) })();
    assert.throws(make({ entities: { flow: 'sensor.x' } }), /Unknown name under entities: flow\. Known names: status/);
    assert.throws(make({ entities: ['sensor.x'] }), /name: entity pairs/);
    assert.throws(make({ prefix: 5 }), /prefix must be text/);
    make({ prefix: 'x', entities: { flow_temp: 'sensor.x' }, title: 'Heat pump' })();
    for (const room of ['living room', 'climate.living_room', 21, 'sensor.']) assert.throws(make({ room_temperature: room }), /room_temperature must be a sensor, such as/);
    for (const room of [undefined, '', 'sensor.living_room_temperature']) make({ room_temperature: room })();
  },
  'pipe colours run from blue to red'() {
    assert.equal(heatColour(-40), heatColour(-15));
    assert.equal(heatColour(90), 'rgb(176,48,8)');
    assert.match(heatColour(NaN), /var/);
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let failed = 0;
  for (const [name, run] of Object.entries(tests)) {
    try { run(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message}`); }
  }
  const at = process.argv.indexOf('--example');
  if (at > 0) {
    // Only what is switched on: a commented line starts with #.
    const yaml = readFileSync(process.argv[at + 1], 'utf8');
    const names = new Set([...yaml.matchAll(/^ {4}name: "([^"]+)"/gm)].map((m) => m[1].toLowerCase().replace(/[^a-z0-9]+/g, '_')));
    // The card also works without these: with firmware v0.11.0 it shows only the code of a fault.
    const optional = ['fault'];
    const lost = Object.values(ENTITIES).map(([, end]) => end).filter((end) => !names.has(end) && !optional.includes(end));
    if (lost.length) failed += 1;
    console.log(lost.length ? `FAIL the example configuration doesn't have: ${lost.join(', ')}` : `ok   the example configuration has every sensor (${names.size} on)`);
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
}
