# aroTHERM Modbus card

[![tests](https://github.com/thoutenbos/arotherm-modbus-card/actions/workflows/tests.yml/badge.svg)](https://github.com/thoutenbos/arotherm-modbus-card/actions/workflows/tests.yml)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

**See what your Vaillant aroTHERM heat pump is doing, and why.** One card for
Home Assistant that turns some forty sensors into a page you can read at a
glance, with the whole refrigerant circuit for those who want more.

![The card on a laptop: a time bar of the last 24 hours, four key numbers, the status with its reason, temperatures, what is running, the refrigerant circuit with every reading in place, and how close the next defrost is](images/overview.png)

*All pictures here show made-up readings.*

## What it shows

- **What it is doing, and why.** "The house asks for 35 °C water, and the
  controller sets the speed to match." And what comes next.
- **The last 24 hours.** Heating, hot water, defrosts and rest in colour. Drag
  the bar and the whole card shows that moment, or press play to watch it at a
  minute per second.
- **Every reading in its place.** Temperatures, pressures, speeds and flow stand
  in the drawing where they are measured. Tap a number for its history, or a
  part to read what it does.
- **The next defrost, before it happens.** The outdoor coil fills with frost as
  the defrost gets closer. During a defrost the drawing turns round, because the
  circuit does:

![The card in a dark theme, looking back at a defrost: the circuit runs backwards and takes heat from the house](images/defrost.png)

It works on a phone as well, with a circuit drawn for a narrow screen:

<p>
  <img src="images/phone.png" width="366" alt="The card on a phone during a hot water run: time bar, key numbers and status">
  <img src="images/phone-circuit.png" width="366" alt="The refrigerant circuit on a phone, with the hot water tank">
</p>

## What you need

- A Vaillant aroTHERM heat pump with the
  [aroTHERM Modbus firmware](https://github.com/thoutenbos/esphome-arotherm-modbus)
  **v0.11.0 or newer**. That is an ESP32 that listens to the cable between the
  indoor and the outdoor unit. Its README lists the supported heat pumps and
  helps you set it up.
- Home Assistant 2025.12 or newer.

<!-- ha-marketplace:exclude-start -->
## Install

[![Open this card in the Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=thoutenbos&repository=arotherm-modbus-card&category=plugin)

1. Click the button above. It says *integration*, but it opens this card in the
   Marketplace of your own Home Assistant. Before version 2026.11 that is
   [HACS](https://www.hacs.xyz/), which you install first.
2. Add the repository, then install it. The card is not in the public catalog
   yet, so Home Assistant asks you to connect a GitHub account for this.
3. **Reload the page in your browser.** Until you do, a page that was already
   open shows "Configuration error".

The button doesn't work? Go to **Settings > Marketplace**, choose **Add from
link** and enter `thoutenbos/arotherm-modbus-card`.

New versions show up under **Settings**, like other updates.

<details>
<summary>Install by hand</summary>

1. Copy [`dist/arotherm-modbus-card.js`](dist/arotherm-modbus-card.js) to the
   `www` folder of your Home Assistant configuration. If you had to create that
   folder, restart Home Assistant.
2. Add `/local/arotherm-modbus-card.js` as a
   [dashboard resource](https://www.home-assistant.io/dashboards/dashboards/#resources)
   of type *JavaScript module*.
3. Reload the page.

After every update of the file, add `?v=2` (then 3, and so on) to that address,
or browsers keep using the old one.
</details>
<!-- ha-marketplace:exclude-end -->

## Add it to a dashboard

Edit a dashboard and add a card. On the **By card** tab, search for **aroTHERM**.
The card looks best on a view of its own, over the full width.

It finds the sensors by itself if they have the names from the firmware's
example configuration. All options may be left out, and all but `entities` are
in the settings screen too:

```yaml
type: custom:arotherm-modbus-card
title: Heat pump
prefix: arotherm_modbus      # what the entity IDs start with
entities:                    # only for entities you renamed
  flow_temp: sensor.my_flow_temperature
animation: false             # no moving dots and fan, for slow wall tablets
sections:                    # leave out to show all
  - time
  - numbers
  - status
  - temperatures
  - running
  - circuit
  - frost
```

| Section | What it is |
|---|---|
| `time` | The time bar. It uses Home Assistant's own history, so the recorder has to keep these sensors, as it does by default |
| `numbers` | Electricity, heat, COP and water flow |
| `status` | What the heat pump is doing, why, and what comes next |
| `temperatures` | The water, and the air outside |
| `running` | Compressor, fan, pump, quiet mode and drip tray heater |
| `circuit` | The refrigerant circuit |
| `frost` | How close the next defrost is |

## Good to know

- **Heat and COP are the heat pump's own estimates**, not those of a heat meter.
- **The frost level is not a measurement of ice.** It is how far the unit is
  towards starting a defrost, as it works that out itself. In our recordings, a
  defrost usually followed within a quarter of an hour of passing 50%.
- **Missing parts are left out.** An aroTHERM Split plus has no requested flow
  temperature and no water pressure, for example.
- **Units and notation** follow your Home Assistant settings. Flow and pressure
  are shown in the unit you picked for those sensors.
- **Looking back can take a moment.** The card loads one hour of all sensors at
  a time, and is dimmed until that hour is there.
- **The texts are in English only.** They were checked on recordings of an
  aroTHERM plus and a Split plus. Cooling and quiet mode don't occur in those, so
  tell us if the card says something odd there.

## If something is wrong

| You see | Do this |
|---|---|
| "Configuration error", just after installing or updating | Reload the page |
| "No heat pump sensors found" | Set `prefix` to what your entity IDs start with. For `sensor.heatpump_flow_temp` that is `heatpump` |
| "This card needs the aroTHERM Modbus firmware…" | Update the firmware in ESPHome |
| A dash instead of a value | That sensor has no value now, or is not in your ESPHome configuration |

Anything else: [open an issue](https://github.com/thoutenbos/arotherm-modbus-card/issues)
and add a screenshot, your heat pump and the versions of the card and the
firmware. Missing or wrong sensor values belong with the
[firmware](https://github.com/thoutenbos/esphome-arotherm-modbus/issues).

<!-- ha-marketplace:exclude-start -->
## Working on the card

It is one file, [`dist/arotherm-modbus-card.js`](dist/arotherm-modbus-card.js),
without a build step. You need Node 22 for the tests:

```sh
npm install
npx playwright install chromium
npm test                 # the logic on recorded moments, then the card in a browser
npm run screenshots      # makes the pictures in this README again
```

`tests/states.json` holds 28 recorded moments of two heat pumps, from heating to
the steps of a defrost.
<!-- ha-marketplace:exclude-end -->

## Thanks

The layout was inspired by [OpenQuatt](https://github.com/OpenQuatt/OpenQuatt),
a lovely project for another heat pump. No code or artwork was taken from it.

[GPL-3.0](LICENSE). This project is not affiliated with or endorsed by Vaillant.
