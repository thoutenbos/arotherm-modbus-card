// Tests for the card's logic. Needs only node 20 or later:
//   node tests/test_card.mjs
//   node tests/test_card.mjs --example FILE   also checks the sensor names in the
//                                             firmware's arotherm-modbus.yaml
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const cardPath = join(here, '..', 'dist', 'arotherm-modbus-card.js');
const card = await import(cardPath);
const {
  ENTITIES, FIRMWARE, PARTS, SECTIONS, VERSION, entityIds, isOldFirmware, findPrefix, unitsOf, readValues, interpret, explain, formatter, heatColour,
  numbers, statusRows, temperatures, running, frostPanel, drawing, partText, parseHistory, statesAt, timeline, tidy, blocks, clockOf, ArothermModbusCard,
} = card;

/** Home Assistant's states for one row: [status, value per entity ID]. */
export function toStates({ ids, units }, [status, ...values]) {
  const states = {
    'sensor.arotherm_modbus_status': { state: status, attributes: {} },
    'binary_sensor.arotherm_modbus_bus_connected': { state: 'on', attributes: {} },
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
    m, why: explain(m, f), numbers: numbers(m, f), status: statusRows(m, f), temperatures: temperatures(m, f), running: running(m, f), frost: frostPanel(m, f),
    texts: PARTS.map((p) => partText(p, m, f)), draw: widths.map((w) => drawing(m, w, f)),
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
  'the card names an existing sensor for every value'() {
    for (const [name, row] of Object.entries(data.moments)) {
      const o = see(toStates(data, row));
      const used = [...o.numbers.map((x) => x.entity), ...o.status.map((x) => x[2]), o.temperatures.entity, ...o.temperatures.rows.map((x) => x[2]), ...o.running.map((x) => x[4]), ...o.frost.items.map((x) => x.entity), ...o.draw.flatMap((d) => Object.values(d.values).map((x) => x[6]))];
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
    const heat = seen.numbers.find((x) => x.id === 'heat');
    assert.match(heat.value, /^\u2212\d/);
    assert.equal(heat.note, 'taken from the water');
    assert.equal(seen.frost.value, 'Now');
    assert.equal(seen.frost.items[2].value, 'now');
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
    const lost = Object.values(ENTITIES).map(([, end]) => end).filter((end) => !names.has(end));
    if (lost.length) failed += 1;
    console.log(lost.length ? `FAIL the example configuration doesn't have: ${lost.join(', ')}` : `ok   the example configuration has every sensor (${names.size} on)`);
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
}
