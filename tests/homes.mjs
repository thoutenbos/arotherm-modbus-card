// Made-up homes of which the answers are known, minute by minute, turned into the
// hourly averages that Home Assistant keeps. They show nobody's household.
const HOUR = 3600000;

// loss: W per degree; gives: W at 20 turns per second; water: °C, by the air outside;
// tank: from and to, as hours of the day; setback: from and to by day, and the degrees less at night.
const floors = { loss: 160, gives: (air) => 1750 + 42 * air, most: 7500, water: (air) => 34 - 0.5 * air, flow: 1000 };
const radiators = { loss: 260, gives: (air) => 2300 + 45 * air, most: 10000, water: (air) => 47 - 0.9 * air, flow: 1500 };
export const homes = {
  'underfloor heating': { ...floors, tank: [[14, 14.6]] },
  'a small new house': { ...floors, loss: 75, gives: (air) => 1150 + 20 * air, most: 4200, tank: [[13, 13.8]], tankHeat: 3500 },
  'no hot water': { ...floors },
  'much hot water, for whole hours': { ...floors, tank: [[5.5, 7], [17, 18.5]] },
  'an old house with radiators': { ...radiators, loss: 330, gives: (air) => 2900 + 55 * air, most: 12500, tank: [[6, 7]], tankHeat: 9000 },
  'radiators, 8 degrees less at night': { ...radiators, loss: 230, tank: [[14, 14.7]], setback: [6, 22, 8] },
  'off at night': { ...floors, loss: 180, most: 9500, tank: [[14, 14.6]], off: [0, 6] },
  'warmer inside on cold days': { ...floors, room: (air) => 20.5 - 0.1 * air, tank: [[14, 14.6]] },
  'a Split plus': { ...floors, split: true, tank: [[13, 13.7]] },
  'a Split plus with radiators': { ...radiators, split: true, tank: [[13, 13.8]] },
  'a Split plus, from summer to winter': { ...floors, split: true, mid: 14, swing: 9, tank: [[13, 13.7]] },
};

/** 60 days in such a home: the averages, how many minutes of each hour went to the
 *  tank, and what the house needs and the heat pump gives at least, at each temperature. */
export function simulate({ loss, gives, most, water, flow, tank = [], tankHeat = 6000, setback, off = [0, 0], split = false, room = () => 20, mid = 5, swing = 7 }) {
  let seed = 11;
  const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const slowest = (air) => (air < 5 ? 30 : 20);
  const rows = new Map();
  const minutes = new Map();
  let [stored, on, since, melting, now] = [0, false, 0, 0, 30];
  for (let i = 0; i < 60 * 24; i += 1) {
    const seen = {};
    const see = (name, value) => { const s = (seen[name] ??= { mean: 0, min: value, max: value }); s.mean += value / 60; s.min = Math.min(s.min, value); s.max = Math.max(s.max, value); };
    for (let m = 0; m < 60; m += 1) {
      const t = i + m / 60;
      const h = t % 24;
      const air = mid + swing * Math.sin(t / 228) + 3 * Math.sin((h - 9) / 3.82) + 0.3 * Math.sin(t / 5);
      const inside = room(air);
      const need = Math.max(0, loss * (inside - air));
      const night = setback && (h < setback[0] || h >= setback[1]);
      const run = tank.find(([from, to]) => h >= from && h < to);
      const stop = h >= off[0] && h < off[1];
      const power = (heat, warm) => (heat * (warm - air + 8)) / 0.45 / (warm + 276);
      let [heat, electricity, speed, asked] = [0, 6, 0, need > 0 && !stop ? water(air) - (night ? setback[2] : 0) : 0];
      let [out, back, lowest] = [now, now - 0.2, slowest(air)];
      stored -= need / 60;
      if (run) {
        minutes.set(i * HOUR, (minutes.get(i * HOUR) ?? 0) + 1);
        on = true;
        out = Math.min(55, 30 + 28 * Math.min(1, ((h - run[0]) / (run[1] - run[0])) * 1.3 + 0.15));
        [heat, speed, asked, electricity] = [tankHeat, 70, 63, power(tankHeat, out)];
        back = out - heat / 1.16 / flow;
      } else {
        const least = (gives(air) / 20) * lowest;
        if (stop) on = false;
        else if (!on && stored < -least * 0.4) on = true;
        else if (on && stored > least * 0.3) on = false;
        if (on) {
          heat = Math.min(most + 120 * air, Math.max(least, need - stored * (night ? 0.5 : 1.2)));
          speed = (heat / gives(air)) * 20;
          now += (Math.min(asked || now, now + 12) - now) / 12;
          [out, back, electricity] = [now, now - heat / 1.16 / flow, power(heat, now)];
          since += 1;
          if (air < 4 && air > -6 && since > 95 + 60 * roll()) [melting, since] = [7, 0];
          stored += (melting > 0 ? -heat : heat) / 60;
          if (melting > 0) {
            // The unit counts the heat it takes from the house as delivered.
            melting -= 1;
            [out, back, lowest] = [now - 4 - heat / 1.16 / flow, now - 4, 0];
          }
        } else {
          now += (inside - now) / 90;
          [out, back] = [now, now - 0.1];
        }
      }
      const values = { air_inlet_temp: air, compressor_speed: speed, compressor_speed_min: speed ? lowest : 0, heat_output: heat, electric_power_consumption: electricity, flow_temp: out, return_temp: back, room_temperature: inside, [split ? 'building_circuit_flow_split' : 'building_circuit_flow']: speed ? flow : 0 };
      if (!split) values.requested_flow_temp = asked;
      for (const [name, value] of Object.entries(values)) see(name, value);
    }
    rows.set(i * HOUR, seen);
  }
  return { rows, tank: minutes, needs: (air) => Math.max(0, loss * (room(air) - air)), slowest: (air) => (gives(air) / 20) * slowest(air) };
}
