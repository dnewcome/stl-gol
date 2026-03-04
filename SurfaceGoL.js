/**
 * Game of Life running on the surface of a mesh.
 * Each triangle = one cell. Neighbors = triangles sharing an edge.
 * Standard GoL rules: survive with 2-3 neighbors, born with exactly 3.
 */
export class SurfaceGoL {
  constructor(geometry) {
    // Expects a non-indexed BufferGeometry (3 vertices per face)
    this.geometry = geometry;
    this.triCount = geometry.attributes.position.count / 3;
    this.cells = new Uint8Array(this.triCount);
    this.neighbors = this._buildAdjacency();
  }

  /**
   * Build adjacency by matching triangle edges.
   * Two triangles are neighbors if they share 2 vertices (by position).
   */
  _buildAdjacency() {
    const pos = geometry_positions(this.geometry);
    const SCALE = 10000; // precision for vertex key

    // Map from sorted edge key -> list of triangle indices
    const edgeMap = new Map();

    for (let i = 0; i < this.triCount; i++) {
      const vKeys = [];
      for (let j = 0; j < 3; j++) {
        const vi = i * 3 + j;
        const x = Math.round(pos[vi * 3 + 0] * SCALE);
        const y = Math.round(pos[vi * 3 + 1] * SCALE);
        const z = Math.round(pos[vi * 3 + 2] * SCALE);
        vKeys.push(`${x},${y},${z}`);
      }

      for (let e = 0; e < 3; e++) {
        const a = vKeys[e];
        const b = vKeys[(e + 1) % 3];
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (!edgeMap.has(key)) edgeMap.set(key, []);
        edgeMap.get(key).push(i);
      }
    }

    const neighbors = Array.from({ length: this.triCount }, () => []);
    for (const tris of edgeMap.values()) {
      // Triangles sharing this edge are all mutual neighbors
      for (let a = 0; a < tris.length; a++) {
        for (let b = a + 1; b < tris.length; b++) {
          neighbors[tris[a]].push(tris[b]);
          neighbors[tris[b]].push(tris[a]);
        }
      }
    }

    return neighbors;
  }

  randomize(density = 0.3) {
    for (let i = 0; i < this.triCount; i++) {
      this.cells[i] = Math.random() < density ? 1 : 0;
    }
  }

  step() {
    const next = new Uint8Array(this.triCount);
    for (let i = 0; i < this.triCount; i++) {
      const alive = this.cells[i];
      const nbrs = this.neighbors[i];
      let count = 0;
      for (let n = 0; n < nbrs.length; n++) count += this.cells[nbrs[n]];

      if (alive) {
        next[i] = (count === 2 || count === 3) ? 1 : 0;
      } else {
        next[i] = count === 3 ? 1 : 0;
      }
    }
    this.cells = next;
  }

  countAlive() {
    let n = 0;
    for (let i = 0; i < this.triCount; i++) n += this.cells[i];
    return n;
  }

  /**
   * Returns a Float32Array of vertex colors (3 floats per vertex, 3 verts per tri).
   * Alive cells = warm orange/white, dead cells = dark blue.
   */
  getVertexColors() {
    const colors = new Float32Array(this.triCount * 3 * 3);
    for (let i = 0; i < this.triCount; i++) {
      const alive = this.cells[i];
      // alive: bright warm color; dead: dim cool color
      const r = alive ? 1.0  : 0.04;
      const g = alive ? 0.55 : 0.04;
      const b = alive ? 0.05 : 0.15;
      for (let v = 0; v < 3; v++) {
        const idx = (i * 3 + v) * 3;
        colors[idx + 0] = r;
        colors[idx + 1] = g;
        colors[idx + 2] = b;
      }
    }
    return colors;
  }
}

// Helper: extract flat position array from BufferGeometry
function geometry_positions(geometry) {
  return geometry.attributes.position.array;
}
