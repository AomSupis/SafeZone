"""Send simulated GPS samples to the API. No real patient data."""
import argparse
import json
import math
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from random import Random

# Illustrative downtown London walk, not a road-matched or verified walking route.
HOME = (51.5074, -0.1278)
PARK = (51.5061, -0.1287)
SHOP = (51.5055, -0.1258)
DEVIATION = (51.5101, -0.1212)
LOOP = [(51.5078, -0.1260), (51.5083, -0.1252), (51.5076, -0.1247), (51.5072, -0.1255)]
# The offline ML datasets (generate_dataset.py) are built from the templates above, so they stay as they are.
# Live readings are sent around the demo home in Mueang Kanchanaburi (HOME_AT in frontend/lib/caregiver/patient.ts).
DEMO_HOME = (14.0190, 99.5305)

def to_demo_home(lat, lng):
    """Move a template point next to the demo home, keeping distances in metres."""
    scale = math.cos(math.radians(HOME[0])) / math.cos(math.radians(DEMO_HOME[0]))
    return DEMO_HOME[0] + (lat - HOME[0]), DEMO_HOME[1] + (lng - HOME[1]) * scale

def interpolate(waypoints, count_per_segment=12):
    for start, end in zip(waypoints, waypoints[1:]):
        for i in range(count_per_segment):
            f = i / count_per_segment
            yield (start[0] + (end[0]-start[0])*f, start[1] + (end[1]-start[1])*f)
    yield waypoints[-1]

def points(scenario, rng):
    if scenario == 'normal':
        path = [HOME, PARK, SHOP, HOME]
    elif scenario == 'deviation':
        path = [HOME, PARK, DEVIATION]
    else:
        path = [HOME, PARK] + LOOP * 3
    for lat, lng in (to_demo_home(*point) for point in interpolate(path)):
        yield round(lat + rng.gauss(0, 0.000025), 6), round(lng + rng.gauss(0, 0.000025), 6)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--scenario', choices=['normal', 'deviation', 'wandering'], default='normal')
    parser.add_argument('--api', default='http://localhost:8000')
    parser.add_argument('--patient', default='patient_001')
    parser.add_argument('--interval', type=float, default=1.0, help='Seconds between points')
    parser.add_argument('--repeat', action='store_true', help='Loop the selected scenario')
    args = parser.parse_args()
    if args.interval < 0:
        parser.error('--interval must be >= 0')
    rng = Random(42)
    while True:
        for index, (lat, lng) in enumerate(points(args.scenario, rng), 1):
            payload = {'patient_id': args.patient, 'latitude': lat, 'longitude': lng,
                       'timestamp': datetime.now(timezone.utc).isoformat(),
                       'accuracy_m': 8, 'scenario': args.scenario}
            data = json.dumps(payload).encode('utf-8')
            request = urllib.request.Request(args.api.rstrip('/') + '/locations', data=data,
                headers={'Content-Type': 'application/json'}, method='POST')
            try:
                with urllib.request.urlopen(request, timeout=5) as response:
                    print(f'{index:03d} {args.scenario:9s} {lat:.6f}, {lng:.6f} HTTP {response.status}', flush=True)
            except (urllib.error.URLError, TimeoutError) as exc:
                print(f'Unable to send GPS reading: {exc}. Is the API running?', flush=True)
                raise SystemExit(1)
            time.sleep(args.interval)
        if not args.repeat:
            break

if __name__ == '__main__':
    main()
