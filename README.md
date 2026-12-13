# OpenSki

**Ride your mountain.**

Ski, snowboard, paraglide or speed fly above Schwarzsee, Switzerland.
OpenSki is an open-source game engine for mountain sports. It turns real maps into an open world. Play free in your browser or build your favourite mountain.

[Play online](https://www.openski.dev/) · [Play locally](#build-from-source) · [OpenSki skill](#build-your-own-mountain) · [Contribute](CONTRIBUTING.md)

![Skier above Schwarzsee at sunset](src/app/assets/sunset.jpg)

*In-game view · ©swisstopo · [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)*

## Build from source

Use Node.js 24 and npm.

```sh
npm ci
npm run build:site
```

Open `dist/index.html` in a browser with WebGL 2. The game works offline.

## Build your own mountain

Paste this into your coding agent. Swap La Berra for your favourite Swiss ski area.

> Clone https://github.com/michaelbaeriswyl/OpenSki if needed. Use skills/openski/SKILL.md to build La Berra in Switzerland and open it locally.

The [OpenSki skill](skills/openski/SKILL.md) builds a 6 × 6 km area and checks all four sports.
It needs mapped runs and complete elevation data. Large resorts may span several areas.

- [Build a Swiss mountain](docs/openski-skill.md) or [bring your own data](docs/create-a-mountain.md).
- To try it offline, run `npm run create:mountain -- --fixture` with Python 3.10+. Test Ridge is fictional.
- Outside Switzerland, the skill can research local data and explain what the engine still needs.

## Play

Choose a sport, jacket and time. Press **Start** at the top of the Kaiseregg lift or **Open map** to pick a spot.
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
