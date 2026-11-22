"""Select on validation only, then evaluate a frozen model on a fresh synthetic seed."""
import argparse
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import IsolationForest

from .context_features import RouteReference, contextual_windows, feature_names
from .train import load_dataset, calibrate, summarize

CANDIDATES = ('baseline', 'route_short', 'route_long')
VERSION = 'route-context-v1'


def hashes(directory, names):
    return {name: hashlib.sha256((Path(directory)/name).read_bytes()).hexdigest() for name in names}


def score_journeys(bundle, journeys):
    return {key: float(max(-bundle['model'].score_samples(contextual_windows(
        rows, bundle['reference'], bundle['kind'], **bundle['windows']))))
        for key, rows in journeys.items()}


def fit(dataset, output, seed=42, false_alarm_target=.1):
    if not 0 <= false_alarm_target < 1:
        raise ValueError('False alarm target must be in [0,1)')
    output = Path(output)
    if output.exists():
        raise FileExistsError(f'Output already exists: {output}')
    # Do not open test.csv or compute test features during selection.
    data, metadata = load_dataset(dataset, splits=('train', 'validation'))
    keys = sorted(data['train'])
    if len(keys) < 6:
        raise ValueError('At least six normal training journeys required')
    reference_keys, fit_keys = keys[::3], [key for i,key in enumerate(keys) if i % 3]
    reference = RouteReference({key:data['train'][key] for key in reference_keys})
    windows = dict(short=12, long=48, stride=3)
    bundles, reports = {}, {}
    for kind in CANDIDATES:
        features = [window for key in fit_keys for window in contextual_windows(
            data['train'][key], reference, kind, **windows)]
        model = IsolationForest(n_estimators=200, random_state=seed, contamination='auto', n_jobs=1)
        model.fit(np.asarray(features))
        bundle = dict(model=model, reference=reference, kind=kind, windows=windows,
                      feature_names=feature_names(kind), feature_version=VERSION)
        scores = score_journeys(bundle, data['validation'])
        threshold = calibrate([v for key,v in scores.items() if metadata[key]['scenario']=='normal'], false_alarm_target)
        bundle['threshold'] = threshold
        bundles[kind] = bundle
        reports[kind] = dict(training_windows=len(features), threshold=threshold,
                             validation=summarize(scores, metadata, threshold))
    # Fixed tie-break: fewer features first. No test score enters this decision.
    selected = max(CANDIDATES, key=lambda kind: (
        reports[kind]['validation']['recall'], -reports[kind]['validation']['false_alarm_rate'],
        -len(feature_names(kind))))
    manifest = json.loads((Path(dataset)/'manifest.json').read_text())
    report = dict(version=VERSION, seed=seed, dataset_seed=manifest['seed'],
        selected=selected, selection_rule='Highest validation recall, then lowest false-alarm rate, then fewest features.',
        false_alarm_target=false_alarm_target, reference_journeys=reference_keys,
        fit_journeys=fit_keys, reference_points=reference.point_count, windows=windows,
        sklearn_version=sklearn.__version__, numpy_version=np.__version__,
        input_sha256=hashes(dataset, ('manifest.json','train.csv','validation.csv')),
        candidates=reports,
        limitations='Synthetic shared templates. Validation reused for calibration and model selection; validation metrics are optimistic. Max scores depend on journey length. Unfamiliarity is not danger. No live integration.')
    selected_bundle = dict(bundles[selected], dataset_seed=manifest['seed'],
                           sklearn_version=sklearn.__version__, selection_report=report)
    output.mkdir(parents=True, exist_ok=False)
    joblib.dump(selected_bundle, output/'model.joblib')
    (output/'selection.json').write_text(json.dumps(report, indent=2, allow_nan=False)+'\n')
    return report



def cohort_summary(scores, metadata, threshold):
    groups = {}
    for key, score in scores.items():
        cohort = metadata[key].get('cohort', metadata[key]['scenario'])
        group = groups.setdefault(cohort, dict(journeys=0, normal_journeys=0,
            anomalous_journeys=0, false_positives=0, true_positives=0))
        normal = metadata[key]['scenario'] == 'normal'
        group['journeys'] += 1
        group['normal_journeys' if normal else 'anomalous_journeys'] += 1
        if score > threshold:
            group['false_positives' if normal else 'true_positives'] += 1
    for group in groups.values():
        group['false_alarm_rate'] = group['false_positives']/group['normal_journeys'] if group['normal_journeys'] else None
        group['recall'] = group['true_positives']/group['anomalous_journeys'] if group['anomalous_journeys'] else None
    return groups

def evaluate(model_path, dataset, output):
    output = Path(output)
    if output.exists():
        raise FileExistsError(f'Output already exists: {output}')
    # Only deserialize locally created or otherwise trusted model files.
    bundle = joblib.load(model_path)
    if bundle['feature_version'] != VERSION or bundle['sklearn_version'] != sklearn.__version__:
        raise ValueError('Model feature or scikit-learn version mismatch')
    manifest = json.loads((Path(dataset)/'manifest.json').read_text())
    if manifest['seed'] == bundle['dataset_seed']:
        raise ValueError('Evaluation requires a fresh generator seed')
    data, metadata = load_dataset(dataset, splits=('test',))
    scores = score_journeys(bundle, data['test'])
    report = dict(version=VERSION, selected=bundle['kind'], threshold=bundle['threshold'],
        development_dataset_seed=bundle['dataset_seed'], evaluation_dataset_seed=manifest['seed'],
        model_sha256=hashlib.sha256(Path(model_path).read_bytes()).hexdigest(),
        input_sha256=hashes(dataset, ('manifest.json','test.csv')),
        test=summarize(scores, metadata, bundle['threshold']),
        by_cohort=cohort_summary(scores, metadata, bundle['threshold']),
        dataset_version=manifest.get('version'), dataset_limitations=manifest.get('limitations'),
        limitations='Fresh randomized synthetic journeys, still shared route templates; not clinical validation or unseen-route generalization. Model and threshold were frozen before evaluation.')
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('x') as stream:
        stream.write(json.dumps(report, indent=2, allow_nan=False)+'\n')
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    fit_parser = sub.add_parser('fit')
    fit_parser.add_argument('--dataset', required=True, type=Path)
    fit_parser.add_argument('--output', required=True, type=Path)
    fit_parser.add_argument('--seed', default=42, type=int)
    fit_parser.add_argument('--false-alarm-target', default=.1, type=float)
    test_parser = sub.add_parser('evaluate')
    test_parser.add_argument('--model', required=True, type=Path)
    test_parser.add_argument('--dataset', required=True, type=Path)
    test_parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.command == 'fit':
            report = fit(args.dataset, args.output, args.seed, args.false_alarm_target)
            print(json.dumps(dict(selected=report['selected'], candidates={k:{m:v['validation'][m]
                for m in ('recall','false_alarm_rate')} for k,v in report['candidates'].items()}), indent=2))
        else:
            report = evaluate(args.model, args.dataset, args.output)
            print(json.dumps(dict(test={k:report['test'][k] for k in ('journeys','recall','false_alarm_rate')}, by_cohort=report['by_cohort']), indent=2))
    except (ValueError, OSError, KeyError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
