// The launch build injects count from src/app/count.js. Keep this page
// usable directly from the source folder without the build step.
const countAction = typeof count === 'function' ? count : () => {};
if (typeof setupCounts === 'function') setupCounts(document.querySelector('#excludeCounts'));
const privacy = document.querySelector('#privacy');
function openPrivacy() {
  if (!privacy.open) privacy.showModal();
}
if (location.hash === '#privacy') openPrivacy();
else countAction('home');
window.addEventListener('hashchange', () => {
  if (location.hash === '#privacy') openPrivacy();
});
document.querySelector('#showPrivacy').addEventListener('click', openPrivacy);
const film = document.querySelector('dialog[aria-describedby="filmCredits"]');
const video = film.querySelector('video');
document.querySelector('#watch').addEventListener('click', event => {
  if (!film.showModal || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  film.showModal();
  video.play().catch(() => {}); // Native controls remain available.
});
film.addEventListener('close', () => video.pause());

const copy = document.querySelector('#copy');
const promptText = document.querySelector('.prompt code');
const repoLink = promptText.querySelector('a');
const fullPrompt = promptText.textContent.replace(repoLink.textContent, repoLink.href);
// Preserve the address when copying the selected prompt by hand, including
// the fallback for browsers without clipboard permission.
document.addEventListener('copy', event => {
  const selection = window.getSelection();
  if (!event.clipboardData || !selection?.rangeCount ||
      !promptText.contains(selection.anchorNode) || selection.toString() !== promptText.textContent) return;
  event.clipboardData.setData('text/plain', fullPrompt);
  event.preventDefault();
});
copy.hidden = false;
copy.addEventListener('click', async () => {
  const status = document.querySelector('[role=status]');
  try {
    await navigator.clipboard.writeText(fullPrompt);
    status.textContent = 'Copied';
    countAction('copy');
  } catch {
    window.getSelection().selectAllChildren(promptText);
    status.textContent = 'Text selected. Use Copy.';
  }
});

const steps = document.querySelectorAll('.layers button');
const maps = document.querySelectorAll('#relief img');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = document.querySelector('#relief canvas');
const frames = new Image();
const ctx = canvas.getContext('2d');
// Run the terrain and route phases on one reversible timeline.
const riseTime = 850, routeTime = 1500;
const times = [0, riseTime, riseTime + routeTime];
let position = 0, revealed = 0;
let animation;

// Only load the optional intermediate frames near the illustration.
function preload() {
  if (reducedMotion.matches || !ctx) return;
  if (!frames.src) frames.src = 'media/rise.webp';
  maps[1].loading = maps[2].loading = 'eager';
}
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      preload();
      observer.disconnect();
    }
  }, {rootMargin:'500px'});
  observer.observe(canvas.parentElement);
} else preload();

function drawRise(progress) {
  const height = progress * progress * (3 - 2 * progress);
  // The sheet contains heights 1/26 through 25/26 in five rows.
  const i = Math.max(0, Math.min(24, Math.round(26 * height) - 1));
  const w = frames.naturalWidth / 5, h = frames.naturalHeight / 5;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(frames, (i % 5) * w, Math.floor(i / 5) * h, w, h, 0, 0, canvas.width, canvas.height);
}

function drawRoutes(progress, previous) {
  // Only paint small patches as the wave reaches each trail sample. The source
  // is the final render so the terrain still occludes hidden sections of runs.
  if (previous <= riseTime || previous === times[2]) {
    const full = previous === times[2];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(maps[full ? 2 : 1], 0, 0);
    revealed = full ? routePoints.length : 0;
  }
  const limit = progress * routePoints.at(-1)[2];
  function paint(image, [x,y]) {
    ctx.drawImage(image, x-10, y-10, 20, 20, x-10, y-10, 20, 20);
  }
  while (revealed < routePoints.length && routePoints[revealed][2] <= limit)
    paint(maps[2], routePoints[revealed++]);
  while (revealed && routePoints[revealed-1][2] > limit)
    paint(maps[1], routePoints[--revealed]);
}

function moveTerrain(index) {
  cancelAnimationFrame(animation);
  preload();
  const from = position, target = times[index];
  const deadline = performance.now() + 400;
  const needsRise = Math.min(from, target) < riseTime;
  const needsRoutes = Math.max(from, target) > riseTime;
  let start;
  const images = [...(needsRise ? [frames] : []), ...(needsRoutes ? [maps[1],maps[2]] : [])];
  function begin(now) {
    if (ctx && !reducedMotion.matches && images.some(img=>!img.complete) && now < deadline) {
      animation = requestAnimationFrame(begin);
      return;
    }
    maps.forEach((map, i) => { map.hidden = i !== index; });
    if (!ctx || reducedMotion.matches || images.some(img=>!img.naturalWidth) ||
        (needsRoutes && typeof routePoints === 'undefined')) {
      position = target;
      canvas.hidden = true;
      return;
    }
    start = now;
    draw(now);
  }
  function draw(now) {
    const previous = position;
    const elapsed = Math.max(0,now-start) * (target < from ? 1.75 : 1);
    position = from + Math.sign(target-from) * Math.min(Math.abs(target-from),elapsed);
    if (position === target || reducedMotion.matches) {
      position = target;
      canvas.hidden = true;
      return;
    }
    if (position < riseTime || (position === riseTime && target < riseTime)) drawRise(position / riseTime);
    else drawRoutes((position-riseTime) / routeTime, previous);
    canvas.hidden = false;
    animation = requestAnimationFrame(draw);
  }
  begin(performance.now());
}

steps.forEach((button, index) => {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    steps.forEach((item, i) => item.setAttribute('aria-pressed', String(i === index)));
    maps[index].loading = 'eager';
    moveTerrain(index);
  });
});
