"""Offline quality-gated assessment/replay for trusted route-context model artifacts."""
import argparse
from collections import Counter, defaultdict
from dataclasses import asdict
from datetime import datetime
import hashlib
import json
from pathlib import Path

import joblib
import sklearn

from .compare import VERSION, hashes
from .context_features import contextual_windows
from .quality import QualityPolicy, check_quality, timestamp
from .train import load_dataset


def load_model(path):
    bundle = joblib.load(path)
    if bundle['feature_version'] != VERSION or bundle['sklearn_version'] != sklearn.__version__:
        raise ValueError('Model feature or scikit-learn version mismatch')
    return bundle


def required_points(bundle):
    return bundle['windows']['long' if bundle['kind']=='route_long' else 'short']


def assess_latest(bundle, rows, now, policy=None):
    quality = check_quality(rows, now, required_points(bundle), policy)
    segment = quality.pop('segment')
    result = dict(quality=quality, assessed_at=now.isoformat(), status='unable_to_assess',
                  score=None, flagged=None, threshold=bundle['threshold'])
    if quality['state'] != 'usable':
        return result
    window = contextual_windows(segment[-required_points(bundle):], bundle['reference'],
                                bundle['kind'], **bundle['windows'])[0]
    score = float(-bundle['model'].score_samples([window])[0])
    result.update(status='assessed', score=score, flagged=score > bundle['threshold'])
    return result


def replay_journey(bundle, rows, policy=None):
    """Replay arrival times; batch inference only after windows pass quality checks."""
    required = required_points(bundle)
    states = Counter()
    windows = []
    window_times = []
    for index, row in enumerate(rows):
        quality = check_quality(rows[:index+1], timestamp(row), required, policy)
        segment = quality.pop('segment')
        states[quality['state']] += 1
        # Restart the model's stride within each contiguous reliable segment.
        if quality['state'] == 'usable' and (len(segment)-required) % bundle['windows']['stride'] == 0:
            windows.append(contextual_windows(segment[-required:], bundle['reference'],
                           bundle['kind'], **bundle['windows'])[0])
            window_times.append(row['timestamp'])
    scores = -bundle['model'].score_samples(windows) if windows else []
    maximum = float(max(scores)) if len(scores) else None
    return dict(observations=len(rows), quality_counts=dict(states), scored_windows=len(windows),
        coverage=sum(states[s] for s in ('usable',))/len(rows) if rows else 0,
        status='assessed' if windows else 'unable_to_assess', score=maximum,
        flagged=maximum > bundle['threshold'] if maximum is not None else None,
        first_scored_at=window_times[0] if window_times else None,
        last_scored_at=window_times[-1] if window_times else None,
        latest_quality=quality['state'] if rows else 'insufficient_data')


def replay(model_path, dataset, output, policy=None):
    policy = policy or QualityPolicy()
    output = Path(output)
    if output.exists():
        raise FileExistsError(f'Output already exists: {output}')
    bundle = load_model(model_path)
    data, metadata = load_dataset(dataset, splits=('test',))
    predictions, cohorts = [], defaultdict(lambda: dict(journeys=0, assessed=0, withheld=0,
        normal_assessed=0, anomalous_assessed=0, false_positives=0, true_positives=0,
        observations=0, usable_observations=0, quality_counts=Counter()))
    for key, rows in data['test'].items():
        result = replay_journey(bundle, rows, policy)
        cohort = metadata[key].get('cohort', metadata[key]['scenario'])
        predictions.append(dict(journey_id=key, scenario=metadata[key]['scenario'], cohort=cohort, **result))
        group = cohorts[cohort]
        group['journeys'] += 1
        group['observations'] += result['observations']
        group['usable_observations'] += result['quality_counts'].get('usable', 0)
        group['quality_counts'].update(result['quality_counts'])
        if result['status'] == 'unable_to_assess':
            group['withheld'] += 1
        else:
            group['assessed'] += 1
            normal = metadata[key]['scenario'] == 'normal'
            group['normal_assessed' if normal else 'anomalous_assessed'] += 1
            if result['flagged']:
                group['false_positives' if normal else 'true_positives'] += 1
    for group in cohorts.values():
        group['observation_coverage'] = group['usable_observations']/group['observations']
        group['false_alarm_rate_assessed_only'] = group['false_positives']/group['normal_assessed'] if group['normal_assessed'] else None
        group['recall_assessed_only'] = group['true_positives']/group['anomalous_assessed'] if group['anomalous_assessed'] else None
    report = dict(version='quality-replay-v1', policy=asdict(policy), model_kind=bundle['kind'],
        threshold=bundle['threshold'], model_sha256=hashlib.sha256(Path(model_path).read_bytes()).hexdigest(),
        input_sha256=hashes(dataset, ('manifest.json','test.csv')), by_cohort=dict(cohorts), predictions=predictions,
        limitations='Offline replay at observation arrival times; no clock ticks during outages. Withheld scores are unknown, never safe. Coverage includes warmup and recovery. Scores aggregate available reliable windows only; an assessed journey may still have unobserved or withheld periods. Policy selected after inspecting stress failures, so this replay is development evidence, not a fresh held-out evaluation. Frozen model and threshold; quality limits are experimental, not validated device guarantees.')
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('x') as stream:
        stream.write(json.dumps(report, indent=2, allow_nan=False)+'\n')
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', required=True, type=Path, help='Trusted local model.joblib')
    parser.add_argument('--dataset', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--journey', help='Assess latest window of this journey instead of replaying all test journeys')
    parser.add_argument('--as-of', help='Required timezone-aware assessment time when --journey is supplied')
    parser.add_argument('--max-accuracy-m', type=float, default=25)
    parser.add_argument('--max-gap-seconds', type=float, default=30)
    parser.add_argument('--stale-after-seconds', type=float, default=30)
    args = parser.parse_args()
    try:
        policy = QualityPolicy(args.max_accuracy_m, args.max_gap_seconds, args.stale_after_seconds)
        if args.journey:
            if not args.as_of:
                raise ValueError('--as-of is required with --journey')
            if args.output.exists():
                raise FileExistsError(f'Output already exists: {args.output}')
            data, _ = load_dataset(args.dataset, splits=('test',))
            result = assess_latest(load_model(args.model), data['test'][args.journey],
                                   datetime.fromisoformat(args.as_of.replace('Z', '+00:00')), policy)
            args.output.parent.mkdir(parents=True, exist_ok=True)
            with args.output.open('x') as stream:
                stream.write(json.dumps(result, indent=2, allow_nan=False)+'\n')
            print(json.dumps(result, indent=2))
        else:
            if args.as_of:
                raise ValueError('--as-of requires --journey')
            result = replay(args.model, args.dataset, args.output, policy)
            print(json.dumps(result['by_cohort'], indent=2))
    except (ValueError, OSError, KeyError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
