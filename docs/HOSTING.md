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

To update the illustration, run `node tools/website-relief.mjs`. For the film, run `node tools/film.mjs` with Chromium and ffmpeg. Rebuild the website after either change. Keep the [icon license](../website/media/icons.txt) with the media.

## See how people play

The homepage and hosted Schwarzsee game send counts only on openski.dev and www.openski.dev. Offline games and other mountains skip them. Home and Game count page loads. Copies counts successful **Copy prompt** button presses. Each sport counts starts and restarts. Resuming a run and copying text by hand add nothing.

These are approximate totals. Repeats and bots can count. The counter skips browsers that send Global Privacy Control or the older Do Not Track signal.

The Worker saves daily totals for 30 days in one SQLite Durable Object. OpenSki stores no IP addresses, cookies, player IDs or prompt text. [Cloudflare](https://www.cloudflare.com/privacypolicy/) handles web requests, including IP addresses.

For hosting, deploy the Worker with its assets. Set `COUNTS_TOKEN` as a Worker secret using 32 random bytes encoded as hex. Keep it out of Git and the browser. Without the secret, nobody can read the report.

To see active days and totals, load that secret into your local environment and run `node tools/counts.mjs`. It reads the live report from www.openski.dev. Use `node tests/counts.mjs` to try it with sample data offline.

## Time the first run

With the preview running, open another terminal and run `node tests/web-startup.mjs`. It measures 20 cold starts and one reload in Chromium at 10 Mbps with 40 ms latency. Compare the first paint, download, menu and 3D preview times. The first run also measures the wait after pressing **Start**. The test uses software rendering. Check real hardware separately.

With Playwright WebKit installed, run `node tests/web-startup.mjs --webkit` to check for duplicate terrain requests on first and return visits. Both tests accept a local port as the last argument.
