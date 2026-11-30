# Contributing to Geometry Viewer

## Development Setup

```bash
npm install
npm run dev
```

## Verification Checklist

All pull requests should pass:

```bash
npm run lint
npm test
npm run build
python -m unittest contracts.test_contracts
python -m contracts validate-dir sample-data/manifest.json
```

## Design Guardrails

- Keep `src/core/`, `src/protocol/`, `src/workspace/`, `src/ui/`, and `src/panels/` strictly domain-agnostic.
- Never hardcode solver-specific profiles, dataset paths, or proprietary error tables inside `geometry-viewer`; expose extension hooks instead.
- Any change to `schema/v2/scene_envelope.json` must stay synchronized with `contracts/envelope_v2.py` and `src/protocol/CanonicalSceneModel.js`.
