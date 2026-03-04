# 3D Game of Life

A static web app that runs Conway's Game of Life constrained by a 3D shape. Upload any STL file and watch life evolve on its surface or inside its volume.

## Modes

### Surface
Each triangle of the mesh is a cell. Two triangles are neighbors if they share an edge. Standard 2D GoL rules apply:
- Survive with 2 or 3 live neighbors
- Born with exactly 3 live neighbors

### Voxel
The mesh volume is voxelized and GoL runs in 3D. Uses the "Amorphis" 3D variant with 26-neighbor rules:
- Survive with 4–5 live neighbors
- Born with exactly 5 live neighbors

The interior is determined by ray casting — one ray per column along the X axis, counting mesh intersections. This requires a watertight STL for accurate results.

## Usage

Serve the directory with any static file server, e.g.:

```bash
python3 -m http.server 8765
```

Then open `http://localhost:8765` in a browser.

### Controls

| Action | UI | Keyboard |
|--------|-----|----------|
| Play / Pause | Play button | Space |
| Single step | Step button | S or → |
| Randomize | Reset button | R |
| Load shape | Drop STL / browse | — |
| Default shape | "Use Default Shape" | — |

Sliders control simulation speed (1–30 gen/s), initial cell density, and voxel grid resolution.

## Files

```
index.html     UI layout and importmap
main.js        Three.js scene, orchestration, event handlers
SurfaceGoL.js  Surface mode — GoL on mesh triangles
VoxelGoL.js    Voxel mode — 3D GoL inside mesh volume
```

## Dependencies

Loaded from CDN via importmap — no build step required.

- [Three.js r160](https://threejs.org/) — 3D rendering, STL loading, OrbitControls

## Notes

- Voxel grid build time scales with resolution³. Keep resolution below ~50 for interactive performance.
- Surface mode neighbor counts vary by mesh topology — some triangles may have 0 or many neighbors depending on the geometry.
- The default shape is a subdivided icosahedron (~1280 triangles).
- 3D GoL rules can be tuned via `gol.setRules({ surviveLow, surviveHigh, bornLow, bornHigh })` in `main.js`.
