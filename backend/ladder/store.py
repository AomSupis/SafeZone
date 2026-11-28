"""SQL storage for the ladder."""
import json
import sqlite3

from .models import DEFAULT_RECIPIENTS, Recipient


def create_tables(db: sqlite3.Connection) -> None:
    db.execute("""CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT NOT NULL,
        alert_id INTEGER NOT NULL UNIQUE REFERENCES alerts(id), opened_at TEXT NOT NULL, status TEXT NOT NULL,
        found_at TEXT, found_by TEXT, state TEXT NOT NULL DEFAULT 'line_sent')""")
    db.execute('''CREATE TABLE IF NOT EXISTS incident_steps (id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id INTEGER NOT NULL REFERENCES incidents(id), kind TEXT NOT NULL, at TEXT NOT NULL,
        delivery TEXT, note TEXT NOT NULL, "by" TEXT)''')
    if 'state' not in {row['name'] for row in db.execute('PRAGMA table_info(incidents)')}:
        db.execute("ALTER TABLE incidents ADD COLUMN state TEXT NOT NULL DEFAULT 'line_sent'")
        db.execute("""UPDATE incidents SET state=CASE WHEN status='found' THEN 'found'
          WHEN EXISTS (SELECT 1 FROM incident_steps s WHERE s.incident_id=incidents.id AND s.kind='reply') THEN 'replied'
          WHEN EXISTS (SELECT 1 FROM incident_steps s WHERE s.incident_id=incidents.id AND s.kind='call') THEN 'calling'
          ELSE 'line_sent' END""")
    db.execute('''CREATE TABLE IF NOT EXISTS recipients (patient_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
        relation TEXT NOT NULL, channels_json TEXT NOT NULL, line_user_id TEXT, phone TEXT, priority INTEGER NOT NULL,
        PRIMARY KEY(patient_id, id))''')
    db.execute('''CREATE TABLE IF NOT EXISTS incident_deliveries (id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id INTEGER NOT NULL REFERENCES incidents(id), step_id INTEGER NOT NULL REFERENCES incident_steps(id),
        recipient_id TEXT NOT NULL, recipient_name TEXT NOT NULL, channel TEXT NOT NULL, status TEXT NOT NULL,
        detail TEXT NOT NULL, provider_ref TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)''')

def recipients(db: sqlite3.Connection, patient_id: str) -> tuple[Recipient, ...]:
    rows = db.execute('SELECT * FROM recipients WHERE patient_id=? ORDER BY priority, id', (patient_id,)).fetchall()
    return tuple(Recipient(r['id'], r['name'], r['relation'], tuple(json.loads(r['channels_json'])),
                           r['line_user_id'], r['phone'], r['priority'], False) for r in rows) or DEFAULT_RECIPIENTS
