import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const $ = (s) => document.querySelector(s);
const status = $('#status'),
  canvas = $('#model');
const shots = [...document.querySelectorAll('.shots button')];
const levels = [...document.querySelectorAll('[data-z]')];
const info = $('#info'),
  rotate = $('#rotate'),
  layers = $('#layers'),
  menu = $('#levels');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
$('#about').onclick = () => info.showModal();
info.onclick = (e) => {
  if (e.target === info) info.close();
};
function toggleMenu(open) {
  menu.hidden = !open;
  layers.setAttribute('aria-expanded', open);
}
layers.onclick = () => toggleMenu(menu.hidden);
document.addEventListener('pointerdown', (e) => {
  if (!menu.contains(e.target) && !layers.contains(e.target)) toggleMenu(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleMenu(false);
});

// Coordinates are Blender metres, including Z up. Interior poses follow the film.
const views = [
  [[144, 255, 190], [0, -6, 6], 36],
  [[37, -10.3, 5.55], [7, -6.16, 5.64], 62],
  [[-17.08, -9.21, 13.75], [4.11, -7.35, 1.35], 66],
  [[-74.24, -30.2, 4.33], [-81.34, -19.67, 4.28], 66],
  [[75.37, -6.55, 1.75], [95.1, 1.88, -0.65], 65],
];

async function unpack() {
  const raw = atob(window.buildingData);
  delete window.buildingData;
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const data = new DataView(buffer);
  const model = new T.Group();
  for (let offset = 0; offset < buffer.byteLength;) {
    const count = data.getUint32(offset, true),
      size = data.getUint32(offset + 4, true);
    const color = new T.Color().setRGB(
      ...[0, 1, 2].map((i) => data.getUint8(offset + 8 + i) / 255),
      T.SRGBColorSpace,
    );
    const flags = data.getUint8(offset + 11),
      glass = !!(flags & 1);
    offset += 12;
    const points = new Float32Array(count * 3);
    const delta = new Int16Array(buffer, offset, count * 3);
    for (let axis = 0; axis < 3; axis++) {
      let total = 0;
      for (let i = 0; i < count; i++) {
        total = ((total + delta[axis * count + i]) << 16) >> 16;
        points[i * 3 + axis] = total / (axis === 2 ? 1000 : 250);
      }
    }
    offset += count * 6;
    const ids = new Uint32Array(size);
    for (let i = 0, last = 0; i < size; i++, offset += 4) {
      last += data.getInt32(offset, true);
      if (last < 0 || last >= count) throw Error('Invalid mesh');
      ids[i] = last;
    }
    const geo = new T.BufferGeometry();
    geo.setIndex(new T.BufferAttribute(ids, 1));
    geo.setAttribute('position', new T.BufferAttribute(points, 3));
    const mat = new T.MeshPhongMaterial({
      color: glass ? 0x6cbfe3 : color,
      flatShading: true,
      shininess: glass ? 60 : 8,
      specular: glass ? 0xaac0d0 : 0x101010,
      transparent: glass,
      opacity: glass ? 0.49 : 1,
      depthWrite: !glass,
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.userData.detail = !!(flags & 2);
    mesh.castShadow = !glass;
    mesh.receiveShadow = true;
    model.add(mesh);
  }
  return model;
}

// An anti-aliased metre grid fades away before the horizon.
function grid() {
  return new T.Mesh(
    new T.PlaneGeometry(830, 830),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
      varying vec2 xy;
      void main(){
        xy=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec2 xy;
      void main(){
        vec2 uv=xy/12.;
        vec2 dist=abs(fract(uv+.5)-.5)/max(fwidth(uv),vec2(.0001));
        float lines=1.-smoothstep(.0,1.05,min(dist.x,dist.y));
        float dotMask=1.-smoothstep(.2,1.5,length(dist));
        float fade=1.-smoothstep(80.,315.,length(xy));
        float light=exp(-dot(xy,xy)*.000062);
        gl_FragColor=vec4(.37,.75,1.,fade*(.135*lines+.23*dotMask+.095*light));
      }`,
    }),
  );
}

async function start() {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.08, 1600);
  camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, canvas);
  orbit.zoomToCursor = true;
  orbit.minDistance = 0.3;
  orbit.maxDistance = 1250;
  orbit.maxPolarAngle = Math.PI * 0.94;
  orbit.enableDamping = !reduced.matches;
  orbit.dampingFactor = 0.085;
  orbit.rotateSpeed = 0.56;
  orbit.zoomSpeed = 0.8;
  const plane = new T.Plane(new T.Vector3(0, 0, -1), 30);
  const sun = new T.DirectionalLight(0xfff3e5, 2.7);
  sun.position.set(65, 118, 180);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -138,
    right: 138,
    bottom: -138,
    top: 138,
    near: 40,
    far: 420,
  });
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.035;
  const sky = new T.HemisphereLight(0xd0e6ff, 0xa5bedf, 1.72);
  sky.position.set(0, 0, 1);
  const rim = new T.DirectionalLight(0x71dcff, 1.55);
  rim.position.set(-80, -150, 50);
  const floorGrid = grid();
  floorGrid.position.z = -0.25;
  const ground = new T.Mesh(new T.PlaneGeometry(460, 460), new T.ShadowMaterial({ opacity: 0.56 }));
  ground.receiveShadow = true;
  ground.position.z = -0.16;
  ground.renderOrder = 1;
  const model = await unpack();
  renderer.shadowMap.needsUpdate = true;
  scene.add(sun, sky, rim, ground, floorGrid, model);

  const still = $('#transition'),
    ctx = still.getContext('2d');
  const smooth = (x) => x * x * (3 - 2 * x);
  const lerp = T.MathUtils.lerp;
  let current = 0,
    floor = 0,
    flight = null,
    spinning = false,
    dirty = true;
  let lastFrame = performance.now(),
    detail = false;
  const clockAxis = new T.Vector3(0, 0, 1);

  function spin(value) {
    spinning = value;
    rotate.title = value ? 'Pause orbit' : 'Start orbit';
    rotate.setAttribute('aria-label', rotate.title);
    rotate.setAttribute('aria-pressed', value);
  }
  function resize() {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  function pose(i, cut) {
    const [eye, lookAt, lens] = views[i];
    const target = new T.Vector3(...lookAt);
    const pos = new T.Vector3(...eye);
    const a = camera.aspect;
    let shift = 0;
    if (!i) {
      const offset = pos.sub(target);
      if (cut) offset.set(-5, -70, 326);
      shift = a < 0.9 ? 0.044 : 0.018;
      const span = Math.max(254 / (a * 0.82), (cut ? 163 : 151) / 0.71);
      offset.setLength(span / (2 * Math.tan((lens * Math.PI) / 360)));
      pos.add(target);
    } else {
      // A short pivot keeps a small drag from swinging through nearby walls.
      target.sub(pos).setLength(1.7).add(pos);
    }
    return { pos, target, fov: i && a < 1 ? 83 : lens, shift };
  }
  function applyPose(p) {
    camera.position.copy(p.pos);
    orbit.target.copy(p.target);
    camera.lookAt(p.target);
    camera.fov = p.fov;
    camera.setViewOffset(
      canvas.width,
      canvas.height,
      0,
      canvas.height * p.shift,
      canvas.width,
      canvas.height,
    );
    dirty = true;
  }
  function environment(i, cut) {
    if (cut !== floor) {
      plane.constant = Number(levels[cut].dataset.z);
      renderer.localClippingEnabled = !!cut;
      for (const obj of model.children) {
        obj.material.clippingPlanes = cut ? [plane] : [];
        obj.material.clipShadows = true;
        obj.material.needsUpdate = true;
      }
      renderer.shadowMap.needsUpdate = true;
    }
    ground.visible = floorGrid.visible = !i && cut !== 5;
    sky.intensity = i ? 2.45 : 1.72;
    rim.intensity = i ? 0.36 : 1.55;
    current = i;
    floor = cut;
  }
  function select(i, cut) {
    shots.forEach((b, j) => b.setAttribute('aria-pressed', j === i));
    levels.forEach((b, j) => b.setAttribute('aria-pressed', j === cut));
    layers.classList.toggle('cut', !!cut);
  }
  function draw() {
    const distance = orbit.getDistance();
    const near = distance > 110 ? 0.8 : 0.045;
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    const close = !!(current || floor || distance < 165);
    if (close !== detail || !status.hidden) {
      detail = close;
      for (const obj of model.children) if (obj.userData.detail) obj.visible = detail;
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.render(scene, camera);
    status.hidden = true;
    dirty = false;
  }
  function stopFlight() {
    flight = null;
    still.hidden = true;
    select(current, floor);
  }
  function go(i, cut = 0, animate = true) {
    stopFlight();
    toggleMenu(false);
    spin(false);
    // Flush residual orbit velocity without moving the departure camera.
    const pos = camera.position.clone(),
      target = orbit.target.clone();
    orbit.enableDamping = false;
    orbit.update();
    orbit.enableDamping = !reduced.matches;
    const from = { pos, target, fov: camera.fov, shift: camera.view?.offsetY / canvas.height || 0 };
    applyPose(from);
    const to = pose(i, cut);
    select(i, cut);
    if (!animate || reduced.matches) {
      environment(i, cut);
      applyPose(to);
      spin(!i && !cut && !reduced.matches);
      return;
    }
    // Approach the selected part from outside. Blend across the enclosing
    // walls, then complete a short lens move at the interior camera.
    const approach = pos.clone();
    const focus = target.clone();
    if (!current && i) {
      focus.lerp(to.pos, 0.91);
      approach.sub(target).multiplyScalar(0.35).add(focus);
      approach.z = Math.max(approach.z, 46);
    }
    flight = {
      from,
      to,
      i,
      cut,
      approach,
      focus,
      start: performance.now(),
      duration: !current && i ? 1550 : 1040,
      switched: false,
    };
  }
  function advance(now) {
    const f = flight,
      t = Math.min(1, Math.max(0, (now - f.start) / f.duration));
    const { from, to, i, cut } = f;
    const pivot = 0.43;
    if (t < pivot) {
      const k = (t / pivot) ** 2;
      applyPose({
        pos: from.pos.clone().lerp(f.approach, k),
        target: from.target.clone().lerp(f.focus, k),
        fov: from.fov * (1 - (i ? 0.15 : -0.08) * k),
        shift: from.shift * (1 - k),
      });
      return;
    }
    if (!f.switched) {
      draw();
      still.width = canvas.width;
      still.height = canvas.height;
      ctx.drawImage(canvas, 0, 0);
      still.hidden = false;
      environment(i, cut);
      f.switched = true;
    }
    const progress = (t - pivot) / (1 - pivot);
    const ease = 1 - (1 - progress) ** 3;
    const blend = smooth(Math.min(1, progress * 2.15));
    still.style.opacity = String(1 - blend);
    still.style.transform = 'scale(' + (1 + (i ? 0.26 : -0.085) * blend) + ')';
    const pos = to.pos.clone();
    if (!i) pos.lerp(to.target, 0.23 * (1 - ease));
    applyPose({ ...to, pos, fov: lerp(to.fov + (i ? 20 : -5), to.fov, ease) });
    if (t === 1) {
      stopFlight();
      spin(!i && !cut && !reduced.matches);
    }
  }

  function tick(now) {
    const dt = Math.max(0, Math.min(0.1, (now - lastFrame) / 1000));
    lastFrame = now;
    if (!info.open) {
      if (flight) advance(now);
      else {
        if (spinning) {
          camera.position
            .sub(orbit.target)
            .applyAxisAngle(clockAxis, -dt * 0.052)
            .add(orbit.target);
          dirty = true;
        }
        orbit.update();
      }
      if (dirty) draw();
    }
    requestAnimationFrame(tick);
  }
  orbit.addEventListener('change', () => {
    dirty = true;
  });
  orbit.addEventListener('start', () => {
    stopFlight();
    spin(false);
  });
  rotate.onclick = () => {
    stopFlight();
    spin(!spinning);
  };
  $('#reset').onclick = () => go(current, floor);
  levels.forEach((b, j) => (b.onclick = () => go(0, j)));
  shots.forEach((b, i) => (b.onclick = () => go(i)));
  window.addEventListener('resize', () => {
    resize();
    go(current, floor, false);
  });
  reduced.onchange = () => go(current, floor, false);
  resize();
  go(0, 0, false);
  requestAnimationFrame(tick);
}
start().catch((e) => {
  console.error(e);
  status.textContent =
    'This model needs WebGL 2 and a recent browser. You can still download the Blender file.';
  document.querySelectorAll('.rail button,.shots button').forEach((b) => (b.disabled = true));
});
