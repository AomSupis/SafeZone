"""The seam for the real LINE client: SAFEZONE_LINE_NOTIFIER=line_bot.adapter:make_notifier.

Factories return adapters whose send returns DeliveryResult and never raises; map
provider failures to 'failed'. Adapters are called outside the DB lock.
"""
import importlib
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Protocol, cast

from .models import AlertMessage, Channel, DeliveryResult, Recipient


class Notifier(Protocol):
    channel: Channel
    def send(self, recipient: Recipient, message: AlertMessage) -> DeliveryResult: ...

class MockLineNotifier:
    channel: Channel = 'line'
    def __init__(self) -> None:
        self.sent: list[tuple[Recipient, AlertMessage]] = []
    def send(self, recipient: Recipient, message: AlertMessage) -> DeliveryResult:
        self.sent.append((recipient, message))
        return DeliveryResult('mock_recorded', 'mock, nothing was sent')

class MockCallNotifier:
    channel: Channel = 'call'
    def __init__(self) -> None:
        self.sent: list[tuple[Recipient, AlertMessage]] = []
    def send(self, recipient: Recipient, message: AlertMessage) -> DeliveryResult:
        self.sent.append((recipient, message))
        return DeliveryResult('mock_recorded', 'mock, nothing was dialled')

@dataclass(frozen=True)
class Notifiers:
    line: Notifier
    call: Notifier

def load_notifiers(env: Mapping[str, str] = os.environ) -> Notifiers:
    def load(channel: Channel) -> Notifier:
        value = env.get(f'SAFEZONE_{channel.upper()}_NOTIFIER', '')
        if value in ('', 'mock'):
            return MockLineNotifier() if channel == 'line' else MockCallNotifier()
        if not re.fullmatch(r'[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*:[A-Za-z_]\w*', value):
            raise ValueError('Invalid notifier factory')
        module, factory = value.split(':')
        adapter: object = getattr(importlib.import_module(module), factory)()
        if getattr(adapter, 'channel', None) != channel or not callable(getattr(adapter, 'send', None)):
            raise ValueError('Notifier channel mismatch')
        return cast(Notifier, adapter)
    return Notifiers(load('line'), load('call'))
