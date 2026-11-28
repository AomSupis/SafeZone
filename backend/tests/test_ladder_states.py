import pytest

from backend.ladder.states import TRANSITIONS, Event, IllegalTransition, State, allowed_events, transition


@pytest.mark.parametrize('state', list(State))
@pytest.mark.parametrize('event', list(Event))
def test_all_pairs(state, event):
    if (state, event) in TRANSITIONS:
        assert transition(state, event) == TRANSITIONS[state, event]
    else:
        with pytest.raises(IllegalTransition) as error:
            transition(state, event)
        assert (error.value.state, error.value.event) == (state, event)

def test_allowed_events():
    assert allowed_events(State.LINE_SENT) == [Event.REPLY, Event.CALL_TIMEOUT, Event.FOUND]
    assert allowed_events(State.REPLIED) == [Event.REPLY, Event.FOUND]
    assert allowed_events(State.CALLING) == [Event.REPLY, Event.FOUND]
    assert allowed_events(State.FOUND) == []


# Written out independently of TRANSITIONS so a wrong edit to the table fails here.
EXPECTED = {
    (State.LINE_SENT, Event.REPLY): State.REPLIED,
    (State.LINE_SENT, Event.CALL_TIMEOUT): State.CALLING,
    (State.LINE_SENT, Event.FOUND): State.FOUND,
    (State.REPLIED, Event.REPLY): State.REPLIED,
    (State.REPLIED, Event.FOUND): State.FOUND,
    (State.CALLING, Event.REPLY): State.REPLIED,
    (State.CALLING, Event.FOUND): State.FOUND,
}
ILLEGAL = [(State.REPLIED, Event.CALL_TIMEOUT), (State.CALLING, Event.CALL_TIMEOUT),
           (State.FOUND, Event.REPLY), (State.FOUND, Event.CALL_TIMEOUT), (State.FOUND, Event.FOUND)]


def test_table_is_exactly_the_agreed_ladder():
    assert dict(TRANSITIONS) == EXPECTED
    assert len(EXPECTED) + len(ILLEGAL) == len(State) * len(Event)


@pytest.mark.parametrize('state,event', ILLEGAL)
def test_illegal_transitions_raise(state, event):
    with pytest.raises(IllegalTransition, match=f'Cannot {event.value} an incident that is {state.value}'):
        transition(state, event)
