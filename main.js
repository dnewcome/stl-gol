import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { SurfaceGoL } from './SurfaceGoL.js';
import { VoxelGoL } from './VoxelGoL.js';

// ── State ──────────────────────────────────────────────────────────────────

const state = {
  mode: 'surface',       // 'surface' | 'voxel'
  playing: false,
  generation: 0,
  speed: 5,              // generations per second
  density: 0.3,
  resolution: 35,
  gol: null,             // SurfaceGoL | VoxelGoL instance
  geometry: null,        // current BufferGeometry
  lastStepTime: 0,
};

// ── Three.js setup ─────────────────────────────────────────────────────────

const canvas = document.getElementById('canvas');
const container = document.getElementById('canvas-container');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x0a0a0f);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 1000);
camera.position.set(0, 0, 3);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

// Lighting
const ambient = new THREE.AmbientLight(0xffffff, 0.3);
scene.add(ambient);
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(1, 2, 3);
scene.add(dirLight);

// Mesh objects managed per-mode
let surfaceMesh = null;  // THREE.Mesh with vertex colors
let voxelMesh = null;    // THREE.InstancedMesh

// FPS tracking
let fpsFrames = 0;
let fpsLast = performance.now();

// ── Resize ─────────────────────────────────────────────────────────────────

function onResize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

// ── Default geometry: icosphere-like (subdivided icosahedron) ──────────────

function makeDefaultGeometry() {
  // Use IcosahedronGeometry with detail for more faces, then convert to non-indexed
  const geo = new THREE.IcosahedronGeometry(1.0, 3); // detail=3 → 1280 triangles
  return geo.toNonIndexed();
}

// ── STL loading ────────────────────────────────────────────────────────────

function loadSTLBuffer(buffer) {
  const loader = new STLLoader();
  const geo = loader.parse(buffer);
  // STLLoader returns non-indexed geometry already, but ensure it
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;

  // Center and normalize scale first
  nonIndexed.center();
  nonIndexed.computeBoundingBox();
  const size = new THREE.Vector3();
  nonIndexed.boundingBox.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim > 0) {
    nonIndexed.scale(2 / maxDim, 2 / maxDim, 2 / maxDim);
    nonIndexed.computeBoundingBox();
  }

  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

// ── Scene management ───────────────────────────────────────────────────────

function clearScene() {
  if (surfaceMesh) {
    scene.remove(surfaceMesh);
    surfaceMesh.geometry.dispose();
    surfaceMesh.material.dispose();
    surfaceMesh = null;
  }
  if (voxelMesh) {
    scene.remove(voxelMesh);
    voxelMesh.geometry.dispose();
    voxelMesh.material.dispose();
    voxelMesh = null;
  }
}

// ── Surface mode ───────────────────────────────────────────────────────────

function initSurfaceMode(geometry) {
  clearScene();

  const gol = new SurfaceGoL(geometry);
  gol.randomize(state.density);
  state.gol = gol;
  state.generation = 0;

  // Create geometry with vertex colors
  const renderGeo = geometry.clone();
  const colors = gol.getVertexColors();
  renderGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  surfaceMesh = new THREE.Mesh(renderGeo, mat);
  scene.add(surfaceMesh);

  setStatus(`Surface mode: ${gol.triCount.toLocaleString()} cells`, 'ok');
  updateStats();
}

function updateSurfaceColors() {
  if (!surfaceMesh || !state.gol) return;
  const colors = state.gol.getVertexColors();
  const attr = surfaceMesh.geometry.attributes.color;
  attr.array.set(colors);
  attr.needsUpdate = true;
}

// ── Voxel mode ─────────────────────────────────────────────────────────────

const BOX_GEO = new THREE.BoxGeometry(1, 1, 1);

async function initVoxelMode(geometry) {
  clearScene();
  showLoading('Building voxel grid...');

  // Run in next frame to allow UI update
  await new Promise(r => setTimeout(r, 50));

  try {
    const gol = await VoxelGoL.create(
      geometry,
      state.resolution,
      (msg) => setLoadingText(msg)
    );
    gol.randomize(state.density);
    state.gol = gol;
    state.generation = 0;

    buildVoxelMesh(gol);
    setStatus(
      `Voxel mode: ${gol.interiorCount.toLocaleString()} interior voxels ` +
      `(${gol.nx}×${gol.ny}×${gol.nz} grid)`,
      'ok'
    );
    updateStats();
  } catch (err) {
    setStatus(`Error: ${err.message}`, 'error');
    console.error(err);
  } finally {
    hideLoading();
  }
}

function buildVoxelMesh(gol) {
  if (voxelMesh) {
    scene.remove(voxelMesh);
    voxelMesh.geometry.dispose();
    voxelMesh.material.dispose();
  }

  const maxVoxels = Math.max(gol.interiorCount, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xff8822 });
  voxelMesh = new THREE.InstancedMesh(BOX_GEO, mat, maxVoxels);
  voxelMesh.count = 0;
  scene.add(voxelMesh);

  updateVoxelInstances();
}

function updateVoxelInstances() {
  if (!voxelMesh || !state.gol) return;
  const gol = state.gol;
  const vs = gol.voxelSize;
  const mat4 = new THREE.Matrix4();
  const scale = new THREE.Matrix4().makeScale(vs * 0.92, vs * 0.92, vs * 0.92);

  let count = 0;
  for (let z = 0; z < gol.nz; z++) {
    for (let y = 0; y < gol.ny; y++) {
      for (let x = 0; x < gol.nx; x++) {
        const i = gol.idx(x, y, z);
        if (!gol.cells[i]) continue;

        const c = gol.voxelCenter(x, y, z);
        mat4.makeTranslation(c.x, c.y, c.z);
        mat4.multiply(scale);
        voxelMesh.setMatrixAt(count, mat4);

        // Color alive voxels by height for visual interest
        const t = (c.y - gol.bbox.min.y) / (gol.bbox.max.y - gol.bbox.min.y);
        voxelMesh.setColorAt(count, new THREE.Color().setHSL(0.08 + t * 0.15, 0.9, 0.55));
        count++;
      }
    }
  }

  voxelMesh.count = count;
  voxelMesh.instanceMatrix.needsUpdate = true;
  if (voxelMesh.instanceColor) voxelMesh.instanceColor.needsUpdate = true;
}

// ── Simulation step ────────────────────────────────────────────────────────

function stepSimulation() {
  if (!state.gol) return;
  state.gol.step();
  state.generation++;

  if (state.mode === 'surface') {
    updateSurfaceColors();
  } else {
    updateVoxelInstances();
  }

  updateStats();
}

// ── Stats ──────────────────────────────────────────────────────────────────

function updateStats() {
  document.getElementById('stat-gen').textContent = state.generation.toLocaleString();
  if (state.gol) {
    const alive = state.gol.countAlive();
    const total = state.mode === 'surface'
      ? state.gol.triCount
      : state.gol.interiorCount;
    document.getElementById('stat-alive').textContent = alive.toLocaleString();
    document.getElementById('stat-cells').textContent = total.toLocaleString();
  }
}

// ── Animation loop ─────────────────────────────────────────────────────────

function animate(now) {
  requestAnimationFrame(animate);

  // FPS counter
  fpsFrames++;
  if (now - fpsLast >= 1000) {
    document.getElementById('stat-fps').textContent = fpsFrames;
    fpsFrames = 0;
    fpsLast = now;
  }

  // Step simulation at requested speed
  if (state.playing && state.gol) {
    const interval = 1000 / state.speed;
    if (now - state.lastStepTime >= interval) {
      stepSimulation();
      state.lastStepTime = now;
    }
  }

  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);

// ── UI helpers ─────────────────────────────────────────────────────────────

function setStatus(msg, cls = '') {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className = cls;
}

function showLoading(msg = 'Processing...') {
  document.getElementById('loading-text').textContent = msg;
  document.getElementById('loading-overlay').classList.add('visible');
}

function setLoadingText(msg) {
  document.getElementById('loading-text').textContent = msg;
}

function hideLoading() {
  document.getElementById('loading-overlay').classList.remove('visible');
}

function setPlaying(val) {
  state.playing = val;
  document.getElementById('btn-play').textContent = val ? '⏸ Pause' : '▶ Play';
  document.getElementById('btn-play').className = val ? 'primary' : '';
}

async function loadGeometry(geo) {
  state.geometry = geo;
  if (state.mode === 'surface') {
    initSurfaceMode(geo);
  } else {
    await initVoxelMode(geo);
  }
}

async function switchMode(mode) {
  if (mode === state.mode) return;
  setPlaying(false);
  state.mode = mode;

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  document.getElementById('voxel-options').style.display =
    mode === 'voxel' ? 'flex' : 'none';

  const rulesInfo = document.getElementById('rules-info');
  if (mode === 'surface') {
    rulesInfo.innerHTML = '<b>Surface:</b> GoL on mesh triangles. Each triangle is a cell; neighbors share an edge.';
  } else {
    rulesInfo.innerHTML = '<b>Voxel:</b> 3D GoL inside the mesh volume. 26-neighbor rules. Survive: 4-5, Born: 5.';
  }

  if (state.geometry) {
    await loadGeometry(state.geometry);
  }
}

// ── Event handlers ─────────────────────────────────────────────────────────

// Mode toggle
document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => switchMode(btn.dataset.mode));
});

// File upload
const uploadArea = document.getElementById('upload-area');
const fileInput = document.getElementById('file-input');

uploadArea.addEventListener('click', () => fileInput.click());
uploadArea.addEventListener('dragover', e => {
  e.preventDefault();
  uploadArea.style.borderColor = '#6666ff';
});
uploadArea.addEventListener('dragleave', () => {
  uploadArea.style.borderColor = '';
});
uploadArea.addEventListener('drop', e => {
  e.preventDefault();
  uploadArea.style.borderColor = '';
  const file = e.dataTransfer.files[0];
  if (file) handleFile(file);
});
fileInput.addEventListener('change', e => {
  if (e.target.files[0]) handleFile(e.target.files[0]);
});

function handleFile(file) {
  if (!file.name.toLowerCase().endsWith('.stl')) {
    setStatus('Please upload an STL file.', 'error');
    return;
  }

  const reader = new FileReader();
  reader.onload = async (e) => {
    showLoading('Parsing STL...');
    await new Promise(r => setTimeout(r, 20));
    try {
      const geo = loadSTLBuffer(e.target.result);
      uploadArea.innerHTML = `<div>✓ ${file.name}</div><div style="font-size:10px;margin-top:4px;">${(file.size / 1024).toFixed(1)} KB</div>`;
      uploadArea.classList.add('has-file');
      hideLoading();
      await loadGeometry(geo);
    } catch (err) {
      hideLoading();
      setStatus(`Failed to load STL: ${err.message}`, 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

// Default shape
document.getElementById('btn-default').addEventListener('click', async () => {
  uploadArea.innerHTML = '<div>Drop STL here</div><div style="font-size:10px;margin-top:4px;">or click to browse</div><input type="file" id="file-input" accept=".stl">';
  uploadArea.classList.remove('has-file');
  // Re-attach click listener to new file input
  document.getElementById('file-input')?.addEventListener('change', e => {
    if (e.target.files[0]) handleFile(e.target.files[0]);
  });

  const geo = makeDefaultGeometry();
  await loadGeometry(geo);
});

// Play/Pause
document.getElementById('btn-play').addEventListener('click', () => {
  if (!state.gol) {
    setStatus('Load a shape first.', 'error');
    return;
  }
  setPlaying(!state.playing);
  state.lastStepTime = performance.now();
});

// Step
document.getElementById('btn-step').addEventListener('click', () => {
  if (!state.gol) {
    setStatus('Load a shape first.', 'error');
    return;
  }
  stepSimulation();
});

// Reset
document.getElementById('btn-reset').addEventListener('click', () => {
  if (!state.gol) return;
  setPlaying(false);
  state.gol.randomize(state.density);
  state.generation = 0;
  if (state.mode === 'surface') {
    updateSurfaceColors();
  } else {
    updateVoxelInstances();
  }
  updateStats();
});

// Speed
const speedSlider = document.getElementById('speed-slider');
speedSlider.addEventListener('input', () => {
  state.speed = parseInt(speedSlider.value);
  document.getElementById('speed-val').textContent = `${state.speed} gen/s`;
});

// Density
const densitySlider = document.getElementById('density-slider');
densitySlider.addEventListener('input', () => {
  state.density = parseInt(densitySlider.value) / 100;
  document.getElementById('density-val').textContent = `${densitySlider.value}%`;
});

// Resolution
const resSlider = document.getElementById('res-slider');
resSlider.addEventListener('input', () => {
  state.resolution = parseInt(resSlider.value);
  document.getElementById('res-val').textContent = state.resolution;
});

// Rebuild voxel grid
document.getElementById('btn-rebuild').addEventListener('click', async () => {
  if (!state.geometry) return;
  setPlaying(false);
  await initVoxelMode(state.geometry);
});

// ── Keyboard shortcuts ─────────────────────────────────────────────────────

window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === ' ') {
    e.preventDefault();
    document.getElementById('btn-play').click();
  } else if (e.key === 'ArrowRight' || e.key === 's') {
    document.getElementById('btn-step').click();
  } else if (e.key === 'r') {
    document.getElementById('btn-reset').click();
  }
});

// ── Boot ───────────────────────────────────────────────────────────────────

// Auto-load default shape on start
(async () => {
  const geo = makeDefaultGeometry();
  await loadGeometry(geo);
})();
