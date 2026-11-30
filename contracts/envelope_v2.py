"""Canonical Scene Envelope contract v2.0 (domain-agnostic)."""

from __future__ import annotations

from typing import Any

from ._errors import ContractError
from ._helpers import (
    optional_dict, optional_list, optional_str,
    require_dict, require_enum, require_list, require_number, require_str,
)

ENVELOPE_V2 = "2.0"
VALID_VERSIONS = frozenset({"2.0", "2.0-alpha", "1.0"})
VALID_FRAME_TYPES = frozenset({"RMF", "Frenet", "Custom"})


def validate_envelope_v2(data: Any) -> None:
    """Validate a canonical scene envelope v2 payload."""
    if not isinstance(data, dict):
        raise ContractError("envelope must be a JSON object", code="TYPE_ERROR")

    require_enum(data, VALID_VERSIONS, key="version")

    meta = optional_dict(data, key="metadata")
    if meta is not None:
        tags = optional_list(meta, key="tags", path="metadata")
        if tags is not None:
            for idx, t in enumerate(tags):
                if not isinstance(t, str) or not t:
                    raise ContractError.at(f"metadata.tags[{idx}]", "must be non-empty str", code="TYPE_ERROR")

    geom = require_dict(data, key="geometry")
    mesh = optional_dict(geom, key="mesh", path="geometry")
    if mesh is not None:
        _validate_mesh(mesh, path="geometry.mesh")

    nurbs = optional_dict(geom, key="nurbs", path="geometry")
    if nurbs is not None:
        _validate_nurbs(nurbs, path="geometry.nurbs")

    frames = optional_dict(geom, key="frames", path="geometry")
    if frames is not None:
        _validate_frames(frames, path="geometry.frames")

    scalar_field = optional_dict(geom, key="scalar_field", path="geometry")
    if scalar_field is not None:
        require_list(scalar_field, key="values", path="geometry.scalar_field", min_len=1)

    audit = optional_dict(data, key="audit")
    if audit is not None:
        optional_dict(audit, key="metrics", path="audit")
        optional_dict(audit, key="tolerances", path="audit")
        optional_list(audit, key="warnings", path="audit")
        optional_list(audit, key="errors", path="audit")


def _validate_mesh(mesh: dict, *, path: str) -> None:
    verts = optional_list(mesh, key="vertices", path=path)
    if verts is not None and len(verts) % 3 != 0:
        raise ContractError.at(path, f"vertices length {len(verts)} must be divisible by 3", code="BAD_LENGTH")
    normals = optional_list(mesh, key="normals", path=path)
    if normals is not None and len(normals) % 3 != 0:
        raise ContractError.at(path, f"normals length {len(normals)} must be divisible by 3", code="BAD_LENGTH")
    indices = optional_list(mesh, key="indices", path=path)
    if indices is not None and len(indices) % 3 != 0:
        raise ContractError.at(path, f"indices length {len(indices)} must be divisible by 3", code="BAD_LENGTH")


def _validate_nurbs(nurbs: dict, *, path: str) -> None:
    curves = optional_list(nurbs, key="curves", path=path)
    if curves is not None:
        for i, c in enumerate(curves):
            cp = f"{path}.curves[{i}]"
            if not isinstance(c, dict):
                raise ContractError.at(cp, "must be object", code="TYPE_ERROR")
            require_number(c, key="degree", path=cp, min_value=1)
            require_list(c, key="knots", path=cp, min_len=2)
            require_list(c, key="control_points", path=cp, min_len=1)
            optional_str(c, key="label", path=cp)

    surfaces = optional_list(nurbs, key="surfaces", path=path)
    if surfaces is not None:
        for i, s in enumerate(surfaces):
            sp = f"{path}.surfaces[{i}]"
            if not isinstance(s, dict):
                raise ContractError.at(sp, "must be object", code="TYPE_ERROR")
            require_number(s, key="degree_u", path=sp, min_value=1)
            require_number(s, key="degree_v", path=sp, min_value=1)
            require_list(s, key="knots_u", path=sp, min_len=2)
            require_list(s, key="knots_v", path=sp, min_len=2)
            require_list(s, key="control_points", path=sp, min_len=1)
            optional_str(s, key="label", path=sp)


def _validate_frames(frames: dict, *, path: str) -> None:
    if "type" in frames:
        require_enum(frames, VALID_FRAME_TYPES, key="type", path=path)
    stations = require_list(frames, key="stations", path=path, min_len=1)
    for i, st in enumerate(stations):
        sp = f"{path}.stations[{i}]"
        if not isinstance(st, dict):
            raise ContractError.at(sp, "must be object", code="TYPE_ERROR")
        require_number(st, key="u", path=sp)
        for vec_key in ("origin", "tangent", "normal", "binormal"):
            vec = require_list(st, key=vec_key, path=sp, min_len=3, max_len=3)
            for k, val in enumerate(vec):
                if not isinstance(val, (int, float)) or isinstance(val, bool):
                    raise ContractError.at(f"{sp}.{vec_key}[{k}]", "must be number", code="TYPE_ERROR")
