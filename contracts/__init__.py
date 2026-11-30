"""Generic data contract validators for geometry-viewer (v2.0)."""

from ._errors import ContractError
from .envelope_v2 import ENVELOPE_V2, validate_envelope_v2
from .manifest_v2 import MANIFEST_V2, validate_manifest_v2
from .protocol_v1 import PROTOCOL_V1, validate_message_v1

PACKAGE_VERSION = "2.0"

__all__ = [
    "ContractError",
    "PACKAGE_VERSION",
    "ENVELOPE_V2",
    "MANIFEST_V2",
    "PROTOCOL_V1",
    "validate_envelope_v2",
    "validate_manifest_v2",
    "validate_message_v1",
]
