# Canonical Scene Envelope Specification (v2.0)

## 1. Envelope Structure

See [schema/v2/scene_envelope.json](../schema/v2/scene_envelope.json) for the authoritative JSON Schema.

Top-level keys:
- `version`: `"2.0"` (also accepts `"2.0-alpha"` and `"1.0"`).
- `metadata`: `{ id, name, description, source, author, timestamp, tags }`.
- `geometry`:
  - `mesh`: `{ vertices, normals, indices, colors }` (flat numeric arrays).
  - `nurbs`: `{ curves: [...], surfaces: [...], support_surfaces: [...] }`.
  - `frames`: `{ type: "RMF" | "Frenet" | "Custom", stations: [{ u, origin, tangent, normal, binormal }] }`.
  - `scalar_field`: `{ name, colormap, range: [min, max], values }`.
  - `debugMarkers`: `{ singularities }`.
  - `layers`: optional array of declarative overlay layers `{ id, label, visible, color, points, polylines }`.
- `audit`: `{ metrics, tolerances, warnings, errors }`.
- `extensions`: opaque app-specific payload object forwarded to registered plugins.

## 2. Manifest Format

A directory manifest may be either a JSON array of case entries or an object:

```json
{
  "schema_version": "2.0",
  "count": 1,
  "cases": [
    {
      "id": "parametric_surface_demo",
      "name": "Parametric Bicubic NURBS Patch",
      "file": "parametric_surface_demo.json",
      "tags": ["nurbs:surface"]
    }
  ]
}
```
