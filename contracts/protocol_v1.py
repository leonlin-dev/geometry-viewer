"""WebSocket Push Protocol contract v1.0 (domain-agnostic)."""

from __future__ import annotations

from typing import Any

from ._errors import ContractError
from ._helpers import require_dict, require_list, require_str
from .envelope_v2 import validate_envelope_v2

PROTOCOL_V1 = "1.0"
VALID_TYPES = frozenset({"manifest", "case", "heartbeat", "close"})


def validate_message_v1(data: Any) -> None:
    schema_version = require_str(data, key="schema_version")
    if schema_version != PROTOCOL_V1:
        raise ContractError(
            f"protocol.schema_version must be {PROTOCOL_V1!r}, got {schema_version!r}",
            code="UNSUPPORTED_SCHEMA_VERSION",
        )
    msg_type = require_str(data, key="type")
    if msg_type not in VALID_TYPES:
        allowed = ", ".join(sorted(VALID_TYPES))
        raise ContractError(
            f"protocol.type must be one of [{allowed}], got '{msg_type}'",
            code="ENUM_VIOLATION",
        )
    app_id = require_str(data, key="app_id")
    if len(app_id) > 64:
        raise ContractError(
            f"protocol.app_id too long ({len(app_id)} chars, max 64)",
            code="APP_ID_TOO_LONG",
        )
    ts = require_str(data, key="ts")
    _validate_rfc3339(ts)
    payload = require_dict(data, key="payload")

    if msg_type == "manifest":
        _validate_manifest_payload(payload)
    elif msg_type == "case":
        _validate_case_payload(payload)
    elif msg_type == "close" and "reason" in payload:
        require_str(payload, key="reason")


def _validate_rfc3339(ts: str) -> None:
    if len(ts) < 20 or "T" not in ts:
        raise ContractError(f"protocol.ts must be RFC3339 (got {ts!r})", code="BAD_TIMESTAMP")
    if ts.endswith("Z"):
        return
    if ts[-6] in "+-" and ts[-5:].replace(":", "").isdigit():
        return
    raise ContractError(f"protocol.ts timezone offset malformed (got {ts!r})", code="BAD_TIMESTAMP")


def _validate_manifest_payload(payload: dict) -> None:
    cases = require_list(payload, key="cases", min_len=1)
    seen_ids: set[str] = set()
    for i, c in enumerate(cases):
        path = f"manifest.cases[{i}]"
        if not isinstance(c, dict):
            raise ContractError.at(path, "must be object", code="TYPE_ERROR")
        cid = require_str(c, key="id", path=path)
        if cid in seen_ids:
            raise ContractError.at(path, f"duplicate id {cid!r}", code="DUPLICATE_ID")
        seen_ids.add(cid)
        file_rel = require_str(c, key="file", path=path)
        if not file_rel.endswith(".json"):
            raise ContractError.at(path, f"file must end with '.json', got {file_rel!r}", code="BAD_FILE_EXT")
        require_str(c, key="name", path=path)
        require_list(c, key="tags", path=path, min_len=0, max_len=32)


def _validate_case_payload(payload: dict) -> None:
    file_rel = require_str(payload, key="file")
    if not file_rel.endswith(".json"):
        raise ContractError(f"case.file must end with '.json', got {file_rel!r}", code="BAD_FILE_EXT")
    require_str(payload, key="id")
    require_str(payload, key="name")
    require_list(payload, key="tags", min_len=0, max_len=32)
    case = require_dict(payload, key="case")
    validate_envelope_v2(case)
