"""Offline Isolation Forest experiment. Run as python -m ml.train."""
import argparse
import csv
import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import IsolationForest

from .features import extract_windows, FEATURE_NAMES, FEATURE_VERSION


def load_dataset(directory, splits=('train', 'validation', 'test')):
    directory = Path(directory)
    manifest = json.loads((directory/'manifest.json').read_text())
    if manifest.get('synthetic_only') is not True:
        raise ValueError('Only explicitly synthetic datasets are supported')
    metadata = {}
    for item in manifest['journeys']:
        key = item['journey_id']
        if key in metadata or item['scenario'] not in ('normal', 'deviation', 'wandering'):
            raise ValueError('Duplicate journey ID or unknown scenario')
        if item['split'] not in ('train', 'validation', 'test'):
            raise ValueError('Unknown split')
        metadata[key] = item
    data = {}
    seen = set()
    for split in splits:
        grouped = defaultdict(list)
        with (directory/f'{split}.csv').open(newline='') as stream:
            for row in csv.DictReader(stream):
                key = row['journey_id']
                if key not in metadata or metadata[key]['split'] != split:
                    raise ValueError('Journey crosses splits or is missing from manifest')
                grouped[key].append(row)
        if not grouped or seen.intersection(grouped):
            raise ValueError('Empty split or journey leakage')
        seen.update(grouped)
        for key, rows in grouped.items():
            if len(rows) != metadata[key]['observations']:
                raise ValueError('Observation count does not match manifest')
        if len(grouped) != manifest['counts'][split]:
            raise ValueError('Journey count does not match manifest')
        data[split] = dict(grouped)
    if seen != {key for key, item in metadata.items() if item['split'] in splits}:
        raise ValueError('Manifest contains missing journeys')
    if any(metadata[key]['scenario'] != 'normal' for key in data.get('train', {})):
        raise ValueError('Training journeys must all be normal')
    for split in ('validation', 'test'):
        if split not in data:
            continue
        if {metadata[key]['scenario'] == 'normal' for key in data[split]} != {True, False}:
            raise ValueError('Evaluation splits require both normal and anomalous journeys')
    return data, metadata


def calibrate(normal_scores, false_alarm_target):
    """Conservative empirical quantile; comparison at inference is strictly >."""
    if not 0 <= false_alarm_target < 1 or not normal_scores:
        raise ValueError('Invalid false-alarm target or empty calibration set')
    ordered = sorted(normal_scores)
    return float(ordered[max(0, math.ceil((1-false_alarm_target)*len(ordered))-1)])


def summarize(scores, metadata, threshold):
    entries = [dict(journey_id=key, scenario=metadata[key]['scenario'], score=float(score),
                    flagged=bool(score > threshold)) for key, score in scores.items()]
    normal = [e for e in entries if e['scenario'] == 'normal']
    abnormal = [e for e in entries if e['scenario'] != 'normal']
    tp = sum(e['flagged'] for e in abnormal)
    fp = sum(e['flagged'] for e in normal)
    return dict(journeys=len(entries), true_positives=tp, false_positives=fp,
                true_negatives=len(normal)-fp, false_negatives=len(abnormal)-tp,
                false_alarm_rate=fp/len(normal), recall=tp/len(abnormal),
                precision=tp/(tp+fp) if tp+fp else None,
                by_scenario={scenario: dict(count=sum(e['scenario']==scenario for e in entries),
                    flagged=sum(e['flagged'] for e in entries if e['scenario']==scenario))
                    for scenario in ('normal', 'deviation', 'wandering')}, predictions=entries)


def train(dataset, output, seed=42, window_size=12, stride=3, false_alarm_target=.1):
    if not 0 <= false_alarm_target < 1:
        raise ValueError('False-alarm target must be in [0,1)')
    output = Path(output)
    if output.exists():
        raise FileExistsError(f'Output already exists: {output}')
    data, metadata = load_dataset(dataset)
    features = {split: {key: extract_windows(rows, window_size, stride)
                       for key, rows in journeys.items()} for split, journeys in data.items()}
    model = IsolationForest(n_estimators=200, random_state=seed, contamination='auto', n_jobs=1)
    model.fit(np.asarray([window for windows in features['train'].values() for window in windows]))
    # Higher -score_samples means more unusual. Never a probability of danger.
    def score_split(split):
        return {key: float(max(-model.score_samples(windows)))
                for key, windows in features[split].items()}
    validation = score_split('validation')
    threshold = calibrate([v for key,v in validation.items() if metadata[key]['scenario']=='normal'], false_alarm_target)
    # Test scores cannot influence the model or threshold.
    test = score_split('test')
    hashes = {name: hashlib.sha256((Path(dataset)/name).read_bytes()).hexdigest()
              for name in ('manifest.json', 'train.csv', 'validation.csv', 'test.csv')}
    report = dict(model_version='isolation-forest-offline-v1', feature_version=FEATURE_VERSION,
        feature_names=FEATURE_NAMES, seed=seed, window_size=window_size, stride=stride,
        threshold=threshold, false_alarm_target=false_alarm_target,
        calibration_normal_journeys=sum(metadata[k]['scenario']=='normal' for k in validation),
        training_journeys=len(data['train']), training_windows=sum(map(len, features['train'].values())),
        sklearn_version=sklearn.__version__, numpy_version=np.__version__, input_sha256=hashes,
        score_definition='Maximum negative score_samples across journey windows; flag when strictly greater than threshold.',
        limitations='Synthetic shared route templates; journey-level labels only. Max aggregation depends on journey length. No point-level accuracy, alert lead time, clinical performance, or danger probability is established.',
        validation=summarize(validation, metadata, threshold), test=summarize(test, metadata, threshold))
    output.mkdir(parents=True, exist_ok=False)
    joblib.dump(dict(model=model, threshold=threshold, feature_names=FEATURE_NAMES,
                     feature_version=FEATURE_VERSION, window_size=window_size, stride=stride,
                     sklearn_version=sklearn.__version__), output/'model.joblib')
    (output/'report.json').write_text(json.dumps(report, indent=2, allow_nan=False)+'\n')
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--window-size', type=int, default=12)
    parser.add_argument('--stride', type=int, default=3)
    parser.add_argument('--false-alarm-target', type=float, default=.1)
    args = parser.parse_args()
    try:
        report = train(args.dataset, args.output, args.seed, args.window_size, args.stride, args.false_alarm_target)
    except (ValueError, OSError, KeyError) as exc:
        parser.error(str(exc))
    print(json.dumps({k: {metric: report[k][metric] for metric in ('journeys', 'false_alarm_rate', 'recall', 'precision')}
                      for k in ('validation', 'test')}, indent=2))


if __name__ == '__main__':
    main()
