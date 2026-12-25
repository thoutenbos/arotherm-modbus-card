// Made-up averages, in the form in which Home Assistant answers
// recorder/statistics_during_period. They show nobody's household.
const HOUR = 3600000;

/** The same numbers each time. */
function dice(seed) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

/** Hours until now, with hot water each morning and defrosts when it is about freezing.
 *  The room is a bit warmer on cold days. */
export function hourly(now, { days = 45, prefix = 'sensor.arotherm_modbus_' } = {}) {
  const roll = dice(7);
  const answer = {};
  const add = (name, start, mean, min = mean, max = mean) => (answer[prefix + name] ??= []).push({ start, end: start + HOUR, mean, min, max });
  const first = Math.floor(now / HOUR) * HOUR - days * 24 * HOUR;
  for (let i = 0; i < days * 24; i += 1) {
    const start = first + i * HOUR;
    const air = 4.5 + 5 * Math.sin(i / 97) + 2.5 * Math.sin(((i % 24) - 9) / 3.82) + roll();
    const rest = air > 9 && i % 3 === 0;
    const tank = i % 24 === 7;
    const water = tank ? 47 : 36.5 - 0.55 * air + (roll() - 0.5) * 5;
    const speed = rest ? 0 : 30 + Math.max(0, 8 - air) * 3;
    const cop = ((water + 276) / (water - air + 10)) * (0.54 + roll() * 0.05);
    const heat = rest ? 0 : tank ? 6500 : 1800 + Math.max(0, 16 - air) * 230;
    const defrost = !rest && !tank && air > -2 && air < 3 && roll() < 0.35;
    const flow = heat / 1.16 / 5;
    // Heat Output has no sign, the difference between the temperatures does.
    const given = defrost ? 0.78 : 1;
    add('air_inlet_temp', start, air, air - 0.4, air + 0.4);
    add('compressor_speed', start, speed, speed, speed);
    add('compressor_speed_min', start, rest ? 0 : 30);
    add('heat_output', start, heat);
    add('electric_power_consumption', start, rest ? 6 : heat / cop);
    add('building_circuit_flow', start, flow);
    add('flow_temp', start, water, defrost ? water - 9 : water - 1, water + 1);
    add('return_temp', start, water - 5 * given, defrost ? water - 6 : water - 6, water - 4);
    (answer['sensor.room_temperature'] ??= []).push({ start, end: start + HOUR, mean: 20.4 - 0.05 * air, min: 20, max: 21 });
    add('requested_flow_temp', start, tank ? 55 : water, tank ? 30 : water, tank ? 58 : water);
  }
  return answer;
}

// What it gives and uses in W, per state.
const GIVES = { Heating: [3200, 640], 'Hot water': [6100, 1650], Defrosting: [5200, 700] };

/** The last 24 hours per five minutes: the heat of each state, and frost that grows
 *  until each defrost. The day is a list of [minutes ago, state]. */
export function recent(now, day, prefix = 'sensor.arotherm_modbus_') {
  const defrosts = day.filter(([, state]) => state === 'Defrosting').map(([ago]) => ago);
  const answer = {};
  const step = HOUR / 12;
  const add = (name, start, value) => (answer[prefix + name] ??= []).push({ start, end: start + step, mean: value, min: value, max: value });
  // The newest ten minutes are not there yet, as in Home Assistant.
  const first = Math.floor(now / step) * step - 289 * step;
  for (let i = 0; i < 287; i += 1) {
    const start = first + i * step;
    const mean = [0, 0];
    for (let t = 0; t < 5; t += 1) {
      const ago = (now - start) / 60000 - t;
      const [, state] = day.filter(([begin]) => begin >= ago).at(-1) ?? [];
      (GIVES[state] ?? [0, 6]).forEach((value, k) => { mean[k] += value / 5; });
    }
    add('heat_output', start, mean[0]);
    add('electric_power_consumption', start, mean[1]);
    const next = defrosts.map((ago) => (now - ago * 60000 - start) / 60000).filter((m) => m >= -4).sort((a, b) => a - b)[0];
    const armed = next <= 70;
    const grown = armed ? Math.max(0, 1 - next / 70) ** 1.6 : 0;
    add('defrost_reference_heat_output', start, armed ? 4200 : 0);
    add('defrost_capacity_loss', start, 15 * grown);
    add('defrost_capacity_loss_threshold', start, armed ? 15 : 0);
    add('defrost_temp_difference_threshold', start, armed ? 18 : 0);
    add('air_inlet_temp', start, 1);
    add('evaporating_temp', start, -3 - 4 * grown);
  }
  return answer;
}

/** The answer to one question. */
export const answer = (all, { period, statistic_ids: ids, start_time: from }) => Object.fromEntries(ids.filter((id) => all[period]?.[id])
  .map((id) => [id, all[period][id].filter((row) => row.start >= Date.parse(from))]).filter(([, rows]) => rows.length));
