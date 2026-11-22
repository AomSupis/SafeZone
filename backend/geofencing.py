"""Pure geographical rules; no ML or clinical risk probabilities."""
from math import asin, cos, radians, sin, sqrt

EARTH_RADIUS_M = 6_371_000


def distance_m(lat1, lon1, lat2, lon2):
    a = sin(radians(lat2 - lat1) / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(radians(lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * asin(sqrt(min(1, max(0, a))))


def assess(latitude, longitude, accuracy_m, zones, previous_state=None):
    details = []
    for zone in zones:
        distance = distance_m(latitude, longitude, zone['latitude'], zone['longitude'])
        state = ('inside' if distance + accuracy_m <= zone['radius_m'] else
                 'outside' if distance - accuracy_m > zone['radius_m'] else 'uncertain')
        details.append({**zone, 'distance_m': round(distance, 2), 'state': state})
    state = ('unconfigured' if not details else 'inside' if any(z['state'] == 'inside' for z in details)
             else 'outside' if all(z['state'] == 'outside' for z in details) else 'uncertain')
    crossing = None
    if previous_state == 'inside' and state == 'outside':
        crossing = 'exit'
    elif previous_state == 'outside' and state == 'inside':
        crossing = 'entry'
    reasons = {
        'inside': 'GPS reading is inside at least one configured safe zone, accounting for reported accuracy.',
        'outside': 'GPS reading is outside all configured safe zones, accounting for reported accuracy. Caregiver review suggested; this alone is not an emergency.',
        'uncertain': 'Reported GPS accuracy overlaps a safe-zone boundary; zone membership is uncertain.',
        'unconfigured': 'No safe zones are configured for this patient; location risk cannot be assessed.',
    }
    return {'geofence_state': state, 'risk_level': {'inside': 'LOW', 'outside': 'REVIEW'}.get(state, 'UNKNOWN'),
            'reasons': [reasons[state]], 'crossing': crossing, 'zones': details, 'model_version': 'geofence-rules-v1'}
