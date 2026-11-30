# Geometry Viewer Architecture

`geometry-viewer` follows a strict 5-layer micro-kernel architecture designed to separate **domain-agnostic 3D visualization** from **application-specific algorithm inspectors**.

```
┌────────────────────────────────────────────────────────────────────────┐
│         Host App / Domain Plugins (e.g. Custom Solver Presets)         │
│  • Custom Adapters   • Render Plugins   • Workspace Tabs   • Config    │
├────────────────────────────────────────────────────────────────────────┤
│  Layer 3: Workspace & UI Engine                                        │
│  • WorkspaceManager  • StateStore  • UIController  • Variant Switcher  │
│  • AuditPanel        • FramesInspectorPanel                            │
├────────────────────────────────────────────────────────────────────────┤
│  Layer 2: Ingestion & Bridge Hub                                       │
│  • AdapterRegistry   • CanonicalV2Adapter  • DragDropHandler           │
│  • STPImporter       • Vite Directory Bridge • WebSocket Protocol      │
├────────────────────────────────────────────────────────────────────────┤
│  Layer 1: Canonical Geometry Protocol                                  │
│  • CanonicalSceneModel (mesh, nurbs, frames, scalarField, layers, ...) │
│  • schema/v2/scene_envelope.json & contracts/                          │
├────────────────────────────────────────────────────────────────────────┤
│  Layer 0: Core Rendering Engine                                        │
│  • Viewer3D (Three.js viewport, bbox centering, layer manager, dispose)│
│  • PrimitiveFactory (NURBS, Line2, clouds, sprites, frame triads)      │
└────────────────────────────────────────────────────────────────────────┘
```

## Extension Points

1. **Adapters (`AdapterRegistry`)**: Subclass `BaseAdapter` (`canAdapt`, `adapt`, `renderToViewer`, `generateInfoHtml`, `normalizeManifest`) to map proprietary formats into `CanonicalSceneModel`.
2. **Custom Overlay Layers (`Viewer3D.registerLayer`)**: Render plugins construct Three.js groups using `PrimitiveFactory` helpers and register them under named layer keys (`setLayerVisibility`, automatic world-offset centering, and automatic disposal on case change).
3. **Workspace Panels (`WorkspaceManager.registerPanel`)**: Register declarative tabs `{ id, title, containerId, isApplicable(sceneModel), mount(container, store, ctx) }`.
4. **Configuration Overlay (`viewer.config.json` + `viewer.config.local.json`)**: Tracked neutral profiles live in `viewer.config.json`; machine-local or private solver paths live in gitignored `viewer.config.local.json` and are merged automatically by `config/loader.js`.
5. **Multi-Variant Alignment**: Multiple directory profiles are rendered dynamically as top-bar variant buttons. Switching variants preserves the active case by matching canonical `id` or normalized filename stem (`normalizeCaseStem`).
