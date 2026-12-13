# Working on OpenSki

Start with [README](README.md), [architecture](docs/ARCHITECTURE.md) and
[checks](CONTRIBUTING.md). Use Node 24 and the committed lockfile.

## Writing

Follow the [homepage](website/index.html). Use short, direct sentences and everyday words.
Lead with what the reader can do. Put technical details where people need them.
Keep credits, safety limits and test evidence precise. Call the tool **OpenSki skill**.

## Creating an area with an agent

To build a ski area or find terrain data, follow [the OpenSki skill](skills/openski/SKILL.md) and [Swiss build guide](docs/openski-skill.md). Start with the user's place. Look up local providers yourself when no source is specified. Say what you found, what you built and what people may share.

## Adding a mountain

1. Read [Create a mountain](docs/create-a-mountain.md) and the
   [format](docs/mountain-format.md). Identify the area, bounds, source dates,
   license terms, horizontal coordinates, vertical datum and resolution.
   Record gaps. Keep raw files, tokens and contributor records out of Git.
2. Use a new pack ID and a local recipe. Keep coordinates, names, starts,
   summit and credit text in the pack. Keep shared engine code independent
   of a specific location. Leave the reference pack intact.
3. Validate the pack and build with an explicit mountain ID. Compare
   elevation, alignment, piste directions and obstructions with source data.
   Exercise each sport, the run map and offline downloads. Report source
   facts separately from simulated features and missing coverage.

## Reviewing changes

Run the checks relevant to the change and document what remains untested.
Use `npm run test:mountain` for pack or bundler work.
For menu changes, run `npm run test:site` after building. Keep captures and generated builds local.
