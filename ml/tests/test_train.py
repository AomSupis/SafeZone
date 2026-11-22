import csv
import json

import joblib
import numpy as np
import pytest

from ml.features import extract_windows
from ml.train import train, load_dataset, calibrate
from simulator.generate_dataset import generate


def test_calibration():
    assert calibrate([.1,.2,.3,.4], .25) == .3
    assert calibrate([.1,.2], .1) == .2
    with pytest.raises(ValueError):
        calibrate([], .1)


def test_training_artifact_and_test_leakage(tmp_path):
    dataset = tmp_path/'dataset'
    generate(dataset, train=6, validation=6, test=6)
    first = train(dataset, tmp_path/'first', seed=7)
    assert first['training_journeys'] == 6
    assert first['calibration_normal_journeys'] == 2
    assert first['test']['journeys'] == 6
    bundle = joblib.load(tmp_path/'first'/'model.joblib')
    data, _ = load_dataset(dataset)
    windows = extract_windows(next(iter(data['test'].values())))
    score = float(max(-bundle['model'].score_samples(windows)))
    assert score == pytest.approx(first['test']['predictions'][0]['score'])
    assert json.loads((tmp_path/'first'/'report.json').read_text()) == first
    # Change test geometry: training model and validation threshold must stay identical.
    path = dataset/'test.csv'
    with path.open() as stream:
        reader = csv.DictReader(stream)
        fields = reader.fieldnames
        observations = list(reader)
    for row in observations:
        row['latitude'] = str(float(row['latitude'])+.01)
    with path.open('w', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader(); writer.writerows(observations)
    second = train(dataset, tmp_path/'second', seed=7)
    other = joblib.load(tmp_path/'second'/'model.joblib')
    assert first['threshold'] == second['threshold']
    assert first['validation'] == second['validation']
    np.testing.assert_array_equal(bundle['model'].score_samples(windows), other['model'].score_samples(windows))
    with pytest.raises(FileExistsError):
        train(dataset, tmp_path/'first')


@pytest.mark.parametrize('fault', ['split', 'training_label', 'duplicate_id', 'count'])
def test_corrupt_manifest_rejected(tmp_path, fault):
    dataset = tmp_path/'dataset'
    generate(dataset, train=3, validation=3, test=3)
    path = dataset/'manifest.json'
    manifest = json.loads(path.read_text())
    if fault == 'split':
        manifest['journeys'][0]['split'] = 'test'
    elif fault == 'training_label':
        manifest['journeys'][0]['scenario'] = 'wandering'
    elif fault == 'duplicate_id':
        manifest['journeys'].append(manifest['journeys'][0])
    else:
        manifest['journeys'][0]['observations'] += 1
    path.write_text(json.dumps(manifest))
    with pytest.raises(ValueError):
        load_dataset(dataset)
