"""CLI entry point for geometry-viewer contract validators."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from . import PACKAGE_VERSION
from ._errors import ContractError
from .envelope_v2 import ENVELOPE_V2, validate_envelope_v2
from .manifest_v2 import MANIFEST_V2, validate_manifest_v2


def _read_json(path: Path) -> Any:
    try:
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    except json.JSONDecodeError as e:
        raise ContractError(f"invalid JSON: {e}", code="JSON_PARSE_ERROR", path=str(path))


def _classify(data: Any) -> str | None:
    if isinstance(data, list) or (isinstance(data, dict) and "cases" in data):
        return "manifest"
    if isinstance(data, dict) and "geometry" in data:
        return "envelope"
    return None


def cmd_validate(path: str) -> int:
    p = Path(path)
    data = _read_json(p)
    kind = _classify(data)
    if kind == "manifest":
        validator = validate_manifest_v2
    elif kind == "envelope":
        validator = validate_envelope_v2
    else:
        print(f"FAIL: {path}: unrecognised manifest or scene envelope", file=sys.stderr)
        return 2
    try:
        validator(data)
    except ContractError as e:
        print(f"FAIL: {e}", file=sys.stderr)
        return 1
    print(f"OK:   {path} ({kind})")
    return 0


def cmd_validate_dir(manifest_path: str) -> int:
    p = Path(manifest_path)
    data = _read_json(p)
    try:
        validate_manifest_v2(data)
    except ContractError as e:
        print(f"FAIL: manifest {p}: {e}", file=sys.stderr)
        return 1
    cases = data if isinstance(data, list) else data.get("cases", [])
    base = p.parent
    passed = 0
    failed = 0
    for c in cases:
        case_path = base / c["file"]
        if not case_path.exists():
            print(f"FAIL: case file not found: {case_path}", file=sys.stderr)
            failed += 1
            continue
        cdata = _read_json(case_path)
        try:
            validate_envelope_v2(cdata)
        except ContractError as e:
            print(f"FAIL: {case_path}: {e}", file=sys.stderr)
            failed += 1
            continue
        print(f"OK:   {case_path}")
        passed += 1
    print(f"\nSummary: {passed} passed, {failed} failed ({len(cases)} total)")
    return 0 if failed == 0 else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="contracts", description="geometry-viewer data contract validators")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_validate = sub.add_parser("validate", help="validate a single JSON file")
    p_validate.add_argument("path")
    p_validate_dir = sub.add_parser("validate-dir", help="validate manifest and all referenced envelopes")
    p_validate_dir.add_argument("manifest")
    sub.add_parser("schema-version", help="print schema versions")
    args = parser.parse_args(argv)
    if args.cmd == "validate":
        return cmd_validate(args.path)
    if args.cmd == "validate-dir":
        return cmd_validate_dir(args.manifest)
    print(f"contracts package v{PACKAGE_VERSION} (envelope={ENVELOPE_V2}, manifest={MANIFEST_V2})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
