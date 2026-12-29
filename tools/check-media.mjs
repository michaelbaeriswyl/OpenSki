// Check the index in one pass, including files added with git add -f.
import { execFileSync } from 'node:child_process';

const tracked = execFileSync('git', ['ls-files', '-z', '--format=%(objectsize) %(path)'], { encoding: 'utf8' });
for (const entry of tracked.split('\0')) {
  if (!entry) continue;
  const space = entry.indexOf(' ');
  const size = Number(entry.slice(0, space));
  const path = entry.slice(space + 1);
  if (/\.(mp4|mov|webm|m4v)$/i.test(path) || (path.startsWith('website/') && size > 5 * 1024 * 1024)) {
    console.error('Store videos and website assets over 5 MiB outside Git. See docs/HOSTING.md. File:', path);
    process.exitCode = 1;
  }
}
