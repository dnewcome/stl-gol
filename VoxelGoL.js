import * as THREE from 'three';

/**
 * 3D Game of Life inside the volume of an STL mesh.
 * Uses ray casting to determine which voxels are inside the mesh,
 * then runs a 3D variant of GoL with 26 neighbors.
 *
 * Rules (based on "Amorphis" 3D variant):
 *   Survive: 4-5 live neighbors
 *   Born:    exactly 5 live neighbors
 *
 * Usage:
 *   const gol = await VoxelGoL.create(geometry, resolution, onProgress);
 */
export class VoxelGoL {
  constructor() {
    this.surviveLow = 4;
    this.surviveHigh = 5;
    this.bornLow = 5;
    this.bornHigh = 5;
  }

  static async create(geometry, resolution = 35, onProgress = null) {
    const gol = new VoxelGoL();
    gol._setupDimensions(geometry, resolution);
    await gol._computeInside(geometry, onProgress);
    gol.cells = new Uint8Array(gol.totalCells);
    return gol;
  }

  _setupDimensions(geometry, resolution) {
    geometry.computeBoundingBox();
    const bbox = geometry.boundingBox.clone();
    this.bbox = bbox;
    this.resolution = resolution;

    const size = new THREE.Vector3();
    bbox.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);
    this.voxelSize = maxDim / resolution;

    // Grid dimensions with 1-cell padding on each side
    this.nx = Math.ceil(size.x / this.voxelSize) + 2;
    this.ny = Math.ceil(size.y / this.voxelSize) + 2;
    this.nz = Math.ceil(size.z / this.voxelSize) + 2;
    this.totalCells = this.nx * this.ny * this.nz;
  }

  idx(x, y, z) {
    return x + y * this.nx + z * this.nx * this.ny;
  }

  voxelCenter(x, y, z) {
    return new THREE.Vector3(
      this.bbox.min.x + (x + 0.5) * this.voxelSize,
      this.bbox.min.y + (y + 0.5) * this.voxelSize,
      this.bbox.min.z + (z + 0.5) * this.voxelSize
    );
  }

  /**
   * Determine inside/outside using ray casting along X axis.
   * For each (y, z) column, cast one ray and collect all intersection X positions.
   * Voxels between even/odd intersection pairs are inside.
   * Yields to the event loop every few rows so the UI can update.
   */
  async _computeInside(geometry, onProgress) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.updateMatrixWorld(true);

    const raycaster = new THREE.Raycaster();
    const dir = new THREE.Vector3(1, 0, 0);
    const inside = new Uint8Array(this.totalCells);
    const YIELD_EVERY = 4; // yield every N z-slices

    for (let z = 0; z < this.nz; z++) {
      for (let y = 0; y < this.ny; y++) {
        const worldY = this.bbox.min.y + (y + 0.5) * this.voxelSize;
        const worldZ = this.bbox.min.z + (z + 0.5) * this.voxelSize;

        const origin = new THREE.Vector3(
          this.bbox.min.x - this.voxelSize * 2,
          worldY,
          worldZ
        );
        raycaster.set(origin, dir);
        const hits = raycaster.intersectObject(mesh, false);

        // Sort hit X positions
        const hitXs = hits.map(h => h.point.x).sort((a, b) => a - b);

        for (let x = 0; x < this.nx; x++) {
          const worldX = this.bbox.min.x + (x + 0.5) * this.voxelSize;
          let leftCount = 0;
          for (const hx of hitXs) {
            if (hx < worldX) leftCount++;
          }
          inside[this.idx(x, y, z)] = leftCount % 2 === 1 ? 1 : 0;
        }
      }

      // Yield to browser every YIELD_EVERY slices
      if (z % YIELD_EVERY === 0) {
        const pct = Math.round((z / this.nz) * 100);
        onProgress?.(`Building voxel grid... ${pct}%`);
        await new Promise(r => setTimeout(r, 0));
      }
    }

    this.inside = inside;

    // Count interior voxels
    this.interiorCount = 0;
    for (let i = 0; i < this.totalCells; i++) {
      if (inside[i]) this.interiorCount++;
    }
  }

  randomize(density = 0.3) {
    for (let i = 0; i < this.totalCells; i++) {
      this.cells[i] = this.inside[i] && Math.random() < density ? 1 : 0;
    }
  }

  step() {
    const next = new Uint8Array(this.totalCells);

    for (let z = 1; z < this.nz - 1; z++) {
      for (let y = 1; y < this.ny - 1; y++) {
        for (let x = 1; x < this.nx - 1; x++) {
          const i = this.idx(x, y, z);
          if (!this.inside[i]) continue;

          // Count live neighbors in 3x3x3 cube (26 neighbors)
          let count = 0;
          for (let dz = -1; dz <= 1; dz++) {
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0 && dz === 0) continue;
                count += this.cells[this.idx(x + dx, y + dy, z + dz)];
              }
            }
          }

          const alive = this.cells[i];
          if (alive) {
            next[i] = (count >= this.surviveLow && count <= this.surviveHigh) ? 1 : 0;
          } else {
            next[i] = (count >= this.bornLow && count <= this.bornHigh) ? 1 : 0;
          }
        }
      }
    }

    this.cells = next;
  }

  countAlive() {
    let n = 0;
    for (let i = 0; i < this.totalCells; i++) n += this.cells[i];
    return n;
  }

  /**
   * Returns positions of all alive voxels as a Float32Array of [x,y,z] triplets.
   */
  getAliveVoxels() {
    const positions = [];
    for (let z = 0; z < this.nz; z++) {
      for (let y = 0; y < this.ny; y++) {
        for (let x = 0; x < this.nx; x++) {
          if (this.cells[this.idx(x, y, z)]) {
            const c = this.voxelCenter(x, y, z);
            positions.push(c.x, c.y, c.z);
          }
        }
      }
    }
    return new Float32Array(positions);
  }
}
