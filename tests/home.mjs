// A made-up home for the pictures in the README: ten weeks of weather, heating, hot
// water, frost and defrosts, minute by minute. Everything comes from the numbers below
// and a fixed roll of the dice, so it shows nobody's household.
const MINUTE = 60000;
const DAY = 1440; // minutes

function dice(seed) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}
const between = (low, value, high) => Math.min(high, Math.max(low, value));
/** Pressure on the gauge of boiling propane, in bar. */
const pressure = (c) => Math.exp(9.911 - 2282 / (c + 273.15)) - 1.013;

// The moment the pictures show, and the weather that led to it: this seed gives a day
// with hot water, a long rest and three defrosts.
const START = Date.parse('2026-11-13T00:00:00+01:00');
export const NOW = Date.parse('2027-01-24T08:30:00+01:00');
const SEED = 9;

/** Each minute until NOW, on the clock of central Europe in winter. */
export function home(seed = SEED, until = NOW) {
  const roll = dice(seed);
  const waves = [[9.7, 3.1], [5.3, 2.3], [2.6, 1.1], [23, 1.6]].map(([period, height]) => [period * DAY, height, roll() * 2 * Math.PI]);
  const first = START / MINUTE;
  const count = until / MINUTE - first + 1;
  const minutes = [];
  let state = { kind: 'Off', since: 0 };
  let [clear, damp, habit, drift, luck, frost, short, tank, mild] = [0.5, 0.7, 1, 0, 0, 0, 0, 0, 5];
  let water = 28;
  let thawed = -DAY;
  const go = (kind, i) => { state = { kind, since: i }; };
  for (let i = 0; i < count; i += 1) {
    const clock = (first + i + 60) % DAY;
    if (clock === 0 || i === 0) [clear, damp, habit] = [roll(), roll() ** 1.5, 0.84 + 0.32 * roll()];
    drift += (roll() - 0.5) * 0.09 - drift / 400;
    luck += (roll() - 0.5) * 0.012 - luck / 90;
    const daily = Math.cos(((clock - 870) / DAY) * 2 * Math.PI);
    const air = 3.4 + waves.reduce((sum, [period, height, phase]) => sum + height * Math.sin((i / period) * 2 * Math.PI + phase), 0) + (0.7 + 2.3 * clear) * daily + drift;
    mild += (air - mild) / 360;
    const sun = 1500 * clear * Math.max(0, Math.sin(((clock - 510) / 480) * Math.PI)) * (clock > 510 && clock < 990 ? 1 : 0);
    const need = Math.max(0, 205 * (17.3 - mild) * habit - sun);
    const ago = i - state.since;

    // What it does.
    if (clock === 20 * 60) tank = 4600 + 1500 * roll();
    if (state.kind === 'Defrosting') { if (ago >= 8) { frost = 0; thawed = i; go(state.after, i); } }
    else if (frost >= 1) state = { kind: 'Defrosting', since: i, after: state.kind };
    else if (tank > 0 && state.kind !== 'Hot water') go('Hot water', i);
    else if (state.kind === 'Hot water' && tank <= 0) go('Heating', i);
    else if (state.kind === 'Heating' && short < -2600 && ago > 60) go('Off', i);
    else if (state.kind === 'Off' && short > 1500) go('Heating', i);
    const { kind } = state;
    const since = i - state.since;

    const asked = Math.round(2 * between(24, 35 - 0.75 * mild, 42)) / 2;
    const flow = 940;
    const perTurn = 72 * (1 + 0.024 * air); // W for each turn per second
    let [heat, power, speed, ret, wanted] = [0, 6, 0, water - 0.4, asked];
    if (kind === 'Off') water += (22 - water) / 90;
    if (kind === 'Heating') {
      speed = between(30, (need + short / 4) / perTurn, 95) * (since < 3 ? 0.8 : 1);
      heat = speed * perTurn * (1 - 0.1 * frost ** 2) * between(0.3, since / 6, 1);
      water += (asked + 0.4 * Math.sin(i / 17) - water) / 9;
    }
    if (kind === 'Hot water') {
      speed = 62 * between(0.6, since / 4, 1);
      heat = speed * perTurn * 1.35 * between(0.3, since / 5, 1);
      water = between(water, water + 0.62, 53.5);
      wanted = 58;
      tank -= heat / 60;
    }
    const cold = air - 5 - 0.028 * speed - 4.5 * frost ** 1.6;
    if (heat) {
      const warm = water + 2;
      power = (heat / (((warm + 273.15) / (warm - cold)) * (0.53 + luck))) + 18;
      ret = water - heat / (1.163 * flow);
      if (cold < -0.5) frost += ((0.15 + 0.85 * damp) * between(0.05, 1 - Math.abs(air - 1) / 5.5, 1)) / 115;
      else frost = Math.max(0, frost - 0.05);
    }
    if (kind === 'Defrosting') {
      const deep = Math.sin((between(0, since - 1, 7) / 7) * Math.PI);
      speed = since < 1 ? 30 : 62 + 18 * deep;
      heat = 800 + 5200 * deep;
      power = 450 + 1100 * deep;
      water += (since < 5 ? -1.1 : 0.6);
      ret = water + heat / (1.163 * flow);
    }
    short = between(-6000, short + (need - (kind === 'Heating' ? heat : kind === 'Defrosting' ? -heat : 0)) / 60, 6000);
    minutes.push({ time: (first + i) * MINUTE, kind, since, air, flow: heat ? flow : 0, water, ret, wanted, asked, heat, power, speed, frost, cold, sinceDefrost: Math.min(18 * 60, i - thawed) });
  }
  return minutes;
}

const PREFIX = 'sensor.arotherm_modbus_';
/** What Home Assistant knows of one minute: a recorded moment, with the numbers of this home. */
export function statesOf(m, moment) {
  const defrost = `Defrosting ${[5, 6, 7, 7, 7, 7, 8, 8][m.since] ?? 8}`;
  const states = moment(`plus: ${{ Off: m.since < 3 ? 'Stopping' : 'Off', Defrosting: defrost, 'Hot water': 'Hot water' }[m.kind] ?? (m.since < 3 ? 'Heating start' : m.frost > 0.05 ? 'Heating frost' : 'Heating')}`);
  const on = m.speed > 0;
  const reversed = m.kind === 'Defrosting';
  const set = (name, value, digits = 1) => { states[PREFIX + name].state = value === null ? 'unknown' : value.toFixed(digits); };
  const [warm, cold] = !on ? [m.water, m.air] : reversed ? [3 + m.since * 2, m.water - 26] : [m.water + 2, m.cold];
  const armed = on && !reversed && m.frost > 0.05;
  Object.entries({
    outside_temp: m.air + 0.4, air_inlet_temp: m.air, flow_temp: m.water, return_temp: m.ret, requested_flow_temp: m.wanted, evaporating_temp: cold, condensing_temp: warm,
    low_pressure: on ? pressure(cold) : pressure(m.air), high_pressure: on ? pressure(warm) : pressure(m.air), water_pressure: 1.6, compressor_speed: m.speed, compressor_speed_target: m.speed, compressor_speed_command: m.speed,
    compressor_inlet_temp: on ? cold + 1 : m.air, compressor_outlet_temp: on ? warm + 6 + m.speed / 5 : m.water, eev_outlet_temp: !on ? m.air : reversed ? warm - 4.4 : cold + 0.8, condenser_outlet_temp: !on ? m.water : reversed ? cold + 0.8 : warm - 4.4, subcooling: on ? 4.4 : 0, superheat: on ? 1 : 0,
    mains_current: m.power / 230, defrost_temp_difference_threshold: armed ? 17 : 0,
  }).forEach(([name, value]) => set(name, value));
  Object.entries({
    building_circuit_flow: m.flow, building_circuit_flow_split: m.flow, building_circuit_flow_target: m.flow, building_pump_power: on ? 68 : 0, heat_output: m.heat, electric_power_consumption: m.power,
    compressor_speed_min: on && !reversed ? 30 : 0, compressor_speed_max: on && !reversed ? 120 : 0, fan1_speed: on && !reversed ? 420 + 2.6 * m.speed : 0, fan_speed_target: on && !reversed ? 420 + 2.6 * m.speed : 0,
    time_since_defrost: m.sinceDefrost * 60, eev_position: !on ? 250 : reversed ? 525 : 60 + m.speed, defrost_reference_heat_output: armed ? m.heat / (1 - 0.1 * m.frost ** 2) : 0,
  }).forEach(([name, value]) => set(name, value, 0));
  set('defrost_capacity_loss', armed ? 15 * m.frost ** 1.3 : 0);
  set('defrost_capacity_loss_threshold', armed ? 15 : 0);
  set('heat_pump_cop', on && !reversed && m.since > 2 ? m.heat / m.power : null);
  return states;
}

/** The averages of Home Assistant, per hour and per five minutes. */
export function averagesOf(minutes) {
  const armed = (m) => m.speed > 0 && m.kind !== 'Defrosting' && m.frost > 0.05;
  const reads = {
    heat_output: (m) => m.heat, electric_power_consumption: (m) => m.power, air_inlet_temp: (m) => m.air, flow_temp: (m) => m.water, return_temp: (m) => m.ret, requested_flow_temp: (m) => m.wanted,
    building_circuit_flow: (m) => m.flow, compressor_speed: (m) => m.speed, compressor_speed_min: (m) => (m.speed && m.kind !== 'Defrosting' ? 30 : 0), evaporating_temp: (m) => m.cold,
    defrost_reference_heat_output: (m) => (armed(m) ? m.heat : 0), defrost_capacity_loss: (m) => (armed(m) ? 15 * m.frost ** 1.3 : 0), defrost_capacity_loss_threshold: (m) => (armed(m) ? 15 : 0), defrost_temp_difference_threshold: (m) => (armed(m) ? 17 : 0),
  };
  const per = (length, some) => {
    const parts = Map.groupBy(some, (m) => Math.floor(m.time / MINUTE / length));
    const whole = [...parts].filter(([, part]) => part.length === length);
    return Object.fromEntries(Object.entries(reads).map(([name, read]) => [PREFIX + name, whole.map(([n, part]) => {
      const values = part.map(read);
      return { start: n * length * MINUTE, end: (n + 1) * length * MINUTE, mean: values.reduce((sum, v) => sum + v, 0) / length, min: Math.min(...values), max: Math.max(...values) };
    })]));
  };
  return { hour: per(60, minutes), '5minute': per(5, minutes.slice(-2 * DAY)) };
}
