# Changelog

## [v0.6.0] - 2026-12-25

New pictures that show what your heat pump does. Firmware v0.11.0 is enough, so
there is nothing to flash.

- **Energy flow:** outside air and electricity go in, heat comes out.
- **Heat in the time bar:** a higher bar is more heat.
- **Temperatures as a climb:** the steeper it is, the lower the COP.
- **Frost meter** for the next defrost.
- **Efficiency for the weather:** the COP of every hour in the last 60 days.
- **What the house needs:** the heat at each outside temperature, with the W/K if
  you set the new option `room_temperature`.
- **Advice with a fault:** what you can safely do about it yourself.

Do you list `sections` yourself? Then add `efficiency` and `house` to see those two.

## [v0.5.0] - 2026-12-22

The first public version. It needs the
[aroTHERM Modbus firmware](https://github.com/thoutenbos/esphome-arotherm-modbus)
v0.11.0 or newer, and Home Assistant 2025.12 or newer.

- **Time bar:** the last 24 hours in colour. Drag it and the whole card shows
  that moment, or play a defrost at a minute per second.
- **Key numbers:** electricity, heat, COP and water flow.
- **Status:** what the heat pump is doing, why, and what comes next.
- **Temperatures** and **what is running**, against what was asked for.
- **Refrigerant circuit:** every reading at the spot where it is measured. In a
  defrost the drawing turns round, because the circuit does.
- **Next defrost:** how close it is, and the two limits that can start it.
- It finds the sensors by itself, follows your theme, language settings and
  units, and leaves out what your heat pump doesn't have.
- With an older firmware it says so, instead of quietly missing values.

[v0.6.0]: https://github.com/thoutenbos/arotherm-modbus-card/releases/tag/v0.6.0
[v0.5.0]: https://github.com/thoutenbos/arotherm-modbus-card/releases/tag/v0.5.0
