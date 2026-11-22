"""Offline synthetic journeys for ML experiments; never sends data to the API."""
import argparse
import csv
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from random import Random

if __package__:
    from .simulate import HOME, PARK, SHOP, DEVIATION, LOOP
else:
    from simulate import HOME, PARK, SHOP, DEVIATION, LOOP

EARTH_RADIUS_M = 6371000
FIELDS = ['journey_id', 'patient_id', 'latitude', 'longitude', 'timestamp', 'accuracy_m']
SCENARIOS = ('normal', 'deviation', 'wandering')


def distance_m(start, end):
    lat1, lon1, lat2, lon2 = map(math.radians, (*start, *end))
    a = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 2*EARTH_RADIUS_M*math.asin(math.sqrt(min(1, a)))


def journey(scenario, rng, start, journey_id, sample_seconds=5):
    """Return observations and metadata; scenario is a journey label, not a feature."""
    if scenario not in SCENARIOS:
        raise ValueError('Unknown scenario')
    if not math.isfinite(sample_seconds) or sample_seconds < 1 or sample_seconds > 60:
        raise ValueError('sample_seconds must be between 1 and 60')
    if scenario == 'normal':
        stops = [PARK, SHOP] if rng.random() < .5 else [SHOP, PARK]
        path = [HOME, *stops, HOME]
    elif scenario == 'deviation':
        path = [HOME, PARK, DEVIATION]
    else:
        loop = LOOP if rng.random() < .5 else list(reversed(LOOP))
        path = [HOME, PARK] + loop*rng.randint(2, 4)
    # Vary intermediate waypoints slightly; keep the home location fixed.
    path = [point if point == HOME else (point[0]+rng.uniform(-.00004, .00004),
             point[1]+rng.uniform(-.00004, .00004)) for point in path]
    speed = rng.uniform(.7, 1.5)
    noise_sigma_m = rng.uniform(1, 4)
    coordinates = [path[0]]
    for a, b in zip(path, path[1:]):
        steps = max(1, math.ceil(distance_m(a, b)/(speed*sample_seconds)))
        coordinates.extend((a[0]+(b[0]-a[0])*i/steps, a[1]+(b[1]-a[1])*i/steps)
                           for i in range(1, steps+1))
        # Normal pauses also appear in anomalous journeys, avoiding a label shortcut.
        coordinates.extend([b]*rng.randint(0, 3))
    rows = []
    for index, (lat, lon) in enumerate(coordinates):
        rows.append(dict(journey_id=journey_id, patient_id='synthetic_001',
            latitude=round(lat+math.degrees(rng.gauss(0, noise_sigma_m)/EARTH_RADIUS_M), 7),
            longitude=round(lon+math.degrees(rng.gauss(0, noise_sigma_m)/(EARTH_RADIUS_M*math.cos(math.radians(lat)))), 7),
            timestamp=(start+timedelta(seconds=index*sample_seconds)).isoformat(),
            accuracy_m=round(2.45*noise_sigma_m, 2)))
    return rows, dict(scenario=scenario, nominal_speed_m_s=round(speed, 4),
                     noise_sigma_m=round(noise_sigma_m, 4), observations=len(rows))


def generate(output, seed=42, train=60, validation=30, test=30, sample_seconds=5):
    counts = {'train': train, 'validation': validation, 'test': test}
    if any(not isinstance(n, int) or not 3 <= n <= 10000 for n in counts.values()):
        raise ValueError('Each split must contain 3–10000 journeys')
    if not math.isfinite(sample_seconds) or not 1 <= sample_seconds <= 60:
        raise ValueError('sample_seconds must be between 1 and 60')
    output = Path(output)
    # Refuse replacement of existing experiments, including partially written ones.
    output.mkdir(parents=True, exist_ok=False)
    manifest = dict(version='synthetic-journeys-v1', synthetic_only=True, seed=seed,
                    sample_seconds=sample_seconds, counts=counts, journeys=[],
                    limitations='Shared London route templates across splits; not road-matched or clinical validation. Scenario labels describe whole journeys, not point-level danger.')
    origin = datetime(2026, 1, 1, tzinfo=timezone.utc)
    ordinal = 0
    for split, count in counts.items():
        with (output / f'{split}.csv').open('w', newline='', encoding='utf-8') as stream:
            writer = csv.DictWriter(stream, fieldnames=FIELDS)
            writer.writeheader()
            for index in range(count):
                scenario = 'normal' if split == 'train' else SCENARIOS[index % len(SCENARIOS)]
                journey_seed = f'{seed}:{split}:{index}'
                rng = Random(journey_seed)
                journey_id = f'{split}_{index:05d}'
                start = origin + timedelta(days=ordinal, hours=rng.uniform(7, 18))
                rows, metadata = journey(scenario, rng, start, journey_id, sample_seconds)
                writer.writerows(rows)
                manifest['journeys'].append(dict(journey_id=journey_id, split=split,
                    seed=journey_seed, start=start.isoformat(), **metadata))
                ordinal += 1
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2)+'\n', encoding='utf-8')
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True, help='New output directory (must not exist)')
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--train', type=int, default=60, help='Normal training journeys')
    parser.add_argument('--validation', type=int, default=30, help='Mixed validation journeys')
    parser.add_argument('--test', type=int, default=30, help='Mixed held-out test journeys')
    parser.add_argument('--sample-seconds', type=float, default=5)
    args = parser.parse_args()
    try:
        manifest = generate(args.output, args.seed, args.train, args.validation, args.test, args.sample_seconds)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(f"Generated {len(manifest['journeys'])} synthetic journeys in {args.output}")


if __name__ == '__main__':
    main()
