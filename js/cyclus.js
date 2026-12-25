// Cyclus section: a floor plan draws itself, a house rises out of it, then
// scrolling pulls the house apart into the assemblies Cyclus measures.
// Units are metres. Three.js is only downloaded when the section gets close.

const section = document.getElementById('cyclus-section');
const canvas = section.querySelector('.cyclus-canvas');
const tagLayer = section.querySelector('.cyclus-tags');
const steps = [...section.querySelectorAll('.cyclus-steps li')];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOut = (a, b, v) => 1 - Math.pow(1 - clamp((v - a) / (b - a)), 4);

// ---------- page side: scroll progress and step list ----------

const scrollRange = () => Math.max(1, section.offsetHeight - innerHeight);
const progress = () => reduced ? 0 : clamp(-section.getBoundingClientRect().top / scrollRange());

let activeStep = 0;
function setStep(i) {
  if (i === activeStep) return;
  activeStep = i;
  steps.forEach((li, n) => {
    li.classList.toggle('is-active', n === i);
    if (n === i) li.firstElementChild.setAttribute('aria-current', 'step');
    else li.firstElementChild.removeAttribute('aria-current');
  });
}
const stepStops = [0.02, 0.5, 0.96];
steps.forEach((li, i) => li.firstElementChild.addEventListener('click', () => {
  if (section.classList.contains('is-flat')) return;
  const top = section.getBoundingClientRect().top + scrollY;
  scrollTo({ top: top + stepStops[i] * scrollRange(), behavior: 'smooth' });
}));
function onScroll() {
  const p = progress();
  setStep(p < 0.24 ? 0 : p < 0.72 ? 1 : 2);
}
if (!reduced) addEventListener('scroll', onScroll, { passive: true });

function goFlat() {
  section.classList.add('is-flat');
  if (window.Waypoint) window.Waypoint.refreshAll(); // page height changed
}
if (reduced) goFlat();

// The "Latest Project!" sticker lands once the section is properly in view
if (!reduced) {
  const stamp = section.querySelector('.cyclus-stamp');
  stamp.classList.add('is-waiting');
  new IntersectionObserver(([e], io) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    stamp.classList.replace('is-waiting', 'is-stamped');
  }, { threshold: 0.6 }).observe(section.querySelector('.cyclus-stage'));
}

new IntersectionObserver((entries, io) => {
  if (!entries.some(e => e.isIntersecting)) return;
  io.disconnect();
  import('./three.module.min.js').then(start).catch(err => {
    console.warn('Cyclus 3D scene unavailable:', err);
    canvas.remove();
    tagLayer.remove();
    section.classList.remove('has-3d');
    goFlat();
  });
}, { rootMargin: '900px' }).observe(section);

// ---------- 3D side ----------

function start(THREE) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  section.classList.add('has-3d');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 1, 200);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8f9aff, 1.7));
  const sun = new THREE.DirectionalLight(0xfff3df, 2.5);
  sun.position.set(-9, 24, 15);
  sun.target.position.set(0, 4, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 18, bottom: -16, near: 1, far: 60 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // --- materials ---
  function boards() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    ['#c98f58', '#bf834b', '#d19a64', '#c48a52'].forEach((col, i) => {
      g.fillStyle = col; g.fillRect(i * 64, 0, 64, 256);
      g.fillStyle = '#7d4f29'; g.fillRect(i * 64, 0, 5, 256);
    });
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }
  const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
  const M = {
    plaster: std(0xf6f4ef),
    timber: std(0xffffff, { map: boards() }),
    roof: std(0x23262e, { roughness: 0.6 }),
    seam: std(0x3a3e49, { roughness: 0.6 }),
    concrete: std(0xb9bdc6),
    slab: std(0xc9ccd3),
    floor: std(0xe2bd8d),
    partition: std(0xffffff),
    frame: std(0x1b1e26),
    door: std(0x1b1e26),
    glass: std(0xffc659, { emissive: 0xffa51f, emissiveIntensity: 0.55, roughness: 0.25 }),
  };
  const ink = new THREE.LineBasicMaterial({ color: 0x18206e, transparent: true, opacity: 0.6 });

  // --- geometry helpers ---
  function mesh(geo, mat, parent, edges = true) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    if (edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), ink));
    parent.add(m);
    return m;
  }
  function box(x0, x1, y0, y1, z0, z1, mat, parent, edges) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return mesh(g, mat, parent, edges);
  }
  const poly = (Type, pts) => {
    const s = new Type();
    pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    s.closePath();
    return s;
  };
  const rect = (a, b, c, d) => [[a, c], [b, c], [b, d], [a, d]];
  const T = 0.28; // wall thickness

  // A wall drawn in its own 2D plane, then stood up facing front/back/left/right.
  const windows = [];
  function wall(facing, at, outline, openings, mat, parent) {
    const place = g => {
      if (facing === 'front') g.translate(0, 0, at - T);
      if (facing === 'back') g.translate(0, 0, at);
      if (facing === 'right') { g.rotateY(-Math.PI / 2); g.translate(at, 0, 0); }
      if (facing === 'left') { g.rotateY(-Math.PI / 2); g.translate(at + T, 0, 0); }
      return g;
    };
    const shape = poly(THREE.Shape, outline);
    openings.forEach(o => shape.holes.push(poly(THREE.Path, o.pts)));
    mesh(place(new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false })), mat, parent);

    const normal = { front: [0, 1], back: [0, -1], right: [1, 0], left: [-1, 0] }[facing];
    openings.forEach(o => {
      const unit = new THREE.Group();
      const slab = (pts, depth, z, m, edges) => {
        const g = new THREE.ExtrudeGeometry(poly(THREE.Shape, pts), { depth, bevelEnabled: false });
        g.translate(0, 0, z);
        return mesh(place(g), m, unit, edges);
      };
      slab(o.pts, 0.08, 0.1, o.mat || M.glass, true);
      const xs = o.pts.map(p => p[0]), ys = o.pts.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      (o.v || []).forEach(f => {
        const x = lerp(x0, x1, f), top = o.top ? o.top(x) : y1;
        slab(rect(x - 0.045, x + 0.045, y0, top), 0.18, 0.05, M.frame, false);
      });
      (o.h || []).forEach(y => slab(rect(x0, x1, y - 0.045, y + 0.045), 0.18, 0.05, M.frame, false));
      unit.userData = { nx: normal[0], nz: normal[1] };
      windows.push(unit);
      parent.add(unit);
    });
  }

  // --- the house ---
  // Main gable: x -4..2, z -4.5..4.5. Garage wing: x 2..7, z -3.5..2.5.
  const EAVE = 4.4, RIDGE = 7.2, PITCH = (RIDGE - EAVE) / 3, WING = 3;
  const house = new THREE.Group();
  const model = new THREE.Group(); // recentred so it turns about its middle
  model.position.x = -1.5;
  house.add(model);
  scene.add(house);
  const layer = () => { const g = new THREE.Group(); model.add(g); return g; };
  const footings = layer(), floors = layer(), walls = layer(), roof = layer();

  // Foundations
  const strip = (x0, x1, z0, z1) => {
    box(x0 - 0.18, x1 + 0.18, -1.15, -0.85, z0 - 0.18, z1 + 0.18, M.concrete, footings);
    box(x0, x1, -0.85, -0.2, z0, z1, M.concrete, footings);
  };
  strip(-4, 2, 4.15, 4.5); strip(-4, 2, -4.5, -4.15);
  strip(-4, -3.65, -4.15, 4.15); strip(1.65, 2, -4.15, 4.15);
  strip(2, 7, 2.15, 2.5); strip(2, 7, -3.5, -3.15); strip(6.65, 7, -3.15, 2.15);
  M.garageSlab = M.slab.clone();
  box(-4, 2, -0.2, 0, -4.5, 4.5, M.slab, footings);
  box(2, 7, -0.2, 0, -3.5, 2.5, M.garageSlab, footings);
  box(-3.6, 1.7, -0.32, -0.1, 4.5, 6.1, M.slab, footings); // front terrace

  // Floors, partitions, stair
  box(-3.7, 1.7, 0, 0.12, -4.2, 4.2, M.floor, floors);
  const part = (x0, x1, z0, z1, h = 2.5) => box(x0, x1, 0.12, h, z0, z1, M.partition, floors);
  part(-3.7, -1.2, -0.9, -0.76); part(-0.1, 1.7, -0.9, -0.76);
  part(-1.1, -0.96, -4.2, -1.9); part(0.2, 1.7, -2.6, -2.46);
  part(-0.1, 0.04, 1.2, 4.2);
  for (let i = 0; i < 8; i++) box(0.75, 1.65, 0.12, 0.4 + i * 0.29, 0.75 - i * 0.2, 0.95 - i * 0.2, M.floor, floors);
  box(-3.1, -1.6, 0.12, 0.95, 0.4, 1.1, M.slab, floors); // kitchen island
  box(2.3, 6.7, 0, 0.06, -3.2, 2.2, M.slab, floors);
  part(4.4, 4.54, -3.2, -0.6, 2.4); part(2.3, 4.4, -0.74, -0.6, 2.4);

  // Exterior walls, windows, doors
  const gable = [[-4, 0], [2, 0], [2, EAVE], [-1, RIDGE], [-4, EAVE]];
  const gableTop = x => 6.15 - Math.abs(x + 1) * PITCH;
  const bigGlass = {
    pts: [[-3, 3], [1, 3], [1, gableTop(1)], [-1, gableTop(-1)], [-3, gableTop(-3)]],
    v: [0.25, 0.5, 0.75], top: gableTop,
  };
  wall('front', 4.5, gable, [
    { pts: rect(-3.4, -0.2, 0.12, 2.55), v: [0.333, 0.666] },
    { pts: rect(0.35, 1.4, 0.06, 2.4), mat: M.door },
    bigGlass,
  ], M.plaster, walls);
  wall('back', -4.5, gable, [
    { pts: rect(-3.2, -0.4, 0.12, 2.5), v: [0.5] },
    { pts: rect(-2.4, 0.4, 3.2, 4.7), v: [0.5] },
  ], M.plaster, walls);
  const side = rect(-4.22, 4.22, 0, EAVE);
  wall('left', -4, side, [
    { pts: rect(-3.2, -1.4, 0.9, 2.4), v: [0.5] }, { pts: rect(1, 3.4, 0.4, 2.4), v: [0.5] },
    { pts: rect(-2.6, -1.2, 3, 4), v: [0.5] }, { pts: rect(1.2, 3, 3, 4), v: [0.5] },
  ], M.plaster, walls);
  wall('right', 2, side, [
    { pts: rect(3, 3.8, 0.5, 2.5) },
    { pts: rect(-2.6, 1.6, 3.5, 4.1), v: [0.25, 0.5, 0.75] },
  ], M.plaster, walls);
  wall('front', 2.5, rect(2, 7, 0, WING), [
    { pts: rect(2.6, 5.4, 0.03, 2.4), mat: M.partition, h: [0.63, 1.22, 1.81] },
    { pts: rect(5.9, 6.5, 0.5, 2.4) },
  ], M.timber, walls);
  wall('back', -3.5, rect(2, 7, 0, WING), [{ pts: rect(3.2, 5.8, 1, 2.3), v: [0.5] }], M.timber, walls);
  wall('right', 7, rect(-3.22, 2.22, 0, WING), [
    { pts: rect(-2.5, 1.4, 1, 2.35), v: [0.333, 0.666] },
  ], M.timber, walls);
  box(0.1, 1.65, 2.62, 2.76, 4.5, 5.8, M.frame, walls); // entry canopy

  // Roof
  const OVER = 0.4, TH = 0.3;
  const drop = y => y - OVER * PITCH;
  const roofShape = poly(THREE.Shape, [
    [-4 - OVER, drop(EAVE)], [-1, RIDGE], [2 + OVER, drop(EAVE)],
    [2 + OVER, drop(EAVE) + TH], [-1, RIDGE + TH], [-4 - OVER, drop(EAVE) + TH],
  ]);
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 9.8, bevelEnabled: false });
  roofGeo.translate(0, 0, -4.9);
  mesh(roofGeo, M.roof, roof);
  const run = 3 + OVER, tilt = Math.atan(PITCH), slope = run / Math.cos(tilt);
  const onSlope = (dir, along, w, h, d, z, mat, edges) => {
    // dir 1 = right slope, -1 = left; along = 0 at the ridge, 1 at the eave
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateZ(-dir * tilt);
    g.translate(-1 + dir * run * along, RIDGE + TH - run * along * PITCH + h * 0.4, z);
    return mesh(g, mat, roof, edges);
  };
  for (let z = -4.6; z <= 4.61; z += 0.575) {
    onSlope(1, 0.5, slope, 0.07, 0.05, z, M.seam, false);
    onSlope(-1, 0.5, slope, 0.07, 0.05, z, M.seam, false);
  }
  onSlope(1, 0.42, 1.5, 0.16, 1.0, 2.0125, M.glass);
  onSlope(1, 0.42, 1.5, 0.16, 1.0, -0.2875, M.glass);
  box(-2.9, -2.1, 5.2, 8.1, -2.6, -1.7, M.plaster, roof);
  box(-3, -2, 8.1, 8.25, -2.7, -1.6, M.frame, roof);
  box(2.02, 7.3, WING, WING + 0.26, -3.8, 2.95, M.roof, roof);
  box(2.4, 6.95, WING + 0.26, WING + 0.31, -3.45, 2.6, M.seam, roof);

  // --- the drawing sheet ---
  const SHEET_Y = -2.9;
  const sheet = new THREE.Group();
  sheet.position.set(0, SHEET_Y, 0);
  house.add(sheet);
  const paper = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.06, 13.4), new THREE.MeshBasicMaterial({ color: 0x3745f0 }));
  paper.position.y = -0.04;
  sheet.add(paper);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(15.4, 13.4), new THREE.ShadowMaterial({ color: 0x060b5c, opacity: 0.42 }));
  shade.rotation.x = -Math.PI / 2;
  shade.position.y = 0.012;
  shade.receiveShadow = true;
  sheet.add(shade);

  // Every line on the plan: [x0, z0, x1, z1, thickness, brightness, start time]
  const L = [];
  const line = (x0, z0, x1, z1, w = 0.035, a = 1, t = 0) => L.push([x0 - 1.5, z0, x1 - 1.5, z1, w, a, t]);
  for (let x = -5; x <= 8; x++) line(x, -6.4, x, 6.4, 0.015, 0.28, Math.abs(x - 1.5) * 0.02);
  for (let z = -6; z <= 6; z++) line(-5.9, z, 8.9, z, 0.015, 0.28, Math.abs(z) * 0.02);
  const outline = (x0, x1, z0, z1, w, t) => {
    line(x0, z1, x1, z1, w, 1, t); line(x1, z1, x1, z0, w, 1, t + 0.06);
    line(x1, z0, x0, z0, w, 1, t + 0.12); line(x0, z0, x0, z1, w, 1, t + 0.18);
  };
  outline(-4, 2, -4.5, 4.5, 0.13, 0.15); outline(-3.72, 1.72, -4.22, 4.22, 0.04, 0.2);
  outline(2, 7, -3.5, 2.5, 0.13, 0.3); outline(2.28, 6.72, -3.22, 2.22, 0.04, 0.35);
  line(-3.7, -0.8, -1.2, -0.8, 0.09, 1, 0.45); line(-0.1, -0.8, 1.7, -0.8, 0.09, 1, 0.48);
  line(-1, -4.2, -1, -1.9, 0.09, 1, 0.5); line(0, 1.2, 0, 4.2, 0.09, 1, 0.52);
  line(4.45, -3.2, 4.45, -0.6, 0.09, 1, 0.55);
  // Dimension strings with end ticks
  const dim = (x0, z0, x1, z1, t) => {
    line(x0, z0, x1, z1, 0.03, 1, t);
    [[x0, z0], [x1, z1]].forEach(([x, z]) => line(x - 0.16, z + 0.16, x + 0.16, z - 0.16, 0.05, 1, t + 0.1));
  };
  dim(-4, 5.6, 2, 5.6, 0.4); dim(2, 5.6, 7, 5.6, 0.45);
  dim(8.2, 2.5, 8.2, -3.5, 0.5); dim(-5.2, 4.5, -5.2, -4.5, 0.5);

  const unit = new THREE.PlaneGeometry(1, 1);
  unit.rotateX(-Math.PI / 2);
  unit.translate(0.5, 0, 0);
  const plan = new THREE.InstancedMesh(unit, new THREE.MeshBasicMaterial({ color: 0xffffff }), L.length);
  plan.frustumCulled = false;
  const dummy = new THREE.Object3D(), tint = new THREE.Color(), base = new THREE.Color(0x3745f0), white = new THREE.Color(0xffffff);
  L.forEach((l, i) => plan.setColorAt(i, tint.copy(base).lerp(white, l[5])));
  sheet.add(plan);
  function drawPlan(t) {
    L.forEach(([x0, z0, x1, z1, w, a, at], i) => {
      const k = easeOut(at, at + 0.4, t);
      dummy.position.set(x0, a < 1 ? 0.002 : 0.007, z0);
      dummy.rotation.set(0, -Math.atan2(z1 - z0, x1 - x0), 0);
      dummy.scale.set(Math.max(0.0001, Math.hypot(x1 - x0, z1 - z0) * k), 1, k ? w : 0.0001);
      dummy.updateMatrix();
      plan.setMatrixAt(i, dummy.matrix);
    });
    plan.instanceMatrix.needsUpdate = true;
  }

  // --- callouts ---
  const corners = (x0, x1, y, z0, z1) => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
  const tag = (title, note, group, pts, phase) => {
    const el = document.createElement('div');
    el.className = 'cyclus-tag';
    const text = document.createElement('span'), b = document.createElement('b'), i = document.createElement('i');
    b.textContent = title; i.textContent = note;
    text.append(b, i); el.append(text);
    tagLayer.append(el);
    return { el, group, pts, phase, w: 0 };
  };
  const tags = [
    tag('Roof', 'Sheets A103, A300', roof, corners(2, 7.3, 3.1, -3.8, 2.95), 'takeoff'),
    tag('Exterior walls', 'Sheets A100, A001', walls, corners(2, 7, 1.6, -3.5, 2.5), 'takeoff'),
    tag('Floors', 'Sheets A300, A001', floors, corners(2.3, 6.7, 0, -3.2, 2.2), 'takeoff'),
    tag('Foundations', 'Open item to review', footings, corners(2, 7, -0.6, -3.5, 2.5), 'takeoff'),
    tag('Exterior walls', '2nd biggest cut', walls, corners(2, 7, 2, -3.5, 2.5), 'improve'),
    tag('Footings', 'Biggest cut', footings, corners(2, 7, -1, -3.5, 2.5), 'improve'),
  ];

  // --- layout: where the house sits in the frame ---
  let W = 0, H = 0, view;
  function resize() {
    const stage = canvas.parentElement;
    W = stage.clientWidth; H = stage.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    const pad = 75; // navbar
    if (W >= 992) {
      const left = section.querySelector('.cyclus-steps').getBoundingClientRect().right;
      view = { left, right: W - 12, cy: 0.5 + pad / 2 / H, h: 1 - (pad + 30) / H };
    }
    else {
      const copy = section.querySelector('.cyclus-stats').getBoundingClientRect();
      const top = copy.bottom - stage.getBoundingClientRect().top + 8;
      const bottom = reduced ? Math.min(H, top + W * 1.05) : H - section.querySelector('.cyclus-steps').offsetHeight - 24;
      view = { left: 4, right: W - 4, cy: (top + bottom) / 2 / H, h: Math.max(0.25, (bottom - top) / H) };
    }
    tags.forEach(t => { t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; });
    view.tag = Math.max(...tags.map(t => t.w)) + 8;
  }

  // --- dragging ---
  let dragYaw = 0, dragTarget = 0, lastX = null;
  canvas.addEventListener('pointerdown', e => {
    if (e.button) return;
    lastX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('is-dragging');
  });
  canvas.addEventListener('pointermove', e => {
    if (lastX === null) return;
    dragTarget += (e.clientX - lastX) * 0.008;
    lastX = e.clientX;
    if (reduced) { dragYaw = dragTarget; render(); }
  });
  const endDrag = () => { lastX = null; canvas.classList.remove('is-dragging'); };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  let px = 0, py = 0, tx = 0, ty = 0;
  if (!reduced && matchMedia('(hover: hover)').matches) {
    section.addEventListener('pointermove', e => {
      tx = e.clientX / innerWidth - 0.5;
      ty = e.clientY / innerHeight - 0.5;
    }, { passive: true });
  }

  // --- pose: everything is a function of intro time, scroll progress and clock ---
  const mint = new THREE.Color(0x35e0a1), mintSoft = new THREE.Color(0xa9f2d3);
  const c0 = { concrete: M.concrete.color.clone(), plaster: M.plaster.color.clone(), slab: M.slab.color.clone() };
  const v = new THREE.Vector3();
  let intro = reduced ? 1 : 0, p = progress(), clock = 0;

  function pose() {
    const out = smooth(0.2, 0.42, p) * (1 - smooth(0.62, 0.82, p));
    const swap = smooth(0.8, 0.93, p);

    // Intro: plan draws, then each layer arrives in building order
    if (intro < 1 || !pose.drawn) { drawPlan(intro * 2.4); pose.drawn = intro >= 1; }
    const rise = (g, a, b) => { const k = easeOut(a, b, intro); g.visible = k > 0; g.scale.y = Math.max(0.001, k); };
    rise(footings, 0.3, 0.55); rise(floors, 0.4, 0.65); rise(walls, 0.48, 0.8);
    const lid = easeOut(0.68, 1, intro);
    roof.visible = lid > 0;
    roof.scale.setScalar(Math.max(0.001, lerp(0.7, 1, lid)));
    const lift = easeOut(0.55, 1, intro);
    model.position.y = lerp(SHEET_Y + 1.15 * easeOut(0.3, 0.55, intro), 0, lift);

    const sway = (n) => reduced ? 0 : Math.sin(clock * 0.9 + n * 1.1) * 0.1 * out;
    footings.position.y = sway(0);
    floors.position.y = out * 1.7 + sway(1);
    walls.position.y = out * 4.9 + sway(2);
    roof.position.y = out * 7.4 + (1 - lid) * 5 + sway(3);
    windows.forEach((w, i) => {
      const k = easeOut(0.62 + (i % 6) * 0.03, 0.85 + (i % 6) * 0.03, intro);
      const d = out * 0.75 + (1 - k) * 1.6;
      w.visible = k > 0;
      w.position.set(w.userData.nx * d, 0, w.userData.nz * d);
    });

    M.concrete.color.copy(c0.concrete).lerp(mint, swap);
    M.plaster.color.copy(c0.plaster).lerp(mintSoft, swap * 0.85);
    M.timber.emissive.copy(mint).multiplyScalar(swap * 0.32); // tinting the brown map goes muddy
    M.garageSlab.color.copy(c0.slab).lerp(mintSoft, swap);

    const idle = reduced ? 0 : 1;
    house.rotation.y = -0.62 - smooth(0.15, 0.5, p) * 0.35 + smooth(0.6, 1, p) * 0.5
      + (1 - easeOut(0, 1, intro)) * 0.9 + Math.sin(clock * 0.35) * 0.1 * idle + px * 0.25 + dragYaw;
    house.position.y = Math.sin(clock * 0.8) * 0.16 * idle;
    house.rotation.z = Math.sin(clock * 0.55) * 0.012 * idle;

    // Pull back as the stack gets taller, and make room for callouts beside it
    const room = Math.max(smooth(0, 0.8, out), smooth(0.68, 0.88, p));
    const right = view.right - view.tag * room, width = (right - view.left) / W;
    const needH = lerp(17, 23.2, out), needW = lerp(20.4, 15.6, room), k = 2 * Math.tan(13 * Math.PI / 180);
    const dist = Math.max(needH / (view.h * k), needW / (width * camera.aspect * k));
    const pitch = lerp(0.42, 0.3, out) - swap * 0.12 + py * 0.12, mid = lerp(1.1, 5, out);
    camera.position.set(0, mid + Math.sin(pitch) * dist, Math.cos(pitch) * dist);
    camera.lookAt(0, mid, 0);
    camera.far = dist + 60;
    camera.setViewOffset(W, H, W / 2 - (view.left + right) / 2, (0.5 - view.cy) * H, W, H); // also updates the projection

    // Pin each callout to the rightmost visible corner of its layer
    scene.updateMatrixWorld();
    let below = null; // walk bottom to top so callouts never overlap
    [...tags].reverse().forEach(t => {
      const show = t.phase === 'takeoff' ? smooth(0.75, 1, out) : swap;
      t.el.style.opacity = show;
      if (!show) return;
      let sx = -1e9, sy = 0;
      t.pts.forEach(([x, y, z]) => {
        v.set(x, y, z).applyMatrix4(t.group.matrixWorld).project(camera);
        const X = (v.x + 1) / 2 * W;
        if (X > sx) { sx = X; sy = (1 - v.y) / 2 * H; }
      });
      if (below && below.phase === t.phase) sy = Math.min(sy, below.y - t.h - 4);
      below = { phase: t.phase, y: sy };
      const X = Math.min(sx + 8, W - t.w - 10);
      t.el.style.transform = `translate(${X.toFixed(1)}px, ${sy.toFixed(1)}px) translateY(-50%)`;
    });
  }
  function render() { pose(); renderer.render(scene, camera); }

  // --- loop, only while on screen ---
  let raf = 0, last = 0, seen = false;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    clock += dt;
    if (seen && intro < 1) intro = Math.min(1, intro + dt / 3.4);
    const follow = 1 - Math.exp(-dt * 7);
    p += (progress() - p) * follow;
    dragYaw += (dragTarget - dragYaw) * follow;
    px += (tx - px) * follow * 0.5;
    py += (ty - py) * follow * 0.5;
    render();
  }

  resize();
  render();
  canvas.classList.add('is-ready');
  new ResizeObserver(() => { resize(); render(); }).observe(canvas.parentElement);
  if (document.fonts) document.fonts.ready.then(() => { resize(); render(); });
  if (reduced) return;
  new IntersectionObserver(([e]) => {
    if (e.intersectionRatio > 0.35) seen = true;
    if (e.isIntersecting && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    if (!e.isIntersecting && raf) { cancelAnimationFrame(raf); raf = 0; }
  }, { threshold: [0, 0.36] }).observe(canvas.parentElement);
}
