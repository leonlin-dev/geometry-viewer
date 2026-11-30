"""Generic Manifest contract v2.0 (domain-agnostic)."""

from __future__ import annotations

from typing import Any

from ._errors import ContractError
from ._helpers import optional_list, optional_str, require_list, require_number, require_str

MANIFEST_V2 = "2.0"


def validate_manifest_v2(data: Any) -> None:
    """Validate either a v2 manifest envelope or a flat array of case entries."""
    if isinstance(data, list):
        cases = data
    elif isinstance(data, dict):
        if "schema_version" in data:
            sv = require_str(data, key="schema_version")
            if sv not in ("1.0", "2.0"):
                raise ContractError(f"unsupported manifest schema_version {sv!r}", code="UNSUPPORTED_SCHEMA_VERSION")
        if "count" in data:
            count = require_number(data, key="count", min_value=0)
            cases = require_list(data, key="cases", min_len=0)
            if count != len(cases):
                raise ContractError(f"manifest.count ({count}) != len(cases) ({len(cases)})", code="COUNT_MISMATCH")
        else:
            cases = require_list(data, key="cases", min_len=0)
    else:
        raise ContractError("manifest must be a JSON object or array", code="TYPE_ERROR")

    seen_ids: set[str] = set()
    for i, entry in enumerate(cases):
        _validate_entry(entry, index=i, seen_ids=seen_ids)


def _validate_entry(entry: Any, *, index: int, seen_ids: set[str]) -> None:
    path = f"cases[{index}]"
    if not isinstance(entry, dict):
        raise ContractError.at(path, "must be object", code="TYPE_ERROR")
    cid = require_str(entry, key="id", path=path)
    if cid in seen_ids:
        raise ContractError.at(path, f"duplicate case id {cid!r}", code="DUPLICATE_ID")
    seen_ids.add(cid)

    file_rel = require_str(entry, key="file", path=path)
    if not file_rel.endswith(".json"):
        raise ContractError.at(path, f"file must end with '.json', got {file_rel!r}", code="BAD_FILE_EXT")
    if "\\" in file_rel or file_rel.startswith("/"):
        raise ContractError.at(path, f"file must be a relative posix path, got {file_rel!r}", code="BAD_FILE_PATH")

    require_str(entry, key="name", path=path)
    tags = optional_list(entry, key="tags", path=path)
    if tags is not None:
        for k, t in enumerate(tags):
            if not isinstance(t, str) or not t:
                raise ContractError.at(f"{path}.tags[{k}]", "tag must be non-empty str", code="TYPE_ERROR")
    optional_str(entry, key="version", path=path)
