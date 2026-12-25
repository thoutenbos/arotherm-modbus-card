// A card for Home Assistant that shows what a Vaillant aroTHERM heat pump is
// doing, and why, from the sensors of the aroTHERM Modbus firmware.
//
// One file, no build step and nothing to download at run time.
// Installing, options and help: https://github.com/thoutenbos/arotherm-modbus-card
// The firmware: https://github.com/thoutenbos/esphome-arotherm-modbus
//
// The rules behind the texts were checked by replaying recordings of two
// machines, an aroTHERM plus and a Split plus.

export const VERSION = '0.6.0';

/** The oldest firmware that has every sensor below under this name. */
export const FIRMWARE = 'v0.11.0';

/** The blocks of the card, in the order they are shown. */
export const SECTIONS = {
  time: 'Time bar', numbers: 'Energy flow', status: 'Status', temperatures: 'Temperatures', running: 'What is running', circuit: 'Refrigerant circuit', frost: 'Frost and defrost', efficiency: 'Efficiency for the weather', house: 'What the house needs',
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
  fault_text: ['sensor', 'fault', 'text'],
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
const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length ? (sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2) : NaN;
};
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

/** What to do about a fault. The firmware's Fault sensor says what the code means.
 *  Only things an owner can do safely; the rest is for an installer. */
function faultHelp(m, f) {
  const again = 'If the fault stays or comes back, call your installer.';
  switch (m.fault_code) {
    case 22:
      return `${m.water_pressure >= 0 ? `The pressure is ${f.pressure(m.water_pressure)} now. ` : ''}Top up the heating water to about ${f.pressure(1.5)}. If the pressure keeps dropping, there may be a leak: call your installer.`;
    case 283: case 741:
      return `A defrost takes heat from the heating water. Open the radiator and floor valves, so there is more of it. ${again}`;
    case 279: case 727: case 731: case 737:
      return `The heat can't get away, often because too little water flows. Open the radiator and floor valves, and have the dirt filter checked. ${again}`;
    case 718: case 785:
      return `Look whether snow, ice or leaves block the fan. Switch off the heat pump before you clear anything away. ${again}`;
    case 733:
      return `Too little air may be passing through the outdoor unit. Look for leaves, snow or anything else in its way. ${again}`;
    case 739:
      return 'There may be a refrigerant leak, and this refrigerant can burn. Keep flames and sparks away from the outdoor unit, and call your installer.';
    case 757:
      return `The water warms up too quickly, so the compressor keeps stopping. Open more radiator and floor valves. ${again}`;
    case 788:
      return `Switch off the power of the heat pump for at least half a minute. ${again}`;
    case 818: case 1117:
      return `Check the fuses and circuit breakers of the heat pump. Some energy contracts switch it off for a while. ${again}`;
    case 819:
      return `It has to cool down first. Check that air can pass freely around the outdoor unit. ${again}`;
    case 9998:
      // The sniffer can only read this code from an outdoor unit that answers again.
      return `The indoor and outdoor unit have contact again, and the fault clears ${m.holdoff_countdown > 0 ? `in ${f.number(m.holdoff_countdown, 0)} seconds` : 'within about eight minutes'}. If it keeps coming back, have the cable between them checked, also where the sniffer is connected.`;
    default:
      return 'This is one for your installer. Give them the code.';
  }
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
      // Looking back, the text can be from just before or after the code.
      return [m.fault_text?.startsWith(`F.${f.code(m.fault_code)} `) ? `${m.fault_text}.` : `The unit reports fault F.${f.code(m.fault_code)}.`, faultHelp(m, f)];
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
    code: (x) => String(Math.round(x)).padStart(3, '0'),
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

const IDLE = 'var(--c-idle)';
// The kinds in which it can give heat.
const WORK = new Set(['Heating', 'Hot water', 'Defrost', 'Other', 'Fault']);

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

// --- Averages from the statistics --------------------------------------------

// Home Assistant keeps an average, a lowest and a highest value per hour for
// good, and per five minutes for as long as the history.
const AVERAGES = {
  hour: {
    step: HOUR,
    span: 60 * SPAN,
    names: ['heat_output', 'electric_power_consumption', 'air_inlet_temp', 'flow_temp', 'return_temp', 'building_circuit_flow', 'building_circuit_flow_split', 'requested_flow_temp', 'compressor_speed', 'compressor_speed_min'],
  },
  '5minute': {
    step: HOUR / 12,
    span: SPAN,
    names: ['heat_output', 'electric_power_consumption', 'defrost_reference_heat_output', 'defrost_capacity_loss', 'defrost_capacity_loss_threshold', 'defrost_temp_difference_threshold', 'air_inlet_temp', 'evaporating_temp'],
  },
};
// Outside the card, because Home Assistant makes a new one each time a view opens.
const STORES = new Map();

/** Home Assistant's answer per start in ms: name -> { mean, min, max }. */
export function parseAverages(answer, live, ids) {
  const rows = new Map();
  for (const [name, id] of Object.entries(ids)) {
    const unit = live[id]?.attributes?.unit_of_measurement;
    const read = (value) => (isNumber(value) ? toBase(name === 'room_temperature' ? 'temp' : ENTITIES[name][2], value, unit) : NaN);
    for (const row of answer[id] ?? []) {
      const start = new Date(row.start).getTime();
      if (!rows.has(start)) rows.set(start, {});
      rows.get(start)[name] = { mean: read(row.mean), min: read(row.min), max: read(row.max) };
    }
  }
  return rows;
}

/** What each kind of work gave in the last 24 hours, per five minutes: heat in W
 *  per kind and the electricity. In a defrost it is heat taken from the water.
 *  The newest minutes have no average yet; there it is what it gives now. */
export function heatPieces(rows, segments, now, live = {}) {
  const { step } = AVERAGES['5minute'];
  const from = now - SPAN;
  const list = blocks(segments, from);
  const newest = Math.max(...[...rows].filter(([, r]) => isNumber(r.heat_output?.mean)).map(([start]) => start));
  const out = [];
  let first = 0;
  let last = {};
  for (let start = Math.floor(from / step) * step; start < now; start += step) {
    const end = Math.min(now, start + step);
    while (first < list.length - 1 && list[first].to <= Math.max(start, from)) first += 1;
    const times = {};
    for (let i = first; i < list.length && list[i].from < end; i += 1) {
      const time = Math.min(end, list[i].to) - Math.max(start, list[i].from);
      if (time > 0) times[list[i].kind] = (times[list[i].kind] ?? 0) + time;
    }
    const work = Object.entries(times).filter(([kind]) => WORK.has(kind));
    const busy = work.reduce((sum, [, time]) => sum + time, 0);
    const row = rows.get(start);
    let [heat, power] = [row?.heat_output?.mean, row?.electric_power_consumption?.mean];
    if (isNumber(heat)) {
      if (busy === end - start) last = { heat, power };
    } else if (start > newest && newest > from) {
      const now = live.heat > 0 ? live : last;
      [heat, power] = [now.heat, now.power].map((value) => (busy ? value * busy / (end - start) : 0));
    }
    out.push({ from: start, to: end, times, known: isNumber(heat), heat: Object.fromEntries(work.map(([kind, time]) => [kind, isNumber(heat) ? heat * time / busy : 0])), power: isNumber(power) ? power : 0 });
  }
  return out;
}

/** The pieces as bars of some minutes: heat up, and a defrost down. */
export function heatBars(pieces, minutes) {
  const bars = new Map();
  for (const piece of pieces) {
    const slot = Math.floor(piece.from / minutes / 60000);
    if (!bars.has(slot)) bars.set(slot, []);
    bars.get(slot).push(piece);
  }
  const most = (list, of) => {
    const sums = {};
    for (const piece of list) for (const [kind, value] of Object.entries(piece[of])) if (of === 'times' || kind !== 'Defrost') sums[kind] = (sums[kind] ?? 0) + value;
    return Object.entries(sums).sort((a, b) => b[1] - a[1])[0] ?? ['No data', 0];
  };
  return [...bars.values()].map((list) => {
    const mean = (value) => list.reduce((sum, piece) => sum + value(piece), 0) / list.length;
    const down = mean((piece) => piece.heat.Defrost ?? 0);
    const all = mean((piece) => Object.values(piece.heat).reduce((a, b) => a + b, 0));
    const [kind, heat] = most(list, 'heat');
    const up = all - down;
    return {
      from: list[0].from, to: list.at(-1).to, up, down,
      power: all > 0 ? Math.min(up, mean((piece) => piece.power) * up / all) : 0,
      kind: list.some((piece) => piece.times.Fault) ? 'Fault' : heat > 0 ? kind : most(list, 'times')[0],
    };
  });
}

/** The pieces added up, in kWh. Null while there is too little to say. */
export function dayTotals(pieces) {
  const sum = { house: 0, tank: 0, ice: 0, power: 0, hours: 0 };
  for (const { from, to, heat, power, known } of pieces) {
    if (!known) continue;
    const hours = (to - from) / HOUR;
    sum.hours += hours;
    sum.power += power * hours / 1000;
    for (const [kind, value] of Object.entries(heat)) sum[kind === 'Hot water' ? 'tank' : kind === 'Defrost' ? 'ice' : 'house'] += value * hours / 1000;
  }
  const heat = sum.house + sum.tank - sum.ice;
  return heat > 0.2 && sum.power > 0 && sum.hours > 1 ? { ...sum, heat, air: Math.max(0, heat - sum.power), cop: heat / sum.power } : null;
}

/** The bar's picture, W by H pixels. Without averages every bar is as high. */
export function heatStrip(bars, W, H) {
  const from = bars[0].from;
  const span = bars.at(-1).to - from;
  const x = (time) => ((time - from) / span) * W;
  const peak = Math.max(3000, ...bars.map((bar) => bar.up));
  const low = Math.max(0, ...bars.map((bar) => bar.down));
  const scale = (H - 3) / (peak + low);
  const base = 1 + peak * scale;
  const paths = {};
  const bar = (colour, a, b, top, bottom) => {
    const [left, right] = [a.toFixed(1), Math.max(a + 1, b).toFixed(1)];
    paths[colour] = `${paths[colour] ?? ''}M${left} ${bottom.toFixed(1)}V${top.toFixed(1)}H${right}V${bottom.toFixed(1)}Z`;
  };
  for (const { from: a, to: b, up, down, power, kind } of bars) {
    const [left, right] = [x(a), x(b) - (x(b) - x(a) > 2.6 ? 1 : 0.6)];
    const top = base - up * scale;
    const split = base - power * scale;
    if (up * scale >= 2) {
      bar(KIND_COLOUR[kind] ?? KIND_COLOUR.Heating, left, right, top, split);
      if (power * scale >= 1) bar(ELECTRIC, left, right, split, base);
    } else if (!(down > 0)) bar(kind === 'No data' ? KIND_COLOUR.Other : KIND_COLOUR[kind] ?? IDLE, left, right, base - (kind === 'Fault' ? 12 : 2), kind === 'No data' ? base - 1 : base);
    // A defrost is short. It has to stay visible, however little heat it took.
    if (down > 0) bar(KIND_COLOUR.Defrost, left, right, base + 1.5, base + Math.max(5, down * scale));
  }
  return { svg: Object.entries(paths).map(([colour, d]) => `<path fill="${colour}" d="${d}"></path>`).join(''), peak: Math.max(0, ...bars.map((bar) => bar.up)) };
}

/** What each hour gave and used, from the hourly averages. The rules were checked
 *  against 44 hours with hot water and 68 with a defrost. */
export function workingHours(rows) {
  const list = [...rows].sort((a, b) => a[0] - b[0]).filter(([, r]) => r.compressor_speed?.mean >= 10 && r.heat_output?.mean > 0 && r.electric_power_consumption?.mean > 0
    && isNumber(r.air_inlet_temp?.mean) && isNumber(r.flow_temp?.mean) && isNumber(r.return_temp?.mean));
  const water = (r) => Math.max(r.building_circuit_flow?.mean || 0, r.building_circuit_flow_split?.mean || 0) * (r.flow_temp.mean - r.return_temp.mean);
  // Heat Output has no sign, so an hour with a defrost reads too high. The water
  // temperatures do tell which way the heat went.
  const factor = median(list.filter(([, r]) => r.compressor_speed.min > 0 && water(r) > 0).map(([, r]) => r.heat_output.mean / water(r)));
  // What is usual that day: with radiators, the water can be as hot as for a tank.
  const byStart = new Map(rows);
  const usual = (start, name) => median(Array.from({ length: 25 }, (_, i) => byStart.get(start + (i - 12) * HOUR)?.[name]?.max).filter((v) => v > 0));
  const hours = new Map();
  let tank = 0;
  for (const [start, r] of list) {
    const { requested_flow_temp: asks, flow_temp: flow } = r;
    // For the tank, the controller asks for much warmer water than it gets. A
    // Split plus doesn't send what is asked, but its water gets hot in one go.
    const hot = asks?.max > 0
      ? asks.max - flow.max > 3 && (asks.max - asks.min > 5 || start - tank === HOUR || asks.min > usual(start, 'requested_flow_temp') + 10)
      : flow.max > usual(start, 'flow_temp') + 8 && (flow.max - flow.min > 8 || start - tank === HOUR);
    if (hot) tank = start;
    const heat = r.heat_output.mean;
    const steady = r.compressor_speed.min > 0;
    // In a defrost, the water comes back warmer than it leaves.
    const defrost = r.return_temp.min - flow.min > 0.7 || (steady && factor * water(r) < 0.93 * heat);
    // With hot water or a stop in the same hour, the averages can't tell what a
    // defrost took, and with a stop not always that there was one: 3 of 742 hours
    // read about 1 too high.
    if (defrost && (hot || !steady)) continue;
    hours.set(start, {
      start, steady, kind: hot ? 'Hot water' : defrost ? 'Defrost' : 'Heating', air: r.air_inlet_temp.mean,
      heat: defrost ? Math.min(heat, factor * water(r)) : heat, electricity: r.electric_power_consumption.mean,
      speed: r.compressor_speed.mean, slowest: r.compressor_speed_min?.min > 0 ? r.compressor_speed_min.mean : NaN,
      // How much of the hour it asked for the tank.
      part: hot && asks?.max - asks?.min > 5 ? (asks.mean - asks.min) / (asks.max - asks.min) : 1,
    });
  }
  const only = ({ part, ...hour }) => {
    if (hour.kind !== 'Hot water') return hour;
    // The rest of such an hour is heating, as in the hours around it. Without that
    // part, the COP was within 0.1 of the raw readings; with it, 0.4 too high.
    const around = [-1, 1].map((side) => [1, 2, 3].map((n) => hours.get(hour.start + side * n * HOUR)).find((h) => h?.kind === 'Heating' && h.steady)).filter(Boolean);
    if (!hour.steady || part === 1 || !around.length) return hour;
    const rest = (name) => ((1 - part) * around.reduce((sum, h) => sum + h[name], 0)) / around.length;
    return { ...hour, heat: hour.heat - rest('heat'), electricity: hour.electricity - rest('electricity'), minutes: Math.round(part * 60), short: part < 0.25 };
  };
  // A few minutes of hot water are too little to work with.
  return [...hours.values()].map(only).filter((h) => h.heat > 0 && h.electricity > 0 && !h.short).map((h) => ({ ...h, cop: h.heat / h.electricity }));
}

/** The heat for the house, per day of 24 hours that ends with each hour, and what
 *  it was outside and inside. In a single hour, a heat pump that pauses gives
 *  either nothing or more than the house needs. */
export function houseDays(rows, hours) {
  const worked = new Map(hours.map((h) => [h.start, h]));
  const each = new Map();
  for (const [start, r] of rows) {
    const [heat, electricity] = [r.heat_output?.mean, r.electric_power_consumption?.mean];
    const h = worked.get(start);
    const none = r.compressor_speed?.max === 0;
    const still = r.compressor_speed?.mean < 10;
    // Without h it is not known what a defrost or the hot water took.
    const got = none ? [0, electricity || 0] : still ? [heat, electricity] : !h ? null : h.kind === 'Hot water' ? [heat - h.heat, electricity - h.electricity] : [h.heat, h.electricity];
    if (got?.every(isNumber) && isNumber(r.air_inlet_temp?.mean)) each.set(start, [r.air_inlet_temp.mean, ...got, r.room_temperature?.mean]);
  }
  const days = [];
  const mean = (list) => list.reduce((sum, x) => sum + x, 0) / list.length;
  for (const start of [...each.keys()].sort((a, b) => a - b)) {
    const day = Array.from({ length: 24 }, (_, i) => each.get(start - i * HOUR)).filter(Boolean);
    if (day.length < 22) continue;
    const rooms = day.map((d) => d[3]).filter(isNumber);
    days.push({ start, air: mean(day.map((d) => d[0])), heat: Math.max(0, mean(day.map((d) => d[1]))), electricity: mean(day.map((d) => d[2])), room: rooms.length < 22 ? NaN : mean(rooms) });
  }
  return days;
}

/** The straight line through points [x, y, weight], and how well it fits (0 to 1). */
export function lineThrough(points) {
  const total = (value) => points.reduce((sum, p) => sum + (p[2] ?? 1) * value(p), 0);
  const all = total(() => 1);
  const [x0, y0] = [total(([x]) => x) / all, total(([, y]) => y) / all];
  const [xx, xy, yy] = [total(([x]) => (x - x0) ** 2), total(([x, y]) => (x - x0) * (y - y0)), total(([, y]) => (y - y0) ** 2)];
  const slope = xx > 0 ? xy / xx : 0;
  return { slope, at: (x) => y0 + slope * (x - x0), fit: xx > 0 && yy > 0 ? (xy * xy) / (xx * yy) : 0 };
}

/** What the house needs at each temperature outside, from those days; null when
 *  they don't tell yet. Beyond what was measured, the line goes straight on. */
export function houseNeeds(rows, hours) {
  const days = houseDays(rows, hours);
  const airs = days.map((d) => d.air);
  const [low, high] = [Math.min(...airs), Math.max(...airs)];
  const cold = days.filter((d) => d.heat > 300);
  if (cold.length < 72 || high - low < 3) return null;
  const line = lineThrough(cold.map((d) => [d.air, d.heat]));
  if (line.slope >= -10) return null;
  // The share of electricity grows evenly with the cold. In warmer weather than
  // there was, it is taken to stay as it is.
  const share = lineThrough(cold.map((d) => [d.air, d.electricity / d.heat]));
  // Days of about the same temperature together: this is worked out on every
  // change of the temperature, also on a slow phone.
  const group = (list, value) => {
    const groups = new Map();
    for (const d of list) {
      const g = groups.get(Math.round(d.air * 5)) ?? [0, 0, 0];
      groups.set(Math.round(d.air * 5), [g[0] + d.air, g[1] + value(d), g[2] + 1]);
    }
    return [...groups.values()].map(([x, y, n]) => [x / n, y / n, n]);
  };
  const near = (groups, air) => lineThrough(groups.map(([x, y, n]) => [x, y, n * Math.exp(-0.5 * ((x - air) / 1.3) ** 2)])).at(air);
  const heats = group(days, (d) => d.heat);
  const shares = group(cold, (d) => d.electricity / d.heat);
  const within = (air) => Math.min(high, Math.max(low, air));
  const ends = cold.map((d) => d.air);
  const part = (air) => Math.min(Math.max(...ends), Math.max(Math.min(...ends), air));
  const at = (air) => {
    const known = within(air);
    const heat = Math.max(0, near(heats, known) + (air - known) * line.slope);
    const some = part(air);
    const electricity = heat * Math.min(1, Math.max(0.05, near(shares, some) + Math.min(0, air - some) * Math.max(-0.015, Math.min(0, share.slope))));
    return { heat, electricity, air: heat - electricity, known: air === known };
  };

  // The minimum modulation: the heat at the lowest speed the unit allows itself,
  // which is higher in the cold. Hours up to 1.3 times that speed tell how much
  // heat a turn gives. Of the hours at the lowest speed, 8 in 10 were within 5%.
  const slow = hours.filter((h) => h.kind === 'Heating' && h.steady && h.slowest > 0);
  const around = (list, air, within, value) => {
    const some = list.filter((h) => Math.abs(h.air - air) <= within).map(value);
    return some.length < 5 ? NaN : median(some);
  };
  const turning = slow.filter((h) => h.speed <= h.slowest * 1.3);
  const minimum = [];
  for (let air = Math.ceil(low * 2) / 2; air <= Math.max(...turning.map((h) => h.air)); air += 0.5) {
    const heat = around(turning, air, 1.5, (h) => h.heat / h.speed) * around(slow, air, 0.4, (h) => h.slowest);
    if (heat > 0) minimum.push([air, heat]);
  }

  // How much for each degree between inside and outside. The slope above is not
  // that: a house that is warmer on cold days makes it too steep.
  const inside = cold.filter((d) => isNumber(d.room)).map((d) => [d.room - d.air, d.heat]);
  const gaps = inside.map(([gap]) => gap);
  const loss = lineThrough(inside);
  const perDegree = inside.length >= 72 && Math.max(...gaps) - Math.min(...gaps) >= 4 && loss.fit >= 0.5 && loss.slope > 0 ? loss.slope : NaN;
  return { days, low, high, zero: low + at(low).heat / -line.slope, at, minimum, perDegree, rooms: inside.length };
}

/** How far it was towards a defrost, per five minutes: [time, percent], or null
 *  for the percentage while the unit had not measured its clean coil. */
export function frostLevels(rows, segments = []) {
  let last = null;
  return [...rows].sort((a, b) => a[0] - b[0]).map(([start, r]) => {
    const { step } = AVERAGES['5minute'];
    const limit = r.defrost_capacity_loss_threshold?.max;
    const colder = r.defrost_temp_difference_threshold?.max;
    if (!(r.defrost_reference_heat_output?.max > 0 && limit > 0 && colder > 0)) last = null;
    else {
      // In the reversed circuit, the evaporating temperature is that of the house side.
      const melting = segments.some((s) => s.status === 'Defrosting' && s.from < start + step && s.to > start);
      const parts = [0, r.defrost_capacity_loss?.max / limit, melting ? last / 100 : (r.air_inlet_temp?.mean - r.evaporating_temp?.mean) / colder];
      last = Math.min(100, 100 * Math.max(...parts.filter(isNumber)));
    }
    return [start + step / 2, last];
  });
}

/** The frost of the last 24 hours as paths, 1440 wide (a minute each) and 100 high. */
export function frostCurve(levels, segments, now) {
  const x = (time) => Math.max(0, (time - now + SPAN) / 60000).toFixed(1);
  let line = '';
  let area = '';
  let run = [];
  const close = () => {
    if (run.length > 1) {
      const path = run.map(([time, level]) => `${x(time)} ${(100 - level).toFixed(1)}`).join('L');
      line += `M${path}`;
      area += `M${x(run[0][0])} 100L${path}L${x(run.at(-1)[0])} 100Z`;
    }
    run = [];
  };
  for (const [time, level] of levels) {
    if (time < now - SPAN) continue;
    if (level === null || (run.length && time - run.at(-1)[0] > HOUR / 4)) close();
    if (level !== null) run.push([time, level]);
  }
  close();
  const bands = (segments ?? []).filter((s) => s.status === 'Defrosting' && s.to > now - SPAN).map((s) => `M${x(s.from)} 0H${Math.max(Number(x(s.from)) + 4, x(s.to))}V100H${x(s.from)}Z`).join('');
  return { line, area, bands, frosty: levels.some(([time, level]) => time >= now - SPAN && level >= 5) };
}

const DOTS = { Heating: 'plain', Defrost: 'ice', 'Hot water': 'tank' };
export const PICKS = { day: ['Last 24 hours', 24], week: ['Last 7 days', 168], all: ['All', Infinity] };

/** The efficiency of the picked hours against all the others, by the outside air
 *  in the user's degrees. */
export function efficiency(all, f, pick, now) {
  const unit = f.units.temp;
  const [show, scale] = unit === '°F' ? [(c) => c * 1.8 + 32, 1.8] : [(c) => c, 1];
  const hours = all.map((h) => ({ ...h, air: show(h.air) }));
  const heating = hours.filter((h) => h.kind !== 'Hot water');
  const from = now - PICKS[pick][1] * HOUR;
  const picked = heating.filter((h) => h.start >= from);
  const tank = hours.filter((h) => h.kind === 'Hot water' && h.start >= from);
  // What is usual comes from the other hours, once there are enough of them.
  const others = heating.filter((h) => h.start < from);
  const base = others.length >= 24 ? others : heating;
  const near = (air, within = 0.7) => base.filter((h) => Math.abs(h.air - air) <= within * scale);
  const sum = (list, value) => list.reduce((total, h) => total + value(h), 0);

  const known = picked.map((h) => [h, near(h.air)]).filter(([, like]) => like.length >= 5);
  const better = known.length ? Math.round((sum(known, ([h, like]) => h.heat / median(like.map((x) => x.cop))) / sum(known, ([h]) => h.electricity) - 1) * 100) : NaN;
  const cop = (list) => sum(list, (h) => h.heat) / sum(list, (h) => h.electricity);
  return { hours, from, picked, near, better, cop: cop(picked), tank: cop(tank), show };
}

/** The headline of the efficiency block, and the line under it. */
export function efficiencyText(e, f, pick, since) {
  const { picked, better } = e;
  const span = pick === 'all' ? `since ${since}` : `in the ${PICKS[pick][0].toLowerCase()}`;
  if (!picked.length) return isNumber(e.tank) ? [`COP ${f.number(e.tank, 1)}`, `for hot water ${span}. The house got no heat.`] : ['–', `No hours of heating ${span}.`];
  const tank = isNumber(e.tank) ? ` Hot water: COP ${f.number(e.tank, 1)}.` : '';
  const count = `${f.number(picked.length)} ${picked.length === 1 ? 'hour' : 'hours'} of heating`;
  const value = `COP ${f.number(e.cop, 1)}`;
  if (pick === 'all') return [value, `over ${count} ${span}.${tank}`];
  const usual = !isNumber(better) ? 'There is nothing to compare it with yet.'
    : Math.abs(better) <= 5 ? 'That is about usual for that weather.' : `That is ${f.percent(Math.abs(better))} ${better > 0 ? 'better' : 'worse'} than usual for that weather.`;
  return [value, `over ${count} ${span}. ${usual}${tank}`];
}

/** Round steps for an axis: at most `most` of them. */
export function axis(low, high, most) {
  const step = [1, 2, 5, 10, 20, 50].find((s) => Math.ceil(high / s) - Math.floor(low / s) <= most) ?? 100;
  const [from, to] = [Math.floor(low / step) * step, Math.ceil(high / step) * step];
  return { from, to: to > from ? to : from + step, step };
}

/** The dots: W by H pixels, and where each hour is. The axis has room for `air`,
 *  the temperature outside at the moment on show. */
export function scatter(e, W, H, f, moment, air) {
  const box = { left: 24, right: W - 8, top: 28, bottom: H - 24 };
  const airs = [...e.hours.map((h) => h.air), air].filter(isNumber);
  const ax = axis(Math.min(...airs), Math.max(...airs), W < 420 ? 6 : 9);
  const ay = axis(Math.min(...e.hours.map((h) => h.cop)), Math.max(...e.hours.map((h) => h.cop)), 8);
  const x = (at) => box.left + ((at - ax.from) / (ax.to - ax.from)) * (box.right - box.left);
  const y = (cop) => box.bottom - ((cop - ay.from) / (ay.to - ay.from)) * (box.bottom - box.top);
  const spots = e.hours.map((h) => ({ x: x(h.air), y: y(h.cop), h }));
  // The picked hours stand out by their size and edge.
  const { from } = e;
  const some = from > e.hours[0].start;
  const draw = (list, r) => list.map(({ x: cx, y: cy, h }) => `<circle class="${DOTS[h.kind]}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}"></circle>`).join('');
  // The typical hour, where there are enough hours to say so.
  let line = '';
  let gap = true;
  const steps = 24;
  for (let i = 0; i <= steps; i += 1) {
    const at = ax.from + ((ax.to - ax.from) * i) / steps;
    const like = e.near(at, 1);
    if (like.length >= 10) line += `${gap ? 'M' : 'L'}${x(at).toFixed(1)} ${y(median(like.map((h) => h.cop))).toFixed(1)}`;
    gap = like.length < 10;
  }
  const ticks = (a) => Array.from({ length: Math.round((a.to - a.from) / a.step) + 1 }, (_, i) => a.from + i * a.step);
  const ring = spots.find(({ h }) => h.start === moment);
  const svg = `<g stroke="var(--am-line)">${ticks(ay).map((v) => `<path d="M${box.left} ${y(v).toFixed(1)}H${box.right}"></path>`).join('')}</g>`
    + `<g fill="var(--am-mut)" font-size="12">${ticks(ay).map((v) => `<text x="0" y="${(y(v) + 4).toFixed(1)}">${f.number(v)}</text>`).join('')}${ticks(ax).map((v) => `<text x="${x(v).toFixed(1)}" y="${H - 6}" text-anchor="${v === ax.to ? 'end' : 'middle'}">${f.number(v)}</text>`).join('')}</g>`
    + `<g stroke="var(--am-card)" opacity="${some ? 0.4 : 1}">${draw(spots.filter(({ h }) => !some || h.start < from), 4)}</g>`
    + `<path d="${line}" fill="none" stroke="var(--am-card)" stroke-width="5" stroke-linejoin="round" opacity=".7"></path><path d="${line}" fill="none" stroke="var(--am-ink)" stroke-width="2" stroke-linejoin="round"></path>`
    + `<g stroke="var(--am-ink)" stroke-width="1.5">${some ? draw(spots.filter(({ h }) => h.start >= from), 5.5) : ''}</g>`
    + (ring ? `<circle cx="${ring.x.toFixed(1)}" cy="${ring.y.toFixed(1)}" r="8" fill="none" stroke="var(--am-ink)" stroke-width="2.5"></circle>` : '');
  return { svg, spots, x, box };
}

// --- What the house needs ------------------------------------------------------

const ELECTRIC = '#f2a600';

/** The headline of the block, and the line under it. */
export function houseText(n, air, f) {
  if (!isNumber(air)) return ['–', '', ''];
  const need = n.at(air);
  const outside = `at ${f.temp(air)} outside`;
  const kw = (w) => f.unit(w / 1000, 'kW', 1);
  if (need.heat < 50) return [kw(0), `usually needed ${outside}`, 'In this weather, the house usually needs no heat.'];
  // The parts add up to the whole, also when they are rounded.
  const [heat, electricity] = [need.heat, need.electricity].map((w) => Math.round(w / 100) * 100);
  const minimum = n.minimum.reduce((best, p) => (Math.abs(p[0] - air) < Math.abs(best[0] - air) ? p : best), [Infinity, NaN])[1];
  const pause = !isNumber(minimum) ? '' : ` The minimum modulation is ${kw(minimum)}, so the heat pump ${minimum > need.heat * 1.05 ? 'pauses now and then' : 'can run without a pause'}.`;
  return [kw(heat), `of heat on average ${outside}`, `Of the ${kw(heat)}, ${kw(heat - electricity)} comes from the outside air and ${kw(electricity)} is electricity.${need.known ? '' : ` This is an estimate: in the last 60 days, no whole day was that ${air < n.low ? 'cold' : 'warm'}.`}${pause}`];
}

/** What the last 24 hours took, against what is usual in that weather. */
export function lastDayText(n, day, f, until) {
  if (!day) return '';
  const kw = (w) => f.unit(w / 1000, 'kW', 1);
  const more = Math.round(day.heat / 100) - Math.round(n.at(day.air).heat / 100);
  return `The ${until ? `24 hours until ${until}` : 'last 24 hours'} took ${kw(day.heat)} at ${f.temp(day.air)}, ${more ? `${kw(Math.abs(more) * 100)} ${more > 0 ? 'more' : 'less'} than usual` : 'as usual'}.`;
}

/** The heat at each temperature outside: a column for every bit of the axis, the
 *  average of the days that were measured there. `clear` is the left and the bottom of the
 *  figures in the top right corner, which the hill stays under. */
export function landscape(n, W, H, f, air, clear) {
  const us = f.units.temp === '°F';
  const show = (c) => (us ? c * 1.8 + 32 : c);
  const back = (t) => (us ? (t - 32) / 1.8 : t);
  const wide = W >= 600;
  const [pitch, stroke, pad] = wide ? [7, 4.4, 20] : [5, 3.2, 16];
  const some = isNumber(air) ? [show(air) - 1, show(air) + 1] : [];
  const ax = axis(Math.min(show(n.low - 8), ...some), Math.max(show(Math.min(Math.max(n.zero, n.high), n.high + 8)), ...some), wide ? 14 : 6);
  const x = (c) => pad + ((show(c) - ax.from) / (ax.to - ax.from)) * (W - 2 * pad);
  const from = (px) => back(ax.from + ((px - pad) / (W - 2 * pad)) * (ax.to - ax.from));

  const measured = new Map();
  for (const day of n.days) {
    const i = Math.floor(x(day.air) / pitch);
    if (measured.has(i)) measured.get(i).push(day);
    else measured.set(i, [day]);
  }
  const columns = Array.from({ length: Math.ceil(W / pitch) }, (_, i) => {
    const middle = (i + 0.5) * pitch;
    const c = from(middle);
    const need = n.at(c);
    const days = measured.get(i) ?? [];
    const mean = (name) => (days.length ? days.reduce((sum, d) => sum + d[name], 0) / days.length : need[name]);
    return { middle, air: c, need, days, heat: mean('heat'), electricity: mean('electricity') };
  });

  const max = Math.max(500, ...columns.map((c) => c.heat), ...n.minimum.map(([, w]) => w));
  const bottom = H - 32;
  // Room for the house on top of the hill, and for the figures beside it.
  let top = 48;
  if (clear) {
    const under = (w, limit) => { if (w > 0) top = Math.max(top, Math.min(clear[1] + 48, bottom - ((bottom - limit) * max) / w)); };
    for (const c of columns) if (c.middle > clear[0]) [[c.heat, clear[1] + 14], [c.need.heat, clear[1] + 60]].forEach(([w, limit]) => under(w, limit));
    for (const [c, w] of n.minimum) if (x(c) > clear[0]) under(w, clear[1] + 14);
  }
  const y = (w) => bottom - (w / max) * (bottom - top);

  const bar = (c, low, high) => (high - low < 15 ? '' : `M${c.middle} ${y(low).toFixed(1)}V${y(high).toFixed(1)}`);
  // A small gap keeps the electricity apart from the heat above it.
  const gap = (2.5 * max) / (bottom - top);
  let hill = '';
  let power = '';
  for (const c of columns) {
    const paint = heatColour(c.air, WEATHER);
    // Pale where nothing was measured, and paler the further it is from what was.
    const faint = c.days.length ? '' : ` opacity="${Math.max(0.16, 0.42 - 0.035 * Math.max(n.low - c.air, c.air - n.high, 0)).toFixed(2)}"`;
    hill += `<path d="${bar(c, c.electricity + gap, c.heat)}" stroke="${paint}"${faint}></path>`;
    power += `<path d="${bar(c, 0, c.electricity)}"${faint}></path>`;
  }
  const halo = (width) => `paint-order="stroke" stroke="var(--am-card)" stroke-width="${width}" stroke-linejoin="round"`;
  const ay = axis(0, max / 1000, 7);
  const heights = Array.from({ length: Math.floor(max / 1000 / ay.step) }, (_, i) => (i + 1) * ay.step);
  const degrees = Array.from({ length: Math.round((ax.to - ax.from) / ax.step) + 1 }, (_, i) => ax.from + i * ax.step);
  const known = Array.from({ length: 61 }, (_, i) => n.low + ((n.high - n.low) * i) / 60);
  const usual = `M${known.map((c) => `${x(c).toFixed(1)} ${y(n.at(c).heat).toFixed(1)}`).join('L')}`;
  let svg = `<g fill="none" stroke-width="${stroke}">${hill}<g stroke="${ELECTRIC}">${power}</g></g>`
    + `<path d="${heights.map((v) => `M0 ${y(v * 1000).toFixed(1)}H${W}`).join('')}" stroke="var(--am-card)" stroke-width="1.5" opacity=".6"></path>`
    + `<path d="${usual}" fill="none" stroke="var(--am-card)" stroke-width="6.5" stroke-linejoin="round" opacity=".85"></path><path d="${usual}" fill="none" stroke="var(--am-ink)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></path>`;
  if (n.minimum.length > 1) {
    const line = n.minimum.map(([c, w], i) => `${i && c - n.minimum[i - 1][0] < 0.6 ? 'L' : 'M'}${x(c).toFixed(1)} ${y(w).toFixed(1)}`).join('');
    svg += `<path d="${line}" fill="none" stroke="var(--am-card)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path><path d="${line}" fill="none" stroke="var(--am-mut)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>`;
  }
  svg += `<g fill="var(--am-ink)" font-size="12" ${halo(5)}>${heights.map((v) => `<text x="${wide ? pad : 6}" y="${(y(v * 1000) + 4).toFixed(1)}">${f.unit(v, 'kW', 0)}</text>`).join('')}</g>`
    + `<g fill="var(--am-mut)" font-size="12" text-anchor="middle">${degrees.map((v) => `<text class="degree" x="${x(back(v)).toFixed(1)}" y="${bottom + 21}">${f.number(v)}°</text>`).join('')}</g>`;

  // Names in the hill, where there is room for them beside the house. Else they are in the legend.
  const half = 60;
  const high = (c) => y(c.electricity) - y(c.heat);
  const spot = !wide ? undefined : columns.find((c, i) => c.middle > pad + 48 + half && c.middle < W - half
    && !(c.middle > x(air) - half - 70 && c.middle < x(air) + half + 110)
    && [-15, 0, 15].every((by) => columns[i + by] && high(columns[i + by]) > 64 && bottom - y(columns[i + by].electricity) > 34));
  if (spot) {
    const name = (text, at) => `<text x="${spot.middle}" y="${at.toFixed(1)}">${text}</text>`;
    svg += `<g fill="var(--am-ink)" font-size="16" font-weight="700" text-anchor="middle" ${halo(6)}>${name('outside air', (y(spot.heat) + y(spot.electricity)) / 2 + 5)}${name('electricity', (y(spot.electricity) + bottom) / 2 + 5)}</g>`;
  }
  // The name of the minimum modulation, at the end of its line. It stays in the legend
  // where the house, the figures or the line of a usual day would run into it.
  const [end, least] = n.minimum.at(-1) ?? [];
  let labelled = false;
  if (wide && n.minimum.length > 1) {
    const house = [x(Math.floor(air)) - 34, x(Math.ceil(air)) + 34];
    const start = [x(end) + 10, house[1]].find((from) => from >= x(end) && from < x(end) + 90 && !(from < house[1] && from + 135 > house[0]));
    const [above, under] = [y(least) - 12, y(least) + 10];
    const usualNear = known.some((c) => x(c) > start - 6 && x(c) < start + 141 && y(n.at(c).heat) > above - 4 && y(n.at(c).heat) < under + 4);
    const inHill = spot && Math.abs(start + 67 - spot.middle) < 135 && under > y(spot.heat);
    labelled = start + 135 < W - pad && !usualNear && !inHill && !(clear && start + 135 > clear[0] && above < clear[1]);
    if (labelled) svg += `<text class="least" x="${start.toFixed(1)}" y="${(y(least) + 4).toFixed(1)}" fill="var(--am-mut)" font-size="13" font-weight="600" ${halo(5)}>minimum modulation</text>`;
  }
  return { svg, x, y, back: from, box: { left: pad, right: W - pad, top, bottom }, columns, pitch, stroke, named: Boolean(spot), labelled };
}

// --- The energy flow ----------------------------------------------------------

const BAND = { height: 160, middle: 78, box: 84 };

/** What goes in and what comes out, as bands W pixels wide: thicker is more. */
export function energyFlow(m, W) {
  const { middle, box } = BAND;
  const [left, right] = [W / 2 - box / 2, W / 2 + box / 2];
  const back = m.reversed && m.heat < 0;
  const out = !m.on || (m.defrosting && !back) || !(Math.abs(m.heat) > 0) ? 0 : Math.abs(m.heat) / 1000;
  const power = m.on && m.electric_power_consumption > 0 ? m.electric_power_consumption / 1000 : 0;
  // 8 pixels per kW. Above 10.5 kW everything shrinks to fit beside the box.
  const scale = Math.min(8, box / Math.max(out + (back ? power : 0), power, 0.001));
  // Just after a start, the electricity still warms up the unit itself.
  const air = back ? out + power : Math.max(0, out - power);
  const wide = (kw) => (kw > 0 ? Math.max(3, kw * scale) : 2);
  const [airWide, powerWide, outWide] = [air, power, out].map(wide);
  const stack = airWide + powerWide;
  const curve = (x1, y1, x2, y2) => `M${x1} ${y1.toFixed(1)}C${((x1 + x2) / 2).toFixed(1)} ${y1.toFixed(1)} ${((x1 + x2) / 2).toFixed(1)} ${y2.toFixed(1)} ${x2} ${y2.toFixed(1)}`;
  const tip = 18;
  const airY = back ? middle : air > 0 ? middle - stack / 2 + airWide / 2 : middle - 12;
  const powerY = back ? middle + box / 2 - powerWide / 2 - 4 : power > 0 ? (out > 0 ? middle + stack / 2 - powerWide / 2 : middle + 12) : middle + 12;
  const start = back ? middle - 24 : middle - 32;
  return {
    left, height: BAND.height, back,
    // The dots go the way of the path.
    air: back ? curve(left, middle, tip, start) : curve(0, start, left, airY),
    power: curve(0, middle + 54, left, powerY),
    out: back ? `M${W} ${middle}H${right}` : `M${right} ${middle}H${out > 0 ? W - tip : W}`,
    wide: { air: airWide, power: powerWide, out: outWide },
    colour: {
      air: !(air > 0) ? IDLE : back ? KIND_COLOUR.Defrost : '#9aa7a3',
      power: power > 0 ? '#f2a600' : IDLE,
      out: !(out > 0) ? IDLE : m.tank ? KIND_COLOUR['Hot water'] : KIND_COLOUR.Heating,
    },
    tip: !(out > 0) ? '' : back ? `M${tip + 1} ${start - airWide / 2 - 6}L0 ${start}L${tip + 1} ${start + airWide / 2 + 6}Z` : `M${W - tip - 1} ${middle - outWide / 2 - 6}L${W} ${middle}L${W - tip - 1} ${middle + outWide / 2 + 6}Z`,
    dots: { air: air > 0 && airWide >= 7, out: out > 0 && outWide >= 7 },
  };
}

/** The same bands for a whole day: the heat goes to the house and to the tank. */
export function dayFlow(day, W) {
  const { middle, box } = BAND;
  const [left, right] = [W / 2 - box / 2, W / 2 + box / 2];
  const house = Math.max(0, day.house - day.ice);
  const scale = (box - 24) / Math.max(day.heat, day.power);
  const wide = (kwh) => (kwh > 0 ? Math.max(3, kwh * scale) : 0);
  const [air, power, home, tank] = [day.air, day.power, house, day.tank].map(wide);
  const tip = 18;
  const curve = (x1, y1, x2, y2) => `M${x1} ${y1.toFixed(1)}C${((x1 + x2) / 2).toFixed(1)} ${y1.toFixed(1)} ${((x1 + x2) / 2).toFixed(1)} ${y2.toFixed(1)} ${x2} ${y2.toFixed(1)}`;
  const arrow = (y, width) => (width ? `M${W - tip - 1} ${y - width / 2 - 6}L${W} ${y}L${W - tip - 1} ${y + width / 2 + 6}Z` : '');
  const [homeY, tankY] = [tank ? middle - 26 : middle, home ? middle + 54 : middle];
  return {
    left,
    air: curve(0, middle - 32, left, middle - power / 2),
    power: curve(0, middle + 54, left, middle + air / 2),
    out: home ? curve(right, middle - tank / 2, W - tip, homeY) : '',
    tank: tank ? curve(right, middle + home / 2, W - tip, tankY) : '',
    wide: { air, power, out: home, tank },
    colour: { air: '#9aa7a3', power: ELECTRIC, out: KIND_COLOUR.Heating, tank: KIND_COLOUR['Hot water'] },
    tip: arrow(homeY, home), tankTip: arrow(tankY, tank),
    dots: {},
  };
}

// --- The refrigerant circuit --------------------------------------------------

// Pipe colours, °C to RGB. They work on a light and on a dark background.
const RAMP = [[-15, 23, 87, 172], [0, 84, 152, 224], [15, 160, 170, 168], [28, 240, 150, 95], [40, 232, 96, 32], [55, 176, 48, 8]];
const GRADIENT = `linear-gradient(90deg,${RAMP.map((s) => `rgb(${s.slice(1)}) ${Math.round((s[0] + 15) / 0.7)}%`).join(',')})`;
// The weather outside, from cold to mild. Yellow is left out: that is electricity.
const WEATHER = [[-10, 31, 95, 191], [-1, 79, 147, 220], [4, 157, 192, 220], [7, 203, 188, 180], [10, 239, 169, 136], [17, 233, 99, 60]];

/** Pipe colour for a temperature in °C: blue is cold, grey in between, red is hot. */
export function heatColour(c, ramp = RAMP) {
  if (!isNumber(c)) return IDLE;
  const t = Math.min(ramp.at(-1)[0], Math.max(ramp[0][0], c));
  let k = 0;
  while (k < ramp.length - 2 && t > ramp[k + 1][0]) k += 1;
  const [a, b] = [ramp[k], ramp[k + 1]];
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
  const [p1, p2] = [cx - G.port, cx + G.port];
  // The valve is round. The two gas pipes come in on top, the other two at the sides.
  const [vr, ve] = G.valve;
  const vy = yt - Math.round(vr * 0.28);
  const across = Math.sqrt(vr ** 2 - (yt - vy) ** 2);
  const [rl, rr] = [cx - across, cx + across].map((x) => x.toFixed(1));
  const ry = (vy - Math.sqrt(vr ** 2 - ve ** 2)).toFixed(1);
  const [v1, v2] = [cx - ve, cx + ve];
  const bend = Math.round(ry - 13);

  // Each path starts where the refrigerant comes from, so the dots go its way.
  const path = {
    suck: `M${v1} ${ry}V${bend + 9}Q${v1} ${bend} ${v1 - 9} ${bend}H${p1 + 9}Q${p1} ${bend} ${p1} ${bend - 9}V${cy}H${cx - r + 6}`,
    push: `M${cx + r - 6} ${cy}H${p2}V${bend - 9}Q${p2} ${bend} ${p2 - 9} ${bend}H${v2 + 9}Q${v2} ${bend} ${v2} ${bend + 9}V${ry}`,
    left: rev ? `M${rl} ${yt}H${cr}` : `M${cr} ${yt}H${rl}`,
    right: rev ? `M${hl} ${yt}H${rr}` : `M${rr} ${yt}H${hl}`,
    low: rev ? `M${cr} ${yb}H${cx}` : `M${cx} ${yb}H${cr}`,
    high: rev ? `M${cx} ${yb}H${hl}` : `M${hl} ${yb}H${cx}`,
    il: rev ? `M${v2} ${ry}C${v2} ${yt - 6} ${cx - 6} ${yt} ${rl} ${yt}` : `M${rl} ${yt}Q${v1} ${yt} ${v1} ${ry}`,
    ir: rev ? `M${rr} ${yt}C${cx + 6} ${yt} ${v1} ${yt - 6} ${v1} ${ry}` : `M${v2} ${ry}Q${v2} ${yt} ${rr} ${yt}`,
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
    ...G, path, colour, where, cx, cy, r, cr, hl, hr, p1, p2, vy, vr, height: G.h, fins: fins.join(''),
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
<circle id="rv" fill="var(--c-bg)" stroke="var(--c-ink)" stroke-width="2.5"></circle>
<g stroke-width="9" fill="none"><path id="p-ir"></path><path id="p-gap" stroke="var(--c-bg)" stroke-width="16"></path><path id="p-il"></path></g>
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

/** The numbers around the energy flow: name, value, remark, entity. */
export function numbers(m, f) {
  const { on } = m;
  const backwards = m.reversed && m.heat < 0;
  // Just after the circuit turns round, a Split plus still reads a little heat
  // for 20 seconds. That would contradict the text beside it.
  const heat = m.defrosting && m.heat >= 0 ? NaN : Math.abs(m.heat);
  const air = !on ? 0 : backwards ? heat + m.electric_power_consumption : heat - m.electric_power_consumption;
  const cop = !on ? 'only while it runs' : m.defrosting ? 'not during a defrost' : 'known after two minutes';
  return [
    { id: 'air', name: backwards ? 'Into the ice' : 'From outside air', value: air >= 0 ? f.power(air, 2) : '–', note: isNumber(m.air_inlet_temp) ? `${f.temp(m.air_inlet_temp)} outside` : '', entity: 'air_inlet_temp' },
    { id: 'cop', name: 'COP', value: f.number(m.heat_pump_cop, 1), note: isNumber(m.heat_pump_cop) ? 'heat \u00f7 electricity' : cop, entity: 'heat_pump_cop' },
    { id: 'heat', name: backwards ? 'Taken from the water' : m.tank ? 'Into the hot water tank' : 'Into the house', value: f.power(heat, 2), note: !on ? 'the compressor is off' : asked(m.flow_temp) ? `${f.temp(m.flow_temp)} water` : '', entity: 'heat_output' },
    { id: 'electricity', name: 'Electricity', value: f.power(m.electric_power_consumption, 2), note: isNumber(m.mains_current) ? f.unit(m.mains_current, 'A', 1) : 'whole unit', entity: 'electric_power_consumption' },
    { id: 'flow', name: 'Water flow', value: f.flow(m.flow), note: asked(m.building_circuit_flow_target) ? `asked for ${f.flow(m.building_circuit_flow_target)}` : m.flowing ? 'through the heat pump' : 'the pump is off', entity: flowEntity(m) },
  ];
}

/** The same places for a whole day, while the compressor is off. */
export function dayNumbers(day, f) {
  const kwh = (value) => f.unit(value, 'kWh', 1);
  const both = day.tank > 0.05;
  const house = day.house - day.ice;
  return [
    { id: 'air', name: 'From outside air', value: kwh(day.air), note: `${f.percent(100 * day.air / day.heat)} of the heat`, entity: 'heat_output' },
    { id: 'cop', name: 'COP', value: f.number(day.cop, 1), note: 'heat \u00f7 electricity', entity: 'heat_pump_cop' },
    { id: 'heat', name: 'Into the house', value: kwh(Math.max(0, house)), note: day.ice > 0.05 ? `less ${kwh(day.ice)} for defrosts` : '', entity: 'heat_output' },
    { id: 'electricity', name: 'Electricity', value: kwh(day.power), note: 'without the water pump', entity: 'electric_power_consumption' },
    { id: 'flow', name: 'Into the hot water tank', value: both ? kwh(day.tank) : '', note: '', entity: 'heat_output', hidden: !both },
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

// How high the climb is drawn: 1.9 pixels per degree, up to 57 degrees.
const CLIMB = { room: 108, most: 57 };
const STEPS = ['near', 'below', 'above', 'under'];

/** The temperatures as a climb, W pixels wide: the compressor lifts the heat
 *  from where the refrigerant boils to where it condenses. */
export function climb(m, W, f) {
  const { room, most } = CLIMB;
  const { on, reversed: rev } = m;
  const [low, high] = [m.evaporating_temp, m.condensing_temp];
  const lift = on ? high - low : NaN;
  const up = lift > 0 ? Math.min(1, lift / most) * room : 0;
  const known = up > 0;
  // The picture starts beside the headline, so a high climb uses that room too.
  const base = known ? room + 48 : 100;
  const top = base - up;
  // Heat goes to the right, and in a defrost to the left.
  const at = (x) => (rev ? W - x : x).toFixed(1);
  const [a, tip] = [W * 0.32, 16];
  // The label under the high end needs 120 pixels beside the slope.
  const b = Math.max(a + 30, Math.min(W * 0.7, W - 120));
  const mid = (a + b) / 2;
  const outside = ['Outside air', f.temp(m.air_inlet_temp), 'air_inlet_temp'];
  const water = [`Water to the ${m.tank ? 'tank' : 'house'}`, f.temp(m.flow_temp), 'flow_temp'];
  const wanted = m.demand_mode > 0 && asked(m.requested_flow_temp);
  const colours = known ? [heatColour(low), heatColour(high)] : [IDLE, IDLE];
  return {
    value: known ? `${f.delta(lift, 0)} to climb` : on ? 'No climb yet' : 'No climb now',
    note: !on ? 'The compressor is off, so no heat is lifted.' : !known ? 'The pressure still has to build up.'
      : rev ? 'It runs backwards: the heat goes from the water to the ice.' : 'This is how far the compressor lifts the heat. The lower the climb, the higher the COP.',
    height: base + (known ? 48 : 12), up, top, base, colours, known,
    path: `M${at(0)} ${base}H${at(a)}C${at(mid)} ${base} ${at(mid)} ${top.toFixed(1)} ${at(b)} ${top.toFixed(1)}H${at(W - (known ? tip : 0))}`,
    tip: known ? `M${at(W - tip - 1)} ${(top - 14).toFixed(1)}L${at(W)} ${top.toFixed(1)}L${at(W - tip - 1)} ${(top + 14).toFixed(1)}Z` : '',
    ends: [at(a), at(b)],
    // The warmest of each pair is on top. At the low end that is the outside air.
    labels: {
      near: [rev ? water : outside, base - 50, rev ? 'right' : 'left'],
      below: [['Boils at', known ? f.temp(low) : '–', 'evaporating_temp'], base + 12, rev ? 'right' : 'left'],
      above: [['Condenses at', known ? f.temp(high) : '–', 'condensing_temp'], top - 52, rev ? 'left' : 'right'],
      under: [rev ? outside : water, known ? top + 16 : top - 50, rev ? 'left' : 'right'],
    },
    figures: [
      ['back', 'Water back', f.temp(m.return_temp), 'return_temp'],
      ['delta', 'Water \u0394T', m.flowing ? f.delta(m.flow_temp - m.return_temp) : '–', 'return_temp'],
      ['asked', 'Asked for', wanted ? f.temp(m.requested_flow_temp) : '–', 'requested_flow_temp'],
    ],
  };
}

/** What is on: name, on or off, value, remark, entity, and for a bar how full it
 *  is and where the lowest allowed speed lies, from 0 to 1. */
export function running(m, f) {
  const limits = m.compressor_speed_max > 0 && m.compressor_speed_min < m.compressor_speed_max ? `, allowed ${f.number(m.compressor_speed_min, 0)} to ${f.number(m.compressor_speed_max, 0)}` : '';
  const flag = (value) => (value === null ? '–' : value ? 'on' : 'off');
  const range = limits && m.on ? [Math.min(1, m.compressor_speed / m.compressor_speed_max), m.compressor_speed_min / m.compressor_speed_max] : null;
  return [
    ['Compressor', m.on, m.on ? f.unit(m.compressor_speed, 'rps') : 'off',
      m.on && asked(m.compressor_speed_target) ? `Asked for ${f.number(m.compressor_speed_target, 0)}${limits}` : !m.on && m.holdoff_countdown > 0 ? `Rests for another ${f.number(m.holdoff_countdown, 0)} seconds` : '', 'compressor_speed', range],
    ['Fan', m.fanning, m.fanning ? f.unit(m.fan1_speed, 'rpm') : 'off', m.fanning && asked(m.fan_speed_target) ? `Asked for ${f.number(m.fan_speed_target, 0)}` : '', 'fan1_speed'],
    ['Water pump', m.flowing, isNumber(m.building_pump_power) ? (m.building_pump_power > 0 ? f.percent(m.building_pump_power) : 'off') : m.flowing ? 'on' : 'off', '', isNumber(m.building_pump_power) ? 'building_pump_power' : flowEntity(m), m.building_pump_power > 0 ? [Math.min(1, m.building_pump_power / 100), 0] : null],
    ['Quiet mode', m.silent_mode_active, flag(m.silent_mode_active), '', 'silent_mode_active'],
    ['Drip tray heater', m.tray_heater_active, flag(m.tray_heater_active), '', 'tray_heater_active'],
  ];
}

/** How far the unit is towards a defrost, and the two limits that start one. */
export function frostPanel(m, f) {
  if (![m.defrost_reference_heat_output, m.defrost_capacity_loss_threshold, m.defrost_temp_difference_threshold].some(isNumber)) return null;
  const lead = m.defrosting ? ['Now', 'It is melting the ice off the outdoor coil.']
    : isNumber(m.frost) ? [f.percent(Math.round(m.frost)), `of the way to a defrost. ${m.frost < 25 ? 'There is hardly any frost.' : m.frost < 50 ? 'Frost is building up.' : m.frost < 75 ? 'A defrost is likely soon.' : 'It can start any minute.'}`]
      : m.on && m.evaporating_temp < 0 ? ['Not known yet', 'The coil is below freezing. The unit first measures how it performs when clean.']
        : ['No frost', 'Frost only forms while the coil is colder than freezing.'];
  const limit = (value, text) => (asked(value) ? `A defrost starts at ${text}` : 'No limit set now');
  const since = m.time_since_defrost;
  const colder = m.on && !m.reversed ? m.air_inlet_temp - m.evaporating_temp : NaN;
  const part = (value, of) => (isNumber(m.frost) && asked(of) && isNumber(value) ? Math.min(1, Math.max(0, value / of)) : null);
  return {
    value: lead[0],
    note: lead[1],
    ice: m.defrosting && m.demand_state <= 7 ? 1 : isNumber(m.frost) ? m.frost / 100 : 0,
    // Without limits there is nothing to measure against, so one line is enough.
    quiet: m.defrosting || ![m.defrost_capacity_loss_threshold, m.defrost_temp_difference_threshold].some(asked),
    before: m.defrosting || !isNumber(since) ? '' : since > 0 ? `The last defrost was ${f.duration(since)} ago.` : 'The last defrost was over 18 hours ago.',
    items: [
      { id: 'loss', name: 'Heat lost to frost', value: f.percent(m.defrost_capacity_loss, 1), note: limit(m.defrost_capacity_loss_threshold, f.percent(m.defrost_capacity_loss_threshold, 1)), entity: 'defrost_capacity_loss', part: part(m.defrost_capacity_loss, m.defrost_capacity_loss_threshold) },
      { id: 'colder', name: 'Coil colder than the air by', value: f.delta(colder), part: part(colder, m.defrost_temp_difference_threshold), note: limit(m.defrost_temp_difference_threshold, f.delta(m.defrost_temp_difference_threshold)), entity: 'defrost_temp_difference_threshold' },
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
    ? { h: 414, coil: [112, 140, side, 232], hx: [W - 112 - side, 140, side, 232], yt: 200, yb: 340, comp: [84, 44], valve: [42, 20], port, fan: [52, 238, 38], home: [W - 40, 238, 1], pump: [W - 86, 340, 13, 0], water: [`M${W - 112} 200H${W - 40}V204`, `M${W - 40} 278V340H${W - 112}`], iceOpacity: [0.62, 0.3], tray: true }
    : { h: 450, coil: [2, 206, side, 200], hx: [W - side - 2, 206, side, 200], yt: 236, yb: 376, comp: [66, 38], valve: [31, 15], port, fan: [33, 128, 26], home: [W - 33, 132, 0.8], pump: [W - 19, 186, 9, -90], water: [`M${W - 47} 206V164`, `M${W - 19} 164V206`], iceOpacity: [0.62, 0.3], tray: true };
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
      compressor: ['Compressor', cx - 60, 8, 120, 128, true], valve: ['Reversing valve', cx - 98, 142, 196, 112], expansion: ['Expansion valve', cx - 66, 318, 132, 62],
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
:host{--c-bg:color-mix(in srgb,var(--am-ink) 4%,var(--am-card));--c-body:color-mix(in srgb,var(--am-ink) 13%,var(--am-card));--c-idle:color-mix(in srgb,var(--am-ink) 26%,var(--am-card));--c-ink:var(--am-ink);--c-soft:var(--am-mut);--c-ice:#6cc4e8;--c-frost:#2e9cc9;--c-day:#7c3aed;--c-plain:#f47230;--c-melt:#00b894;--c-tank:#257de0}
.title{margin-bottom:12px;font-size:22px;font-weight:500}
#old{margin-bottom:12px;border-left:4px solid var(--warning-color,#ffa600)}
.all{display:grid;gap:12px;container-type:inline-size}
.energy{display:grid;grid-template:"cop cop" "air heat" "bands bands" "electricity flow"/1fr 1fr;gap:4px 12px;max-width:980px;margin:0 auto}
#k-air{grid-area:air}#k-heat{grid-area:heat}#k-electricity{grid-area:electricity}#k-flow{grid-area:flow}#k-cop{grid-area:cop;align-items:center;text-align:center;margin-bottom:8px}
#k-heat,#k-flow{align-items:flex-end;text-align:right}
#bands{grid-area:bands;position:static;min-width:0}
.kpi{display:flex;flex-direction:column;justify-content:flex-start;align-items:flex-start;min-width:0}
.kpi b{display:block;font-size:24px;line-height:1.25;font-weight:700;font-variant-numeric:tabular-nums}
.name{font-size:13px;font-weight:600;color:var(--am-mut)}
.panels{display:flex;flex-wrap:wrap;gap:12px}
.panels>*{flex:1 1 260px;min-width:0}
h3{font-size:14px;line-height:1.3;font-weight:600;color:var(--am-mut)}
.big{display:flex;align-items:center;gap:10px;margin-top:4px;font-size:26px;line-height:1.25;font-weight:700;font-variant-numeric:tabular-nums}
.why{margin-top:10px}.next{margin-top:6px;color:var(--am-mut)}
.rows{margin-top:12px}
.row .lamp{display:flex;align-items:center;gap:10px}.row .lamp::before{content:"";flex:none;width:9px;height:9px;border-radius:50%;background:var(--am-line);box-shadow:inset 0 0 0 1px var(--am-mut)}
.row .lamp.on::before{background:#00a884;box-shadow:0 0 0 3px color-mix(in srgb,#00a884 25%,transparent)}
.lamp>span{display:block}
.row.ranged{display:grid;grid-template-columns:1fr auto;row-gap:0}.row .range{position:relative;grid-column:1/-1;height:6px;margin:3px 0 6px;border-radius:3px;background:var(--c-body)}
.range i{display:block;height:100%;border-radius:3px;background:#00a884}.range u{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--am-mut)}
#climb{position:relative;margin-top:-44px;pointer-events:none}#climb button{pointer-events:auto}#lift-note{margin-top:10px}#climb .value b{font-size:16px;color:var(--am-ink)}#climb .value span{color:var(--am-mut)}
.water{display:grid;grid-template-columns:repeat(3,auto);justify-content:space-between;gap:12px;margin-top:10px;padding-top:12px;border-top:1px solid var(--am-line)}
.water .kpi b{font-size:18px}.water .kpi{min-height:44px}
#day{margin-bottom:12px;text-align:center}
.quiet .lead svg{display:none}
.frost{display:grid;gap:16px}
.limits{display:grid;gap:14px}
.limits .kpi b{font-size:19px}
.meter{display:block;align-self:stretch;height:8px;margin:5px 0 4px;border-radius:4px;background:var(--c-body);overflow:hidden}.meter i{display:block;height:100%;border-radius:4px;background:var(--c-frost)}
.lead{display:flex;gap:16px;align-items:center}.lead svg{position:static;flex:none}
#frost-top{fill:none;stroke:var(--am-ink);stroke-width:2;stroke-dasharray:6 4}
.plot24{position:relative;height:84px;margin:4px 4px 0}.plot24 svg{width:100%;height:100%}.plot24 path{vector-effect:non-scaling-stroke}
.plot24+.ticks{margin-top:2px}.curve .legend i{height:3px}.curve .legend i.box{height:11px}
.pick{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.pick button{min-height:44px;padding:0 16px;border-radius:22px;font-weight:600;border:1px solid var(--am-line)}.pick button:hover{border-color:var(--am-mut)}
.pick button[aria-pressed=true]{background:var(--am-ink);color:var(--am-card);border-color:var(--am-ink)}
.plot{position:relative;height:300px;margin-top:6px;touch-action:pan-y;cursor:crosshair}.plot svg{overflow:hidden}
.plain{fill:var(--c-plain)}.ice{fill:var(--c-melt)}.tank{fill:var(--c-tank)}
#eff-legend i{border-radius:50%}#eff-legend .plain{background:var(--c-plain)}#eff-legend .ice{background:var(--c-melt)}#eff-legend .tank{background:var(--c-tank)}#eff-legend .line{height:2px;width:16px;border-radius:0;background:var(--am-ink)}
.tip{position:absolute;z-index:1;pointer-events:none;box-sizing:border-box;width:178px;padding:8px 10px;border-radius:8px;background:var(--am-card);border:1px solid var(--am-line);box-shadow:0 2px 10px rgb(0 0 0/.18);font-size:13px}.tip b{display:block;font-size:15px}.tip span{display:block}
#eff-about{margin-top:12px}#house-more{margin:14px 0 6px}
#s-house{position:relative}#land{margin:0 -16px}
.over .figs{position:absolute;z-index:1;top:20px;right:20px}.over #land{margin-top:-20px}
.figs{display:flex;gap:20px}.figs>*{flex:1 1 0}.figs .kpi{padding:0;border:0;align-self:flex-start}.figs .kpi .name{font-size:14px}.figs .kpi b{font-size:26px;line-height:1.3;margin-top:3px}.figs .big{line-height:1.3}
#house-dots{stroke:var(--am-card)}#house-legend .line{height:2.5px;width:16px;border-radius:0;background:var(--am-ink)}#house-legend .minimum{height:0;width:20px;border-radius:0;border-top:2px solid var(--am-mut)}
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
.bar{--high:92px;position:relative;height:var(--high);margin:8px 4px 0}
#strip{overflow:hidden}#veil{position:absolute;inset:0 0 0 auto;background:var(--am-card);opacity:.62;pointer-events:none}
.bar input{position:absolute;top:0;left:-4px;width:calc(100% + 8px);height:var(--high);margin:0;background:none;-webkit-appearance:none;appearance:none;cursor:pointer;touch-action:pan-y}
.bar input::-webkit-slider-runnable-track{height:var(--high);background:none}
.bar input::-webkit-slider-thumb{-webkit-appearance:none;box-sizing:border-box;width:8px;height:var(--high);border-radius:4px;background:var(--am-ink);border:2px solid var(--am-card)}
.bar input::-moz-range-track{background:none}
.bar input::-moz-range-thumb{box-sizing:border-box;width:8px;height:var(--high);border-radius:4px;background:var(--am-ink);border:2px solid var(--am-card)}
.bar input:focus-visible{outline:3px solid var(--primary-color,#257de0);outline-offset:1px;border-radius:6px}
.bar input[disabled]{visibility:hidden}
.ticks{position:relative;height:18px;margin:3px 4px 0;font-size:12px;color:var(--am-mut)}
.ticks span{position:absolute;transform:translateX(-50%);white-space:nowrap}.ticks .odd{display:none}
.legend{display:flex;flex-wrap:wrap;gap:2px 14px;margin-top:6px;font-size:13px;color:var(--am-mut)}
.legend span{display:inline-flex;align-items:center;gap:6px}.legend i{width:11px;height:11px;border-radius:3px}
[hidden]{display:none!important}
@container (max-width:599px){.past #legend{display:none}}
@container (max-width:339px){#live{gap:0;padding:0;font-size:0}}
@container (min-width:600px){#land{margin:0 -20px}#s-time{padding:14px 20px}.ticks .odd{display:block}.bar-top .big{font-size:26px}.keys{gap:6px}.bar{--high:116px}.about{min-height:40px}.energy{grid-template:"air cop heat" "bands bands bands" "electricity . flow"/1fr auto 1fr}#k-cop{margin:0}.kpi b{font-size:28px}.limits .kpi b{font-size:21px}.limits{grid-template-columns:repeat(3,1fr)}.panel{padding:16px}ha-card{padding:20px}}
@container (min-width:900px){.frost:not(.quiet){grid-template-columns:2fr 3fr;gap:20px 32px}.curve{grid-column:1/-1}.plot{height:360px}}
@supports not (color:color-mix(in srgb,red,blue)){:host{--c-bg:var(--am-card);--c-body:var(--secondary-background-color,#e5e5e5);--c-idle:var(--disabled-color,#bdbdbd)}.value.chip{background:var(--c-bg)}}`;

const STATUS_COLOUR = {
  Heating: '#f47230', 'Hot water': '#257de0', Defrosting: '#00b894', Starting: '#f2a600', Stopping: '#8b9793', Waiting: '#8b9793', Running: '#f47230', Fault: 'var(--error-color, #db4437)', Test: '#f2a600',
};

const figure = (id, meter = '') => `<button type="button" class="kpi" id="k-${id}"><span class="name" id="k-${id}-name"></span><b id="k-${id}-value"></b>${meter}<span class="small" id="k-${id}-note"></span></button>`;
const METER = (id) => `<span class="meter" id="m-${id}"><i id="m-${id}-fill"></i></span>`;
const BANDS = `<svg id="bands" width="100%" height="${BAND.height}" aria-hidden="true"><g fill="none"><path id="b-out"></path><path id="b-air"></path><path id="b-power"></path><path id="b-tank"></path></g><path id="b-tip"></path><path id="b-tank-tip"></path>
${dots('b-air-dots')}${dots('b-out-dots')}<g id="b-box"><rect y="${BAND.middle - BAND.box / 2}" width="${BAND.box}" height="${BAND.box}" rx="14" fill="var(--c-ink)"></rect><circle cx="42" cy="${BAND.middle}" r="31" fill="none" stroke="var(--c-bg)" stroke-width="2.5"></circle><g transform="translate(42 ${BAND.middle})"><g id="b-fan" fill="var(--c-bg)" style="transform-origin:0 0">${[0, 120, 240].map((a) => `<path d="${BLADE}" transform="rotate(${a})"></path>`).join('')}</g></g></g></svg>`;
const COIL = `<svg width="92" height="116" viewBox="0 0 92 116" aria-hidden="true"><rect width="92" height="116" rx="10" fill="var(--c-body)"></rect><rect id="frost-ice" x="8" width="76" rx="4" fill="var(--c-ice)"></rect>
<path d="${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `M${8 + i * 7.6} 16V108`).join('')}" stroke="var(--am-mut)" stroke-width="2.5" stroke-linecap="round" opacity=".6"></path><path id="frost-top" d="M0 12H92"></path></svg>`;
const CURVE = `<div class="curve" id="curve"><div class="small">Frost in the last 24 hours</div><div class="plot24"><svg viewBox="0 0 1440 100" preserveAspectRatio="none" role="img" id="frost-plot">
<path id="f-bands" fill="${KIND_COLOUR.Defrost}" opacity=".45"></path><path id="f-area" fill="var(--c-frost)" opacity=".2"></path><path d="M0 100H1440" stroke="var(--am-line)"></path><path d="M0 0H1440" stroke="var(--am-mut)" stroke-dasharray="5 4"></path>
<path id="f-line" fill="none" stroke="var(--c-frost)" stroke-width="2" stroke-linejoin="round"></path><path id="f-at" stroke="var(--am-ink)" stroke-width="2"></path></svg></div><div class="ticks" id="frost-ticks" aria-hidden="true"></div>
<div class="legend"><span><i style="background:var(--c-frost)"></i>frost</span><span><i style="background:repeating-linear-gradient(90deg,var(--am-mut) 0 4px,transparent 4px 7px)"></i>limit, where a defrost starts</span><span><i class="box" style="background:${KIND_COLOUR.Defrost}"></i>defrost</span></div></div>`;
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
<div class="bar" id="bar"><svg id="strip" width="100%" height="100%" aria-hidden="true"></svg><div id="veil"></div><input type="range" id="slider" min="0" max="1440" step="1" aria-label="Look back in the last 24 hours"></div>
<div class="ticks" id="ticks" aria-hidden="true"></div><div class="legend" id="legend"></div></ha-card>
<ha-card id="s-numbers"><div class="small" id="day"></div><div class="energy" id="energy">${['air', 'cop', 'heat'].map((id) => figure(id)).join('')}${BANDS}${['electricity', 'flow'].map((id) => figure(id)).join('')}</div></ha-card>
<div class="panels" id="panels">
<ha-card id="s-status"><h3>Status</h3><h2 class="big"><span class="dot" id="dot"></span><span id="now"></span></h2><div class="small" id="since"></div>
<p class="why" id="why"></p><p class="next" id="next"></p><div class="rows" id="status-rows"></div></ha-card>
<ha-card id="s-temperatures"><h3>Temperatures</h3><div class="big" id="lift"></div>
<div id="climb"><svg id="ramp" width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="ramp-fill" gradientUnits="userSpaceOnUse" y1="0" y2="0"><stop id="ramp-low" offset="0"></stop><stop id="ramp-high" offset="1"></stop></linearGradient></defs><path id="ramp-path" fill="none" stroke-width="13"></path><path id="ramp-tip"></path>${dots('ramp-dots')}</svg>
${STEPS.map((id) => `<button type="button" class="value" id="c-${id}" title="Show history"><span id="c-${id}-name"></span><b id="c-${id}-value"></b></button>`).join('')}</div>
<div class="small" id="lift-note"></div><div class="water">${['back', 'delta', 'asked'].map((id) => figure(id)).join('')}</div></ha-card>
<ha-card id="s-running"><h3>What is running</h3><div class="rows" id="running-rows"></div></ha-card>
</div>
<ha-card id="s-circuit"><div class="head"><h3>Refrigerant circuit</h3><span class="chip-out" id="chip"></span></div>
<div class="panel"><div class="stage" id="stage">${PART_BUTTONS}
${SVG}
${VALUES.map((v) => `<button type="button" class="value" id="v-${v}" title="Show history"><span id="v-${v}-name"></span><b id="v-${v}-value"></b></button>`).join('')}
</div>
<div class="scale"><span id="cold"></span><i aria-hidden="true"></i><span id="hot"></span><span>pipe colour</span></div>
<div class="about" aria-live="polite"><b id="about-name"></b> <span id="about-text"></span></div></div></ha-card>
<ha-card id="s-frost"><div class="frost" id="frost"><div class="lead">${COIL}<div><h3>Next defrost</h3><div class="big" id="frost-value"></div><div class="small" id="frost-note"></div></div></div>
<div class="limits" id="limits">${figure('loss', METER('loss'))}${figure('colder', METER('colder'))}${figure('since')}</div>${CURVE}</div></ha-card>
<ha-card id="s-efficiency"><h3>Efficiency for the weather</h3><div class="big" id="eff-value"></div><div class="small" id="eff-note"></div>
<div id="eff-body"><div class="pick">${Object.entries(PICKS).map(([id, [name]]) => `<button type="button" data-pick="${id}" id="pick-${id}">${name}</button>`).join('')}</div>
<div class="small">COP per hour</div><div class="plot" id="plot"><svg id="spots" width="100%" height="100%" role="img"><g id="spots-all"></g><path id="oat" stroke="var(--am-ink)" stroke-width="1.5" stroke-dasharray="5 4"></path><text id="oat-text" y="14" font-size="13" font-weight="600" fill="var(--am-ink)"></text></svg><div class="tip" id="tip" hidden></div></div>
<div class="small">Outside air, <span id="eff-unit"></span></div>
<div class="legend" id="eff-legend"><span><i class="plain"></i>heating</span><span id="eff-ice"><i class="ice"></i>heating, with a defrost</span><span id="eff-tank"><i class="tank"></i>hot water</span><span><i class="line"></i>typical hour of heating</span></div>
<p class="small" id="eff-about"></p></div></ha-card>
<ha-card id="s-house"><div class="figs" id="figs"><div><h3>What the house needs</h3><div class="big" id="house-value"></div><div class="small" id="house-note"></div></div>${figure('loss-rate')}</div>
<div id="house-body"><div class="plot" id="land"><svg id="scene" width="100%" height="100%" role="img"><g id="scene-all"></g><g id="house-last" fill="none"><path id="last-edge" stroke="var(--am-card)"></path><path id="last-heat" stroke="var(--c-day)"></path><path id="last-power" stroke="#c98700"></path></g>
<g id="house-here"><path id="pipe-air" stroke="var(--am-ink)" fill="none"></path><path id="pipe-power" stroke="#c98700" fill="none"></path>${dots('house-dots')}<g fill="var(--am-ink)" font-weight="700" paint-order="stroke" stroke="var(--am-card)" stroke-width="5" stroke-linejoin="round"><text id="house-air"></text><text id="house-power"></text></g>
<path id="house-chip" fill="var(--am-ink)"></path><text id="house-now" text-anchor="middle" font-size="13" font-weight="700" fill="var(--am-card)"></text>
<g id="house-mark" stroke="var(--am-ink)" stroke-linejoin="round" stroke-linecap="round"><path d="M-19 -24V0H19V-24L0 -41Z" fill="var(--am-card)" stroke-width="3"></path><path d="M-26 -19L0 -43L26 -19" fill="none" stroke-width="3.5"></path><path d="M-6 0V-15H6V0Z" fill="var(--c-plain)" stroke-width="2.5"></path></g></g>
<path id="house-cross" stroke="var(--am-ink)" stroke-width="1.5"></path></svg><div class="tip" id="house-tip" hidden></div></div>
<div class="legend" id="house-legend"><span><i class="line"></i>usual</span><span id="house-last-name"><i style="background:var(--c-day)"></i>last 24 hours</span><span id="house-minimum"><i class="minimum"></i>minimum modulation</span><span id="house-air-name"><i id="house-air-box"></i>outside air</span><span id="house-power-name"><i style="background:${ELECTRIC}"></i>electricity</span></div>
<p id="house-more"></p><p class="small" id="house-about"></p></div></ha-card>
</div>`;

const FORM_LABELS = { title: 'Title', prefix: 'Entity prefix', room_temperature: 'Room temperature', sections: 'Show', animation: 'Moving dots and fan' };
const FORM_HELP = {
  prefix: 'What the entity IDs start with, such as arotherm_modbus. Leave empty to find it automatically.',
  room_temperature: 'Any temperature sensor in the house. With it, the card works out how much heat each degree between inside and outside takes, in W/K.',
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
        { name: 'room_temperature', selector: { entity: { filter: [{ domain: 'sensor', device_class: 'temperature' }] } } },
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
    this._width = 0; // of the circuit
    this._widths = {}; // of the other drawings
    this._near = new Set(); // blocks that are, or have been, in view
    this._pick = 'day'; // the hours that stand out among the dots
    this._drawn = new WeakMap();
    this._forget();
  }

  setConfig(config) {
    const entities = config?.entities ?? {};
    if (typeof entities !== 'object' || Array.isArray(entities)) throw new Error('entities must be a list of name: entity pairs');
    const wrong = Object.keys(entities).filter((name) => !(name in ENTITIES));
    if (wrong.length) throw new Error(`Unknown name under entities: ${wrong.join(', ')}. Known names: ${Object.keys(ENTITIES).join(', ')}`);
    if (config.prefix !== undefined && typeof config.prefix !== 'string') throw new Error('prefix must be text');
    const room = config.room_temperature;
    if (room && !/^sensor\.\w+$/.test(room)) throw new Error('room_temperature must be a sensor, such as sensor.living_room_temperature');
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
    const { stage, energy, plot, land, figs, climb: ramp, bar } = this._el;
    this._resize ??= new ResizeObserver(() => {
      for (const [name, el] of Object.entries({ energy, plot, land, figs, climb: ramp, bar })) {
        const size = `${Math.floor(el.clientWidth)} ${Math.floor(el.clientHeight)}`;
        if (el.clientWidth && size !== this._widths[name]) {
          this._widths[name] = size;
          this._plan();
        }
      }
      const width = Math.floor(stage.clientWidth);
      if (width && width !== this._width) {
        this._width = width;
        this._plan();
      }
    });
    [stage, energy, plot, land, figs, ramp, bar].forEach((el) => this._resize.observe(el));
    // The averages are loaded when their block comes near.
    this._look ??= new IntersectionObserver((seen) => {
      seen.filter((entry) => entry.isIntersecting).forEach(({ target }) => this._near.add(target.id));
      this._plan();
    }, { rootMargin: '500px' });
    ['s-time', 's-numbers', 's-frost', 's-house', 's-efficiency'].map((id) => this._el[id]).forEach((el) => this._look.observe(el));
    // "3 min" has to count on while no sensor changes.
    this._clock = setInterval(() => this._plan(), 30000);
    this._plan();
  }

  disconnectedCallback() {
    this._resize?.disconnect();
    this._look?.disconnect();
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
      } else if (button?.dataset.pick) {
        this._pick = button.dataset.pick;
        this._plan();
      } else if (button?.dataset.entity) {
        this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId: button.dataset.entity } }));
      }
    });
    const { earlier, play, later, live, slider, plot, land } = this._el;
    for (const [el, tip, point] of [[plot, 'tip', (event) => this._point(event)], [land, 'house-tip', (event) => this._survey(event)]]) {
      el.addEventListener('pointermove', point);
      el.addEventListener('pointerdown', point);
      el.addEventListener('pointerleave', (event) => {
        if (event.pointerType !== 'mouse') return;
        this._set(tip, { hidden: true });
        if (el === land) this._set('house-cross', { $display: 'none' });
      });
    }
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
    for (const name of Object.keys(SECTIONS)) this._set(`s-${name}`, { hidden: !show.has(name) || (name === 'frost' && !frost) || (['time', 'house', 'efficiency'].includes(name) && !this._hass.callWS) });
    this._set('panels', { hidden: !['status', 'temperatures', 'running'].some((name) => show.has(name)) });

    if (show.has('time') && this._hass.callWS) this._drawTime();
    if (show.has('numbers')) this._drawEnergy(m, f);
    if (show.has('status')) this._drawStatus(m, f);
    if (show.has('temperatures')) this._drawClimb(m, f);
    if (show.has('running')) this._rows('running-rows', running(m, f).map(([name, on, value, note, entity, range]) => [name, value, entity, note, Boolean(on), range]));
    if (show.has('circuit') && this._width) this._drawReadings(m, f);
    if (show.has('frost') && frost) this._drawFrost(m, frost);
    if (show.has('house') && this._hass.callWS) this._drawHouse(m, f);
    if (show.has('efficiency') && this._hass.callWS) this._drawEfficiency(m, f);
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
      row.innerHTML = '<span><span><span></span><span class="small"></span></span></span><b></b><span class="range"><i></i><u></u></span>';
      box.append(row);
    }
    shown.forEach(([name, value, entity, note, on, range], i) => {
      const row = box.children[i];
      const texts = row.firstChild.firstChild;
      const [, number, bar] = row.children;
      this._set(row, { 'data-entity': this._ids[entity], title: 'Show history', class: range ? 'row ranged' : 'row' });
      this._set(bar, { hidden: !range });
      this._set(bar.firstChild, { $width: `${((range?.[0] ?? 0) * 100).toFixed(1)}%` });
      this._set(bar.lastChild, { hidden: !range?.[1], $left: `${((range?.[1] ?? 0) * 100).toFixed(1)}%` });
      this._set(row.firstChild, { class: on === undefined ? '' : on ? 'lamp on' : 'lamp' });
      this._set(texts.firstChild, { text: name });
      this._set(texts.lastChild, { text: note ?? '', hidden: !note, $display: 'block' });
      this._set(number, { text: value });
    });
  }

  _figure({ id, name, value, note, entity, hidden = false }) {
    this._set(`k-${id}`, { hidden: hidden || !(this._ids[entity] in this._states), 'data-entity': this._ids[entity], title: 'Show history' });
    this._set(`k-${id}-name`, { text: name });
    this._set(`k-${id}-value`, { text: value });
    this._set(`k-${id}-note`, { text: note });
  }

  _drawEnergy(m, f) {
    const set = (id, values) => this._set(id, values);
    // At rest there is no flow to draw. Then it shows what the whole day was.
    const day = m.known && !m.on ? this._day()?.totals : null;
    const rest = m.known && !m.on && !day;
    (day ? dayNumbers(day, f) : numbers(m, f)).forEach((item) => this._figure(item));
    set('day', { hidden: !day, text: `The compressor ${this._at === null ? 'is' : 'was'} off. These are the totals of the last ${day ? Math.round(day.hours) : 24} hours.` });
    set('bands', { $display: rest ? 'none' : 'block' });
    const width = parseInt(this._widths.energy, 10);
    if (!width || rest) return;
    const d = day ? dayFlow(day, width) : energyFlow(m, width);
    set('energy', { class: `energy${this._config.animation === false ? ' still' : ''}` });
    set('b-box', { transform: `translate(${d.left} 0)` });
    for (const band of ['air', 'power', 'out']) set(`b-${band}`, { d: d[band], stroke: d.colour[band], 'stroke-width': d.wide[band].toFixed(1) });
    set('b-tip', { d: d.tip, fill: d.back ? d.colour.air : d.colour.out });
    set('b-tank', { d: d.tank ?? '', stroke: KIND_COLOUR['Hot water'], 'stroke-width': (d.wide.tank ?? 0).toFixed(1) });
    set('b-tank-tip', { d: d.tankTip ?? '', fill: KIND_COLOUR['Hot water'] });
    for (const band of ['air', 'out']) set(`b-${band}-dots`, { d: d[band], class: 'run', $display: d.dots[band] ? 'inline' : 'none' });
    set('b-fan', { class: m.fanning ? 'spin' : '', '$animation-duration': `${m.fan1_speed > 450 ? 1.4 : 2.4}s` });
  }

  _drawClimb(m, f) {
    const set = (id, values) => this._set(id, values);
    const width = parseInt(this._widths.climb, 10);
    if (!width) return;
    const d = climb(m, width, f);
    set('lift', { text: d.value });
    set('lift-note', { text: d.note });
    set('climb', { class: this._config.animation === false ? 'still' : '', $height: `${d.height}px` });
    set('ramp-fill', { x1: d.ends[0], x2: d.ends[1] });
    set('ramp-low', { 'stop-color': d.colours[0] });
    set('ramp-high', { 'stop-color': d.colours[1] });
    // A flat line has no height, and then a gradient draws nothing.
    set('ramp-path', { d: d.path, stroke: d.known ? 'url(#ramp-fill)' : IDLE });
    set('ramp-tip', { d: d.tip, fill: d.colours[1] });
    set('ramp-dots', { d: d.path, class: 'run', $display: d.known ? 'inline' : 'none' });
    for (const id of STEPS) {
      const [[name, value, entity], y, side] = d.labels[id];
      set(`c-${id}`, { hidden: value === '–' || !(this._ids[entity] in this._states), 'data-entity': this._ids[entity], $top: `${y.toFixed(1)}px`, $left: side === 'left' ? '0' : 'auto', $right: side === 'left' ? 'auto' : '0', '$text-align': side });
      set(`c-${id}-name`, { text: name });
      set(`c-${id}-value`, { text: value });
    }
    for (const [id, name, value, entity] of d.figures) this._figure({ id, name, value, note: '', entity, hidden: id === 'asked' && value === '–' });
  }

  _drawFrost(m, frost) {
    const set = (id, values) => this._set(id, values);
    set('frost-value', { text: frost.value });
    set('frost-note', { text: frost.quiet && frost.before ? `${frost.note} ${frost.before}` : frost.note });
    set('limits', { hidden: frost.quiet });
    set('frost-ice', { y: (108 - 96 * frost.ice).toFixed(1), height: (96 * frost.ice).toFixed(1), $opacity: m.defrosting ? 0.45 : 1 });
    for (const item of frost.items) {
      this._figure(item);
      if (!('part' in item)) continue;
      set(`m-${item.id}`, { hidden: item.part === null });
      set(`m-${item.id}-fill`, { $width: `${((item.part ?? 0) * 100).toFixed(1)}%` });
    }
    const store = this._hass.callWS && this._near.has('s-frost') && this._averages('5minute');
    const now = Date.now();
    const curve = store && frostCurve([...frostLevels(store.rows, this._segments ?? []), ...(this._at === null && store.rows.size ? [[now, isNumber(m.frost) ? m.frost : null]] : [])], this._segments, now);
    set('curve', { hidden: !curve?.frosty });
    set('frost', { class: `frost${frost.quiet && !m.defrosting && !curve?.frosty ? ' quiet' : ''}` });
    if (!curve?.frosty) return;
    set('f-line', { d: curve.line });
    set('f-area', { d: curve.area });
    set('f-bands', { d: curve.bands });
    set('f-at', { d: `M${((this._at ?? now) - now + SPAN) / 60000} 0V100`, $display: this._at === null ? 'none' : 'inline' });
    set('frost-plot', { 'aria-label': 'How far it was towards a defrost in the last 24 hours, in percent' });
    this._ticks('frost-ticks', now);
  }

  _drawEfficiency(m, f) {
    const set = (id, values) => this._set(id, values);
    if (!this._near.has('s-efficiency')) {
      set('eff-body', { hidden: true });
      return;
    }
    const store = this._averages('hour');
    store.hours ??= workingHours(store.rows);
    const few = store.hours.length < 10;
    set('eff-body', { hidden: few });
    if (few) {
      set('eff-value', { hidden: true });
      set('eff-note', { text: store.busy ? 'Loading the last 60 days.' : store.failed ? "Home Assistant's statistics can't be loaded now." : 'One dot per hour appears here, once Home Assistant has statistics of ten hours in which it ran.' });
      return;
    }
    const clock = clockOf(this._hass);
    const [width, height] = (this._widths.plot ?? '').split(' ').map(Number);
    const moment = this._at === null ? null : Math.floor(this._at / HOUR) * HOUR;
    const now = Math.floor(Date.now() / HOUR) * HOUR;
    if (!(width > 100)) return;
    const air = f.units.temp === '°F' ? m.air_inlet_temp * 1.8 + 32 : m.air_inlet_temp;
    const drawn = JSON.stringify([store.id, store.version, width, height, this._pick, moment, now, Math.floor(air), Math.ceil(air), this._hass.locale, f.units]);
    if (this._drawnSpots !== drawn) {
      this._drawnSpots = drawn;
      this._drawSpots(store, f, { clock, width, height, moment, now, air });
    }
    // The outside temperature moves more often than the dots do.
    this._outside('oat', 'oat-text', m, f, isNumber(air) ? this._plot.x(air) : NaN, this._plot.box, width);
  }

  /** The line at the outside temperature: now, or at the moment on show. */
  _outside(line, label, m, f, at, box, width) {
    const text = isNumber(at) ? `${f.temp(m.air_inlet_temp)} ${this._at === null ? 'now' : `at ${clockOf(this._hass).time(this._at)}`}` : '';
    const room = 4 * text.length;
    const x = (at || 0).toFixed(1);
    this._set(line, { d: `M${x} 20V${box.bottom}`, $display: text ? 'inline' : 'none' });
    this._set(label, { text, x, 'text-anchor': at > width - room ? 'end' : at < room ? 'start' : 'middle' });
  }

  _drawHouse(m, f) {
    const set = (id, values) => this._set(id, values);
    const store = this._near.has('s-house') ? this._averages('hour') : null;
    if (store) {
      store.hours ??= workingHours(store.rows);
      if (store.needs === undefined) store.needs = houseNeeds(store.rows, store.hours);
    }
    const n = store?.needs;
    const width = parseInt(this._widths.land, 10);
    // On a wide card, the figures are in the corner that the hill leaves empty.
    // The sizes are set here, so the first drawing already fits them.
    const over = Boolean(n) && width >= 760;
    const height = over ? 440 : 290;
    const figs = isNumber(n?.perDegree) ? 480 : 230;
    set('s-house', { class: over ? 'over' : '' });
    set('land', { $height: `${height}px` });
    set('figs', { $width: over ? `${figs}px` : 'auto' });
    set('house-body', { hidden: !n });
    set('house-value', { hidden: !n });
    if (!n) {
      set('k-loss-rate', { hidden: true });
      set('house-note', { text: !store ? '' : store.busy ? 'Loading the last 60 days.' : store.failed ? "Home Assistant's statistics can't be loaded now." : 'This appears after about a week of heating, once it has been warmer and colder outside.' });
      return;
    }
    const air = m.air_inlet_temp;
    const clock = clockOf(this._hass);
    const until = this._at ?? Date.now();
    const day = n.days.filter((d) => d.start + HOUR <= until && d.start + 4 * HOUR > until).at(-1);
    const [value, note, more] = houseText(n, air, f);
    set('house-value', { text: value });
    set('house-note', { text: note });
    set('house-more', { text: `${more} ${lastDayText(n, day, f, this._at === null ? '' : clock.time(day ? day.start + HOUR : until))}`.trim() });
    const room = this._config.room_temperature;
    const found = isNumber(n.perDegree);
    set('k-loss-rate', { hidden: !found, 'data-entity': room || '', title: 'Show history of the room temperature' });
    set('k-loss-rate-name', { text: 'Heat per degree' });
    set('k-loss-rate-value', { text: f.unit(Math.round(n.perDegree / 5) * 5, 'W/K') });
    set('k-loss-rate-note', { text: 'from the heat pump, for each degree between inside and outside' });
    const rate = found ? ' The house itself loses more than the W/K shown: sun, people and appliances heat it too.'
      : !room ? '' : n.rooms ? ' The heat per degree (W/K) follows after more days with different weather.' : ` Home Assistant has no averages of ${room} yet, so the heat per degree (W/K) is not known.`;
    set('house-about', { text: `Each column is the average of your days at that temperature in the last 60 days, and a pale one an estimate. A day is any 24 hours, from the heat pump's own estimates and without the hot water.${rate}` });
    if (!(width > 100)) return;
    const clear = over ? [width - figs - 44, 20 + (Number((this._widths.figs ?? '').split(' ')[1]) || 94)] : undefined;
    const drawn = JSON.stringify([store.id, store.version, width, height, clear, Math.floor(air), Math.ceil(air), this._hass.locale, f.units]);
    if (this._drawnLand !== drawn) {
      this._drawnLand = drawn;
      this._land = landscape(n, width, height, f, air, clear);
      this._el['scene-all'].innerHTML = this._land.svg;
      set('house-minimum', { hidden: n.minimum.length < 2 || this._land.labelled });
      set('house-air-box', { $background: `linear-gradient(90deg,${[n.low, n.high].map((c) => heatColour(c, WEATHER)).join(',')})` });
      for (const name of ['air', 'power']) set(`house-${name}-name`, { hidden: this._land.named });
      set('house-tip', { hidden: true });
      set('house-cross', { $display: 'none' });
    }
    set('scene', { 'aria-label': `Heat for the house against the outside temperature. ${value} ${note}. ${more}` });
    const { x, y, box, pitch, stroke } = this._land;

    // The last 24 hours, in the column of their own temperature.
    set('house-last', { $display: day ? 'inline' : 'none' });
    set('house-last-name', { hidden: !day });
    if (day) {
      const at = (Math.floor(x(day.air) / pitch) + 0.5) * pitch;
      const [high, low] = [y(day.heat), y(Math.min(day.heat, day.electricity))].map((v) => v.toFixed(1));
      set('last-edge', { d: `M${at} ${box.bottom}V${(y(day.heat) - 2).toFixed(1)}`, 'stroke-width': stroke + 6 });
      set('last-heat', { d: `M${at} ${low}V${high}`, 'stroke-width': stroke + 2 });
      set('last-power', { d: `M${at} ${box.bottom}V${low}`, 'stroke-width': stroke + 2 });
    }

    // The house stands on the hill, at the temperature now or at the moment you look at.
    set('house-here', { $display: isNumber(air) ? 'inline' : 'none', class: this._config.animation === false ? 'still' : '' });
    if (!isNumber(air)) return;
    const need = n.at(air);
    const wide = width >= 600;
    const size = wide ? 1.05 : 0.8;
    const at = x(air);
    const [roof, border] = [y(need.heat), y(need.electricity)];
    set('house-mark', { transform: `translate(${at.toFixed(1)} ${roof.toFixed(1)}) scale(${size})` });
    set('pipe-air', { d: `M${at.toFixed(1)} ${border.toFixed(1)}V${roof.toFixed(1)}`, 'stroke-width': wide ? 12 : 9 });
    set('pipe-power', { d: `M${at.toFixed(1)} ${box.bottom}V${border.toFixed(1)}`, 'stroke-width': wide ? 12 : 9 });
    set('house-dots', { d: `M${at.toFixed(1)} ${box.bottom - 3}V${roof.toFixed(1)}`, class: 'run', $display: m.on && !m.reversed && !m.tank ? 'inline' : 'none' });
    // The parts, beside the pipe where they are high enough for it.
    const right = at + 80 < width;
    const [heat, electricity] = [need.heat, need.electricity].map((w) => Math.round(w / 100) * 100);
    const part = (id, w, from, to, room) => set(id, { text: from - to > room ? f.unit(w / 1000, 'kW', 1) : '', x: (at + (right ? 14 : -14)).toFixed(1), y: ((from + to) / 2 + 5).toFixed(1), 'text-anchor': right ? 'start' : 'end', 'font-size': wide ? 14 : 12 });
    part('house-air', heat - electricity, border, roof, 34);
    part('house-power', electricity, box.bottom, border, 22);
    const text = `${f.temp(air)} ${this._at === null ? 'now' : `at ${clock.time(this._at)}`}`;
    // The temperature stands on the axis, where no line can run into it.
    const reach = 3.6 * text.length + 10;
    const middle = Math.min(width - reach - 4, Math.max(reach + 4, at));
    const [left, base] = [(middle - reach).toFixed(1), box.bottom + 5];
    set('house-now', { text, x: middle.toFixed(1), y: base + 16.5 });
    set('house-chip', { d: `M${left} ${base + 6}a6 6 0 0 1 6 -6H${(at - 5).toFixed(1)}l5 -5l5 5H${(middle + reach - 6).toFixed(1)}a6 6 0 0 1 6 6v12a6 6 0 0 1 -6 6h${(12 - 2 * reach).toFixed(1)}a6 6 0 0 1 -6 -6z` });
    // It takes the place of the degrees that it would cover.
    for (const el of this._el['scene-all'].querySelectorAll('.degree')) this._set(el, { $display: Math.abs(el.getAttribute('x') - middle) < reach + 16 ? 'none' : 'inline' });
  }

  /** What the landscape says at the pointer. */
  _survey(event) {
    const needs = this._land && this._averages('hour').needs;
    if (!needs) return;
    const { land, 'house-tip': tip } = this._el;
    const { box, columns, pitch, y } = this._land;
    const edge = land.getBoundingClientRect();
    const { middle, air, need, days, ...column } = columns[Math.min(columns.length - 1, Math.max(0, Math.floor((event.clientX - edge.left) / pitch)))];
    const f = formatter(this._hass);
    const kw = (w) => f.unit(w / 1000, 'kW', 1);
    const heats = days.map((d) => d.heat);
    const [heat, electricity, low, high] = [column.heat, column.electricity, Math.min(...heats), Math.max(...heats)].map((w) => Math.round(w / 100) * 100);
    const seen = days.length ? `${low === high ? '' : `<span>days: ${f.number(low / 1000, 1)} to ${kw(high)}</span>`}<span>last on ${clockOf(this._hass).date(Math.max(...days.map((d) => d.start)))}</span>` : '<span>an estimate</span>';
    this._set('house-tip', { hidden: false });
    tip.innerHTML = `<b>${kw(heat)}</b><span>on average at ${f.temp(air)}</span><span>${kw(heat - electricity)} from outside air</span><span>${kw(electricity)} of electricity</span>${seen}`;
    const side = middle + 14 + 178 > edge.width ? middle - 14 - 178 : middle + 14;
    this._set('house-tip', { $left: `${Math.max(0, Math.min(edge.width - 178, side))}px`, $top: `${Math.max(0, Math.min(edge.height - tip.offsetHeight, y(column.heat) - 40))}px` });
    this._set('house-cross', { d: `M${middle} ${y(column.heat).toFixed(1)}V${box.bottom}`, $display: 'inline' });
  }

  _drawSpots(store, f, { clock, width, height, moment, now, air }) {
    const set = (id, values) => this._set(id, values);
    const e = efficiency(store.hours, f, this._pick, now);
    const [value, note] = efficiencyText(e, f, this._pick, clock.date(store.hours[0].start));
    set('eff-value', { hidden: false, text: value });
    set('eff-note', { text: note });
    for (const id of Object.keys(PICKS)) set(`pick-${id}`, { 'aria-pressed': String(id === this._pick) });
    this._plot = scatter(e, width, height, f, moment, air);
    this._el['spots-all'].innerHTML = this._plot.svg;
    set('spots', { 'aria-label': `COP of ${e.hours.length} hours against the outside temperature. ${value} ${note}` });
    set('tip', { hidden: true });
    set('eff-unit', { text: f.units.temp });
    const seen = new Set(e.hours.map((h) => h.kind));
    set('eff-ice', { hidden: !seen.has('Defrost') });
    set('eff-tank', { hidden: !seen.has('Hot water') });
    set('eff-about', { text: `From the heat pump's own estimates.${seen.has('Defrost') ? ' A defrost takes heat back from the house, which is subtracted here.' : ''}${seen.has('Hot water') ? ' A blue dot stands for the hot water only, not for the heating in the same hour.' : ''}` });
  }

  /** The hour nearest to the pointer. */
  _point(event) {
    const { plot, tip } = this._el;
    const edge = plot.getBoundingClientRect();
    const [px, py] = [event.clientX - edge.left, event.clientY - edge.top];
    let found = null;
    let least = 24 ** 2;
    for (const spot of this._plot?.spots ?? []) {
      const far = (spot.x - px) ** 2 + (spot.y - py) ** 2;
      if (far < least) [found, least] = [spot, far];
    }
    this._set('tip', { hidden: !found });
    if (!found) return;
    const f = formatter(this._hass);
    const clock = clockOf(this._hass);
    const { x, y, h } = found;
    const temp = (value) => f.unit(value, f.units.temp, 1);
    tip.innerHTML = `<b>COP ${f.number(h.cop, 1)}</b><span>${clock.date(h.start)}, ${clock.time(h.start)} to ${clock.time(h.start + HOUR)}</span><span>${temp(h.air)} outside</span>${h.kind === 'Defrost' ? '<span>with a defrost</span>' : h.kind === 'Hot water' ? `<span>${h.minutes ? `${h.minutes} min of ` : ''}hot water</span>` : ''}`;
    const side = x + 14 + 178 > edge.width ? x - 14 - 178 : x + 14;
    this._set('tip', { $left: `${Math.max(0, Math.min(edge.width - 178, side))}px`, $top: `${Math.max(0, Math.min(edge.height - tip.offsetHeight, y - 40))}px` });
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
    set('rv', { cx: d.cx, cy: d.vy, r: d.vr });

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
    this._drawnSpots = null;
    this._drawnBar = null;
    this._today = null;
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

  /** Averages, loaded when they are first needed and then topped up. */
  _averages(period) {
    const { names, step, span } = AVERAGES[period];
    const { states } = this._hass;
    const room = period === 'hour' && this._sections.has('house') && this._config.room_temperature;
    const ids = Object.fromEntries([...names.map((name) => [name, this._ids[name]]), ['room_temperature', room]].filter(([, entity]) => entity in states));
    const wanted = Object.values(ids);
    const id = `${period} ${wanted}`;
    if (!STORES.has(id)) STORES.set(id, { id, rows: new Map(), next: 0, version: 0, busy: null });
    const store = STORES.get(id);
    const now = Date.now();
    if (!store.busy && now >= store.next && wanted.length) {
      const newest = Math.max(...store.rows.keys());
      const from = Math.max(now - span, newest + step);
      store.busy = this._hass.callWS({ type: 'recorder/statistics_during_period', start_time: new Date(from).toISOString(), statistic_ids: wanted, period, types: ['mean', 'min', 'max'] }).then((answer) => {
        for (const [start, row] of parseAverages(answer, states, ids)) store.rows.set(start, row);
        for (const start of store.rows.keys()) if (start < now - span) store.rows.delete(start);
        store.failed = false;
        store.hours = null;
        store.needs = undefined;
        store.version += 1;
        // The next one is ready soon after it has ended.
        store.next = Math.max(now + 60000, Math.max(...store.rows.keys()) + 2 * step + 30000);
      }, () => {
        store.failed = true;
        store.next = now + HOUR / 12;
      }).finally(() => { store.busy = null; });
    }
    // More cards can wait for the same answer, each of them once.
    if (store.busy && this._awaits !== store.busy) {
      this._awaits = store.busy;
      store.busy.then(() => this._plan());
    }
    return store;
  }

  /** The hours under the bar and under the frost curve, on the same scale. */
  _ticks(id, now) {
    const clock = clockOf(this._hass);
    const from = now - SPAN;
    const key = `${Math.floor(now / 60000)} ${JSON.stringify(this._hass.locale)}`;
    if (this._el[id].dataset.drawn === key) return;
    this._el[id].dataset.drawn = key;
    const x = (time) => ((time - from) / SPAN) * 100;
    const ticks = [];
    for (let t = Math.ceil(from / (HOUR / 4)) * (HOUR / 4); t < now; t += HOUR / 4) {
      const [hours, minutes] = clock.plain(t).split(':').map(Number);
      if (minutes || hours % 3 || x(t) < 3 || x(t) > 97) continue;
      ticks.push(`<span${hours % 6 ? ' class="odd"' : ''} style="left:${x(t).toFixed(2)}%">${hours ? clock.hour(t) : clock.weekday(t)}</span>`);
    }
    this._el[id].innerHTML = ticks.join('');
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

  /** The heat of the last 24 hours, or null while it isn't there. */
  _day() {
    if (!this._hass.callWS || !this._segments?.length || !['s-time', 's-numbers'].some((id) => this._near.has(id))) return null;
    const store = this._averages('5minute');
    const now = Date.now();
    const key = `${store.id} ${store.version} ${Math.floor(now / 60000)} ${this._segments.length} ${this._segments[0].from}`;
    if (this._today?.key === key) return this._today;
    const live = interpret(readValues(this._hass.states, this._ids));
    const pieces = heatPieces(store.rows, this._segments, now, { heat: live.on ? live.heat : 0, power: live.electric_power_consumption });
    this._today = { key, now, pieces, known: pieces.some((piece) => piece.known), totals: dayTotals(pieces) };
    return this._today;
  }

  _moment(live) {
    this._waiting = false;
    if (!this._hass.callWS || !['time', 'numbers', 'frost'].some((name) => this._sections.has(name))) return live;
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

  /** The bar's picture and its legend. */
  _drawStrip(list, from, now) {
    const [width, height] = (this._widths.bar ?? '').split(' ').map(Number);
    const day = this._day();
    // Redrawn once a minute at most, unless something happened.
    const drawn = `${day?.key} ${Math.floor(now / 60000)} ${list.length} ${list[0]?.from === from} ${width} ${height} ${JSON.stringify(this._hass.locale)}`;
    if (this._drawnBar === drawn || !width) return;
    this._drawnBar = drawn;
    if (day?.known) {
      // Five minutes per bar, if there is room for that.
      const bars = heatBars(day.pieces, width >= 860 ? 5 : width >= 420 ? 10 : 15);
      bars[0].from = from;
      const picture = heatStrip(bars, width, height);
      this._el.strip.innerHTML = picture.svg;
      this._peak = picture.peak;
    } else {
      // Without averages: only the colours. Short ones last, on top.
      const x = (time) => ((time - from) / SPAN) * width;
      this._el.strip.innerHTML = [...list].sort((a, b) => b.to - b.from - (a.to - a.from))
        .map(({ kind, from: a, to: b }) => `<rect x="${x(a).toFixed(1)}" y="${height / 2 - 14}" width="${Math.max(3, x(b) - x(a) - 1).toFixed(1)}" height="28" fill="${kind === 'No data' ? KIND_COLOUR.Other : KIND_COLOUR[kind]}"${kind === 'No data' ? ' opacity=".3"' : ''}></rect>`).join('');
      this._peak = 0;
    }
    this._el.legend.innerHTML = Object.keys(KIND_COLOUR).map((kind) => [kind, list.filter((block) => block.kind === kind)]).filter(([, found]) => found.length).map(([kind, found]) => {
      const minutes = Math.round(found.reduce((sum, block) => sum + block.to - block.from, 0) / 60000);
      const times = kind === 'Defrost' ? `${found.length}\u00d7, ` : '';
      return `<span><i style="background:${KIND_COLOUR[kind]}"></i>${kind} ${times}${minutes < 60 ? '' : `${Math.floor(minutes / 60)} h `}${minutes % 60} min</span>`;
    }).concat(day?.known && this._peak ? [`<span><i style="background:${ELECTRIC}"></i>Electricity</span>`] : []).join('');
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
    this._drawStrip(list, from, now);
    set('clock', { text: at === null ? 'Now' : clock.time(at) });
    const status = this._segments?.find((segment) => segment.to > at)?.status;
    const ago = Math.round((now - at) / 60000);
    const day = clock.day(at) === clock.day(now) ? 'Today' : 'Yesterday';
    set('clock-note', {
      text: none ? 'Home Assistant has no history of these sensors, so there is nothing to look back at.'
        : at === null ? `${this._peak ? `A higher bar is more heat, ${formatter(this._hass).power(this._peak)} at most. ` : ''}Drag to look back: everything below follows.`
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

    set('veil', { $width: at === null ? '0' : `${(((now - at) / SPAN) * 100).toFixed(2)}%` });

    this._ticks('ticks', now);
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
