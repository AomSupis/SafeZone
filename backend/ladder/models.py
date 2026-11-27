"""Typed data passed to notification adapters."""
from dataclasses import dataclass
from typing import Literal

Channel = Literal['line', 'call']
DeliveryStatus = Literal['pending', 'mock_recorded', 'sent', 'failed', 'skipped']

@dataclass(frozen=True)
class Recipient:
    id: str
    name: str
    relation: str
    channels: tuple[Channel, ...]
    line_user_id: str | None
    phone: str | None
    priority: int
    placeholder: bool

@dataclass(frozen=True)
class AlertMessage:
    incident_id: int
    patient_id: str
    kind: Channel
    text: str

@dataclass(frozen=True)
class DeliveryResult:
    status: DeliveryStatus
    detail: str
    provider_ref: str | None = None

DEFAULT_RECIPIENTS: tuple[Recipient, ...] = (
    Recipient('nok', 'Nok', 'daughter', ('line', 'call'), None, None, 1, True),
    Recipient('nam', 'Nam', 'daughter, lives with her', ('line',), None, None, 2, True),
)
