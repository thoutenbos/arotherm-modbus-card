// A card for Home Assistant that shows what a Vaillant aroTHERM heat pump is
// doing, and why, from the sensors of the aroTHERM Modbus firmware.
//
// One file, no build step and nothing to download at run time.
// Installing, options and help: https://github.com/thoutenbos/arotherm-modbus-card
// The firmware: https://github.com/thoutenbos/esphome-arotherm-modbus
//
// The rules behind the texts were checked by replaying recordings of two
// machines, an aroTHERM plus and a Split plus.

export const VERSION = '0.5.0';

/** The oldest firmware that has every sensor below under this name. */
export const FIRMWARE = 'v0.11.0';

/** The blocks of the card, in the order they are shown. */
export const SECTIONS = {
  time: 'Time bar', numbers: 'Key numbers', status: 'Status', temperatures: 'Temperatures', running: 'What is running', circuit: 'Refrigerant circuit', frost: 'Frost and defrost',
};

// What the card reads: name -> [domain, end of the entity ID, kind of value].
// The ends are the sensor names of the example config.
export const ENTITIES = {
  status: ['sensor', 'status', 'text'],
  bus_connected: ['binary_sensor', 'bus_connected', 'flag'],
  demand_mode: ['sensor', 'demand_mode', 'raw'],
  outdoor_mode: ['sensor', 'outdoor_mode', 'raw'],
  demand_state: ['sensor', 'demand_state', 'raw'],
  fault_code: ['sensor', 'fault_code', 'raw'],
  holdoff_countdown: ['sensor', 'hold_off_countdown', 'time'],
  compressor_speed: ['sensor', 'compressor_speed', 'raw'],
  compressor_speed_target: ['sensor', 'compressor_speed_target', 'raw'],
  compressor_speed_min: ['sensor', 'compressor_speed_min', 'raw'],
  compressor_speed_max: ['sensor', 'compressor_speed_max', 'raw'],
  compressor_slew_limit: ['sensor', 'compressor_slew_limit', 'raw'],
  fan1_speed: ['sensor', 'fan1_speed', 'raw'],
  fan_speed_target: ['sensor', 'fan_speed_target', 'raw'],
  building_pump_power: ['sensor', 'building_pump_power', 'raw'],
  building_circuit_flow: ['sensor', 'building_circuit_flow', 'flow'],
  building_circuit_flow_split: ['sensor', 'building_circuit_flow_split', 'flow'],
  building_circuit_flow_target: ['sensor', 'building_circuit_flow_target', 'flow'],
  electric_power_consumption: ['sensor', 'electric_power_consumption', 'power'],
  heat_output: ['sensor', 'heat_output', 'power'],
  heat_pump_cop: ['sensor', 'heat_pump_cop', 'raw'],
  air_inlet_temp: ['sensor', 'air_inlet_temp', 'temp'],
  flow_temp: ['sensor', 'flow_temp', 'temp'],
  return_temp: ['sensor', 'return_temp', 'temp'],
  requested_flow_temp: ['sensor', 'requested_flow_temp', 'temp'],
  compressor_inlet_temp: ['sensor', 'compressor_inlet_temp', 'temp'],
  compressor_outlet_temp: ['sensor', 'compressor_outlet_temp', 'temp'],
  condenser_outlet_temp: ['sensor', 'condenser_outlet_temp', 'temp'],
  eev_outlet_temp: ['sensor', 'eev_outlet_temp', 'temp'],
  condensing_temp: ['sensor', 'condensing_temp', 'temp'],
  evaporating_temp: ['sensor', 'evaporating_temp', 'temp'],
  low_pressure: ['sensor', 'low_pressure', 'pressure'],
  high_pressure: ['sensor', 'high_pressure', 'pressure'],
  water_pressure: ['sensor', 'water_pressure', 'pressure'],
  mains_current: ['sensor', 'mains_current', 'raw'],
  subcooling: ['sensor', 'subcooling', 'delta'],
  superheat: ['sensor', 'superheat', 'delta'],
  eev_position: ['sensor', 'eev_position', 'raw'],
  defrost_active: ['binary_sensor', 'defrost_active', 'flag'],
  tray_heater_active: ['binary_sensor', 'tray_heater_active', 'flag'],
  silent_mode_active: ['binary_sensor', 'silent_mode_active', 'flag'],
  time_since_defrost: ['sensor', 'time_since_defrost', 'time'],
  defrost_capacity_loss: ['sensor', 'defrost_capacity_loss', 'raw'],
  defrost_capacity_loss_threshold: ['sensor', 'defrost_capacity_loss_threshold', 'raw'],
  defrost_temp_difference_threshold: ['sensor', 'defrost_temp_difference_threshold', 'delta'],
  defrost_reference_heat_output: ['sensor', 'defrost_reference_heat_output', 'power'],
};

// --- Reading the sensors -----------------------------------------------------

// Everything is worked out in °C, K, L/h, W, bar and s, whatever Home Assistant shows.
const FACTOR = {
  flow: { 'L/h': 1, 'l/h': 1, 'L/min': 60, 'L/s': 3600, 'mL/s': 3.6, 'm³/h': 1000, 'm³/min': 60000, 'm³/s': 3.6e6, 'gal/min': 227.125, 'gal/h': 3.78541, 'gal/d': 0.157725, 'ft³/min': 1699.01 },
  power: { W: 1, mW: 0.001, kW: 1000, MW: 1e6, 'BTU/h': 0.293071 },
  time: { s: 1, ms: 0.001, min: 60, h: 3600, d: 86400 },
  pressure: { bar: 1, cbar: 0.01, mbar: 0.001, Pa: 1e-5, hPa: 0.001, kPa: 0.01, MPa: 10, psi: 0.0689476, mmHg: 0.00133322, inHg: 0.0338639 },
};

function toBase(kind, value, unit) {
  if (kind === 'temp') return unit === '°F' ? (value - 32) / 1.8 : unit === 'K' ? value - 273.15 : value;
  if (kind === 'delta') return unit === '°F' ? value / 1.8 : value;
  const table = FACTOR[kind];
  return table && unit ? value * (table[unit] ?? NaN) : value;
}

const isNumber = (x) => typeof x === 'number' && !Number.isNaN(x);
const asked = (x) => isNumber(x) && x > 0;
const flowEntity = (m) => (m.building_circuit_flow > 0 || !(m.building_circuit_flow_split > 0) ? 'building_circuit_flow' : 'building_circuit_flow_split');
const missing = (st) => !st || st.state === 'unavailable' || st.state === 'unknown' || st.state === '';

/** The part of the entity IDs in front of the sensor name, or null. */
export function findPrefix(states) {
  const end = '_compressor_speed_target';
  return Object.keys(states)
    .filter((id) => id.startsWith('sensor.') && id.endsWith(end))
    .map((id) => id.slice(7, -end.length))
    .filter((p) => `sensor.${p}_evaporating_temp` in states)
    .sort()[0] ?? null;
}

/** Before v0.11.0 a flag was a sensor that said 0 or 1. Leftovers of an old firmware don't count. */
export function isOldFirmware(states, ids) {
  return ['defrost_active', 'silent_mode_active'].some((name) => {
    const was = states[ids[name].replace('binary_sensor.', 'sensor.')];
    return !(ids[name] in states) && was !== undefined && !missing(was);
  });
}

/** Entity ID per name. Says nothing about whether the entity exists. */
export function entityIds(prefix, overrides = {}) {
  const ids = {};
  for (const [name, [domain, end]] of Object.entries(ENTITIES)) ids[name] = overrides[name] ?? `${domain}.${prefix}_${end}`;
  return ids;
}

/** The units the user picked for flow and pressure. */
export function unitsOf(states, ids) {
  const unit = (name) => states[ids[name]]?.attributes?.unit_of_measurement;
  return { flow: unit('building_circuit_flow') ?? unit('building_circuit_flow_split'), pressure: unit('low_pressure') ?? unit('high_pressure') };
}

function readValue(name, st) {
  const kind = ENTITIES[name][2];
  if (kind === 'text') return missing(st) ? null : st.state;
  if (kind === 'flag') return missing(st) ? null : st.state === 'on';
  return missing(st) ? NaN : toBase(kind, Number(st.state), st.attributes?.unit_of_measurement);
}

/** All values: numbers (NaN when unknown), flags (true, false or null) and texts. */
export function readValues(states, ids) {
  const v = {};
  for (const name of Object.keys(ENTITIES)) v[name] = readValue(name, states[ids[name]]);
  // A Split plus has its flow in the other register, and 0 in this one.
  const flows = [v.building_circuit_flow, v.building_circuit_flow_split].filter((x) => !Number.isNaN(x));
  v.flow = flows.length ? Math.max(...flows) : NaN;
  return v;
}

// --- What it is doing --------------------------------------------------------

/** The rules of the Status sensor in the example config, in the same order. Worked
 *  out here too, because older configs don't have that sensor. */
export function statusOf(v) {
  if (v.bus_connected === false || [v.demand_state, v.outdoor_mode, v.demand_mode].some(Number.isNaN)) return 'No data';
  if (!Number.isNaN(v.fault_code) && v.fault_code !== 65535) return 'Fault';
  if (v.outdoor_mode === 4 || v.demand_mode === 4) return 'Test';
  if (v.outdoor_mode === 5 || v.demand_state >= 5) return 'Defrosting';
  if (v.demand_state === 3 || v.compressor_speed > 0) return v.outdoor_mode === 1 ? 'Heating' : v.outdoor_mode === 2 ? 'Hot water' : 'Running';
  const wanted = v.demand_mode >= 1 && v.demand_mode <= 3;
  if (wanted && v.holdoff_countdown > 0) return 'Waiting';
  if (v.demand_state === 1 || (wanted && v.demand_state === 0)) return 'Starting';
  return v.demand_state === 4 ? 'Stopping' : 'Off';
}

/** Everything the texts and the drawing need. */
export function interpret(v) {
  const status = statusOf(v);
  const known = status !== 'No data';
  const on = known && v.compressor_speed > 0;
  const reversed = known && (v.defrost_active ?? (v.demand_state >= 6 && v.demand_state <= 8));
  const defrosting = status === 'Defrosting';
  // Heat Output has no sign: in a defrost it is heat taken from the water.
  const heat = defrosting && v.flow_temp < v.return_temp ? -v.heat_output : v.heat_output;
  // How far each of the two defrost limits has been reached, in percent. Only
  // known once the unit has measured its clean coil.
  const armed = !defrosting && v.defrost_reference_heat_output > 0 && v.defrost_capacity_loss_threshold > 0 && v.defrost_temp_difference_threshold > 0;
  const frost = armed
    ? Math.min(100, 100 * Math.max(0, v.defrost_capacity_loss / v.defrost_capacity_loss_threshold, (v.air_inlet_temp - v.evaporating_temp) / v.defrost_temp_difference_threshold))
    : NaN;
  const window = v.compressor_speed_max > 0 && v.compressor_speed_min > 0;
  return {
    ...v, status, known, on, reversed, defrosting, heat, frost,
    tank: v.outdoor_mode === 2,
    flowing: known && v.flow > 60,
    fanning: known && v.fan1_speed > 30,
    // The limit on speed changes is lifted during the start programme.
    startUp: v.demand_state === 3 && v.demand_mode === v.outdoor_mode && v.compressor_slew_limit >= 1.5 && window && v.compressor_speed_max - v.compressor_speed_min < 45,
    slowest: window && v.compressor_speed <= v.compressor_speed_min + 0.2,
  };
}

/** Why it does what it does, and what comes next. */
export function explain(m, f) {
  const turns = `${f.number(m.compressor_speed, 0)} turns per second`;
  const frost = Number.isNaN(m.frost) ? null : Math.round(m.frost);
  const wanted = Number.isNaN(m.requested_flow_temp) ? null : f.temp(m.requested_flow_temp, Number.isInteger(m.requested_flow_temp) ? 0 : 1);
  switch (m.status) {
    case 'No data':
      return m.bus_connected === false
        ? ['The sniffer hears nothing from the heat pump.', 'Check that the heat pump has power and that the sniffer is wired to the right terminals.']
        : ['Home Assistant gets no values from the sniffer.', 'Check that the sniffer has power and Wi-Fi.'];
    case 'Fault':
      return [`The unit reports fault F.${f.code(m.fault_code)}.`, 'Look the code up in the manual, or call your installer.'];
    case 'Test':
      return ['A test program from the installer menu is running.', 'It goes back to normal when the test ends.'];
    case 'Running':
      return ["The compressor runs in a mode this card doesn't know yet, such as cooling.", ''];
    case 'Heating': {
      if (m.demand_mode === 0) return ['Nothing asks for heat any more. The compressor is slowing down.', 'The compressor stops within seconds.'];
      if (m.demand_mode === 2) return ['The hot water tank asks for heat. The house still gets it while the speed is brought to where the valve can switch.', 'After about a minute and a half, the water goes to the tank.'];
      if (m.startUp) return [`It has just started. For the first three minutes the speed is kept between ${f.number(m.compressor_speed_min, 0)} and ${f.number(m.compressor_speed_max, 0)} turns per second, whatever the house needs.`, 'Then the controller sets the speed to what the house needs.'];
      const warm = m.flow_temp - m.requested_flow_temp > 0.5;
      return [
        m.slowest
          ? `The compressor is at its lowest allowed speed, ${turns}. It can't make less heat than this without stopping.`
          : `The house asks for ${wanted ? `${wanted} water` : 'heat'}, and the controller sets the speed to match: ${turns}.`,
        frost >= 50 ? `Frost has it ${frost}% of the way to a defrost. That usually follows within a quarter of an hour.`
          : m.slowest && warm ? 'If the water stays warmer than asked, the controller can stop it.'
            : frost >= 10 ? `It keeps going. Frost has it ${frost}% of the way to a defrost.`
              : 'It keeps going while the house asks for heat.',
      ];
    }
    case 'Hot water':
      if (m.demand_mode === 0) return ['The tank is warm. The compressor is slowing down.', 'The compressor stops within seconds.'];
      if (m.demand_mode === 1) return ['The tank is warm. The house asks for heat again, but the water still runs to the tank.', 'After about a minute and a half, the water goes to the house.'];
      return [
        `The tank asks for heat. ${m.requested_flow_temp - m.flow_temp > 5 ? `The controller asks for ${wanted} water, warmer than it is now, so` : 'So'} the compressor runs at ${turns}.`,
        frost >= 50 ? `Frost has it ${frost}% of the way to a defrost. That usually follows within a quarter of an hour.` : 'When the tank is warm, the house gets the heat again if it needs any.',
      ];
    case 'Defrosting':
      if (m.demand_state === 6) return ['The valve has reversed the circuit. The hot gas now goes to the outdoor coil.', 'The melting takes most of the 7 to 10 minutes.'];
      if (m.demand_state === 7) return ['The circuit runs backwards. It takes heat from the heating water and melts the ice from the inside.', 'As soon as the coil is clean, it turns back to heating.'];
      if (m.demand_state >= 8) return ['The ice is gone. The circuit turns back and the fan starts again.', 'Heating resumes within about two minutes.'];
      return ['There is too much frost on the outdoor coil. The compressor slows down first, so the circuit can be reversed safely.', 'The melting takes most of the 7 to 10 minutes.'];
    case 'Waiting':
      return ['Heat is wanted, but the compressor has to rest for three minutes after a stop.', `It can start again in ${f.number(m.holdoff_countdown, 0)} seconds.`];
    case 'Starting':
      return [`${m.demand_mode === 2 ? 'The tank' : 'The house'} asks for heat. The pump and the fan always run for a minute first.`, 'Then the compressor starts.'];
    case 'Stopping':
      return ['Nothing asks for heat any more, so the compressor is off. The fan runs on for 1 to 10 minutes.', m.holdoff_countdown > 0 ? `The compressor can't start again for another ${f.number(m.holdoff_countdown, 0)} seconds.` : 'Then the unit goes to standby.'];
    default:
      return [`Nothing asks for heat.${m.flowing ? ' The pump keeps the heating water moving.' : ''}`, 'It starts again when the controller asks for heat.'];
  }
}

// --- Numbers as the user reads them ------------------------------------------

const NBSP = '\u00a0';

/** Formats for the user's language, number format and units. */
export function formatter(hass, units = {}) {
  const locale = hass?.locale ?? {};
  const tags = { comma_decimal: 'en-US', decimal_comma: 'de', space_comma: 'fr', quote_decimal: 'de-CH', none: 'en-US', system: undefined };
  const tag = locale.number_format in tags ? tags[locale.number_format] : locale.language ?? 'en';
  const grouping = locale.number_format !== 'none';
  const cache = {};
  const number = (x, digits = 0) => {
    if (!isNumber(x)) return '–';
    cache[digits] ??= new Intl.NumberFormat(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: grouping });
    // No "-0", and a real minus sign.
    const text = cache[digits].format(Number(x.toFixed(digits)) === 0 ? 0 : x);
    return text.replace('-', '\u2212');
  };
  const us = hass?.config?.unit_system?.temperature === '°F';
  const degree = us ? '°F' : '°C';
  const flowUnit = units.flow in FACTOR.flow ? units.flow.replace('l/h', 'L/h') : 'L/h';
  const flowFactor = FACTOR.flow[flowUnit];
  const barUnit = units.pressure in FACTOR.pressure ? units.pressure : 'bar';
  const barFactor = FACTOR.pressure[barUnit];
  const withUnit = (text, unit) => (text === '–' ? text : `${text}${NBSP}${unit}`);
  const bare = {
    temp: (c, digits = 1) => number(us ? c * 1.8 + 32 : c, digits),
    pressure: (x) => number(x / barFactor, barFactor > 1 ? 2 : barFactor === 1 ? 1 : 0),
  };
  return {
    number,
    bare,
    units: { temp: degree, pressure: barUnit },
    code: (x) => String(Math.round(x)),
    temp: (c, digits = 1) => withUnit(bare.temp(c, digits), degree),
    delta: (k, digits = 1) => withUnit(number(us ? k * 1.8 : k, digits), degree),
    unit: (x, unit, digits = 0) => withUnit(number(x, digits), unit),
    percent: (x, digits = 0) => (isNumber(x) ? `${number(x, digits)}%` : '–'),
    flow: (x) => withUnit(number(x / flowFactor, flowFactor === 1 ? 0 : flowFactor < 100 ? 1 : 2), flowUnit),
    pressure: (x) => withUnit(bare.pressure(x), barUnit),
    power: (w, digits = 1) => (Math.abs(w) < 1000 ? withUnit(number(w, 0), 'W') : withUnit(number(w / 1000, digits), 'kW')),
    duration: (s) => (s < 3600 ? `${Math.floor(s / 60)}${NBSP}min` : `${Math.floor(s / 3600)}${NBSP}h ${Math.floor((s % 3600) / 60)}${NBSP}min`),
  };
}

/** Name and explanation of one part of the drawing. */
export function partText(id, m, f) {
  return {
    compressor: ['Compressor', m.on ? 'Squeezes the gas, which makes it hotter than the water. Nearly all the electricity goes here. Its speed is in turns per second (rps).' : 'Squeezes the gas so it gets hotter than the water. It is off now.'],
    valve: ['Reversing valve', m.reversed ? 'Now sends the hot gas outside, to melt the ice. The house side turns cold for a few minutes.' : 'Decides where the hot gas goes. Normally that is the water side. In a defrost it swaps the two, and the whole circuit runs backwards.'],
    expansion: ['Expansion valve', m.reversed ? 'Wide open during a defrost, to let as much refrigerant through as possible.' : 'Lets the pressure drop, which makes the refrigerant ice cold. It moves in small steps to keep the liquid a few degrees below its boiling point.'],
    fan: ['Fan', m.reversed ? 'Stands still during a defrost, so the heat stays in the coil.' : `Pulls outside air through the coil. More air means more free heat, but also more noise.${m.fanning ? '' : ' It is off now.'}`],
    coil: ['Outdoor coil', m.reversed ? 'Hot gas flows through it and melts the ice from the inside. The fan stands still so the heat stays in the coil.' : `The refrigerant boils here. It is colder than the outside air, so even cold air gives it heat. Below ${f.temp(0, 0)}, moisture from the air freezes on it.`],
    exchanger: ['Heat exchanger', m.reversed ? 'Now works in reverse: the refrigerant boils here and takes heat out of the heating water.' : 'The hot gas turns to liquid here and gives its heat to the water. The refrigerant and the water never mix.'],
    water: ['Water circuit', !m.flowing ? 'The pump is off.' : m.tank ? 'The water now goes to the hot water tank. The house waits.' : 'The pump sends the water around the house and back.'],
  }[id];
}

// --- Looking back ------------------------------------------------------------

const HOUR = 3600000;
const SPAN = 24 * HOUR;
// What statusOf needs. These few change seldom enough to load a whole day.
const STRIP = ['bus_connected', 'demand_mode', 'outdoor_mode', 'demand_state', 'fault_code', 'holdoff_countdown', 'compressor_speed'];
const KINDS = { Heating: 'Heating', 'Hot water': 'Hot water', Defrosting: 'Defrost', Running: 'Other', Test: 'Other', Fault: 'Fault', 'No data': 'No data' };
const KIND_COLOUR = {
  Heating: '#f47230', 'Hot water': '#257de0', Defrost: '#00b894', Idle: 'var(--c-idle)', Other: 'var(--am-mut)', Fault: 'var(--error-color,#db4437)', 'No data': 'repeating-linear-gradient(135deg,var(--c-idle) 0 2px,transparent 2px 6px)',
};

/** Home Assistant's answer as two lists per entity: times in ms, and states. */
export function parseHistory(answer) {
  return Object.fromEntries(Object.entries(answer).map(([id, rows]) => [id, { t: rows.map((r) => (r.lc ?? r.lu) * 1000), s: rows.map((r) => r.s) }]));
}

/** The states as they were at a moment. Units and names are today's. */
export function statesAt(history, live, ids, at) {
  const states = {};
  for (const id of Object.values(ids)) {
    if (!(id in live)) continue;
    const { t, s } = history[id] ?? { t: [], s: [] };
    let [low, high] = [0, t.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (t[mid] <= at) low = mid + 1; else high = mid;
    }
    states[id] = { ...live[id], state: low ? s[low - 1] : 'unknown' };
  }
  return states;
}

/** The sensors don't change at the same instant. A status that lasts a few
 * seconds only comes from that, so it goes to the one that follows. */
export function tidy(segments) {
  const out = [];
  let start = null;
  segments.forEach((segment, i) => {
    const from = start ?? segment.from;
    start = segment.to - from < 10000 && i < segments.length - 1 ? from : null;
    if (start !== null) return;
    const last = out.at(-1);
    if (last?.status === segment.status) last.to = segment.to;
    else out.push({ ...segment, from });
  });
  return out;
}

/** What the unit did: a list of { status, from, to }, without gaps. */
export function timeline(history, ids, from, to) {
  const events = STRIP.flatMap((name) => {
    const { t, s } = history[ids[name]] ?? { t: [], s: [] };
    return t.map((time, i) => [Math.max(from, time), name, s[i]]);
  }).sort((a, b) => a[0] - b[0]);
  const v = Object.fromEntries(STRIP.map((name) => [name, readValue(name)]));
  const segments = [{ status: 'No data', from, to }];
  events.forEach(([time, name, state], i) => {
    v[name] = readValue(name, { state });
    if (events[i + 1]?.[0] === time) return;
    const status = statusOf(v);
    const last = segments.at(-1);
    if (last.status === status) return;
    last.to = time;
    segments.push({ status, from: time, to });
  });
  return tidy(segments.filter((segment) => segment.to > segment.from));
}

/** The timeline in the few kinds the bar has colours for, from a time on. */
export function blocks(segments, from) {
  const out = [];
  for (const segment of segments) {
    if (segment.to <= from) continue;
    const kind = KINDS[segment.status] ?? 'Idle';
    const last = out.at(-1);
    if (last?.kind === kind) last.to = segment.to;
    else out.push({ kind, from: Math.max(from, segment.from), to: segment.to });
  }
  return out;
}

/** Times and days the way the user has set them. */
export function clockOf(hass) {
  const { locale = {}, config = {} } = hass;
  // 9:04 AM, but 09:04.
  const am = locale.time_format === '12' || (locale.time_format !== '24' && new Intl.DateTimeFormat(locale.language, { hour: 'numeric' }).resolvedOptions().hour12);
  const zone = locale.time_zone === 'server' && config.time_zone ? { timeZone: config.time_zone } : {};
  const cycle = locale.time_format === '12' ? { hour12: true } : locale.time_format === '24' ? { hourCycle: 'h23' } : {};
  const make = (language, options) => {
    const format = new Intl.DateTimeFormat(language, { ...options, ...zone });
    return (time) => format.format(time);
  };
  return {
    time: make(locale.language, { hour: am ? 'numeric' : '2-digit', minute: '2-digit', ...cycle }),
    hour: make(locale.language, am ? { hour: 'numeric', ...cycle } : { hour: '2-digit', minute: '2-digit', ...cycle }),
    weekday: make(locale.language, { weekday: 'short' }),
    date: make(locale.language, { day: 'numeric', month: 'short' }),
    day: make('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }),
    plain: make('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  };
}

// --- The refrigerant circuit --------------------------------------------------

const IDLE = 'var(--c-idle)';
// Pipe colours, °C to RGB. They work on a light and on a dark background.
const RAMP = [[-15, 23, 87, 172], [0, 84, 152, 224], [15, 160, 170, 168], [28, 240, 150, 95], [40, 232, 96, 32], [55, 176, 48, 8]];
const GRADIENT = `linear-gradient(90deg,${RAMP.map((s) => `rgb(${s.slice(1)}) ${Math.round((s[0] + 15) / 0.7)}%`).join(',')})`;

/** Pipe colour for a temperature in °C: blue is cold, grey in between, red is hot. */
export function heatColour(c) {
  if (!isNumber(c)) return IDLE;
  const t = Math.min(55, Math.max(-15, c));
  let k = 0;
  while (k < RAMP.length - 2 && t > RAMP[k + 1][0]) k += 1;
  const [a, b] = [RAMP[k], RAMP[k + 1]];
  const part = (t - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map((i) => Math.round(a[i] + (b[i] - a[i]) * part)).join(',')})`;
}

const HOUSE = 'M-28 40V-6L0 -34L28 -6V40Z M-9 40V14H9V40';
const TANK = 'M-22 -28Q-22 -38 0 -38Q22 -38 22 -28V30Q22 40 0 40Q-22 40 -22 30Z M-22 -6H22 M-22 12H22';
const PIPES = ['suck', 'push', 'left', 'right', 'low', 'high'];
export const PARTS = ['compressor', 'valve', 'expansion', 'fan', 'coil', 'exchanger', 'water'];

/** Pipes, colours and moving parts for the places in G, as the unit runs now. */
function circuit(m, W, G) {
  const { on, reversed: rev } = m;
  const cx = Math.round(W / 2);
  const { yt, yb } = G;
  const [cy, r] = G.comp;
  const cr = G.coil[0] + G.coil[2];
  const [hl, hr] = [G.hx[0], G.hx[0] + G.hx[2]];
  const [rl, ry, rr] = [G.rv[0], G.rv[1], G.rv[0] + G.rv[2]];
  const [p1, p2] = [cx - G.port, cx + G.port];

  // Each path starts where the refrigerant comes from, so the dots go its way.
  const path = {
    suck: `M${p1} ${ry}V${cy}H${cx - r + 6}`,
    push: `M${cx + r - 6} ${cy}H${p2}V${ry}`,
    left: rev ? `M${rl} ${yt}H${cr}` : `M${cr} ${yt}H${rl}`,
    right: rev ? `M${hl} ${yt}H${rr}` : `M${rr} ${yt}H${hl}`,
    low: rev ? `M${cr} ${yb}H${cx}` : `M${cx} ${yb}H${cr}`,
    high: rev ? `M${cx} ${yb}H${hl}` : `M${hl} ${yb}H${cx}`,
    il: rev ? `M${p2} ${ry}C${p2} ${ry + 40} ${p1} ${yt} ${rl} ${yt}` : `M${rl} ${yt}H${Math.max(rl, p1 - 14)}Q${p1} ${yt} ${p1} ${ry}`,
    ir: rev ? `M${rr} ${yt}C${p2} ${yt} ${p1} ${ry + 40} ${p1} ${ry}` : `M${p2} ${ry}Q${p2} ${yt} ${Math.min(rr, p2 + 14)} ${yt}H${rr}`,
  };
  const live = (c) => (on ? heatColour(c) : IDLE);
  const gasIn = live(m.compressor_inlet_temp);
  const gasOut = live(m.compressor_outlet_temp);
  const colour = {
    suck: gasIn, push: gasOut, left: rev ? gasOut : gasIn, right: rev ? gasIn : gasOut,
    low: live(m.eev_outlet_temp), high: live(m.condenser_outlet_temp),
  };
  colour.il = colour.left;
  colour.ir = colour.right;

  const fins = [];
  const n = W >= 680 ? 9 : 8;
  for (let i = 1; i <= n; i += 1) fins.push(`M${G.coil[0] + 12} ${(G.coil[1] + (i * G.coil[3]) / (n + 1)).toFixed(1)}H${cr - 12}`);
  const where = m.tank ? 'the tank' : 'the house';
  return {
    ...G, path, colour, where, cx, cy, r, cr, hl, hr, p1, p2, height: G.h, fins: fins.join(''),
    melting: m.defrosting && (m.demand_state === 6 || m.demand_state === 7),
    ice: m.defrosting && m.demand_state <= 7 ? 1 : isNumber(m.frost) ? m.frost / 100 : 0,
    // In steps, so a small change of speed doesn't make the dots jump.
    pace: [2.5, 1.75, 1.2, 0.8, 0.5][Math.min(4, Math.floor((m.compressor_speed || 0) / 20))],
    waterOut: m.flowing ? heatColour(m.flow_temp) : IDLE,
    waterBack: m.flowing ? heatColour(m.return_temp) : IDLE,
    coilColour: on ? heatColour(rev ? m.condensing_temp : m.evaporating_temp) : IDLE,
    plateGas: on ? heatColour(rev ? m.evaporating_temp : m.condensing_temp) : IDLE,
    plateWater: m.flowing ? heatColour((m.flow_temp + m.return_temp) / 2) : IDLE,
    title: !m.known ? 'No data from the circuit' : !on ? 'The circuit is at rest' : rev ? 'The circuit runs backwards: from the house to the outdoor coil' : `The circuit carries heat from outside to ${where}`,
  };
}

const BLADE = 'M0 0C-8 -6 -8 -20 1 -24C7 -20 7 -8 0 0Z';
const dots = (id) => `<path id="${id}" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 19" fill="none"></path>`;
const PART_BUTTONS = PARTS.map((p) => `<button type="button" class="hot" id="hot-${p}" data-part="${p}"></button>`).join('');
/** The drawing itself. --c-ink, --c-bg, --c-body, --c-idle and --c-ice colour it. */
const SVG = `<svg id="svg" width="100%" aria-hidden="true">
<g stroke-width="7" stroke-linejoin="round" fill="none"><path id="w0"></path><path id="w1"></path></g><g id="water-dots">${dots('w0d')}${dots('w1d')}</g>
<g id="pump"><circle r="13" fill="var(--c-body)" stroke="var(--c-ink)" stroke-width="2"></circle><path d="M-7 0L5 -7V7Z" fill="var(--c-ink)"></path></g>
<g stroke-width="9" stroke-linejoin="round" fill="none">${PIPES.map((p) => `<path id="p-${p}"></path>`).join('')}</g>
<rect id="rv" rx="12" fill="var(--c-body)"></rect>
<g stroke-width="9" fill="none"><path id="p-ir"></path><path id="p-gap" stroke="var(--c-body)" stroke-width="17"></path><path id="p-il"></path></g>
<g id="dots">${[...PIPES, 'il', 'ir'].map((p) => dots(`d-${p}`)).join('')}</g>
<rect id="coil" rx="10" fill="var(--c-body)"></rect><rect id="ice" rx="6" fill="var(--c-ice)"></rect><path id="fins" stroke-width="4" stroke-linecap="round" fill="none"></path>
<path id="tray" fill="none" stroke="#ff9d4d" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"></path>
<g id="drips" fill="var(--c-ice)"><circle class="drip" r="4"></circle><circle class="drip" r="4" style="animation-delay:.5s"></circle><circle class="drip" r="4" style="animation-delay:.9s"></circle></g>
<rect id="hx" rx="10" fill="var(--c-body)"></rect><path id="plate-gas" stroke-width="12" stroke-linecap="round"></path><path id="plate-water" stroke-width="12" stroke-linecap="round"></path>
<circle id="comp" fill="var(--c-ink)"></circle><path id="bow" fill="var(--c-ink)" stroke="var(--c-bg)" stroke-width="3" stroke-linejoin="round"></path>
<circle id="fan-ring" fill="var(--c-bg)" stroke="var(--c-ink)" stroke-width="2.5"></circle><g id="fan-at"><g id="fan" fill="var(--c-ink)" style="transform-origin:0 0">${[0, 120, 240].map((a) => `<path d="${BLADE}" transform="rotate(${a})"></path>`).join('')}</g></g>
<path id="home" fill="var(--c-bg)" stroke="var(--c-ink)" stroke-width="2.5" stroke-linejoin="round"></path>
</svg>`;

// --- The panels ---------------------------------------------------------------

/** The four headline numbers: name, value, remark, entity. */
export function numbers(m, f) {
  const { on } = m;
  const backwards = m.defrosting && m.heat < 0;
  // Just after the circuit turns round, a Split plus still reads a little heat
  // for 20 seconds. That would contradict the text beside it.
  const heat = m.defrosting && m.heat >= 0 ? NaN : m.heat;
  const cop = !on ? 'only while it runs' : m.defrosting ? 'not during a defrost' : 'known after two minutes';
  return [
    { id: 'electricity', name: 'Electricity', value: f.power(m.electric_power_consumption, 2), note: isNumber(m.mains_current) ? f.unit(m.mains_current, 'A', 1) : 'whole unit', entity: 'electric_power_consumption' },
    { id: 'heat', name: 'Heat', value: f.power(heat, 2), note: backwards ? 'taken from the water' : !on ? 'the compressor is off' : m.tank ? 'to the tank' : 'to the house', entity: 'heat_output' },
    { id: 'cop', name: 'COP', value: f.number(m.heat_pump_cop, 1), note: isNumber(m.heat_pump_cop) ? 'heat \u00f7 electricity' : cop, entity: 'heat_pump_cop' },
    { id: 'flow', name: 'Water flow', value: f.flow(m.flow), note: asked(m.building_circuit_flow_target) ? `asked for ${f.flow(m.building_circuit_flow_target)}` : m.flowing ? 'through the heat pump' : 'the pump is off', entity: flowEntity(m) },
  ];
}

/** Rows under the status: name, value, entity. */
export function statusRows(m, f) {
  return [
    ['Heat goes to', !m.on ? 'nowhere now' : m.reversed ? 'outdoor coil' : m.tank ? 'hot water tank' : 'house', 'outdoor_mode'],
    // A Split plus has no such sensor and always sends -0.1.
    ...(m.water_pressure < 0 ? [] : [['Water pressure', f.pressure(m.water_pressure), 'water_pressure']]),
    ['Fault', !isNumber(m.fault_code) ? '–' : m.fault_code === 65535 ? 'none' : `F.${f.code(m.fault_code)}`, 'fault_code'],
  ];
}

/** The water temperature with its target, and the rows under it. */
export function temperatures(m, f) {
  const off = m.flow_temp - m.requested_flow_temp;
  const wanted = m.demand_mode > 0 && asked(m.requested_flow_temp) && isNumber(off);
  return {
    value: f.temp(m.flow_temp),
    entity: 'flow_temp',
    note: `Water to the ${m.tank ? 'tank' : 'house'}`,
    target: !wanted ? '' : `Asked for ${f.temp(m.requested_flow_temp)}, ${Math.abs(off) < 0.25 ? 'and it is there' : `now ${f.delta(Math.abs(off))} ${off < 0 ? 'below' : 'above'} that`}`,
    rows: [
      ['Water back', f.temp(m.return_temp), 'return_temp'],
      ['Difference', m.flowing ? f.delta(m.flow_temp - m.return_temp) : '–', 'return_temp'],
      ['Outside air', f.temp(m.air_inlet_temp), 'air_inlet_temp'],
    ],
  };
}

/** What is on: name, on or off, value, remark, entity. */
export function running(m, f) {
  const limits = m.compressor_speed_max > 0 && m.compressor_speed_min < m.compressor_speed_max ? `, allowed ${f.number(m.compressor_speed_min, 0)} to ${f.number(m.compressor_speed_max, 0)}` : '';
  const flag = (value) => (value === null ? '–' : value ? 'on' : 'off');
  return [
    ['Compressor', m.on, m.on ? f.unit(m.compressor_speed, 'rps') : 'off',
      m.on && asked(m.compressor_speed_target) ? `Asked for ${f.number(m.compressor_speed_target, 0)}${limits}` : !m.on && m.holdoff_countdown > 0 ? `Rests for another ${f.number(m.holdoff_countdown, 0)} seconds` : '', 'compressor_speed'],
    ['Fan', m.fanning, m.fanning ? f.unit(m.fan1_speed, 'rpm') : 'off', m.fanning && asked(m.fan_speed_target) ? `Asked for ${f.number(m.fan_speed_target, 0)}` : '', 'fan1_speed'],
    ['Water pump', m.flowing, isNumber(m.building_pump_power) ? (m.building_pump_power > 0 ? f.percent(m.building_pump_power) : 'off') : m.flowing ? 'on' : 'off', '', isNumber(m.building_pump_power) ? 'building_pump_power' : flowEntity(m)],
    ['Quiet mode', m.silent_mode_active, flag(m.silent_mode_active), '', 'silent_mode_active'],
    ['Drip tray heater', m.tray_heater_active, flag(m.tray_heater_active), '', 'tray_heater_active'],
  ];
}

/** How far the unit is towards a defrost, and the two limits that start one. */
export function frostPanel(m, f) {
  if (![m.defrost_reference_heat_output, m.defrost_capacity_loss_threshold, m.defrost_temp_difference_threshold].some(isNumber)) return null;
  const lead = m.defrosting ? ['Now', 'It is melting the ice off the outdoor coil.']
    : isNumber(m.frost) ? [f.percent(Math.round(m.frost)), 'of the way to a defrost. The first limit to be reached starts it.']
      : m.on && m.evaporating_temp < 0 ? ['Not known yet', 'The coil is below freezing. The unit first measures how it performs when clean.']
        : ['No frost', 'Frost only forms while the coil is colder than freezing.'];
  const limit = (value, text) => (asked(value) ? `A defrost starts at ${text}` : 'No limit set now');
  const since = m.time_since_defrost;
  return {
    value: lead[0],
    note: lead[1],
    items: [
      { id: 'loss', name: 'Heat lost to frost', value: f.percent(m.defrost_capacity_loss, 1), note: limit(m.defrost_capacity_loss_threshold, f.percent(m.defrost_capacity_loss_threshold, 1)), entity: 'defrost_capacity_loss' },
      { id: 'colder', name: 'Coil colder than the air by', value: m.on && !m.reversed ? f.delta(m.air_inlet_temp - m.evaporating_temp) : '–', note: limit(m.defrost_temp_difference_threshold, f.delta(m.defrost_temp_difference_threshold)), entity: 'defrost_temp_difference_threshold' },
      { id: 'since', name: 'Since the last defrost', value: !isNumber(since) ? '–' : m.defrosting ? 'now' : since > 0 ? f.duration(since) : 'over 18 hours', note: 'The unit counts up to 18 hours', entity: 'time_since_defrost' },
    ],
  };
}

// --- The drawing --------------------------------------------------------------

const VALUES = ['speed', 'gas_in', 'gas_out', 'low', 'high', 'rise_gas', 'rise_pressure', 'air', 'fan', 'boil', 'condense', 'frost', 'at_coil', 'at_exchanger', 'expanded', 'liquid', 'steps', 'out', 'back', 'flow'];

/** The whole drawing, W pixels wide: every reading where it is measured. */
export function drawing(m, W, f) {
  const wide = W >= 680;
  const { on, reversed: rev } = m;
  const cx = Math.round(W / 2);
  const side = wide ? 88 : W < 300 ? 56 : 64;
  const inset = W < 300 ? 0 : 3;
  const port = wide ? 70 : Math.min(62, cx - side - 20);
  const G = wide
    ? { h: 414, coil: [112, 140, side, 232], hx: [W - 112 - side, 140, side, 232], yt: 200, yb: 340, comp: [84, 44], rv: [cx - 92, 150, 184, 76], port, fan: [52, 238, 38], home: [W - 40, 238, 1], pump: [W - 86, 340, 13, 0], water: [`M${W - 112} 200H${W - 40}V204`, `M${W - 40} 278V340H${W - 112}`], iceOpacity: [0.62, 0.3], tray: true }
    : { h: 450, coil: [2, 206, side, 200], hx: [W - side - 2, 206, side, 200], yt: 236, yb: 376, comp: [66, 38], rv: [cx - port - 12, 186, 2 * port + 24, 74], port, fan: [33, 128, 26], home: [W - 33, 132, 0.8], pump: [W - 19, 186, 9, -90], water: [`M${W - 47} 206V164`, `M${W - 19} 164V206`], iceOpacity: [0.62, 0.3], tray: true };
  const d = circuit(m, W, G);
  const { p1, p2, cr, hl, hr, cy } = d;

  // name: [x, y, width, align, name, value, entity, style]
  const mid = G.coil[1] + G.coil[3] / 2 - 21;
  const pair = (a, b) => (a === '–' || b === '–' ? '–' : `${a} ${on ? '\u2192' : '/'} ${b}`);
  const both = {
    speed: [cx - 34, cy - 23, 68, 'center', '', f.number(m.compressor_speed, 0), 'compressor_speed', 'speed'],
    boil: [G.coil[0] + inset, mid, side - 2 * inset, 'center', rev ? 'condenses' : 'boils at', on ? f.temp(rev ? m.condensing_temp : m.evaporating_temp) : '–', rev ? 'condensing_temp' : 'evaporating_temp', 'chip'],
    condense: [hl + inset, mid, side - 2 * inset, 'center', rev ? 'boils at' : 'condenses', on ? f.temp(rev ? m.evaporating_temp : m.condensing_temp) : '–', rev ? 'evaporating_temp' : 'condensing_temp', 'chip'],
    frost: [G.coil[0] + inset, mid + 48, side - 2 * inset, 'center', 'frost', m.frost >= 1 ? f.percent(m.frost) : '–', 'defrost_capacity_loss', 'chip'],
  };
  const lower = Math.floor((hl - cr) / 2) - 8;
  const names = rev ? ['Liquid', 'After valve'] : ['After valve', 'Liquid'];
  // Superheat belongs where the refrigerant boils, subcooling where it condenses.
  const sides = [['Superheat', on ? f.delta(m.superheat) : '–', 'superheat'], ['Subcooling', on ? f.delta(m.subcooling) : '–', 'subcooling']];
  const [atCoil, atExchanger] = rev ? sides.reverse() : sides;
  const values = wide
    ? {
      ...both,
      gas_in: [p1 - 124, 34, 110, 'right', 'Gas in', f.temp(m.compressor_inlet_temp), 'compressor_inlet_temp'],
      low: [p1 - 124, 76, 110, 'right', on ? 'Low pressure' : 'Pressure', f.pressure(m.low_pressure), 'low_pressure'],
      gas_out: [p2 + 14, 34, 110, 'left', 'Gas out', f.temp(m.compressor_outlet_temp), 'compressor_outlet_temp'],
      high: [p2 + 14, 76, 110, 'left', on ? 'High pressure' : 'Pressure', f.pressure(m.high_pressure), 'high_pressure'],
      air: [0, 150, 104, 'center', 'Outside air', f.temp(m.air_inlet_temp), 'air_inlet_temp'],
      fan: [0, 282, 104, 'center', '', f.unit(m.fan1_speed, 'rpm'), 'fan1_speed'],
      at_coil: [cr + 14, 246, lower - 14, 'left', ...atCoil],
      expanded: [cr + 14, 290, lower - 14, 'left', names[0], f.temp(m.eev_outlet_temp), 'eev_outlet_temp'],
      at_exchanger: [hl - lower, 246, lower - 14, 'right', ...atExchanger],
      liquid: [hl - lower, 290, lower - 14, 'right', names[1], f.temp(m.condenser_outlet_temp), 'condenser_outlet_temp'],
      steps: [cx - 62, 377, 124, 'center', '', f.unit(m.eev_position, 'steps'), 'eev_position'],
      out: [hr + 8, 150, 104, 'right', 'Water out', f.temp(m.flow_temp), 'flow_temp'],
      back: [hr + 8, 354, 104, 'right', 'Water back', f.temp(m.return_temp), 'return_temp'],
      flow: [hr + 8, 392, 104, 'right', '', f.flow(m.flow), flowEntity(m)],
    }
    : {
      ...both,
      rise_gas: [p1 + 8, 108, 2 * port - 16, 'center', `Gas, ${f.units.temp}`, pair(f.bare.temp(m.compressor_inlet_temp), f.bare.temp(m.compressor_outlet_temp)), 'compressor_outlet_temp'],
      rise_pressure: [p1 + 8, 146, 2 * port - 16, 'center', `Pressure, ${f.units.pressure}`, pair(f.bare.pressure(m.low_pressure), f.bare.pressure(m.high_pressure)), 'high_pressure'],
      air: [0, 52, 72, 'left', 'Outside air', f.temp(m.air_inlet_temp), 'air_inlet_temp'],
      fan: [0, 162, 72, 'left', '', f.unit(m.fan1_speed, 'rpm'), 'fan1_speed'],
      at_coil: [cr + 6, 284, lower, 'left', ...atCoil],
      expanded: [cr + 6, 326, lower, 'left', names[0], f.temp(m.eev_outlet_temp), 'eev_outlet_temp'],
      at_exchanger: [hl - 6 - lower, 284, lower, 'right', ...atExchanger],
      liquid: [hl - 6 - lower, 326, lower, 'right', names[1], f.temp(m.condenser_outlet_temp), 'condenser_outlet_temp'],
      steps: [cx - 45, 426, 90, 'center', '', f.unit(m.eev_position, 'steps'), 'eev_position'],
      out: [W - 72, 0, 72, 'right', 'Water out', f.temp(m.flow_temp), 'flow_temp'],
      back: [W - 72, 38, 72, 'right', 'Water back', f.temp(m.return_temp), 'return_temp'],
      flow: [W - 72, 76, 72, 'right', '', f.flow(m.flow), flowEntity(m)],
    };

  // name: [name, x, y, width, height, name at the top]
  const parts = wide
    ? {
      compressor: ['Compressor', cx - 60, 8, 120, 128, true], valve: ['Reversing valve', cx - 98, 144, 196, 104], expansion: ['Expansion valve', cx - 66, 318, 132, 62],
      fan: ['', 6, 192, 92, 92], coil: ['Outdoor coil', 104, 132, 104, 266], exchanger: ['Heat exchanger', W - 212, 132, 112, 266], water: ['', W - 78, 196, 76, 90],
    }
    : {
      compressor: ['Compressor', cx - 50, 2, 100, 106, true], valve: ['Reversing valve', cx - port - 16, 182, 2 * port + 32, 98], expansion: ['Expansion valve', cx - 45, 354, 90, 74],
      fan: ['', 2, 98, 62, 62], coil: ['Outdoor coil', 0, 202, side + 6, 246], exchanger: ['Heat exchanger', W - side - 10, 202, side + 10, 246], water: ['', W - 66, 96, 66, 74],
    };

  const chip = !m.known ? 'No data' : !on ? 'At rest' : rev ? 'Reversed' : 'Running';
  return { ...d, wide, values, parts, chip };
}

const STYLE = `
:host{display:block;--am-card:var(--card-background-color,#fff);--am-ink:var(--primary-text-color,#191b1a);--am-mut:var(--secondary-text-color,#5c615f);--am-line:var(--divider-color,#dcdedb)}
ha-card{display:block;box-sizing:border-box;padding:16px;color:var(--am-ink);line-height:1.4}
h2,h3,p{margin:0}
.small{font-size:13px;color:var(--am-mut)}
.dot{flex:none;width:12px;height:12px;border-radius:50%}
button{font:inherit;color:inherit;cursor:pointer;background:none;border:0;padding:0;text-align:left}
button:focus-visible{outline:3px solid var(--primary-color,#257de0);outline-offset:1px}
.row{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;min-height:44px;padding:5px 0;border-top:1px solid var(--am-line)}
.row b{flex:none;text-align:right;font-variant-numeric:tabular-nums}
.stage{position:relative}
svg{position:absolute;inset:0;display:block;pointer-events:none;overflow:visible}
.hot{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;line-height:1.15;text-align:center;border-radius:12px}
.run{animation:run 1s linear infinite}.spin{animation:spin 1.6s linear infinite}.drip{animation:drip 1.4s ease-in infinite}
.still .run,.still .spin,.still .drip{animation:none}
@keyframes run{to{stroke-dashoffset:-20}}@keyframes spin{to{transform:rotate(360deg)}}@keyframes drip{from{transform:translateY(0);opacity:1}to{transform:translateY(22px);opacity:0}}
@media (prefers-reduced-motion:reduce){.run,.spin,.drip{animation:none}}
:host{--c-bg:color-mix(in srgb,var(--am-ink) 4%,var(--am-card));--c-body:color-mix(in srgb,var(--am-ink) 13%,var(--am-card));--c-idle:color-mix(in srgb,var(--am-ink) 26%,var(--am-card));--c-ink:var(--am-ink);--c-soft:var(--am-mut);--c-ice:#6cc4e8}
.title{margin-bottom:12px;font-size:22px;font-weight:500}
#old{margin-bottom:12px;border-left:4px solid var(--warning-color,#ffa600)}
.all{display:grid;gap:12px;container-type:inline-size}
.kpis{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.kpi{display:flex;flex-direction:column;justify-content:flex-start;align-items:flex-start;min-width:0;padding-left:12px;border-left:3px solid var(--c)}
.kpi b{display:block;font-size:24px;line-height:1.25;font-weight:700;font-variant-numeric:tabular-nums}
.name{font-size:13px;font-weight:600;color:color-mix(in srgb,var(--c) 62%,var(--am-ink))}
.panels{display:flex;flex-wrap:wrap;gap:12px}
.panels>*{flex:1 1 260px;min-width:0}
h3{font-size:14px;line-height:1.3;font-weight:600;color:var(--am-mut)}
.big{display:flex;align-items:center;gap:10px;margin-top:4px;font-size:26px;line-height:1.25;font-weight:700;font-variant-numeric:tabular-nums}
.why{margin-top:10px}.next{margin-top:6px;color:var(--am-mut)}
.rows{margin-top:12px}
.row .lamp{display:flex;align-items:center;gap:10px}.row .lamp::before{content:"";flex:none;width:9px;height:9px;border-radius:50%;background:var(--am-line);box-shadow:inset 0 0 0 1px var(--am-mut)}
.row .lamp.on::before{background:#00a884;box-shadow:0 0 0 3px color-mix(in srgb,#00a884 25%,transparent)}
.lamp>span{display:block}
.frost{display:grid;gap:16px}
.limits{display:grid;gap:14px}
.limits .kpi b{font-size:19px}
.head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px}
.chip-out{font-size:13px;font-weight:600;padding:3px 12px;border-radius:14px;border:1px solid var(--am-line)}
.panel{background:var(--c-bg);color:var(--c-ink);border-radius:14px;padding:12px 8px}
.stage{max-width:980px;margin:0 auto}
.hot{border:1.5px solid transparent;padding:2px 0;font-size:13px;font-weight:600;color:var(--c-ink)}
.wide .hot{font-size:14px;white-space:nowrap}
.hot:hover{border-color:var(--c-idle)}.hot[aria-pressed=true]{border-color:var(--c-ink)}
.value{position:absolute;box-sizing:border-box;font-variant-numeric:tabular-nums;line-height:1.2;white-space:nowrap;border-radius:6px}
.value span{display:block;font-size:12px;color:var(--c-soft)}.value b{display:block;font-size:15px;font-weight:700;color:var(--c-ink)}
.wide .value b{font-size:17px}.value:hover b{text-decoration:underline}
.value.chip{background:color-mix(in srgb,var(--c-bg) 86%,transparent);padding:3px 0 4px}.value.chip b{font-size:14px}.wide .value.chip b{font-size:17px}
.value.speed b{font-size:22px;line-height:1.1;color:var(--c-bg)}.value.speed::after{content:"rps";display:block;font-size:12px;font-weight:600;color:var(--c-bg);line-height:1.1}
.tight .hot{font-size:12px}.tight .value b{font-size:14px}.tight .value.chip b{font-size:13px}.tight .value.chip span{font-size:11px}.tight .value.speed b{font-size:22px}
.about{max-width:980px;margin:10px auto 0;padding:10px 8px 0;border-top:1px solid var(--c-body);font-size:14px;min-height:62px;color:var(--c-soft)}.about b{color:var(--c-ink)}
.scale{display:flex;align-items:center;gap:8px;white-space:nowrap;max-width:980px;margin:10px auto 0;padding:0 8px;font-size:12px;color:var(--c-soft)}
.scale i{flex:0 1 140px;height:8px;border-radius:4px;background:${GRADIENT}}
#s-time{padding:12px 16px}
.past #s-time{position:sticky;background:var(--am-card);top:calc(var(--header-height,0px) + 4px);z-index:3;box-shadow:0 2px 10px rgb(0 0 0/.18)}
.waiting>:not(#s-time){opacity:.45}
.bar-top{display:flex;justify-content:space-between;align-items:center;gap:4px 12px}
.bar-top .big{margin:0;font-size:20px;white-space:nowrap}
.keys{display:flex;gap:4px}
.keys button{display:grid;place-items:center;box-sizing:border-box;min-width:44px;height:44px;border:1px solid var(--am-line);border-radius:22px;font-weight:600}
.keys button:hover{border-color:var(--am-mut)}.keys button[disabled]{opacity:.35;cursor:default}
.keys svg{position:static;fill:currentColor}
#live{padding:0 14px;grid-auto-flow:column;gap:7px}#live::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--am-line);box-shadow:inset 0 0 0 1px var(--am-mut)}
#live[aria-pressed=true]::before{background:#00a884;box-shadow:0 0 0 3px color-mix(in srgb,#00a884 25%,transparent)}
.bar{position:relative;height:44px;margin:4px 4px 0}
.bar>div{position:absolute;inset:9px 0;border-radius:4px;overflow:hidden;background:var(--c-bg)}
.bar i{position:absolute;top:0;bottom:0}
.bar input{position:absolute;top:0;left:-4px;width:calc(100% + 8px);height:44px;margin:0;background:none;-webkit-appearance:none;appearance:none;cursor:pointer;touch-action:pan-y}
.bar input::-webkit-slider-runnable-track{height:44px;background:none}
.bar input::-webkit-slider-thumb{-webkit-appearance:none;box-sizing:border-box;width:8px;height:40px;margin-top:2px;border-radius:4px;background:var(--am-ink);border:2px solid var(--am-card)}
.bar input::-moz-range-track{background:none}
.bar input::-moz-range-thumb{box-sizing:border-box;width:8px;height:40px;border-radius:4px;background:var(--am-ink);border:2px solid var(--am-card)}
.bar input:focus-visible{outline:3px solid var(--primary-color,#257de0);outline-offset:1px;border-radius:6px}
.bar input[disabled]{visibility:hidden}
.ticks{position:relative;height:18px;margin:-4px 4px 0;font-size:12px;color:var(--am-mut)}
.ticks span{position:absolute;transform:translateX(-50%);white-space:nowrap}.ticks .odd{display:none}
.legend{display:flex;flex-wrap:wrap;gap:2px 14px;margin-top:6px;font-size:13px;color:var(--am-mut)}
.legend span{display:inline-flex;align-items:center;gap:6px}.legend i{width:11px;height:11px;border-radius:3px}
[hidden]{display:none!important}
@container (max-width:599px){.past .legend{display:none}}
@container (max-width:339px){#live{gap:0;padding:0;font-size:0}}
@container (min-width:600px){#s-time{padding:14px 20px}.ticks .odd{display:block}.bar-top .big{font-size:26px}.keys{gap:6px}.about{min-height:40px}.kpis{grid-template-columns:repeat(4,1fr)}.kpi b{font-size:28px}.limits .kpi b{font-size:21px}.limits{grid-template-columns:repeat(3,1fr)}.panel{padding:16px}ha-card{padding:20px}}
@container (min-width:900px){.frost{grid-template-columns:1fr 3fr;gap:24px}}
@supports not (color:color-mix(in srgb,red,blue)){:host{--c-bg:var(--am-card);--c-body:var(--secondary-background-color,#e5e5e5);--c-idle:var(--disabled-color,#bdbdbd)}.name{color:inherit}.value.chip{background:var(--c-bg)}}`;

const STATUS_COLOUR = {
  Heating: '#f47230', 'Hot water': '#257de0', Defrosting: '#00b894', Starting: '#f2a600', Stopping: '#8b9793', Waiting: '#8b9793', Running: '#f47230', Fault: 'var(--error-color, #db4437)', Test: '#f2a600',
};

const COLOURS = { electricity: '#e0a100', heat: '#f47230', cop: '#00a884', flow: '#257de0', loss: '#f47230', colder: '#257de0', since: '#00a884' };
const figure = (id) => `<button type="button" class="kpi" id="k-${id}" style="--c:${COLOURS[id]}"><span class="name" id="k-${id}-name"></span><b id="k-${id}-value"></b><span class="small" id="k-${id}-note"></span></button>`;
const PLAY = 'M5 2.5v13L15.5 9z';
const PAUSE = 'M4.5 3H8v12H4.5zM10 3h3.5v12H10z';
const key = (id, name, path) => `<button type="button" id="${id}" title="${name}" aria-label="${name}"><svg width="18" height="18" aria-hidden="true"><path id="${id}-icon" d="${path}"></path></svg></button>`;
const HTML = `<style>${STYLE}</style>
<div class="title" id="title"></div>
<ha-card id="empty"></ha-card>
<ha-card id="old"></ha-card>
<div class="all" id="main">
<ha-card id="s-time"><div class="bar-top"><div><div class="big" id="clock"></div></div>
<div class="keys">${key('earlier', 'Previous change', 'M4 3h2.5v5.5L15 3v12L6.5 9.5V15H4z')}${key('play', 'Play', '')}${key('later', 'Next change', 'M14 3h-2.5v5.5L3 3v12l8.5-5.5V15H14z')}<button type="button" id="live" title="Back to now">Live</button></div></div>
<div class="small" id="clock-note"></div>
<div class="bar"><div id="strip"></div><input type="range" id="slider" min="0" max="1440" step="1" aria-label="Look back in the last 24 hours"></div>
<div class="ticks" id="ticks" aria-hidden="true"></div><div class="legend" id="legend"></div></ha-card>
<ha-card id="s-numbers"><div class="kpis">${['electricity', 'heat', 'cop', 'flow'].map(figure).join('')}</div></ha-card>
<div class="panels" id="panels">
<ha-card id="s-status"><h3>Status</h3><h2 class="big"><span class="dot" id="dot"></span><span id="now"></span></h2><div class="small" id="since"></div>
<p class="why" id="why"></p><p class="next" id="next"></p><div class="rows" id="status-rows"></div></ha-card>
<ha-card id="s-temperatures"><h3>Temperatures</h3><button type="button" class="big" id="water"></button><div class="small" id="water-note"></div><div class="small" id="water-target"></div><div class="rows" id="temperature-rows"></div></ha-card>
<ha-card id="s-running"><h3>What is running</h3><div class="rows" id="running-rows"></div></ha-card>
</div>
<ha-card id="s-circuit"><div class="head"><h3>Refrigerant circuit</h3><span class="chip-out" id="chip"></span></div>
<div class="panel"><div class="stage" id="stage">${PART_BUTTONS}
${SVG}
${VALUES.map((v) => `<button type="button" class="value" id="v-${v}" title="Show history"><span id="v-${v}-name"></span><b id="v-${v}-value"></b></button>`).join('')}
</div>
<div class="scale"><span id="cold"></span><i aria-hidden="true"></i><span id="hot"></span><span>pipe colour</span></div>
<div class="about" aria-live="polite"><b id="about-name"></b> <span id="about-text"></span></div></div></ha-card>
<ha-card id="s-frost"><div class="frost"><div><h3>Next defrost</h3><div class="big" id="frost-value"></div><div class="small" id="frost-note"></div></div>
<div class="limits">${['loss', 'colder', 'since'].map(figure).join('')}</div></div></ha-card>
</div>`;

const FORM_LABELS = { title: 'Title', prefix: 'Entity prefix', sections: 'Show', animation: 'Moving dots and fan' };
const FORM_HELP = {
  prefix: 'What the entity IDs start with, such as arotherm_modbus. Leave empty to find it automatically.',
  sections: 'Leave empty to show everything.',
  animation: 'Turn off on a slow wall tablet.',
};

const Base = globalThis.HTMLElement ?? class {};

/** All key values at a glance, for beginners and experts. */
export class ArothermModbusCard extends Base {
  static getStubConfig() {
    return {};
  }

  static getConfigForm() {
    return {
      schema: [
        { name: 'title', selector: { text: {} } },
        { name: 'prefix', selector: { text: {} } },
        { name: 'sections', selector: { select: { multiple: true, options: Object.entries(SECTIONS).map(([value, label]) => ({ value, label })) } } },
        { name: 'animation', default: true, selector: { boolean: {} } },
      ],
      computeLabel: (field) => FORM_LABELS[field.name],
      computeHelper: (field) => FORM_HELP[field.name],
    };
  }

  constructor() {
    super();
    this._part = null; // the part that is explained
    this._width = 0;
    this._drawn = new WeakMap();
    this._forget();
  }

  setConfig(config) {
    const entities = config?.entities ?? {};
    if (typeof entities !== 'object' || Array.isArray(entities)) throw new Error('entities must be a list of name: entity pairs');
    const wrong = Object.keys(entities).filter((name) => !(name in ENTITIES));
    if (wrong.length) throw new Error(`Unknown name under entities: ${wrong.join(', ')}. Known names: ${Object.keys(ENTITIES).join(', ')}`);
    if (config.prefix !== undefined && typeof config.prefix !== 'string') throw new Error('prefix must be text');
    const sections = config?.sections ?? [];
    if (!Array.isArray(sections)) throw new Error('sections must be a list');
    const odd = sections.filter((name) => !(name in SECTIONS));
    if (odd.length) throw new Error(`Unknown section: ${odd.join(', ')}. Known sections: ${Object.keys(SECTIONS).join(', ')}`);
    this._sections = new Set(sections.length ? sections : Object.keys(SECTIONS));
    this._forget();
    this._config = config;
    this._ids = null;
    this._plan();
  }

  getCardSize() {
    return 6 * (this._sections?.size ?? 7);
  }

  getGridOptions() {
    return { columns: 'full', min_columns: 12 };
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    // Home Assistant sends every change in the house. Draw only our own.
    if (old && this._ids && old.locale === hass.locale && old.config === hass.config
      && Object.values(this._ids).every((id) => old.states[id] === hass.states[id])) return;
    this._plan();
  }

  get hass() {
    return this._hass;
  }

  connectedCallback() {
    if (!this.shadowRoot) this._build();
    this._resize ??= new ResizeObserver(() => {
      const width = Math.floor(this._el.stage.clientWidth);
      if (width && width !== this._width) {
        this._width = width;
        this._plan();
      }
    });
    this._resize.observe(this._el.stage);
    // "3 min" has to count on while no sensor changes.
    this._clock = setInterval(() => this._plan(), 30000);
    this._plan();
  }

  disconnectedCallback() {
    this._resize?.disconnect();
    clearInterval(this._clock);
    this._go(null);
  }

  _build() {
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = HTML;
    this._el = {};
    root.querySelectorAll('[id]').forEach((el) => { this._el[el.id] = el; });
    this._drips = [...root.querySelectorAll('.drip')];
    root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (button?.dataset.part) {
        // A second tap on the same part closes its explanation.
        this._part = this._part === button.dataset.part ? null : button.dataset.part;
        this._plan();
      } else if (button?.dataset.entity) {
        this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId: button.dataset.entity } }));
      }
    });
    const { earlier, play, later, live, slider } = this._el;
    // The slider's right end is now.
    slider.addEventListener('input', () => this._go(Date.now() - (1440 - slider.value) * 60000));
    live.addEventListener('click', () => this._go(null));
    play.addEventListener('click', () => (this._timer ? this._go(this._at) : this._play()));
    // Like on a music player: first back to the start of this block.
    earlier.addEventListener('click', () => this._go(this._starts().filter((t) => t < (this._at ?? Date.now()) - 60000).at(-1) ?? this._at));
    later.addEventListener('click', () => this._go(this._starts().find((t) => t > this._at) ?? null));
  }

  _plan() {
    if (this._planned || !this._el || !this._hass || !this._config) return;
    this._planned = true;
    requestAnimationFrame(() => {
      this._planned = false;
      if (this.isConnected) this._draw();
    });
  }

  /** Changes the page only where the value differs from what is there. */
  _set(id, values) {
    const el = this._el[id] ?? id;
    let drawn = this._drawn.get(el);
    if (!drawn) this._drawn.set(el, drawn = {});
    for (const [name, value] of Object.entries(values)) {
      if (drawn[name] === value) continue;
      drawn[name] = value;
      if (name === 'text') el.textContent = value;
      else if (name === 'value') el.value = value;
      else if (typeof value === 'boolean') el.toggleAttribute(name, value);
      else if (name === 'class') el.setAttribute('class', value);
      else if (name.startsWith('$')) el.style.setProperty(name.slice(1), value);
      else el.setAttribute(name, value);
    }
  }

  _draw() {
    const { states } = this._hass;
    const config = this._config;
    if (!this._ids) {
      const prefix = config.prefix?.trim().replace(/^sensor\.|_$/g, '') || findPrefix(states);
      const enough = config.entities && ['demand_state', 'outdoor_mode', 'demand_mode', 'compressor_speed'].every((n) => config.entities[n]);
      if (prefix || enough) this._ids = entityIds(prefix ?? 'arotherm_modbus', config.entities);
    }
    this._set('title', { text: config.title ?? '', hidden: !config.title });
    const found = this._ids && ['demand_state', 'compressor_speed'].some((name) => this._ids[name] in states);
    this._set('main', { hidden: !found });
    this._set('empty', {
      hidden: Boolean(found),
      text: this._ids
        ? `No heat pump sensors found that start with sensor.${config.prefix ?? 'arotherm_modbus'}_. Check the prefix in the card's settings.`
        : `No heat pump sensors found. This card needs the aroTHERM Modbus firmware, ${FIRMWARE} or newer. Do you have that? Then set the prefix in the card's settings to what your entity IDs start with.`,
    });
    this._set('old', {
      hidden: !found || !isOldFirmware(states, this._ids),
      text: `This card needs the aroTHERM Modbus firmware ${FIRMWARE} or newer, and yours is older. Some values are missing until you update it in ESPHome.`,
    });
    if (!found) return;

    const f = formatter(this._hass, unitsOf(states, this._ids));
    this._states = this._moment(states);
    this._render(interpret(readValues(this._states, this._ids)), f);
  }

  _render(m, f) {
    const show = this._sections;
    const frost = frostPanel(m, f);
    for (const name of Object.keys(SECTIONS)) this._set(`s-${name}`, { hidden: !show.has(name) || (name === 'frost' && !frost) || (name === 'time' && !this._hass.callWS) });
    this._set('panels', { hidden: !['status', 'temperatures', 'running'].some((name) => show.has(name)) });

    if (show.has('time') && this._hass.callWS) this._drawTime();
    if (show.has('numbers')) numbers(m, f).forEach((item) => this._figure(item));
    if (show.has('status')) this._drawStatus(m, f);
    if (show.has('temperatures')) {
      const t = temperatures(m, f);
      this._set('water', { text: t.value, 'data-entity': this._ids[t.entity], title: 'Show history' });
      this._set('water-note', { text: t.note });
      this._set('water-target', { text: t.target });
      this._rows('temperature-rows', t.rows);
    }
    if (show.has('running')) this._rows('running-rows', running(m, f).map(([name, on, value, note, entity]) => [name, value, entity, note, Boolean(on)]));
    if (show.has('circuit') && this._width) this._drawReadings(m, f);
    if (show.has('frost') && frost) {
      this._set('frost-value', { text: frost.value });
      this._set('frost-note', { text: frost.note });
      frost.items.forEach((item) => this._figure(item));
    }
  }

  /** Rows of a name and a value. Leaves out what this unit or firmware doesn't have. */
  _rows(id, rows) {
    const shown = rows.filter(([, value, entity]) => {
      const st = this._states[this._ids[entity]];
      return st && (value !== '–' || !missing(st));
    });
    const box = this._el[id];
    while (box.children.length > shown.length) box.lastChild.remove();
    while (box.children.length < shown.length) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'row';
      row.innerHTML = '<span><span><span></span><span class="small"></span></span></span><b></b>';
      box.append(row);
    }
    shown.forEach(([name, value, entity, note, on], i) => {
      const row = box.children[i];
      const texts = row.firstChild.firstChild;
      this._set(row, { 'data-entity': this._ids[entity], title: 'Show history' });
      this._set(row.firstChild, { class: on === undefined ? '' : on ? 'lamp on' : 'lamp' });
      this._set(texts.firstChild, { text: name });
      this._set(texts.lastChild, { text: note ?? '', hidden: !note, $display: 'block' });
      this._set(row.lastChild, { text: value });
    });
  }

  _figure({ id, name, value, note, entity }) {
    this._set(`k-${id}`, { hidden: !(this._ids[entity] in this._states), 'data-entity': this._ids[entity], title: 'Show history' });
    this._set(`k-${id}-name`, { text: name });
    this._set(`k-${id}-value`, { text: value });
    this._set(`k-${id}-note`, { text: note });
  }

  _drawStatus(m, f) {
    const [why, next] = explain(m, f);
    this._set('now', { text: m.status });
    this._set('dot', { $background: STATUS_COLOUR[m.status] ?? 'var(--c-idle)' });
    this._set('since', { text: this._since(m) });
    this._set('why', { text: why });
    this._set('next', { text: next, hidden: !next });
    this._rows('status-rows', statusRows(m, f));
  }

  _drawReadings(m, f) {
    const d = drawing(m, this._width, f);
    this._drawCircuit(m, f, d);
    const set = (id, values) => this._set(id, values);
    set('chip', { text: d.chip });
    const more = { expansion: ' That is the subcooling.', coil: ' Superheat is how much the gas warms up after it has boiled.' };
    const part = this._part && partText(this._part, m, f);
    const [name, text] = part ? [part[0], part[1] + (m.reversed ? '' : more[this._part] ?? '')] : [d.title, 'Tap a part to read what it does, or a number for its history.'];
    set('about-name', { text: `${name}.` });
    set('about-text', { text });
    for (const id of VALUES) {
      const item = d.values[id];
      const shown = Boolean(item) && item[5] !== '–' && this._ids[item[6]] in this._states;
      set(`v-${id}`, { hidden: !shown });
      if (!shown) continue;
      const [x, y, w, align, key, value, entity, kind] = item;
      set(`v-${id}`, {
        class: `value ${kind ?? ''}`, 'data-entity': this._ids[entity], $left: `${x}px`, $top: `${y}px`, $width: `${w}px`, '$text-align': align,
        'aria-label': `${key || { speed: 'Compressor speed, rps', fan: 'Fan speed', steps: 'Expansion valve', flow: 'Water flow' }[id]}: ${value.replace('\u2192', 'to')}`,
      });
      set(`v-${id}-name`, { text: key, hidden: !key });
      set(`v-${id}-value`, { text: value });
    }
  }

  /** The parts and the svg, without the readings. */
  _drawCircuit(m, f, d) {
    const set = (id, values) => this._set(id, values);
    const rect = ([x, y, width, height]) => ({ x, y, width, height });
    set('stage', { class: `stage${d.wide ? ' wide' : ''}${this._width < 300 ? ' tight' : ''}${this._config.animation === false ? ' still' : ''}`, $height: `${d.height}px` });
    set('svg', { height: d.height });
    set('cold', { text: f.temp(-15, 0) });
    set('hot', { text: f.temp(55, 0) });
    for (const part of PARTS) {
      const [label, x, y, w, h, top] = d.parts[part];
      set(`hot-${part}`, {
        text: label, 'aria-label': label || (part === 'fan' ? 'Fan' : `Water circuit, to ${d.where}`), 'aria-pressed': String(this._part === part),
        $left: `${x}px`, $top: `${y}px`, $width: `${w}px`, $height: `${h}px`, '$justify-content': top ? 'flex-start' : 'flex-end',
      });
    }
    [d.waterOut, d.waterBack].forEach((stroke, i) => {
      set(`w${i}`, { d: d.water[i], stroke });
      set(`w${i}d`, { d: d.water[i], class: 'run' });
    });
    set('water-dots', { $display: m.flowing ? 'inline' : 'none' });
    set('pump', { transform: d.pump ? `translate(${d.pump[0]} ${d.pump[1]}) rotate(${d.pump[3]}) scale(${(d.pump[2] / 13).toFixed(2)})` : '', $display: d.pump ? 'inline' : 'none' });
    for (const [pipe, path] of Object.entries(d.path)) {
      set(`p-${pipe}`, { d: path, stroke: d.colour[pipe] });
      // The crossing pipe runs underneath, so it has no dots there.
      set(`d-${pipe}`, { d: path, class: 'run', '$animation-duration': `${d.pace}s`, $display: m.reversed && pipe === 'ir' ? 'none' : 'inline' });
    }
    set('dots', { $display: m.on ? 'inline' : 'none' });
    set('p-gap', { d: d.path.il, $display: m.reversed ? 'inline' : 'none' });
    set('rv', rect(d.rv));

    const [x, y, w, h] = d.coil;
    set('coil', rect(d.coil));
    set('ice', { x, y: y + h * (1 - d.ice), width: w, height: h * d.ice, $opacity: d.iceOpacity[d.melting ? 1 : 0] });
    set('fins', { d: d.fins, stroke: d.coilColour });
    const step = (w - 20) / 6;
    set('tray', { d: `M${x + 10} ${y + h - 8}${[1, 2, 3, 4, 5, 6].map((i) => `L${(x + 10 + i * step).toFixed(1)} ${y + h - (i % 2 ? 15 : 8)}`).join('')}`, $display: d.tray && m.tray_heater_active ? 'inline' : 'none' });
    set('drips', { $display: d.melting ? 'inline' : 'none' });
    this._drips.forEach((drip, i) => set(drip, { cx: x + 14 + (i * (w - 28)) / 2, cy: y + h - 28 }));

    const [px, py, pw, ph] = d.hx;
    set('hx', rect(d.hx));
    set('plate-gas', { d: `M${px + pw * 0.3} ${py + 18}V${py + ph - 18}`, stroke: d.plateGas });
    set('plate-water', { d: `M${px + pw * 0.7} ${py + 18}V${py + ph - 18}`, stroke: d.plateWater });
    set('comp', { cx: d.cx, cy: d.cy, r: d.r });
    set('bow', { d: `M${d.cx - 20} ${d.yb - 15}V${d.yb + 15}L${d.cx + 20} ${d.yb - 15}V${d.yb + 15}Z` });
    const [fx, fy, fr] = d.fan;
    set('fan-ring', { cx: fx, cy: fy, r: fr });
    set('fan-at', { transform: `translate(${fx} ${fy}) scale(${(fr / 32).toFixed(2)})` });
    set('fan', { class: m.fanning ? 'spin' : '', '$animation-duration': `${m.fan1_speed > 450 ? 1.4 : 2.4}s` });
    set('home', { d: m.tank ? TANK : HOUSE, transform: `translate(${d.home[0]} ${d.home[1]}) scale(${d.home[2]})` });
  }

  // Looking back

  /** Back to live, with nothing loaded. */
  _forget() {
    clearInterval(this._timer);
    this._timer = null;
    this._at = null; // the moment on show in ms, or null for now
    this._segments = null; // what the unit did in the last 24 hours
    this._hours = new Map(); // hour: { rows, to }
    this._loading = null; // the hour that is on its way
    this._failed = null; // the hour that could not be loaded
    this._seen = 0;
  }

  _starts() {
    return blocks(this._segments ?? [], Date.now() - SPAN).map((block) => block.from);
  }

  _go(at) {
    clearInterval(this._timer);
    this._timer = null;
    this._at = at === null || at > Date.now() - 30000 ? null : at;
    this._moved = Date.now();
    this._failed = null;
    this._plan();
  }

  /** A minute per second. From live it starts an hour back. */
  _play() {
    this._go(this._at ?? Date.now() - HOUR);
    this._timer = setInterval(() => {
      if (this._waiting) return;
      this._at += 15000;
      if (this._at > Date.now() - 30000) this._go(null);
      const hour = Math.floor(this._at / HOUR) + 1;
      if (this._at && hour * HOUR - this._at < HOUR / 4 && hour * HOUR < Date.now() && !this._hours.has(hour)) this._load(hour);
      this._plan();
    }, 250);
  }

  async _history(names, from, to) {
    const ids = names.map((name) => this._ids[name]).filter((id) => id in this._hass.states);
    return parseHistory(await this._hass.callWS({
      type: 'history/history_during_period', start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(), entity_ids: ids, minimal_response: true, no_attributes: true,
    }));
  }

  /** All sensors for one hour. A whole day of them would be far too much. */
  async _load(hour) {
    if (this._loading !== null) return;
    this._loading = hour;
    const hours = this._hours;
    const to = Math.min(Date.now(), (hour + 1) * HOUR);
    try {
      const rows = await this._history(Object.keys(ENTITIES), hour * HOUR, to);
      hours.delete(hour);
      hours.set(hour, { rows, to });
      if (hours.size > 6) hours.delete(hours.keys().next().value);
    } catch {
      if (hours === this._hours) this._failed = hour;
    }
    if (hours !== this._hours) return;
    this._loading = null;
    this._plan();
  }

  /** The last 24 hours for the bar: loaded once, then kept up to date from the
   * live values. After a pause, such as a sleeping tablet, it is loaded again. */
  _follow(live) {
    const now = Date.now();
    const paused = now - this._seen > 90000;
    this._seen = now;
    if (paused) {
      const hours = this._hours;
      this._history(STRIP, now - SPAN, now).then((rows) => {
        if (hours !== this._hours) return;
        this._segments = Object.keys(rows).length ? timeline(rows, this._ids, now - SPAN, now) : [];
        this._plan();
      }, () => {
        if (hours !== this._hours) return;
        this._segments = [];
        this._go(null);
      });
    }
    if (!this._segments?.length) return;
    const status = statusOf(readValues(live, this._ids));
    const last = this._segments.at(-1);
    last.to = now;
    if (last.status !== status) this._segments = tidy([...this._segments, { status, from: now, to: now }]);
  }

  _moment(live) {
    this._waiting = false;
    if (!this._sections.has('time') || !this._hass.callWS) return live;
    this._follow(live);
    if (this._at === null) return live;
    this._at = Math.max(this._at, Date.now() - SPAN);
    const hour = Math.floor(this._at / HOUR);
    const loaded = this._hours.get(hour);
    if (loaded && loaded.to >= this._at) return statesAt(loaded.rows, live, this._ids, this._at);
    this._waiting = true;
    // While the slider moves, only the bar follows.
    const rest = this._moved + 150 - Date.now();
    if (rest > 0) setTimeout(() => this._plan(), rest);
    else if (this._failed !== hour) this._load(hour);
    return this._states ?? live;
  }

  /** "Since 07:41, 3 min": live from when the Status sensor changed, else from the bar. */
  _since(m) {
    if (this._at === null) {
      const st = this._states[this._ids.status];
      return st?.state === m.status && st.last_changed ? this._spell(new Date(st.last_changed), Date.now()) : '';
    }
    const segment = this._segments?.find(({ to }) => to > this._at);
    // At the edge of the bar, the start is unknown.
    return segment?.status === m.status && segment.from > Date.now() - SPAN + 60000 ? this._spell(segment.from, this._at) : '';
  }

  _spell(then, until) {
    const minutes = Math.floor((until - then) / 60000);
    if (!(minutes >= 0)) return '';
    const clock = clockOf(this._hass);
    const date = clock.day(then) === clock.day(until) ? '' : `${clock.date(then)}, `;
    const length = minutes < 1 ? '' : minutes < 120 ? `, ${minutes} min` : minutes < 2880 ? `, ${Math.floor(minutes / 60)} hours` : `, ${Math.floor(minutes / 1440)} days`;
    return `Since ${date}${clock.time(then)}${length}`;
  }

  _drawTime() {
    const set = (id, values) => this._set(id, values);
    const now = Date.now();
    const from = now - SPAN;
    const at = this._at;
    const clock = clockOf(this._hass);
    const none = this._segments?.length === 0;
    const list = blocks(this._segments ?? [], from);
    set('main', { class: `all${at === null ? '' : ' past'}${this._waiting ? ' waiting' : ''}`, 'aria-busy': String(this._waiting) });
    set('clock', { text: at === null ? 'Now' : clock.time(at) });
    const status = this._segments?.find((segment) => segment.to > at)?.status;
    const ago = Math.round((now - at) / 60000);
    const day = clock.day(at) === clock.day(now) ? 'Today' : 'Yesterday';
    set('clock-note', {
      text: none ? 'Home Assistant has no history of these sensors, so there is nothing to look back at.'
        : at === null ? 'Drag the bar to look back. Everything below follows.'
          : this._failed === Math.floor(at / HOUR) ? "This moment can't be loaded. Try another one."
            : `${day}, ${ago < 60 ? '' : `${Math.floor(ago / 60)} h `}${ago % 60} min ago${status ? `: ${status.toLowerCase()}` : ''}`,
    });
    const value = String(at === null ? 1440 : Math.round((at - from) / 60000));
    set('slider', { value, disabled: none, 'aria-valuetext': at === null ? 'Now' : `${clock.time(at)}, ${status}` });
    set('live', { 'aria-pressed': String(at === null) });
    set('play', { disabled: none, title: this._timer ? 'Pause' : 'Play, a minute per second', 'aria-label': this._timer ? 'Pause' : 'Play' });
    set('play-icon', { d: this._timer ? PAUSE : PLAY });
    set('earlier', { disabled: !list.some((block) => block.from < (at ?? now) - 60000) });
    set('later', { disabled: at === null });

    // Redrawn once a minute at most, unless something happened.
    const drawn = `${Math.floor(now / 60000)} ${list.length} ${list[0]?.from === from} ${JSON.stringify(this._hass.locale)}`;
    if (this._drawnBar === drawn) return;
    this._drawnBar = drawn;
    const x = (time) => ((time - from) / SPAN) * 100;
    // Short ones last, on top: a defrost is narrower than a pixel or two.
    this._el.strip.innerHTML = [...list].sort((a, b) => b.to - b.from - (a.to - a.from))
      .map(({ kind, from: a, to: b }) => `<i style="left:${x(a).toFixed(3)}%;width:max(3px,calc(${(x(b) - x(a)).toFixed(3)}% - 1px));background:${KIND_COLOUR[kind]}"></i>`).join('');
    const ticks = [];
    for (let t = Math.ceil(from / (HOUR / 4)) * (HOUR / 4); t < now; t += HOUR / 4) {
      const [hours, minutes] = clock.plain(t).split(':').map(Number);
      if (minutes || hours % 3 || x(t) < 3 || x(t) > 97) continue;
      ticks.push(`<span${hours % 6 ? ' class="odd"' : ''} style="left:${x(t).toFixed(2)}%">${hours ? clock.hour(t) : clock.weekday(t)}</span>`);
    }
    this._el.ticks.innerHTML = ticks.join('');
    this._el.legend.innerHTML = Object.keys(KIND_COLOUR).map((kind) => [kind, list.filter((block) => block.kind === kind)]).filter(([, found]) => found.length).map(([kind, found]) => {
      const minutes = Math.round(found.reduce((sum, block) => sum + block.to - block.from, 0) / 60000);
      const times = kind === 'Defrost' ? `${found.length}\u00d7, ` : '';
      return `<span><i style="background:${KIND_COLOUR[kind]}"></i>${kind} ${times}${minutes < 60 ? '' : `${Math.floor(minutes / 60)} h `}${minutes % 60} min</span>`;
    }).join('');
  }
}

if (globalThis.customElements && !customElements.get('arotherm-modbus-card')) {
  customElements.define('arotherm-modbus-card', ArothermModbusCard);
  (window.customCards ??= []).push({
    type: 'arotherm-modbus-card',
    name: 'aroTHERM heat pump',
    description: 'All key values of a Vaillant aroTHERM heat pump at a glance',
    preview: true,
    documentationURL: 'https://github.com/thoutenbos/arotherm-modbus-card',
    getEntitySuggestion: (hass, entityId) => {
      const prefix = findPrefix(hass.states);
      return prefix && [`sensor.${prefix}_status`, `sensor.${prefix}_compressor_speed`].includes(entityId) ? { config: { type: 'custom:arotherm-modbus-card' } } : null;
    },
  });
}
