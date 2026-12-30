import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const stage = document.querySelector("#stage");
if (!stage) throw new Error("Bacteria stage not found");
const mobileQuality = window.matchMedia("(max-width: 640px)").matches
  || (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4)
  || (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4);

const P = (px, py, z = 0) => new THREE.Vector3((px - 600) / 100, (336 - py) / 100, z);
let seed = 7;
const rnd = (a = 0, b = 1) => a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647);

const hash = (x, y, z) => {
  const value = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return value - Math.floor(value);
};

function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const fade = (t) => t * t * (3 - 2 * t);
  const u = fade(x - i), v = fade(y - j), w = fade(z - k);
  const lerp = THREE.MathUtils.lerp;
  return lerp(
    lerp(lerp(hash(i,j,k), hash(i+1,j,k), u), lerp(hash(i,j+1,k), hash(i+1,j+1,k), u), v),
    lerp(lerp(hash(i,j,k+1), hash(i+1,j,k+1), u), lerp(hash(i,j+1,k+1), hash(i+1,j+1,k+1), u), v),
    w
  );
}

function glowMat(options, rim = 0x1d7bff, power = 2.4, strength = 1.3) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.25, ...options });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: new THREE.Color(rim) };
    shader.fragmentShader = "uniform vec3 rimColor;\n" + shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
       float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), ${power.toFixed(2)});
       totalEmissiveRadiance += rimColor * fr * ${strength.toFixed(2)};`
    );
  };
  material.customProgramCacheKey = () => `${rim}_${power}_${strength}`;
  return material;
}

const blueMat = glowMat({ color: 0x1650c8, emissive: 0x06205a }, 0x55bbff, 1.6, 1.2);
const pinkMat = glowMat({ color: 0xd0145f, emissive: 0x4a0322 }, 0xff6ac0, 1.8, 1.0);
const lilaMat = glowMat({ color: 0x7a3ad0, emissive: 0x1c0850 }, 0x99aaff, 1.6, 1.0);

function flagellum(points, radius, material) {
  const curve = new THREE.CatmullRomCurve3(points);
  const segments = 90, sides = 8;
  const geometry = new THREE.TubeGeometry(curve, segments, radius, sides, false);
  const positions = geometry.attributes.position;
  for (let i = 0; i <= segments; i++) {
    const center = curve.getPointAt(i / segments);
    const taper = 1 - 0.45 * (i / segments);
    for (let j = 0; j <= sides; j++) {
      const index = i * (sides + 1) + j;
      const vertex = new THREE.Vector3().fromBufferAttribute(positions, index).sub(center).multiplyScalar(taper).add(center);
      positions.setXYZ(index, vertex.x, vertex.y, vertex.z);
    }
  }
  const mesh = new THREE.Mesh(geometry, material);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.1, 10, 10), material);
  tip.scale.set(2, 1, 1);
  tip.position.copy(points.at(-1));
  mesh.add(tip);
  mesh.userData = { base: positions.array.slice(), segments, sides, phase: rnd(0, 6), tipY: points.at(-1).y };
  return mesh;
}

function swimWave(mesh, time) {
  const { base, segments, sides, phase } = mesh.userData;
  const positions = mesh.geometry.attributes.position;
  for (let i = 0; i <= segments; i++) {
    const progress = i / segments;
    const amplitude = 0.2 * progress;
    const waveTime = progress * 11 - time * 2.8 + phase;
    const dy = Math.sin(waveTime) * amplitude;
    const dz = Math.cos(waveTime) * amplitude * 0.6;
    for (let j = 0; j <= sides; j++) {
      const index = i * (sides + 1) + j;
      positions.array[index * 3 + 1] = base[index * 3 + 1] + dy;
      positions.array[index * 3 + 2] = base[index * 3 + 2] + dz;
    }
  }
  positions.needsUpdate = true;
  const tip = mesh.children[0];
  tip.position.y = mesh.userData.tipY;
}

function bacterium({ spine, radii, hairs = 700, detail = 1, tint = 0 }) {
  const group = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(spine);
  const uSegments = Math.round(180 * detail);
  const vSegments = Math.round(96 * detail);
  const frames = curve.computeFrenetFrames(uSegments, false);

  const radiusAt = (progress) => {
    const position = progress * (radii.length - 1);
    const index = Math.min(Math.floor(position), radii.length - 2);
    return THREE.MathUtils.lerp(radii[index], radii[index + 1], position - index);
  };

  const surface = (progress, angle) => {
    const index = Math.round(progress * uSegments);
    const normal = frames.normals[index].clone().multiplyScalar(Math.cos(angle))
      .addScaledVector(frames.binormals[index], Math.sin(angle));
    const center = curve.getPointAt(progress);
    const edge = Math.min(progress, 1 - progress);
    const cap = edge >= 0.14 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - edge / 0.14) ** 2));
    const base = center.clone().addScaledVector(normal, radiusAt(progress) * cap);
    const bump = (noise(base.x * 5, base.y * 5, base.z * 5) - 0.5) * 0.14
      + (noise(base.x * 16, base.y * 16, base.z * 16) - 0.5) * 0.06;
    return { p: base.addScaledVector(normal, bump * cap), n: normal };
  };

  const positions = [], colors = [], indices = [];
  const navy = new THREE.Color(0x24145e), purple = new THREE.Color(0x7a2a9c);
  const magenta = new THREE.Color(0xd62a86), wine = new THREE.Color(0x560a34);
  const blue = new THREE.Color(0x1b3f9e);

  for (let i = 0; i <= uSegments; i++) {
    const progress = i / uSegments;
    for (let j = 0; j <= vSegments; j++) {
      const { p } = surface(progress, j / vSegments * Math.PI * 2);
      positions.push(p.x, p.y, p.z);
      const color = navy.clone().lerp(purple, noise(p.x * 1.7 + tint, p.y * 1.7, p.z * 1.7) * 1.4);
      color.lerp(magenta, THREE.MathUtils.smoothstep(noise(p.x * 2.6, p.y * 2.6 + tint, p.z * 2.6), 0.48, 0.78));
      color.lerp(wine, THREE.MathUtils.smoothstep(progress, 0.66, 0.82) * 0.85);
      color.lerp(blue, THREE.MathUtils.smoothstep(noise(p.x * 9, p.y * 9, p.z * 9), 0.62, 0.85) * 0.8);
      colors.push(color.r, color.g, color.b);
    }
  }
  for (let i = 0; i < uSegments; i++) {
    for (let j = 0; j < vSegments; j++) {
      const a = i * (vSegments + 1) + j, b = a + vSegments + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  group.add(new THREE.Mesh(geometry, glowMat({ vertexColors: true, roughness: 0.34 }, 0x1563ff, 2.6, 1.1)));

  const stem = new THREE.CylinderGeometry(0.013, 0.024, 1, 7).translate(0, 0.5, 0);
  const knob = new THREE.SphereGeometry(0.027, 8, 8);
  const up = new THREE.Vector3(0, 1, 0);
  const transform = new THREE.Object3D();
  [[blueMat, 0.72], [pinkMat, 0.16], [lilaMat, 0.12]].forEach(([material, share]) => {
    const count = Math.round(hairs * share);
    const stems = new THREE.InstancedMesh(stem, material, count);
    const knobs = new THREE.InstancedMesh(knob, material, count);
    for (let i = 0; i < count; i++) {
      const progress = rnd(0.015, 0.985);
      const { p, n } = surface(progress, rnd(0, Math.PI * 2));
      const direction = n.clone().add(new THREE.Vector3(rnd(-0.25,0.25), rnd(-0.25,0.25), rnd(-0.25,0.25))).normalize();
      const length = rnd(0.1, 0.27) * (progress > 0.75 ? 1.3 : 1);
      transform.position.copy(p);
      transform.quaternion.setFromUnitVectors(up, direction);
      transform.scale.set(1, length, 1);
      transform.updateMatrix();
      stems.setMatrixAt(i, transform.matrix);
      transform.position.addScaledVector(direction, length);
      transform.scale.setScalar(rnd(0.8, 1.25));
      transform.updateMatrix();
      knobs.setMatrixAt(i, transform.matrix);
    }
    group.add(stems, knobs);
  });
  return group;
}

const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
camera.position.z = 12;

const renderer = new THREE.WebGLRenderer({
  canvas: document.getElementById("main"),
  alpha: true,
  antialias: !mobileQuality,
  powerPreference: mobileQuality ? "low-power" : "high-performance"
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobileQuality ? 1.25 : 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0x8fa8ff, 0x12061f, 1.1));
[
  [0xcfe0ff, 3.2, -3, 6, 4],
  [0xff2a9d, 1.8, 4, 1, 3],
  [0x1466ff, 3.0, -2, -6, -1]
].forEach(([color,power,x,y,z]) => {
  const light = new THREE.DirectionalLight(color, power);
  light.position.set(x,y,z);
  scene.add(light);
});
const far = { scene };
const mid = { scene };
const main = { scene };
const swimmers = [];
const flagella = [];
const axisX = new THREE.Vector3(1, 0, 0);
const swimBounds = { x: 5.5, y: 3.2 };

function centerObject(object) {
  const center = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
  const pivot = new THREE.Group();
  pivot.position.copy(center);
  object.position.sub(center);
  pivot.add(object);
  return pivot;
}

function createPrototype(length, radius, tint, bend) {
  const object = bacterium({
    spine: [
      new THREE.Vector3(-length, 0, 0),
      new THREE.Vector3(0, bend, 0),
      new THREE.Vector3(length, 0, 0)
    ],
    radii: radius,
    hairs: mobileQuality ? 110 : 260,
    detail: mobileQuality ? 0.28 : 0.42,
    tint
  });
  const tails = [-0.14, 0, 0.14].map((offset, index) => {
    const tail = flagellum(
      [0,0.25,0.5,0.75,1].map((progress) =>
        new THREE.Vector3(-length * 0.93 - progress * 1.3, offset * (1 + progress * 2.2), offset * (index - 1) * progress)
      ),
      0.022,
      pinkMat
    );
    tail.userData.phase = tint + index * 2.1;
    object.add(tail);
    return tail;
  });
  return { object, tails };
}

const prototypes = [
  createPrototype(0.95, [0.34,0.40,0.34], 3, 0.12),
  createPrototype(0.70, [0.36,0.44,0.36], 9, 0),
  createPrototype(1.20, [0.26,0.31,0.26], 5, -0.2)
];

const hero = bacterium({
  spine: [P(268,352), P(370,305), P(500,285), P(640,292), P(780,350), P(925,390)],
  radii: [0.62,0.78,0.86,0.84,1.0,0.72],
  hairs: mobileQuality ? 620 : 900,
  detail: mobileQuality ? 0.72 : 1
});
const heroPivot = centerObject(hero);
main.scene.add(heroPivot);

[
  [P(510,268,.95),P(420,258,1.15),P(362,290,1.2),P(325,365,1.15),P(262,418,1.1)],
  [P(890,400,.2),P(970,445,.3),P(1050,415,.2),P(1140,370,0),P(1230,330,-.2)]
].forEach((points) => {
  const tail = flagellum(points.map((point) => point.sub(heroPivot.position)), 0.038, pinkMat);
  heroPivot.add(tail);
  flagella.push(tail);
});

const depth = { far: { z: -5, scale: 0.42 }, mid: { z: -2, scale: 0.52 }, main: { z: 0.3, scale: 0.62 } };
const layerMap = { far, mid, main };
const randomDirection = () => new THREE.Vector3(rnd(-1,1), rnd(-0.6,0.6), rnd(-0.2,0.2)).normalize();

function addSwimmer(name) {
  const setting = depth[name];
  const prototype = prototypes[Math.floor(rnd(0, prototypes.length))];
  const object = prototype.object.clone();
  const scale = setting.scale * rnd(0.75, 1.15) * (mobileQuality ? 0.85 : 1);
  object.scale.setScalar(scale);
  object.position.set(rnd(-5,5), rnd(-2.8,2.8), setting.z + rnd(-0.5,0.5));
  layerMap[name].scene.add(object);
  swimmers.push({
    object, scale, name,
    direction: randomDirection(),
    goal: randomDirection(),
    speed: rnd(0.16, 0.34),
    nextTurn: rnd(1.8, 4),
    phase: rnd(0, 6),
    quaternion: object.quaternion.clone()
  });
}

for (let i = 0; i < (mobileQuality ? 1 : 3); i++) addSwimmer("far");
for (let i = 0; i < (mobileQuality ? 2 : 4); i++) addSwimmer("mid");
for (let i = 0; i < (mobileQuality ? 2 : 4); i++) addSwimmer("main");

function resize() {
  const width = stage.clientWidth, height = stage.clientHeight;
  const aspect = width / height;
  camera.aspect = aspect;
  camera.position.z = aspect < 0.85 ? 10.7 / aspect : 12;
  camera.updateProjectionMatrix();
  const visibleHeight = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(14));
  swimBounds.x = Math.max(1.5, visibleHeight * aspect * 0.5 - 0.5);
  swimBounds.y = Math.max(1.5, visibleHeight * 0.5 - 0.5);
  const isNarrow = width <= 640;
  heroPivot.position.set(isNarrow ? 0 : (aspect > 1.2 ? 2.5 : 0.2), isNarrow ? -2.5 : (aspect > 1.2 ? -0.1 : -1.3), 0);
  heroPivot.scale.setScalar(isNarrow ? 0.62 : (aspect > 1.2 ? 0.72 : 0.48));
  swimmers.forEach((swimmer) => {
    swimmer.object.position.x = THREE.MathUtils.clamp(swimmer.object.position.x, -swimBounds.x, swimBounds.x);
    swimmer.object.position.y = THREE.MathUtils.clamp(swimmer.object.position.y, -swimBounds.y, swimBounds.y);
  });
  renderer.setSize(width, height, false);
}
new ResizeObserver(resize).observe(stage);
resize();

let pointerX = 0, pointerY = 0, dragging = false, dragStartX = 0, spin = 0, tilt = 0;
stage.addEventListener("pointerdown", (event) => {
  dragging = true;
  dragStartX = event.clientX;
  stage.setPointerCapture(event.pointerId);
});
stage.addEventListener("pointerup", () => { dragging = false; });
window.addEventListener("pointermove", (event) => {
  const rect = stage.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
  pointerX = (event.clientX - rect.left) / rect.width - 0.5;
  pointerY = (event.clientY - rect.top) / rect.height - 0.5;
  if (dragging) {
    spin += (event.clientX - dragStartX) * 0.004;
    tilt = THREE.MathUtils.clamp(tilt + (event.clientY - rect.top - rect.height * 0.5) * 0.001, -0.7, 0.7);
    dragStartX = event.clientX;
  }
});

const clock = new THREE.Clock();
let elapsed = 0;
let lastFrame = 0;
let visible = true;
const frameInterval = mobileQuality ? 1000 / 30 : 1000 / 45;
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(stage);
function animate(timestamp) {
  requestAnimationFrame(animate);
  if (!visible || document.hidden || timestamp - lastFrame < frameInterval) return;
  const dt = Math.min(clock.getDelta(), 0.05);
  lastFrame = timestamp;
  elapsed += dt;

  swimmers.forEach((swimmer) => {
    swimmer.nextTurn -= dt;
    if (swimmer.nextTurn < 0) {
      swimmer.goal.copy(randomDirection());
      swimmer.nextTurn = rnd(2.5, 5.5);
    }
    swimmer.direction.lerp(swimmer.goal, dt * 0.7).normalize();
    swimmer.object.position.addScaledVector(swimmer.direction, swimmer.speed * dt);
    swimmer.object.position.y += Math.sin(elapsed * 0.5 + swimmer.phase) * dt * 0.035;
    swimmer.object.rotateZ(Math.sin(elapsed * 0.8 + swimmer.phase) * 0.002);

    const position = swimmer.object.position;
    if (Math.abs(position.x) > swimBounds.x) swimmer.goal.x = -Math.sign(position.x);
    if (Math.abs(position.y) > swimBounds.y) swimmer.goal.y = -Math.sign(position.y);

    swimmer.quaternion.setFromUnitVectors(axisX, swimmer.direction);
    swimmer.object.quaternion.slerp(swimmer.quaternion, dt * 1.5);
  });

  prototypes.forEach((prototype) => prototype.tails.forEach((tail) => swimWave(tail, elapsed)));
  flagella.forEach((tail) => swimWave(tail, elapsed));

  const isNarrow = stage.clientWidth <= 640;
  const homeX = isNarrow ? 0 : (camera.aspect > 1.2 ? 2.5 : 0.2);
  const homeY = isNarrow ? -2.5 : (camera.aspect > 1.2 ? -0.1 : -1.3);
  heroPivot.position.x += (pointerX * (isNarrow ? 0.15 : 0.55) + homeX - heroPivot.position.x) * 0.018;
  heroPivot.position.y += (-pointerY * (isNarrow ? 0.1 : 0.35) + homeY - heroPivot.position.y) * 0.018;
  heroPivot.rotation.y += (spin + Math.sin(elapsed * 0.22) * 0.18 - heroPivot.rotation.y) * 0.04;
  heroPivot.rotation.x += (tilt + Math.sin(elapsed * 0.18) * 0.08 - heroPivot.rotation.x) * 0.04;
  heroPivot.rotation.z = Math.sin(elapsed * 0.28) * 0.025;

  camera.position.x += (pointerX * 0.35 - camera.position.x) * 0.025;
  camera.position.y += (-pointerY * 0.25 - camera.position.y) * 0.025;
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);
