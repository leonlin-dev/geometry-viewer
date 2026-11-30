# Geometry Viewer

> **Domain-agnostic Web 3D observability, debugging, and multi-solver visualization platform for geometric computing and CAD/CAM kernels.**

---

## Key Capabilities

- **Lightweight & Fast**: Vanilla ES Modules + Three.js + Tweakpane (`npm run dev` starts in < 1s).
- **Standard Geometric Primitives**: Triangular meshes, rational/non-rational NURBS curves & surfaces, control nets, moving frame fields (`RMF` / `Frenet` / `Custom`), scalar field colormaps, and singularity markers.
- **Pluggable Micro-Kernel Architecture**: Register custom data adapters (`AdapterRegistry`), Three.js overlay render plugins (`Viewer3D.registerLayer`), workspace tabs (`WorkspaceManager.registerPanel`), and diagnostic error catalogs without touching the core engine.
- **Multi-Source & Multi-Solver Workflow**:
  - **Drag & Drop**: Drop any `.json` scene envelope or `.stp` / `.step` file directly into the browser.
  - **Directory Bridge**: Configure multiple solver/kernel output directories in `viewer.config.json` (plus gitignored `viewer.config.local.json`) and switch across variants while keeping the active case ID aligned.
  - **WebSocket Push Protocol**: Stream live solver snapshots from Python/C++ processes (`npm run server` in `protocol` mode).

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server (opens with built-in neutral samples + mock fixtures)
npm run dev
```

Open `http://localhost:3000/` in your browser. Switch between **Sample Gallery** and **Mock Fixtures** in the top-right bar, or drag-and-drop any `.json` or `.stp` file onto the viewport.

### Running Tests, Lint, and Contract Validators

```bash
npm run lint
npm test
npm run build
python -m unittest contracts.test_contracts
python -m contracts validate-dir sample-data/manifest.json
```

---

## Embedding `geometry-viewer` in Your App

Domain-specific solvers or test suites can depend on `geometry-viewer` as an npm package and register custom adapters, overlay render plugins, and workspace tabs:

```js
import { createGeometryViewerApp } from 'geometry-viewer';
import 'geometry-viewer/styles/viewer.css';

createGeometryViewerApp({
  title: 'My Solver Inspector',
  variantLabel: 'Backend:',
  adapters: [new MyCustomAdapter()],
  renderPlugins: [myOverlayPlugin],
  panelPresets: [(workspace) => workspace.registerPanel(myPanelDef)],
  errorCatalog: MY_ERROR_CODES
});
```

And in `vite.config.js`:

```js
import { defineConfig } from 'vite';
import { geometryViewerVitePlugin } from 'geometry-viewer/vite';

export default defineConfig({
  plugins: [
    geometryViewerVitePlugin({
      recordExtensions: ['.solver-a.json', '.json'],
      manifestStrategy: 'merge_disk'
    })
  ]
});
```

---

## Documentation Index

- [ARCHITECTURE.md](./ARCHITECTURE.md) — 5-layer micro-kernel architecture and extension APIs
- [doc/spec.md](./doc/spec.md) — Canonical Scene Envelope v2.0 & Manifest v2.0 specification
- [PYTHON_INTEGRATION.md](./PYTHON_INTEGRATION.md) — Exporting scenes and streaming via WebSocket from Python
- [CONTRIBUTING.md](./CONTRIBUTING.md) — Development workflow, testing, and contract gates
