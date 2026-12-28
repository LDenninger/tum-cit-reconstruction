import { floorPicker, floorRenderer, groupFloors } from './layers.js';
import { sampleTour, periods } from './tours.js';
import { lighting, inflate, contactPass } from './lighting.js';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const $ = (s) => document.querySelector(s);
const status = $('#status'),
  canvas = $('#model');
const shots = [...document.querySelectorAll('.shots button')];
const info = $('#info'),
  rotate = $('#rotate'),
  layers = $('#layers');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
$('#about').onclick = () => info.showModal();
info.onclick = (e) => {
  if (e.target === info) info.close();
};
const lenses = [36, 62, 66, 66, 65];
// The Magistrale light frustum covers both turns of the route.
const shadowCenters = [
  [0, 0, 0],
  [3, -9, 4],
  [4, -7, 3],
  [-81, -20, 4],
  [90, 1, 1],
];

async function unpack(lights) {
  const buffer = await inflate(window.buildingData);
  delete window.buildingData;
  const data = new DataView(buffer);
  const model = new T.Group();
  const site = new T.Group();
  for (let offset = 0; offset < buffer.byteLength;) {
    const count = data.getUint32(offset, true),
      size = data.getUint32(offset + 4, true);
    const color = new T.Color().setRGB(
      ...[0, 1, 2].map((i) => data.getUint8(offset + 8 + i) / 255),
      T.SRGBColorSpace,
    );
    const flags = data.getUint8(offset + 11),
      glass = !!(flags & 1);
    const roughness = data.getUint8(offset + 12) / 255;
    const metalness = data.getUint8(offset + 13) / 255;
    const emission = data.getUint8(offset + 14) / 32;
    const instances = data.getUint8(offset + 15);
    offset += 16;
    const transformOffset = offset;
    offset += instances * 16 * 4;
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
    const outdoors = !!(flags & 128);
    const ranges = outdoors ? null : groupFloors(points, ids);
    geo.setIndex(new T.BufferAttribute(ranges ? ranges.ordered : ids, 1));
    geo.setAttribute('position', new T.BufferAttribute(points, 3));
    if (flags & 8) {
      const uv = new Float32Array(count * 2);
      for (let j = 0; j < count; j += 4) uv.set([0, 0, 1, 0, 1, 1, 0, 1], j * 2);
      geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
    }
    // Three.js uses vertex normals for shadow offsets even on flat-shaded solids.
    geo.computeVertexNormals();
    const mat = lights.material(color, flags, roughness, metalness, emission);
    const mesh = instances ? new T.InstancedMesh(geo, mat, instances) : new T.Mesh(geo, mat);
    // Delta-coded positions can leave the next batch only 2-byte aligned.
    for (let i = 0; i < instances * 16; i++) {
      mesh.instanceMatrix.array[i] = data.getFloat32(transformOffset + i * 4, true);
    }
    mesh.userData.flags = flags;
    mesh.userData.ranges = ranges;
    mesh.castShadow = !glass;
    mesh.receiveShadow = true;
    (outdoors ? site : model).add(mesh);
  }
  return { model, site };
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
  // Keep the multisampled scene and postprocessing buffers within a
  // smaller pixel budget on high-density phones and tablets.
  const pixelBudget = matchMedia('(pointer: coarse)').matches ? 1400000 : 4000000;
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

  const sun = new T.DirectionalLight(0xfff0d7, 3.8);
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
  sun.shadow.normalBias = 0.004;
  const lamp = new T.PointLight(0xffe5bc, 0, 34, 2);
  const fill = new T.PointLight(0xfff4dd, 0, 34, 2);
  const rim = new T.DirectionalLight(0x71dcff, 1.55);
  rim.position.set(-80, -150, 50);
  const floorGrid = grid();
  floorGrid.position.z = -5.35;
  const ground = new T.Mesh(new T.PlaneGeometry(460, 460), new T.ShadowMaterial({ opacity: 0.56 }));
  ground.receiveShadow = true;
  ground.position.z = -5.25;
  ground.renderOrder = 1;
  const lights = await lighting();
  const { model, site } = await unpack(lights);
  const renderInterior = contactPass(renderer);
  const stack = floorPicker(layers, $('#levels'), $('#floor-name'), reduced, chooseFloor);
  const exterior = floorRenderer(renderer, scene, camera, model, site, floorGrid, ground);
  scene.add(sun.target);
  renderer.shadowMap.needsUpdate = true;
  scene.add(sun, lamp, fill, rim, ground, floorGrid, model, site);

  const still = $('#transition'),
    ctx = still.getContext('2d');
  const smooth = (x) => x * x * (3 - 2 * x);
  const lerp = T.MathUtils.lerp;
  let current = 0,
    flight = null,
    playing = false,
    manual = false,
    dirty = true;
  let lastFrame = performance.now(),
    detail = false,
    nearRoof = false;
  const clockAxis = new T.Vector3(0, 0, 1);

  // Each camera retains its own progress while a different view is active.
  const times = periods.map(() => 0);
  function setPlaying(value) {
    playing = value;
    rotate.title = value ? 'Pause camera' : 'Play camera';
    rotate.setAttribute('aria-label', rotate.title);
    rotate.setAttribute('aria-pressed', value);
  }
  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    const density = Math.min(2, Math.max(1.25, window.devicePixelRatio));
    renderer.setDrawingBufferSize(
      width,
      height,
      Math.min(density, Math.sqrt(pixelBudget / (width * height))),
    );
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  function pose(i) {
    const lens = lenses[i];
    const { eye, look: lookAt } = i
      ? sampleTour(i, times[i])
      : { eye: [195, 243, 194], look: [0, -5, 5] };
    const target = new T.Vector3(...lookAt);
    const pos = new T.Vector3(...eye);
    const a = camera.aspect;
    let shift = 0;
    if (!i) {
      const offset = pos.sub(target);
      // A steeper view gives the courtyard and wings more room on a portrait screen.
      const portrait = 1 - T.MathUtils.smoothstep(a, 0.55, 1);
      offset.z *= 1 + 0.7 * portrait;
      shift = canvas.clientHeight <= 500 && a > 1 ? 0.06 : 0.1 - 0.03 * portrait;
      // Frame the diagonal of the 250 × 180 m site throughout the orbit.
      const span = Math.max((348 - 16 * portrait) / a, 307);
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
  function environment(i) {
    if (i) {
      stack.select(0, true);
      exterior.reset();
    }
    ground.visible = floorGrid.visible = !i;
    lights.setView(i, 0);
    rim.intensity = i ? 0.06 : 1.22;
    sun.intensity = i === 4 ? 0 : i ? 4.15 : 3.1;
    // Concentrate the shadow map around the active interior, in world metres.
    const span = i === 1 ? 80 : i ? 40 : 138;
    sun.target.position.fromArray(shadowCenters[i]);
    sun.position.copy(sun.target.position).add(new T.Vector3(95, -14, 220));
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = i ? -0.000055 : -0.00017;
    renderer.shadowMap.needsUpdate = true;
    const fixtures = [
      [0, 0, 0, 0, 0, 0, 0, 0],
      [20, -7, 11, 45, 50, -6, 9, 38],
      [3, -7, 11, 50, -19, -7, 10, 35],
      [-78, -24, 6.1, 14, -83, -17, 6.2, 12],
      [81, -2, 6.4, 115, 89, -1, 4, 77],
    ][i];
    lamp.position.fromArray(fixtures);
    lamp.intensity = fixtures[3];
    fill.position.fromArray(fixtures, 4);
    fill.intensity = fixtures[7];
    current = i;
  }
  function select(i) {
    shots.forEach((b, j) => b.setAttribute('aria-pressed', j === i));
  }
  function draw() {
    const distance = orbit.getDistance();
    // Keep the near plane just outside the model when orbiting. Basing it on
    // the camera position also works after panning or zooming off centre.
    const { x, y, z } = camera.position;
    const gap = Math.hypot(
      Math.max(0, Math.abs(x) - 130),
      Math.max(0, Math.abs(y + 5) - 94),
      Math.max(0, Math.abs(z - 9) - 15),
    );
    const near = Math.max(0.045, gap * 0.48);
    const far = Math.max(350, camera.position.length() + 440);
    if (camera.near !== near || camera.far !== far) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    const close = !!(current || stack.progress || distance < 165);
    const panels = gap < (nearRoof ? 54 : 46);
    if (close !== detail || panels !== nearRoof || !status.hidden) {
      detail = close;
      nearRoof = panels;
      for (const obj of model.children) {
        const flags = obj.userData.flags;
        obj.visible = (!(flags & 2) || detail) && (!(flags & 4) || panels) && (!(flags & 8) || !panels);
      }
      renderer.shadowMap.needsUpdate = true;
    }
    if (current) renderInterior(scene, camera);
    else {
      lights.setView(0, Math.min(1, stack.progress));
      exterior.render(stack.progress);
    }
    status.hidden = true;
    dirty = false;
  }
  function stopFlight() {
    flight = null;
    still.hidden = true;
    select(current);
  }
  function go(i, animate = true) {
    const followSource = !manual && !flight && current !== i;
    stopFlight();
    manual = false;
    // Flush residual orbit velocity without moving the departure camera.
    const pos = camera.position.clone(),
      target = orbit.target.clone();
    orbit.enableDamping = false;
    orbit.update();
    orbit.enableDamping = !reduced.matches;
    const from = { pos, target, fov: camera.fov, shift: camera.view?.offsetY / canvas.height || 0 };
    applyPose(from);
    const to = pose(i);
    select(i);
    if (!animate || reduced.matches) {
      environment(i);
      applyPose(to);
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
      approach,
      focus,
      start: performance.now(),
      duration: !current && i ? 1550 : 1040,
      followSource,
      switched: false,
    };
  }
  function stepTour(i, dt) {
    if (playing) times[i] = (times[i] + dt) % periods[i];
    return pose(i);
  }
  function advance(now, dt) {
    const f = flight,
      t = Math.min(1, Math.max(0, (now - f.start) / f.duration));
    const { i } = f;
    const pivot = 0.43;
    if (t < pivot) {
      const k = (t / pivot) ** 2;
      const from = current && playing && f.followSource ? stepTour(current, dt) : f.from;
      const approach = current ? from.pos : f.approach;
      const focus = current ? from.target : f.focus;
      applyPose({
        pos: from.pos.clone().lerp(approach, k),
        target: from.target.clone().lerp(focus, k),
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
      environment(i);
      f.switched = true;
    }
    const to = i ? stepTour(i, dt) : f.to;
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
    }
  }

  function tick(now) {
    const dt = Math.max(0, Math.min(0.1, (now - lastFrame) / 1000));
    lastFrame = now;
    if (!info.open) {
      if (flight) advance(now, dt);
      else if (playing && current) applyPose(stepTour(current, dt));
      else {
        if (stack.tick(dt)) dirty = true;
        if (playing) {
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
    manual = true;
    setPlaying(false);
  });
  rotate.onclick = () => {
    setPlaying(!playing);
    if (playing && current && manual) go(current);
  };
  $('#reset').onclick = () => {
    times[current] = 0;
    go(current);
  };
  function chooseFloor(index) {
    if (current || flight?.i) go(0);
    stack.select(index);
    dirty = true;
  }
  shots.forEach((b, i) => {
    b.onclick = () => {
      if (!i && !current && !flight && stack.target) chooseFloor(0);
      else go(i);
    };
  });
  // Mobile browser chrome changes the canvas height during a session.
  // Keep the user's orbit, zoom and pan through these changes and rotation.
  function reframe() {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    const previous = pose(current);
    resize();
    if (flight) return go(flight.i, false);
    const next = pose(current);
    if (!current) {
      const before = previous.pos.sub(previous.target);
      const after = next.pos.sub(next.target);
      const offset = camera.position.clone().sub(orbit.target);
      if (manual) {
        offset.multiplyScalar(after.length() / before.length());
      } else {
        // Preserve azimuth while adapting the elevation to the screen.
        const azimuth = Math.atan2(offset.y, offset.x);
        const radius = Math.hypot(after.x, after.y);
        offset.set(radius * Math.cos(azimuth), radius * Math.sin(azimuth), after.z);
      }
      next.target.copy(orbit.target);
      next.pos.copy(orbit.target).add(offset);
    } else if (manual) {
      next.target.copy(orbit.target);
      next.pos.copy(camera.position);
    }
    applyPose(next);
  }
  window.addEventListener('resize', reframe);
  reduced.onchange = () => {
    if (reduced.matches) setPlaying(false);
    stack.select(stack.target, true);
    go(current, false);
  };
  resize();
  setPlaying(!reduced.matches);
  go(0, false);
  requestAnimationFrame(tick);
}
start().catch((e) => {
  console.error(e);
  status.textContent =
    'This model needs WebGL 2 and a recent browser. You can still download the Blender file.';
  document.querySelectorAll('.rail button,.shots button').forEach((b) => (b.disabled = true));
});
