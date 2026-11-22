"""Offline next-cell prediction for synthetic London journeys."""
import argparse
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

from ml.features import validate_points
from ml.quality import QualityPolicy, timestamp
from ml.train import load_dataset
from simulator.simulate import HOME

CELL_METRES = 50
MIN_JOURNEYS = 3
POLICY = QualityPolicy()
LEGACY_VERSION = 'london-next-cell-v1'
VERSION = 'london-next-cell-v2'


def cell(row):
    # Fixed local projection, centred on the demo home within its cell.
    east = math.radians(float(row['longitude']) - HOME[1]) * 6371000 * math.cos(math.radians(HOME[0]))
    north = math.radians(float(row['latitude']) - HOME[0]) * 6371000
    return f'{math.floor(east / CELL_METRES + .5)},{math.floor(north / CELL_METRES + .5)}'


def cell_entries(rows):
    """Yield (incoming cell, current cell) once at each entry. None starts a segment."""
    validate_points(rows)
    if len({row['patient_id'] for row in rows}) != 1:
        raise ValueError('Mixed patients in journey')
    previous_cell = previous_time = None
    for row in rows:
        if float(row['accuracy_m']) > POLICY.max_accuracy_m:
            previous_cell = previous_time = None
            continue
        current_time = timestamp(row)
        if previous_time and (current_time - previous_time).total_seconds() > POLICY.max_gap_seconds:
            previous_cell = None
        current = cell(row)
        if current != previous_cell:
            yield previous_cell, current
        previous_cell, previous_time = current, current_time


def contextual_transitions(rows):
    incoming = None
    for origin, destination in cell_entries(rows):
        if origin is not None:
            yield incoming, origin, destination
        incoming = origin


def transitions(rows):
    for _, origin, destination in contextual_transitions(rows):
        yield origin, destination


def fit(journeys):
    patients = {}
    for rows in journeys.values():
        seen = set()
        for incoming, origin, destination in contextual_transitions(rows):
            states = patients.setdefault(rows[0]['patient_id'], {})
            keys = [origin]
            if incoming is not None:
                keys.append(f'{incoming}>{origin}')
            for key in keys:
                state = states.setdefault(key, {'journeys': 0, 'counts': Counter()})
                state['counts'][destination] += 1
                if key not in seen:
                    state['journeys'] += 1
                    seen.add(key)
    return {'version': VERSION, 'patients': patients}


def forecast(model, patient, origin, incoming=None):
    if model['version'] not in (LEGACY_VERSION, VERSION):
        raise ValueError('Unsupported route model version')
    states = model['patients'].get(patient, {})
    state = states.get(origin, {})
    source = 'current_cell'
    if model['version'] == VERSION and incoming is not None:
        pair = states.get(f'{incoming}>{origin}', {})
        if pair.get('journeys', 0) >= MIN_JOURNEYS:
            state, source = pair, 'cell_pair'
    support = state.get('journeys', 0)
    result = dict(origin=origin, incoming=incoming, supporting_journeys=support, candidates=[])
    if support < MIN_JOURNEYS:
        return dict(result, status='insufficient_history', source='insufficient_history')
    counts = state['counts']
    total = sum(counts.values())
    for destination, count in sorted(counts.items(), key=lambda item: (-item[1], item[0])):
        result['candidates'].append(dict(cell=destination, probability=count/total))
    return dict(result, status='predicted', source=source)


def evaluate(model, journeys, metadata, use_direction=True):
    groups = defaultdict(Counter)
    for key, rows in journeys.items():
        scenario = metadata[key]['scenario']
        for incoming, origin, destination in contextual_transitions(rows):
            prediction = forecast(model, rows[0]['patient_id'], origin, incoming if use_direction else None)
            ranked = [item['cell'] for item in prediction['candidates']]
            for group in ('overall', scenario):
                counts = groups[group]
                counts[prediction['source']] += 1
                counts['transitions'] += 1
                counts['predicted'] += bool(ranked)
                counts['correct'] += ranked[:1] == [destination]
                counts['top_three_correct'] += destination in ranked[:3]
    report = {}
    for group, counts in groups.items():
        predicted = counts['predicted']
        report[group] = dict(counts, coverage=predicted/counts['transitions'],
                             top_one_accuracy=counts['correct']/predicted if predicted else None,
                             top_three_accuracy=counts['top_three_correct']/predicted if predicted else None)
    return report


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('x') as stream:
        json.dump(data, stream, indent=2, allow_nan=False)
        stream.write('\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    for command in ('fit', 'evaluate', 'predict'):
        sub = commands.add_parser(command)
        sub.add_argument('--dataset', type=Path, required=True)
        sub.add_argument('--model', type=Path, required=True)
        if command == 'evaluate':
            sub.add_argument('--report', type=Path, required=True)
        if command == 'predict':
            sub.add_argument('--journey', required=True)
            sub.add_argument('--point', required=True, type=int, help='Observation number, starting at 1')
    args = parser.parse_args()
    try:
        split = 'train' if args.command == 'fit' else 'test'
        data, metadata = load_dataset(args.dataset, splits=(split,))
        manifest = json.loads((args.dataset/'manifest.json').read_text())
        if args.command == 'fit':
            model = fit(data[split])
            model.update(training_seed=manifest['seed'], training_journeys=len(data[split]))
            save(args.model, model)
            print(f"Saved model trained on {model['training_journeys']} normal journeys.")
            return
        model = json.loads(args.model.read_text())
        if args.command == 'evaluate':
            report = dict(model_version=model['version'], training_seed=model['training_seed'],
                          test_seed=manifest['seed'], test_journeys=len(data[split]),
                          cell_metres=CELL_METRES, minimum_supporting_journeys=MIN_JOURNEYS,
                          results=evaluate(model, data[split], metadata))
            if model['version'] == VERSION:
                report['current_cell_baseline'] = evaluate(model, data[split], metadata, use_direction=False)
            save(args.report, report)
            print(json.dumps(report, indent=2))
        else:
            rows = data[split][args.journey]
            if not 1 <= args.point <= len(rows):
                raise ValueError('Observation number outside journey')
            prefix = rows[:args.point]
            row = prefix[-1]
            validate_points([row])
            if float(row['accuracy_m']) > POLICY.max_accuracy_m:
                result = dict(status='low_accuracy', candidates=[])
            else:
                incoming, origin = list(cell_entries(prefix))[-1]
                result = forecast(model, row['patient_id'], origin, incoming)
            print(json.dumps(result, indent=2))
    except (OSError, KeyError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
