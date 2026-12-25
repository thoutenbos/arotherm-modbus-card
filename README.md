# aroTHERM Modbus card

[![tests](https://github.com/thoutenbos/arotherm-modbus-card/actions/workflows/tests.yml/badge.svg)](https://github.com/thoutenbos/arotherm-modbus-card/actions/workflows/tests.yml)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/banner-dark.png">
  <img src="images/banner.png" alt="The card on a laptop with the refrigerant circuit, and on a phone with the efficiency of each hour. The energy flow of the card runs behind them: outside air and electricity go in, heat comes out">
</picture>

**See what your Vaillant aroTHERM heat pump is doing, and why.** One card for
Home Assistant that turns some forty sensors into a page you can read at a
glance, with the whole refrigerant circuit for those who want more.

*All pictures here show a made-up home.*

## What it shows

### Where the heat comes from

Two bands go in, outside air and electricity, and one comes out: heat for the
house or the hot water tank. The thicker the band, the more power. Above it are
the last 24 hours: drag the bar and the whole card shows that moment, or press
play. This is a whole day in a quarter of a minute, with a rest, a hot water run
and three defrosts:

![The last 24 hours played back. The bands follow the power, turn blue for hot water, and turn round during a defrost, when heat goes back out to melt the ice](images/replay.gif)

### What it is doing, and why

"The house asks for 33.5 °C water, and the controller sets the speed to match." And
what comes next. Temperatures, pressures, speeds and flow stand in the drawing of
the circuit where they are measured. Tap a number for its history, or a part to
read what it does. During a defrost the drawing turns round, because the circuit
does:

![The card in a dark theme, looking back at a defrost: the circuit runs backwards and takes heat from the house](images/defrost.png)

### Whether it is efficient for the weather

One dot for each hour in the last 60 days: the COP against the outside
temperature. You see at once if today is as good as usual, what a defrost costs,
and what hot water does.

![A cloud of dots that rises with the outside temperature: heating in orange, hours with a defrost in green and hot water in blue, with the last 24 hours on top](images/efficiency.png)

### What the house needs

The heat at each outside temperature, from your own days: free heat from the
outside air on top of electricity. The house stands on it at the temperature now.
With a room sensor you also get the W/K.

![A hill of columns, higher when it is colder: electricity at the bottom, free heat from the outside air on top, and a house standing on the line of a usual day](images/house.png)

### The next defrost, before it happens

The outdoor coil fills with frost as the defrost gets closer. You see how close
it is to the two limits that can start one, and how that went in the last 24
hours.

![A coil filled halfway with frost, the two limits, and a curve of the last 24 hours that rises to each defrost](images/frost.png)

### On your phone too

With a circuit drawn for a narrow screen:

<p>
  <img src="images/phone.png" width="366" alt="The card on a phone during a hot water run: time bar, energy flow and status">
  <img src="images/phone-circuit.png" width="366" alt="The refrigerant circuit on a phone, with the hot water tank">
</p>

<details>
<summary>The whole card in one picture</summary>

![All parts of the card on a laptop, from the time bar to what the house needs](images/overview.png)

</details>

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
room_temperature: sensor.living_room_temperature   # for the W/K of the house
animation: false             # no moving dots and fan, for slow wall tablets
sections:                    # leave out to show all
  - time
  - numbers
  - status
  - temperatures
  - running
  - circuit
  - frost
  - efficiency
  - house
```

| Section | What it is |
|---|---|
| `time` | The time bar: a higher bar is more heat, with the electricity in yellow, and a defrost points down. It uses Home Assistant's own history, so the recorder has to keep these sensors, as it does by default |
| `numbers` | The energy flow: heat from outside air, electricity, heat, COP and water flow. While the compressor is off, the totals of the last 24 hours |
| `status` | What the heat pump is doing, why, and what comes next |
| `temperatures` | How far the compressor lifts the heat, from the air outside to the water. The lower that climb, the higher the COP. Also the water back, its difference (ΔT) and what was asked for |
| `running` | Compressor, fan, pump, quiet mode and drip tray heater |
| `circuit` | The refrigerant circuit |
| `frost` | How close the next defrost is, and the frost of the last 24 hours |
| `efficiency` | The COP of each hour against the outside temperature, with a line at the temperature now. Heating, hours with a defrost and hot water each have their own colour. It uses the averages that Home Assistant keeps of these sensors, so it fills up by itself |
| `house` | How much heat the house needs at each outside temperature, in kW: a column for every measured temperature, with how much of it is free from the outside air and how much is electricity. The house on top stands at the temperature now, and the last 24 hours have their own column. With the minimum modulation, and with a room sensor the W/K. It appears after about a week of heating |

## Good to know

- **Heat and COP are the heat pump's own estimates**, not those of a heat meter.
- **The frost level is not a measurement of ice.** It is how far the unit is
  towards starting a defrost, as it works that out itself. In our recordings, a
  defrost usually followed within a quarter of an hour of passing 50%.
- **What the house needs is an average over 24 hours**, without the hot water.
  Sun, a fire or a lower thermostat make it lower, so days with the same weather
  differ. Each column is the average of your days at that temperature in the last 60
  days; point at it to see the lowest and the highest one. Pale columns are an
  estimate, for weather that didn't last a whole day.
- **The minimum modulation is measured on your own heat pump**: the heat it gives at
  the lowest speed it allows itself. That speed is higher in the cold, so the line
  can have a step, on our heat pump at 5 °C. Where the house needs less, the heat
  pump has to pause. The line needs hours in which the compressor ran close to that
  speed without a stop, and isn't there for other weather.
- **W/K is the heat per degree between inside and outside.** The heat pump doesn't
  report the temperature in the house, so this figure only appears if you set
  `room_temperature`, and after some weeks with different weather. It is what the
  heat pump supplies. The heat loss of the house itself is higher, because sun,
  people and appliances heat it too.
- **The dots are hourly averages of those estimates.** An hour with hot water usually
  has heating in it too. That part is taken out with the help of the hours around
  it, so the dot stands for the hot water only. With less than a quarter of an hour
  of hot water, the hour is left out.
- **A defrost counts against the hour it is in.** The unit counts the heat that it
  takes from the house as delivered; here it is subtracted, and the hour gets the
  colour of a defrost. A few are missed: when only the tail of a defrost falls in an
  hour, or when the unit also stopped in it. Such a dot can sit too high.
- **Missing parts are left out.** An aroTHERM Split plus has no requested flow
  temperature and no water pressure, for example. Without the first, the hot water
  is recognised by its temperature. With radiators that need almost as hot water,
  some of it is counted as heating on cold days.
- **Units and notation** follow your Home Assistant settings. Flow and pressure
  are shown in the unit you picked for those sensors.
- **A fault comes with advice**, for what you can safely do yourself. It follows
  Vaillant's manuals; apart from F.9998, we have not seen these faults on a real
  heat pump. What the code means comes from the firmware, in the first version after
  v0.11.0. Until then the card shows the code and the advice.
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
npm run screenshots      # makes the pictures in this README again (needs ffmpeg)
```

`tests/states.json` holds 28 recorded moments of two heat pumps, from heating to
the steps of a defrost.
<!-- ha-marketplace:exclude-end -->

## Thanks

The layout was inspired by [OpenQuatt](https://github.com/OpenQuatt/OpenQuatt),
a lovely project for another heat pump. No code or artwork was taken from it.

[GPL-3.0](LICENSE). This project is not affiliated with or endorsed by Vaillant.
