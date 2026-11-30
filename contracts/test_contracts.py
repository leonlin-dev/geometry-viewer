"""Unit tests for geometry-viewer v2 contracts."""

from __future__ import annotations

import unittest

from contracts import (
    ContractError,
    validate_envelope_v2,
    validate_manifest_v2,
    validate_message_v1,
)


def _valid_envelope() -> dict:
    return {
        "version": "2.0",
        "metadata": {
            "id": "demo_case",
            "name": "Demo Case",
            "tags": ["surface:nurbs", "frames:rmf"],
        },
        "geometry": {
            "mesh": {
                "vertices": [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
                "normals": [0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0],
                "indices": [0, 1, 2],
            },
            "frames": {
                "type": "RMF",
                "stations": [
                    {
                        "u": 0.0,
                        "origin": [0.0, 0.0, 0.0],
                        "tangent": [0.0, 0.0, 1.0],
                        "normal": [1.0, 0.0, 0.0],
                        "binormal": [0.0, 1.0, 0.0],
                    }
                ],
            },
        },
        "audit": {
            "metrics": {"max_error": 1e-12},
            "tolerances": {"fit_tol": 1e-6},
            "warnings": [],
            "errors": [],
        },
    }


class ContractsV2Test(unittest.TestCase):
    def test_valid_envelope_passes(self) -> None:
        validate_envelope_v2(_valid_envelope())

    def test_bad_mesh_length_fails(self) -> None:
        env = _valid_envelope()
        env["geometry"]["mesh"]["vertices"] = [0.0, 1.0]
        with self.assertRaises(ContractError):
            validate_envelope_v2(env)

    def test_valid_manifest_passes(self) -> None:
        manifest = {
            "schema_version": "2.0",
            "count": 1,
            "cases": [
                {
                    "id": "demo_case",
                    "name": "Demo Case",
                    "file": "demo_case.json",
                    "tags": ["mesh"],
                }
            ],
        }
        validate_manifest_v2(manifest)

    def test_protocol_case_message_passes(self) -> None:
        msg = {
            "schema_version": "1.0",
            "type": "case",
            "app_id": "solver-a",
            "ts": "2026-11-30T12:00:00Z",
            "payload": {
                "file": "demo_case.json",
                "id": "demo_case",
                "name": "Demo Case",
                "tags": ["mesh"],
                "case": _valid_envelope(),
            },
        }
        validate_message_v1(msg)


if __name__ == "__main__":
    unittest.main()
