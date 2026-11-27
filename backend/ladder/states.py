"""Pure incident state transitions."""
from collections.abc import Mapping
from enum import Enum


class State(str, Enum):
    LINE_SENT = 'line_sent'
    REPLIED = 'replied'
    CALLING = 'calling'
    FOUND = 'found'

class Event(str, Enum):
    REPLY = 'reply'
    CALL_TIMEOUT = 'call_timeout'
    FOUND = 'found'

TRANSITIONS: Mapping[tuple[State, Event], State] = {
    (State.LINE_SENT, Event.REPLY): State.REPLIED,
    (State.LINE_SENT, Event.CALL_TIMEOUT): State.CALLING,
    (State.LINE_SENT, Event.FOUND): State.FOUND,
    (State.REPLIED, Event.REPLY): State.REPLIED,
    (State.REPLIED, Event.FOUND): State.FOUND,
    (State.CALLING, Event.REPLY): State.REPLIED,
    (State.CALLING, Event.FOUND): State.FOUND,
}

class IllegalTransition(Exception):
    def __init__(self, state: State, event: Event) -> None:
        self.state, self.event = state, event
        super().__init__(f'Cannot {event.value} an incident that is {state.value}')

def transition(state: State, event: Event) -> State:
    try:
        return TRANSITIONS[state, event]
    except KeyError:
        raise IllegalTransition(state, event) from None

def allowed_events(state: State) -> list[Event]:
    return [event for event in Event if (state, event) in TRANSITIONS]
