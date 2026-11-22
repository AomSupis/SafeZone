"""Evaluation-only synthetic stress cases; never trains or contacts the live API."""
import argparse
import csv
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from random import Random

if __package__:
    from .generate_dataset import journey, FIELDS, EARTH_RADIUS_M, distance_m
else:
    from generate_dataset import journey, FIELDS, EARTH_RADIUS_M, distance_m

COHORTS = {
    'normal_control': 'normal',
    'legitimate_unfamiliar': 'normal',
    'noisy_gps': 'normal',
    'gps_dropout': 'normal',
    'familiar_route_repetition': 'wandering',
    'deviation_control': 'deviation',
}


def stress_journey(cohort, seed, index):
    if cohort not in COHORTS:
        raise ValueError('Unknown stress cohort')
    # Normal/control perturbations use the same underlying route for paired comparisons.
    rng = Random(f'{seed}:stress-base:{index}')
    start = datetime(2026, 6, 1, 9, tzinfo=timezone.utc)+timedelta(days=index)
    journey_id = f'{cohort}_{index:05d}'
    base_scenario = 'deviation' if cohort == 'deviation_control' else 'normal'
    rows, metadata = journey(base_scenario, rng, start, journey_id)
    base_count = len(rows)
    if cohort == 'legitimate_unfamiliar':
        # Smooth out-and-back offset, preserving endpoints, with elapsed time stretched.
        offset_m = 300
        timestamp = start
        for i, row in enumerate(rows):
            offset = offset_m*math.sin(math.pi*i/(len(rows)-1))
            row['longitude'] += math.degrees(offset/(EARTH_RADIUS_M*math.cos(math.radians(row['latitude']))))
            if i:
                a, b = rows[i-1], row
                step_m = distance_m((a['latitude'],a['longitude']), (b['latitude'],b['longitude']))
                timestamp += timedelta(seconds=max(5, math.ceil(step_m/metadata['nominal_speed_m_s'])))
            row['timestamp'] = timestamp.isoformat()
        metadata['maximum_route_offset_m'] = offset_m
    elif cohort == 'noisy_gps':
        sigma_m = 20
        for row in rows:
            row['latitude'] += math.degrees(rng.gauss(0, sigma_m)/EARTH_RADIUS_M)
            row['longitude'] += math.degrees(rng.gauss(0, sigma_m)/(EARTH_RADIUS_M*math.cos(math.radians(row['latitude']))))
            row['accuracy_m'] = round(2.45*math.hypot(metadata['noise_sigma_m'], sigma_m), 2)
        metadata['added_noise_sigma_m'] = sigma_m
    elif cohort == 'gps_dropout':
        left, right = len(rows)//3, 2*len(rows)//3
        rows = rows[:left]+rows[right:]
        metadata['removed_observations'] = right-left
        # Preserve timestamps: do not pretend the missing interval was observed.
    elif cohort == 'familiar_route_repetition':
        for _ in range(2):
            next_start = datetime.fromisoformat(rows[-1]['timestamp'])+timedelta(seconds=5)
            circuit, _ = journey('normal', rng, next_start, journey_id)
            rows.extend(circuit)
        metadata['circuits'] = 3
    times = [datetime.fromisoformat(row['timestamp']) for row in rows]
    metadata.update(scenario=COHORTS[cohort], cohort=cohort, split='test', journey_id=journey_id,
        start=start.isoformat(), base_observations=base_count, observations=len(rows),
        duration_seconds=(times[-1]-times[0]).total_seconds(),
        maximum_gap_seconds=max((b-a).total_seconds() for a,b in zip(times,times[1:])),
        paired_base_index=index)
    return rows, metadata


def generate(output, seed=20261123, per_cohort=30):
    if not isinstance(per_cohort, int) or not 1 <= per_cohort <= 1000:
        raise ValueError('per_cohort must be between 1 and 1000')
    output = Path(output)
    output.mkdir(parents=True, exist_ok=False)
    manifest = dict(version='synthetic-stress-v1', synthetic_only=True, seed=seed,
        counts={'test':len(COHORTS)*per_cohort}, journeys=[],
        limitations='Evaluation-only, paired synthetic cohorts from shared templates. Normal labels encode stipulated legitimate trips or sensor corruption; repetitive routes are not proof of confusion. GPS gaps remain unobserved; no clinical or onset labels.')
    with (output/'test.csv').open('w', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        for cohort in COHORTS:
            for index in range(per_cohort):
                rows, metadata = stress_journey(cohort, seed, index)
                writer.writerows(rows)
                manifest['journeys'].append(metadata)
    (output/'manifest.json').write_text(json.dumps(manifest, indent=2)+'\n')
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--seed', type=int, default=20261123)
    parser.add_argument('--per-cohort', type=int, default=30)
    args = parser.parse_args()
    try:
        result = generate(args.output, args.seed, args.per_cohort)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(f"Generated {result['counts']['test']} stress journeys in {args.output}")


if __name__ == '__main__':
    main()
