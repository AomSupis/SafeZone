"""Sample data for the Health tab mock (Whoop / Apple Watch). Not from any device; connectors are roadmap.

Deterministic per patient (seeded by patient_id) so the demo shows the same week on every load.
Which metrics matter and their thresholds are for the team's health lead to confirm.
"""
import hashlib
import random
from datetime import datetime, timedelta, timezone
from typing import Any

SOURCES: list[dict[str, str]] = [
    {'id': 'whoop', 'name': 'Whoop', 'status': 'roadmap'},
    {'id': 'apple_watch', 'name': 'Apple Watch', 'status': 'roadmap', 'note': 'Needs a native iOS app (HealthKit)'},
]
LABEL = 'Sample data, not from a real device'
THRESHOLDS_NOTE = "Thresholds to be confirmed by the team's health lead"
METRICS: list[tuple[str, str]] = [('steps', 'steps'), ('resting_hr', 'bpm'), ('sleep_h', 'hours'), ('hrv_ms', 'ms')]


def sample(patient_id: str, now: datetime) -> dict[str, Any]:
    rng = random.Random(int.from_bytes(hashlib.sha256(patient_id.encode()).digest(), 'big'))
    today = now.astimezone(timezone.utc).date()
    days = [{'date': (today - timedelta(days=6 - i)).isoformat(), 'steps': rng.randint(1500, 7000),
             'resting_hr': rng.randint(58, 78), 'sleep_h': rng.randint(50, 85) / 10,
             'hrv_ms': rng.randint(20, 55)} for i in range(7)]
    return {'patient_id': patient_id, 'sample': True, 'label': LABEL,
            'sources': SOURCES, 'metrics': [{'key': k, 'unit': u} for k, u in METRICS],
            'days': days, 'thresholds_note': "Thresholds to be confirmed by the team's health lead"}
