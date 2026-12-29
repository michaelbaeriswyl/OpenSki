# OpenSki

**Your mountains. Endless runs.**

OpenSki turns real maps into an open world. Ski, snowboard, paraglide or speed fly. Play free in your browser.

**[Play now](https://www.openski.dev/play)** · **[Build your own mountain](#build-your-own-mountain)**

![A skier above Schwarzsee at sunset](src/app/assets/sunset.jpg)

*Schwarzsee, Switzerland · In-game view · ©swisstopo · [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)*

## From map to mountain

OpenSki is an open-source game engine. It lifts peaks from elevation data, fills lakes and plants trees. Then it puts lifts and ski runs on the slopes. Pick a starting point and go.

[See how it works](https://www.openski.dev/#how) · [Play locally](#build-from-source) · [Contribute](CONTRIBUTING.md)

## Build your own mountain

The [OpenSki skill](skills/openski/SKILL.md) lets your coding agent build a mountain from real maps. Paste this prompt and swap La Berra for your favourite Swiss ski area.

> Clone the latest from https://github.com/michaelbaeriswyl/OpenSki with --depth 1. Use skills/openski/SKILL.md to build La Berra in Switzerland and open it locally.

The skill builds a 6 × 6 km area and checks all four sports.
It needs mapped runs and complete elevation data. Large resorts may span several areas.

- [Build a Swiss mountain](docs/openski-skill.md) or [bring your own data](docs/create-a-mountain.md).
- After [setup](#build-from-source), try an offline build with `npm run create:mountain -- --fixture` with Python 3.10+. Test Ridge is fictional.
- Outside Switzerland, the skill can research local data and explain what the engine still needs.

## Build from source

Use Node.js 24 and npm.

```sh
npm ci
npm run build:site
```

Open `dist/index.html` in a browser with WebGL 2. The game works offline.

## Play

Choose a sport, jacket and time. Select **Ride Solo** to open the map. Start at the top lift or tap another spot. Open **Direction** to adjust which way you face.
Schwarzsee starts at 13:00 on 12 January 2027. The sun follows local time.

**M** opens the run map. **Esc** pauses. **R** restarts. Touch controls appear on small or touch screens.

| Activity | A / D | W | S | Space |
| --- | --- | --- | --- | --- |
| Ski | Turn | Push with poles or tuck | Snowplow | Jump |
| Snowboard | Turn | Pump | Heel-edge brake | Jump |
| Paraglide | Bank | Speed bar | Brake | Hold to descend |
| Speed Flyer | Carve or bank | Boost, tuck or dive | Brake on snow, pull up in flight | Jump on snow, hold to brake and descend in flight |
| After paragliding | Turn | Walk | Back up | Finish |

Arrow keys also work. On a speed wing, press W to raise the canopy. Build speed or jump over a crest. Pulling up costs speed.

### Game controllers

Press a button to connect a standard controller. Use the stick or D-pad to pick a sport, jacket or time. Press **A / ×** to select or **B / ○** to go back. On the map, use the shoulder buttons to zoom.

| Control | Action |
| --- | --- |
| Left stick or D-pad | Steer or bank |
| RT / R2 and LT / L2 | Accelerate and brake, or walk forward and back |
| A / × | Jump on snow, hold to descend in either wing sport, finish after landing |
| X / □ | Open or close the map |
| Y / △ | Restart |
| Menu / Options | Pause or resume |

If your controller disconnects, the game pauses.

## Find your way around

| To… | Start here |
| --- | --- |
| Tune a ride | [Game code](docs/ARCHITECTURE.md) · [Pistes](docs/PISTES.md) · [Simulation tests](tests/simulation/run.mjs) |
| Add a mountain | [OpenSki skill](skills/openski/SKILL.md) · [Mountain packs](mountains/README.md) |
| Improve the website | [Homepage](website/index.html) · [Illustration](tools/website-relief.mjs) · [Hosting](docs/HOSTING.md) |
| Contribute | [Setup and tests](CONTRIBUTING.md) · [Roadmap](docs/PLAN.md) · [Feature request or bug report](https://github.com/michaelbaeriswyl/OpenSki/issues) |

[Report security issues privately](SECURITY.md).

## Reuse

OpenSki code uses the [MIT license](LICENSE). Keep the [data credits and third-party notices](NOTICES.md) with your build.
Find map downloads in **About OpenSki**.

Snow, conditions and obstacles are simulated. Never use the game for navigation or safety decisions.
