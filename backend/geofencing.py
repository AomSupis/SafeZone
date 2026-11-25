"""Pure geographical rules; no ML or clinical risk probabilities."""
from math import asin, cos, hypot, radians, sin, sqrt

EARTH_RADIUS_M = 6_371_000


def distance_m(lat1, lon1, lat2, lon2):
    a = sin(radians(lat2 - lat1) / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(radians(lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * asin(sqrt(min(1, max(0, a))))


def _local_xy(lat0, lon0, lat, lon):
    """Metres east/north of (lat0, lon0) on a local tangent plane; fine for neighbourhood-sized zones."""
    dlon = (lon - lon0 + 540) % 360 - 180
    x = radians(dlon) * EARTH_RADIUS_M * cos(radians(lat0))
    y = radians(lat - lat0) * EARTH_RADIUS_M
    return x, y


def polygon_edge_distance_m(latitude, longitude, points):
    """Signed distance from the reading to the polygon edge: negative inside, positive outside."""
    xy = [_local_xy(latitude, longitude, lat, lon) for lat, lon in points]
    inside = False
    nearest = float('inf')
    for (x1, y1), (x2, y2) in zip(xy, xy[1:] + xy[:1]):
        # Ray cast along +x from the origin (the reading).
        if (y1 > 0) != (y2 > 0) and x1 + (0 - y1) * (x2 - x1) / (y2 - y1) > 0:
            inside = not inside
        dx, dy = x2 - x1, y2 - y1
        length2 = dx * dx + dy * dy
        t = 0 if length2 == 0 else max(0, min(1, -(x1 * dx + y1 * dy) / length2))
        nearest = min(nearest, hypot(x1 + t * dx, y1 + t * dy))
    return -nearest if inside else nearest


def zone_edge_distance_m(latitude, longitude, zone):
    """(distance to the zone's reference point, signed distance to its edge)."""
    if zone.get('shape') == 'polygon':
        points = zone['points']
        lat_c = sum(p[0] for p in points) / len(points)
        lon_c = sum(p[1] for p in points) / len(points)
        return distance_m(latitude, longitude, lat_c, lon_c), polygon_edge_distance_m(latitude, longitude, points)
    distance = distance_m(latitude, longitude, zone['latitude'], zone['longitude'])
    return distance, distance - zone['radius_m']


def assess(latitude, longitude, accuracy_m, zones, previous_state=None):
    details = []
    for zone in zones:
        distance, edge = zone_edge_distance_m(latitude, longitude, zone)
        # The whole accuracy circle must sit on one side of the edge to decide.
        state = 'inside' if edge + accuracy_m <= 0 else 'outside' if edge - accuracy_m > 0 else 'uncertain'
        details.append({**zone, 'distance_m': round(distance, 2), 'edge_distance_m': round(edge, 2), 'state': state})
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
            'reasons': [reasons[state]], 'crossing': crossing, 'zones': details, 'model_version': 'geofence-rules-v2'}
