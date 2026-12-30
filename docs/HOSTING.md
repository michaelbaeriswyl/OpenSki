# Run the website locally

Use Node 24. Start with a clean output folder. Packaging rejects unexpected files.

```sh
npm ci
npx playwright install chromium
npm run test:launch
npx wrangler@4.173.1 dev --local --ip 127.0.0.1 --port 8784
```

Open the local address Wrangler prints. The game at `/play` loads its terrain from the server. To ride offline, run `npm run build` and open `dist/index.html`.

The [Worker](../wrangler.jsonc) serves files from `web-dist/` and handles `/_counts`. It has no public route. Preview URLs and workers.dev are disabled. Keep the source, test reports and raw inputs outside this folder.

To update the illustration, run `node tools/website-relief.mjs`. Keep the [icon license](../website/media/icons.txt) with the media.

## Homepage trailer

`npm run build:launch` and `npm run build:multiplayer` download the trailer from a GitHub release on the first build. [The loader](../tools/trailer.mjs) verifies its SHA-256 digest on every build and caches it in `.build/openski-trailer-<sha256>.mp4`. Copy that file into the same folder to package the site offline. Building the game or creating a mountain skips the download.

Visitors load `/media/openski-trailer.mp4` from the site when they select **Watch trailer**.

To replace the trailer, upload the public web copy to a GitHub release under a new versioned filename. Keep the old asset available for earlier builds. Update the URL and SHA-256 in `tools/trailer.mjs`, then check the duration in the homepage and launch test. Run `node tools/check-media.mjs` after staging files to check for videos and website assets over 5 MiB.

To record a separate silent gameplay reel, run `node tools/film.mjs` with Chromium and ffmpeg. It saves `schwarzsee.mp4` in the project root.

## Try multiplayer locally

Normal builds are solo. Only hosted Schwarzsee supports **Ride with Friends**. It needs both a game built with `--multiplayer` and a same-origin Worker that accepts race connections.

1. Copy [the example](../wrangler.multiplayer.jsonc.example) to `wrangler.multiplayer.jsonc` beside the default config. Leave the default config alone.
2. Replace both `namespace_id` placeholders with different positive integers in quotes. Pick unused IDs for your account. Set `vars.MULTIPLAYER` to the string `"true"`.
3. Build the site, check the game and start a local Worker.

```sh
npm run build:multiplayer
node tests/race-service.mjs
node tests/site.mjs --pages --multiplayer
node tests/launch.mjs --multiplayer
npx wrangler@4.173.1 dev --local --config wrangler.multiplayer.jsonc --ip 127.0.0.1 --port 8784
```

Open `/play`, choose skis or snowboard and create a race. Open the invite in another browser to join. In the lobby, the host can open **Manage** to revoke the link or remove a rider. Removing someone also revokes the link. Existing riders keep their places. Choose **New link**, then **Invite** to share the replacement. Check that both riders can start, finish and play again.

### Before hosting races

Check the Worker name, routes and existing migrations. The example keeps `DailyCounts` at `v1` and adds `RaceRoom` at `v2`. It sets no public route. Review the site and bindings with `npx wrangler@4.173.1 deploy --dry-run --config wrangler.multiplayer.jsonc`. This creates no remote resources.

The example allows 60 host attempts and 60 join attempts per IP per minute. It also limits new rooms to 60 per minute across all addresses at each Cloudflare location. Guests can still join when that limit is reached. [Cloudflare rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) are approximate. Monitor Worker and Durable Object usage separately. Active rooms use compute time for up to an hour.

Set `RACE_DAILY_BUDGET` to a positive integer for each deployment. Without it new rooms stay closed. The example allows 20,000 units per UTC day. Each room or rematch spends 50 units and reserves 2,700 more until results or closure. Every 30 seconds and on closure the room adds one unit for reporting, one per 20 incoming messages and one per three active seconds, rounding up. Only aggregate capacity is stored, including traffic excluded from player statistics. The authenticated counts report shows today's usage and reservations.

This estimate controls admission. Check actual account-wide usage separately. Existing races can finish, and other services, connection attempts and delayed reports can use additional capacity. Inactive lobbies close after ten minutes and results after three.

To stop new connections, set `MULTIPLAYER` to `"false"` and publish the updated Worker. This also blocks reconnects. Existing sockets may stay open. To remove the button, rebuild with `npm run build:launch` and publish those assets. Keep the multiplayer config and its migration history once `v2` has been applied.

## See how people play

The homepage and hosted Schwarzsee game send page, copy and solo counts only on openski.dev and www.openski.dev. Multiplayer totals depend on the race service described below. Offline games and other mountains skip them. Home and Game count page loads. Copies counts successful **Copy prompt** button presses. Each sport counts starts and restarts. Resuming a run and copying text by hand add nothing.

The first run in a tab starts a session. Reloads keep it. After 30 minutes without a counted action, the next run starts another session. We count repeat runs separately. Older game builds only contribute run totals.

To opt out, check **Exclude this browser from counts** under **Privacy** on the homepage, in **About OpenSki** or when pausing a race. The setting applies to this browser on this origin. Repeat on other devices, browsers and hostnames. Clearing site data resets the saved preference.

The private report includes separate daily totals for first sport, device, country and source. Cloudflare supplies the approximate country. Devices are broad estimates. The browser reduces referral links to known sources and groups unfamiliar sites as Other. Missing referrals count as Direct or unknown. For shared links, use a known category, e.g. `https://www.openski.dev/?utm_source=linkedin`. The browser checks `utm_source`, `ref` and `source` against a fixed list. An explicit LinkedIn app marker can also identify a visit with no referrer. No URL or browser string goes into counter storage.

The hosted game reports coarse performance ranges once per page. The optional `performance` array in the private report contains separate daily totals. Labels count up from zero in each group.

- `perf:load` measures time from navigation to the first rendered preview, split at 2, 4, 8 and 15 seconds. Opening About or hiding the page before the preview skips this measurement.
- `perf:fps` groups average frame rate at 20, 30, 45 and 55 FPS. `perf:stalls` counts frame intervals over 100 ms in ranges of 0, 1, 2–4 and 5+. Both cover the first 10 seconds of active riding, excluding pauses and hidden tabs. Short visits can miss this sample.
- `perf:error` counts detected startup failures (including a download retry prompt) and WebGL context losses separately as `failed` and `lost`. A browser that exits before reporting leaves no signal.

These totals expire after 30 days. They contain no exact timings, error messages or player IDs, are never grouped by device, source or country, and do not extend play sessions.

These are approximate totals. Repeats and bots can count. The counter skips browsers that send Global Privacy Control or the older Do Not Track signal.

When the race service has a COUNTS binding, it adds separate multiplayer totals. A room counts once when its host joins. New guests count once per seat. A race counts when the countdown starts, with one start per participating rider and one finish per rider who crosses the line. Rematches count as races. Reconnecting does not add another start. Opting out stops future counts for that seat as soon as the room receives the change. It also applies to reconnects and rematches. Existing totals stay unchanged. Opt back in before joining a new room to count that seat. It stores no room keys, names or positions.

The Worker saves daily totals for 30 days in one SQLite Durable Object. The totals contain no IP addresses, cookies, player IDs or prompt text. The race service uses the connecting IP to limit requests. [Cloudflare](https://www.cloudflare.com/privacypolicy/) handles web requests, including IP addresses.

For hosting, deploy the Worker with its assets. Set `COUNTS_TOKEN` as a Worker secret using 32 random bytes encoded as hex. Keep it out of Git and the browser. Without the secret, nobody can read the report.

To see active days and the page, copy and solo totals, load that secret into your local environment and run `node tools/counts.mjs`. It reads the live report from www.openski.dev. Use `node tests/counts.mjs` to try it with sample data offline.

## Time the first run

With the preview running, open another terminal and run `node tests/web-startup.mjs`. It measures 20 cold starts and one reload in Chromium at 10 Mbps with 40 ms latency. Compare the first paint, download, menu and 3D preview times. The first run also measures the time from choosing **Ride Solo** to the first run. The test uses software rendering. Check real hardware separately.

With Playwright WebKit installed, run `node tests/web-startup.mjs --webkit` to check for duplicate terrain requests on first and return visits. Both tests accept a local port as the last argument.
