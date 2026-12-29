// Only the homepage build needs the public release video.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';

const url = 'https://github.com/michaelbaeriswyl/OpenSki/releases/download/v0.2.0/openski-trailer-v1.mp4';
const sha256 = '382fae2c3fac4753eddc6253fc90076b29a7d67f3432b48ec9c04d596c4308ee';
const cache = '.build/openski-trailer-' + sha256 + '.mp4';

export async function loadTrailer() {
  if (!lstatSync('.build').isDirectory()) throw Error('Expected a local .build directory');
  const info = lstatSync(cache, { throwIfNoEntry: false });
  let video;
  if (info) {
    if (!info.isFile() || info.nlink !== 1) throw Error('Expected a regular file at ' + cache);
    video = readFileSync(cache);
  } else {
    console.log('Downloading ' + url);
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw Error('Trailer download failed with HTTP ' + response.status);
    video = Buffer.from(await response.arrayBuffer());
  }
  if (createHash('sha256').update(video).digest('hex') !== sha256)
    throw Error(info ? 'Trailer checksum mismatch. Remove ' + cache + ' and retry.' : 'Downloaded trailer checksum mismatch');
  if (!info) writeFileSync(cache, video, { flag: 'wx' });
  return video;
}
