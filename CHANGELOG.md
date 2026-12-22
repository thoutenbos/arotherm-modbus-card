# Changelog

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

[v0.5.0]: https://github.com/thoutenbos/arotherm-modbus-card/releases/tag/v0.5.0
