// Package only reviewed assets. Refuse stray files and links, including stale previews.
import { build } from 'esbuild';
import { loadTrailer } from './trailer.mjs';
import { copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const {version} = JSON.parse(readFileSync('package.json', 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid release version');
const icons = JSON.parse(readFileSync('website/agent-icons.json', 'utf8'));
if (!Array.isArray(icons) || icons.length !== 4 || new Set(icons).size !== icons.length ||
    icons.some(name => typeof name !== 'string' || !/^[a-z0-9-]+\.svg$/.test(name)))
  throw Error('Invalid website icon list');
const files = new Map();
for (const name of ['index.html', 'about.html', 'site.css', 'site.js'])
  files.set(name, 'website/' + name);
for (const name of ['layer-1.webp', 'layer-2.webp', 'layer-3.webp', 'rise.webp', 'routes.js',
  ...icons, 'icons.txt',
  'sunset.jpg', 'sunset-portrait.jpg', 'ski.jpg', 'flight.jpg', 'speed.jpg', 'board.jpg'])
  files.set('media/' + name, 'website/media/' + name);
for (const name of ['summit.jpg','height.bin','spruce.bin','fabric.bin','structures.bin','lighting.bin','horizon.bin','water.bin','trees.bin'])
  files.set('media/' + name, 'pages-dist/media/' + name);
for (const name of ['roads.json', 'pistes.json', 'NOTICES.md', 'LICENSE', 'LEAFLET-LICENSE.txt', 'THREE-LICENSE.txt'])
  files.set(name, 'pages-dist/' + name);
files.set('play.html', 'pages-dist/index.html');

const output = 'web-dist/';
const regular = path => {
  const info = lstatSync(path);
  if (!info.isFile() || info.nlink !== 1) throw Error('Expected a regular file at ' + path);
};
for (const dir of ['website', 'website/media', 'src', 'src/app', 'src/app/assets', 'pages-dist', 'pages-dist/media'])
  if (!lstatSync(dir).isDirectory()) throw Error('Unexpected source directory ' + dir);
for (const file of [...files.values(), 'pages-dist/_headers', 'src/app/count.js']) regular(file);
if (!readFileSync('pages-dist/index.html','utf8').includes('<meta name="openski-mountain" content="schwarzsee">'))
  throw Error('Build Schwarzsee before packaging the launch site.');
const trailer = 'media/openski-trailer.mp4';
for (const prefix of ['', 'media/']) {
  const dir = output + prefix;
  mkdirSync(dir, { recursive: true });
  if (!lstatSync(dir.slice(0,-1)).isDirectory()) throw Error('Unexpected directory ' + dir);
  for (const name of readdirSync(dir)) {
    const path = prefix + name;
    if (path === 'media' && lstatSync(output + path).isDirectory()) continue;
    if (!files.has(path) && path !== trailer && path !== '_headers') throw Error('Unexpected launch file ' + path);
    regular(output + path);
  }
}

// Keep the game hash policy intact, including on the clean URL.
const [wildcard, game, ...shared] = readFileSync('pages-dist/_headers', 'utf8').trimEnd().split('\n');
if (wildcard !== '/*' || !game.includes("script-src 'sha256-")) throw Error('Unexpected game headers');
const site = "  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const headers = [wildcard, ...shared];
for (const path of ['/', '/index', '/index.html', '/about', '/about.html']) headers.push(path, site);
for (const path of ['/play', '/play.html']) headers.push(path, game);
// Bundle the shared counter into the classic script for offline file URLs.
const bundle = await build({
  entryPoints:['website/site.js'], inject:['src/app/count.js'], bundle:true, write:false, metafile:true
});
for (const path of Object.keys(bundle.metafile.inputs))
  if (!['website/site.js', 'src/app/count.js'].includes(path)) throw Error('Unexpected homepage dependency: ' + path);
writeFileSync(output + trailer, await loadTrailer());
for (const [name, source] of files) {
  if (name === 'site.js') writeFileSync(output + name, bundle.outputFiles[0].contents);
  else if (name === 'index.html')
    writeFileSync(output + name, readFileSync(source, 'utf8').replaceAll('{{VERSION}}', version));
  else copyFileSync(source, output + name);
}
writeFileSync(output + '_headers', headers.join('\n') + '\n');
console.log('Private preview ready at web-dist/index.html');
