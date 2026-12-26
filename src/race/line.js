import * as T from 'three';
import { colors } from '../world/pistes.js';
import { finishHalfWidth, pointAt } from './course.js';

const halfWidth = .23;

function mirror(end, p) {
  return { x: 2 * end.x - p.x, z: 2 * end.z - p.z };
}

// Round only the painted line. Progress, timing and the map use the original
// course. Equal spacing gives a short mapped way the same weight per metre.
export function paintPath(course, height) {
  const length = course.finish - course.start;
  // A 6.4 m smoothing radius follows the tight turn below the lift.
  const count = Math.ceil(length / .4);
  const path = Array.from({ length: count + 1 }, (_, i) =>
    pointAt(course, course.start + length * i / count));

  const centers = path.map((p, i) => {
    // Reflect samples at each end so the start and finish stay fixed.
    const radius = 16;
    let x = p.x, z = p.z;
    for (let j = 1; j < radius; j++) {
      const weight = (radius - j) / (radius * radius);
      const a = path[i - j] ?? mirror(path[0], path[j - i]);
      const b = path[i + j] ?? mirror(path[count], path[2 * count - i - j]);
      x += weight * (a.x + b.x - 2 * p.x);
      z += weight * (a.z + b.z - 2 * p.z);
    }
    return { x, z, grade: p.grade };
  });

  // Both edges share the same tangent through a bend. Leave room outside
  // the visible 31 cm stripe for the shader to soften subpixel edges.
  const rows = centers.map(({ x, z, grade }, i) => {
    const a = centers[Math.max(0, i - 1)], b = centers[Math.min(count, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z;
    const scale = halfWidth / Math.hypot(dx, dz);
    function edge(side) {
      const u = x - dz * scale * side, v = z + dx * scale * side;
      return [u, height(u, v) + .065, v];
    }
    return { left: edge(-1), right: edge(1), grade };
  });

  // Remove ripples from the decimetre elevation grid without cutting
  // through a crest or bridging a hollow. This runs once at race setup.
  for (const side of ['left', 'right']) {
    const base = rows.map(row => row[side][1]);
    for (let pass = 0; pass < 28; pass++) {
      let prev = base[0];
      for (let i = 1; i < count; i++) {
        const p = rows[i][side], y = p[1];
        const smooth = (prev + 2 * y + rows[i + 1][side][1]) / 4;
        p[1] = T.MathUtils.clamp(smooth, base[i] - .025, base[i] + .065);
        prev = y;
      }
    }
  }
  // A narrow ridge can lie between the corners of a quad. Check its
  // diagonal as well as the two edges before committing the mesh.
  function clearance(a, b) {
    return (a[1] + b[1]) / 2 - height((a[0] + b[0]) / 2, (a[2] + b[2]) / 2);
  }
  for (let i = 1; i < rows.length; i++) {
    const { left: a, right: b } = rows[i - 1], { left: c, right: d } = rows[i];
    const gap = Math.min(clearance(a, c), clearance(b, c), clearance(b, d), clearance(c, d));
    if (gap < .03) for (const p of [a, b, c, d]) p[1] += .03 - gap;
  }
  return rows;
}

export function ribbon(land, course) {
  const vertices = [], shades = [], offsets = [];
  const tint = new T.Color();
  function strip(a, b, c, d, color, width = 0) {
    tint.set(color);
    for (const p of [a, b, c, c, b, d]) {
      vertices.push(...p);
      shades.push(tint.r, tint.g, tint.b);
    }
    offsets.push(-width, width, -width, -width, width, width);
  }
  const rows = paintPath(course, land.height);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    strip(a.left, a.right, b.left, b.right, colors[a.grade], halfWidth);
  }

  // Keep the 20 m finish on the room's crossing plane.
  function corner(distance, side) {
    const { x, z } = pointAt(course, distance, side);
    return [x, land.height(x, z) + .065, z];
  }
  for (let i = 0; i < finishHalfWidth * 4; i++) for (let j = 0; j < 3; j++) {
    const side = i * .5 - finishHalfWidth, d = course.finish + (j - 1) * .5;
    strip(corner(d, side), corner(d, side + .5), corner(d + .5, side),
      corner(d + .5, side + .5), (i + j) % 2 ? 0x16213a : 0xffffff);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(shades, 3));
  geometry.setAttribute('offset', new T.Float32BufferAttribute(offsets, 1));
  const material = new T.ShaderMaterial({
    vertexColors: true, side: T.DoubleSide, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    vertexShader: `
      attribute float offset;
      varying vec3 tint;
      centroid varying float across;
      void main() {
        tint = color;
        across = offset;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 tint;
      centroid varying float across;
      void main() {
        float pixel = fwidth(across);
        float feather = clamp(.65 * pixel, .012, .075);
        float coverage = 1. - smoothstep(.155 - feather, .155 + feather, abs(across));
        // When the stripe is thinner than a pixel, let multisampling
        // cover the full quad at the same average opacity.
        coverage = mix(coverage, .155 / .23, smoothstep(.12, .35, pixel));
        gl_FragColor = vec4(tint, .65 * coverage);
        #include <colorspace_fragment>
      }`
  });
  return new T.Mesh(geometry, material);
}

// Two outward-facing banners in one mesh. Keep the whole timing gate open.
export function finishFlags(land, course) {
  const vertices = [], shades = [];
  const red = new T.Color(0xe62b19), white = new T.Color(0xffffff), pole = new T.Color(0x253142);
  function panel(a, b, c, d, color) {
    for (const p of [a, b, c, c, b, d]) {
      vertices.push(...p);
      shades.push(color.r, color.g, color.b);
    }
  }
  for (const side of [-1, 1]) {
    const { x, z, heading } = pointAt(course, course.finish, side * (finishHalfWidth + .06));
    const y = land.height(x, z);
    const post = (angle, h) => [x + .05 * Math.cos(angle), y + h, z + .05 * Math.sin(angle)];
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, b = (i + 1) * Math.PI / 4;
      panel(post(a, -.25), post(b, -.25), post(a, 4.8), post(b, 4.8), pole);
    }
    // The fabric curves away from the pole and rounds off at the top.
    function cloth(u, h) {
      const across = side * u * (1.08 - .6 * Math.max(0, h - 4.1) ** 2);
      const depth = .11 * Math.sin(u * 4 + h * .8) * u;
      return [x + across * Math.cos(heading) + depth * Math.sin(heading), y + h,
        z + across * Math.sin(heading) - depth * Math.cos(heading)];
    }
    for (let row = 0; row < 15; row++) for (let col = 0; col < 4; col++) {
      const u = col / 4, v = u + .25, h = 1 + row * .25;
      const check = (row === 2 || row === 3) && (row + col) % 2 === 0;
      panel(cloth(u, h), cloth(v, h), cloth(u, h + .25), cloth(v, h + .25), check ? white : red);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(shades, 3));
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }));
  mesh.name = 'Finish flags';
  return mesh;
}
