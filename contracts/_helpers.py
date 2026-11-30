"""Domain-agnostic validation helpers for geometry-viewer contracts."""

from __future__ import annotations

from typing import Any, Iterable, Mapping

from ._errors import ContractError


def require(data: Any, *, key: str, path: str = "") -> Any:
    if not isinstance(data, Mapping):
        raise ContractError.at(path, f"expected object, got {type(data).__name__}",
                               code="TYPE_ERROR")
    if key not in data:
        raise ContractError.at(path, f"missing required key '{key}'",
                               code="MISSING_KEY")
    return data[key]


def require_str(data: Any, *, key: str, path: str = "") -> str:
    value = require(data, key=key, path=path)
    if not isinstance(value, str):
        raise ContractError.at(path,
            f"'{key}' must be str, got {type(value).__name__}",
            code="TYPE_ERROR")
    if not value:
        raise ContractError.at(path, f"'{key}' must be non-empty string",
                               code="EMPTY_STRING")
    return value


def require_list(data: Any, *, key: str, path: str = "",
                 min_len: int = 0, max_len: int | None = None) -> list:
    value = require(data, key=key, path=path)
    if not isinstance(value, list):
        raise ContractError.at(path,
            f"'{key}' must be list, got {type(value).__name__}",
            code="TYPE_ERROR")
    if len(value) < min_len:
        raise ContractError.at(
            path, f"'{key}' must have at least {min_len} items, got {len(value)}",
            code="LIST_TOO_SHORT")
    if max_len is not None and len(value) > max_len:
        raise ContractError.at(
            path, f"'{key}' must have at most {max_len} items, got {len(value)}",
            code="LIST_TOO_LONG")
    return value


def require_number(data: Any, *, key: str, path: str = "",
                   min_value: float | None = None,
                   max_value: float | None = None) -> float | int:
    value = require(data, key=key, path=path)
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        raise ContractError.at(path,
            f"'{key}' must be number, got {type(value).__name__}",
            code="TYPE_ERROR")
    if min_value is not None and value < min_value:
        raise ContractError.at(path,
            f"'{key}' must be >= {min_value}, got {value}",
            code="VALUE_OUT_OF_RANGE")
    if max_value is not None and value > max_value:
        raise ContractError.at(path,
            f"'{key}' must be <= {max_value}, got {value}",
            code="VALUE_OUT_OF_RANGE")
    return value


def require_enum(data: Any, allowed: Iterable[str], *,
                 key: str, path: str = "") -> str:
    value = require(data, key=key, path=path)
    if not isinstance(value, str):
        raise ContractError.at(path,
            f"'{key}' must be str, got {type(value).__name__}",
            code="TYPE_ERROR")
    allowed_set = set(allowed)
    if value not in allowed_set:
        allowed_list = ", ".join(sorted(allowed_set))
        raise ContractError.at(path,
            f"'{key}' must be one of [{allowed_list}], got '{value}'",
            code="ENUM_VIOLATION")
    return value


def require_dict(data: Any, *, key: str, path: str = "") -> dict:
    value = require(data, key=key, path=path)
    if not isinstance(value, Mapping):
        raise ContractError.at(path,
            f"'{key}' must be object, got {type(value).__name__}",
            code="TYPE_ERROR")
    return value


def optional_str(data: Any, *, key: str, path: str = "") -> str | None:
    if key not in data:
        return None
    return require_str(data, key=key, path=path)


def optional_dict(data: Any, *, key: str, path: str = "") -> dict | None:
    if key not in data:
        return None
    value = data[key]
    if not isinstance(value, Mapping):
        raise ContractError.at(path,
            f"'{key}' must be object, got {type(value).__name__}",
            code="TYPE_ERROR")
    return value


def optional_list(data: Any, *, key: str, path: str = "") -> list | None:
    if key not in data:
        return None
    value = data[key]
    if not isinstance(value, list):
        raise ContractError.at(path,
            f"'{key}' must be list, got {type(value).__name__}",
            code="TYPE_ERROR")
    return value
