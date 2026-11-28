import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock

import pytest

from backend.ladder import service, store
from backend.ladder.models import DEFAULT_RECIPIENTS, AlertMessage
from backend.ladder.notifier import MockCallNotifier, MockLineNotifier, Notifiers, load_notifiers


def make_line():
    return MockLineNotifier()

def test_mocks_and_loading():
    message = AlertMessage(1, 'p', 'line', 'test')
    line, call = MockLineNotifier(), MockCallNotifier()
    assert line.send(DEFAULT_RECIPIENTS[0], message).detail == 'mock, nothing was sent'
    assert call.send(DEFAULT_RECIPIENTS[0], message).detail == 'mock, nothing was dialled'
    assert line.sent == [(DEFAULT_RECIPIENTS[0], message)]
    assert call.sent == [(DEFAULT_RECIPIENTS[0], message)]
    assert line.send(DEFAULT_RECIPIENTS[0], message).status == 'mock_recorded'
    for env in ({}, {'SAFEZONE_LINE_NOTIFIER': '', 'SAFEZONE_CALL_NOTIFIER': ''}):
        assert isinstance(load_notifiers(env).line, MockLineNotifier)
        assert isinstance(load_notifiers(env).call, MockCallNotifier)
    assert isinstance(load_notifiers({'SAFEZONE_LINE_NOTIFIER': __name__ + ':make_line'}).line, MockLineNotifier)
    with pytest.raises(ValueError):
        load_notifiers({'SAFEZONE_CALL_NOTIFIER': __name__ + ':make_line'})
    with pytest.raises(ValueError):
        load_notifiers({'SAFEZONE_LINE_NOTIFIER': 'garbage'})

def test_failure_and_no_legacy_import(tmp_path):
    path = tmp_path / 'db'
    @contextmanager
    def connect():
        db = sqlite3.connect(path)
        db.row_factory = sqlite3.Row
        try:
            yield db
        finally:
            db.close()
    with connect() as db:
        db.execute('CREATE TABLE alerts (id INTEGER PRIMARY KEY, patient_id TEXT, timestamp TEXT, acknowledged_at TEXT)')
        store.create_tables(db)
        service.open_for_exit(db, 'p', 1, datetime.now(timezone.utc))
        db.commit()
    class Broken:
        channel = 'line'
        def send(self, recipient, message):
            raise RuntimeError('secret')
    assert service.dispatch_pending(connect, Lock(), Notifiers(Broken(), MockCallNotifier()), lambda: datetime.now(timezone.utc)) == 2
    with connect() as db:
        assert [(r['status'], r['detail']) for r in db.execute('SELECT * FROM incident_deliveries')] == [('failed', 'RuntimeError')] * 2
    for path in (Path(__file__).parents[1] / 'ladder').glob('*.py'):
        assert 'line_' + 'notify' not in path.read_text()
