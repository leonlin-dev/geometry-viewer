# Python Integration Guide

`geometry-viewer` can act as a live 3D display peripheral for Python or C++ geometric computing pipelines via either **JSON files** (drag-and-drop / directory bridge) or **WebSocket streaming** (`protocol` mode).

## 1. Exporting a Canonical v2 Scene Envelope

```python
import json

envelope = {
    "version": "2.0",
    "metadata": {
        "id": "demo_patch",
        "name": "Parametric Patch",
        "tags": ["nurbs:surface"]
    },
    "geometry": {
        "mesh": {
            "vertices": [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
            "indices": [0, 1, 2]
        }
    },
    "audit": {
        "metrics": {"max_error": 1e-12},
        "tolerances": {"fit_tol": 1e-6},
        "warnings": [],
        "errors": []
    }
}

with open("demo_patch.json", "w", encoding="utf-8") as f:
    json.dump(envelope, f, indent=2)
```

Validate any generated file or directory against the v2 contracts:

```bash
python -m contracts validate demo_patch.json
python -m contracts validate-dir path/to/manifest.json
```

## 2. Live WebSocket Push (`mode = "protocol"`)

1. Set `"mode": "protocol"` in `viewer.config.local.json` (or `viewer.config.json`).
2. Start the WS server (`npm run server`) and Vite frontend (`npm run dev`).
3. Connect your producer to `ws://127.0.0.1:8090/ingest?app_id=my-solver` and push `manifest` and `case` envelopes matching `contracts/protocol_v1.py`.
