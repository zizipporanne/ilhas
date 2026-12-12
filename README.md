# Ilhas

Ilhas is a web project for the Florianópolis region in Brazil. It displays 3D terrain and a living island simulation.

The terrain uses a retro 8-bit tile-map style. It uses a limited color palette and small pixel patterns.

## Architecture

The project separates simulation, rendering, shared assets, and sector data.

### Simulation

`src/simulation/world.js` creates and updates the simulation state. It manages people, families, cultures, religions, and events.

The module also provides `simulateTick` and `triggerDisaster`. These functions update the simulation state.

### Rendering

`src/main.js` creates the Three.js scene. It connects the simulation, terrain, camera, controls, and sector loading.

`src/utils/terrain.js` creates the terrain mesh and its texture. It uses elevation data to set the terrain height and color.

`src/utils/pixelShader.js` pixelates the final image. It maps colors to a limited palette of six colors.

The terrain texture uses repeating 8 × 8 pixel patterns. `NearestFilter` keeps the pixel edges clear.

The shader does not use heavy 1-bit screen noise. Vegetation uses `InstancedMesh` to render many model copies.

### Sector loading

`src/utils/sectors.js` provides `SectorManager`. The manager loads and unloads sectors based on camera distance.

The manager loads a sector when the camera enters `loadRadius`. The manager unloads a sector when the camera leaves `unloadRadius`.

The gap between these distances provides hysteresis. It reduces repeated loading near a sector boundary.

When the manager unloads a sector, it removes the sector group from the scene. It then calls `.dispose()` on the group's geometries, materials, and textures.

### Shared assets and events

`src/registry/gameRegistry.js` provides `GameRegistry` and `AssetRegistry`. `GameRegistry` stores creatures, disasters, vegetation, and sectors.

The event system provides `on`, `off`, and `emit`. Modules can listen for events and remove listeners.

The event system supports modular extensions. Extensions can use registered assets and events to connect to the application.

### Sector data

`public/assets/data/sectors/catalog.json` stores sector positions and loading distances. The catalog also names each sector's data files.

The sector data uses GeoJSON files for buildings, vegetation, and hydrography. `SectorManager` loads these files as the camera moves.

## Run the project

### Requirements

- Node.js 18 or later
- npm
- Git
- Git LFS for large assets in `_sources/`

### Install and start

1. Clone the repository.

   ```bash
   git clone https://github.com/zizipporanne/ilhas.git
   ```

2. Open the project directory.

   ```bash
   cd ilhas
   ```

3. Install the project dependencies.

   ```bash
   npm install
   ```

4. Start the development server.

   ```bash
   npm run dev
   ```

### Build and preview

Run the production build.

```bash
npm run build
```

Start the production preview.

```bash
npm run preview
```

## Main technologies

- Node.js runs the development tools.
- Vite builds and serves the web project.
- Three.js renders the 3D scene.
- Git LFS stores large assets.
