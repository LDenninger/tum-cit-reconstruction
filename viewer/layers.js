import * as T from 'three';

// The bottom of each slab in the office wings. Cut just below it so the
// floor and its ceiling travel together, including parts of tall meshes.
const heights = [25, 15.053, 11.448, 7.823, 4.198, -0.322];
const names = [
  'Full building',
  'Third floor',
  'Second floor',
  'First floor',
  'Ground floor',
  'Basement',
];
const last = heights.length - 1;
const clamp = (t) => Math.min(1, Math.max(0, t));
const ease = (t) => t * t * (3 - 2 * t);

export function floorPicker(button, menu, label, reduced, onSelect) {
  let target = 0;
  let progress = 0;
  const options = names.map((name, i) => {
    const option = document.createElement('button');
    const preview = document.createElement('img');
    preview.src = `viewer/floors/level${i}.jpg`;
    preview.alt = '';
    preview.draggable = false;
    const caption = document.createElement('span');
    caption.textContent = name;
    option.append(preview, caption);
    option.onclick = () => {
      close();
      button.focus();
      onSelect(i);
    };
    menu.append(option);
    return option;
  });

  function close() {
    menu.hidden = true;
    button.setAttribute('aria-expanded', false);
  }
  button.onclick = () => {
    if (!menu.hidden) return close();
    menu.hidden = false;
    button.setAttribute('aria-expanded', true);
    options[target].focus();
  };
  function dismiss(event) {
    if (!menu.hidden && !menu.contains(event.target) && !button.contains(event.target)) close();
  }
  document.addEventListener('pointerdown', dismiss);
  document.addEventListener('focusin', dismiss);
  menu.onkeydown = (event) => {
    const columns = Number(getComputedStyle(menu).getPropertyValue('--columns'));
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
    if (event.key === 'Escape') {
      close();
      button.focus();
    } else if (steps[event.key]) {
      event.preventDefault();
      const i = options.indexOf(document.activeElement);
      options[(i + steps[event.key] + options.length) % options.length].focus();
    }
  };

  function select(index, instant = false) {
    target = index;
    if (instant || reduced.matches) progress = target;
    options.forEach((option, i) => option.setAttribute('aria-pressed', i === target));
    button.classList.toggle('cut', target !== 0);
    label.textContent = names[target];
    label.hidden = target === 0;
  }
  select(0);
  return {
    select,
    get target() {
      return target;
    },
    get progress() {
      return progress;
    },
    tick(dt) {
      if (progress === target) return false;
      // Retarget from the current fractional lift, even halfway through a floor.
      const step = dt / 0.72;
      progress =
        progress < target ? Math.min(target, progress + step) : Math.max(target, progress - step);
      return true;
    },
  };
}

// Partition the index buffer once. Reuse the vertex buffers for the fixed
// and lifted parts, skipping triangles wholly outside the requested slice.
export function groupFloors(positions, indices) {
  const count = new Uint32Array(heights.length);
  const bucket = new Uint8Array(indices.length / 3);
  const highest = new Float32Array(heights.length).fill(-Infinity);
  for (let i = 0; i < indices.length; i += 3) {
    const a = positions[indices[i] * 3 + 2],
      b = positions[indices[i + 1] * 3 + 2],
      c = positions[indices[i + 2] * 3 + 2];
    const z = Math.min(a, b, c);
    let floor = 0;
    while (floor < last && z < heights[floor + 1]) floor++;
    bucket[i / 3] = floor;
    count[floor] += 3;
    highest[floor] = Math.max(highest[floor], a, b, c);
  }
  const ends = new Uint32Array(heights.length);
  for (let i = last; i >= 0; i--) ends[i] = count[i] + (ends[i + 1] || 0);
  const cursor = ends.slice();
  const ordered = new Uint32Array(indices.length);
  for (let i = indices.length - 3; i >= 0; i -= 3) {
    const start = (cursor[bucket[i / 3]] -= 3);
    ordered[start] = indices[i];
    ordered[start + 1] = indices[i + 1];
    ordered[start + 2] = indices[i + 2];
  }
  const starts = heights.slice(1).map((z) => {
    for (let i = last; i >= 0; i--) if (highest[i] >= z) return cursor[i];
    return indices.length;
  });
  return { ordered, ends, starts };
}

export function floorRenderer(renderer, scene, camera, model, site, grid, ground) {
  const ceiling = new T.Plane(new T.Vector3(0, 0, -1), heights[0]);
  const bottom = new T.Plane(new T.Vector3(0, 0, 1), 10);
  const planes = [ceiling, bottom];
  const buffer = new T.WebGLRenderTarget(1, 1, { samples: 4 });
  const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fade = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: { image: { value: buffer.texture }, opacity: { value: 1 } },
    vertexShader: `varying vec2 tc;
      void main(){tc=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `varying vec2 tc;
      uniform sampler2D image;
      uniform float opacity;
      void main(){
        vec4 c=texture2D(image,tc);
        gl_FragColor=vec4(c.rgb/max(c.a,.001),c.a*opacity);
        #include <colorspace_fragment>
      }`,
  });
  const overlay = new T.Mesh(new T.PlaneGeometry(2, 2), fade);
  let fixed = -1;

  function slice(top, lifted = false, offset = 0) {
    ceiling.constant = heights[top] + offset;
    bottom.constant = lifted ? -heights[top + 1] - offset : 10;
    model.position.z = offset;
    for (const obj of model.children) {
      const { starts, ends } = obj.userData.ranges;
      const start = lifted ? starts[top] : 0;
      obj.geometry.setDrawRange(start, Math.max(0, ends[top] - start));
    }
  }

  function base(level) {
    if (fixed === level) return;
    const clipped = level !== 0;
    if (renderer.localClippingEnabled !== clipped) {
      renderer.localClippingEnabled = clipped;
      for (const obj of model.children) {
        obj.material.clippingPlanes = clipped ? planes : null;
        obj.material.clipShadows = true;
        obj.material.needsUpdate = true;
      }
    }
    fixed = level;
    slice(level);
    renderer.shadowMap.needsUpdate = true;
  }
  return {
    reset() {
      base(0);
      site.visible = true;
    },
    render(progress) {
      const level = Math.ceil(progress);
      const fraction = progress - Math.floor(progress);
      base(level);
      // The landscape is independent of the building's floor cuts. Only
      // lift it with the ground floor when revealing the basement.
      site.visible = level !== last;
      renderer.render(scene, camera);
      if (!fraction) return;
      // Resolve depth within the moving layer before blending it as one
      // surface. Fading individual walls would expose overlapping internals.
      const height = 34 * ease(fraction);
      slice(level - 1, true, height);
      site.visible = level === last;
      site.position.z = height;
      grid.visible = ground.visible = false;
      buffer.setSize(renderer.domElement.width, renderer.domElement.height);
      renderer.setRenderTarget(buffer);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      site.visible = level !== last;
      site.position.z = 0;
      grid.visible = ground.visible = true;
      slice(level);
      fade.uniforms.opacity.value = 1 - ease(clamp((fraction - 0.18) / 0.82));
      renderer.autoClear = false;
      renderer.render(overlay, screen);
      renderer.autoClear = true;
    },
  };
}
