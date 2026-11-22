import json
from pathlib import Path

import joblib
import numpy as np
import pytest

from ml.context_features import RouteReference, contextual_windows, feature_names
from ml.compare import fit, evaluate, score_journeys
from ml.train import load_dataset
from simulator.generate_dataset import generate
from ml.tests.test_features import rows


def test_geographical_reference_and_no_self_matching():
    reference = RouteReference({'reference':rows(60)})
    query = rows(60)
    for row in query:
        row['latitude'] = .001
    distances = reference.distances(query)
    assert distances == pytest.approx(np.full(60, 111.1949), abs=.01)
    windows = contextual_windows(query, reference, 'route_long')
    assert len(windows[0]) == len(feature_names('route_long'))
    assert windows[0][10] > 100
    assert windows[0][13] == 1


def test_context_features_are_causal():
    points = rows(60)
    reference = RouteReference({'reference':rows(60)})
    before = contextual_windows(points, reference, 'route_long')
    points[-1]['latitude'] = .02
    after = contextual_windows(points, reference, 'route_long')
    assert before[:-1] == after[:-1]
    assert before[-1] != after[-1]


def test_selection_never_opens_test_and_frozen_evaluation(tmp_path, monkeypatch):
    development = tmp_path/'development'
    generate(development, seed=42, train=6, validation=6, test=6)
    original_open = Path.open
    def guard(path, *args, **kwargs):
        if path == development/'test.csv':
            raise AssertionError('Selection accessed test data')
        return original_open(path, *args, **kwargs)
    with monkeypatch.context() as patch:
        patch.setattr(Path, 'open', guard)
        report = fit(development, tmp_path/'model')
    assert not set(report['reference_journeys']).intersection(report['fit_journeys'])
    assert len(report['reference_journeys']) == 2
    assert len(report['fit_journeys']) == 4
    artifact = tmp_path/'model'/'model.joblib'
    before = artifact.read_bytes()
    with pytest.raises(ValueError, match='fresh'):
        evaluate(artifact, development, tmp_path/'same.json')
    fresh = tmp_path/'fresh'
    generate(fresh, seed=900, train=3, validation=3, test=6)
    # Evaluation must not need fresh training or validation data.
    def evaluation_guard(path, *args, **kwargs):
        if path in (fresh/'train.csv', fresh/'validation.csv'):
            raise AssertionError('Evaluation accessed training or validation data')
        return original_open(path, *args, **kwargs)
    with monkeypatch.context() as patch:
        patch.setattr(Path, 'open', evaluation_guard)
        result = evaluate(artifact, fresh, tmp_path/'evaluation.json')
    assert result['test']['journeys'] == 6
    assert artifact.read_bytes() == before
    assert result['threshold'] == report['candidates'][report['selected']]['threshold']
    bundle = joblib.load(artifact)
    data, _ = load_dataset(fresh, splits=('test',))
    assert list(score_journeys(bundle, data['test']).values()) == [p['score'] for p in result['test']['predictions']]
    assert json.loads((tmp_path/'evaluation.json').read_text()) == result
    with pytest.raises(FileExistsError):
        evaluate(artifact, fresh, tmp_path/'evaluation.json')


@pytest.mark.parametrize('kind', ['baseline', 'route_short', 'route_long'])
def test_window_schema_and_invalid_parameters(kind):
    reference = RouteReference({'reference':rows(60)})
    windows = contextual_windows(rows(60), reference, kind)
    assert all(len(window) == len(feature_names(kind)) for window in windows)
    with pytest.raises(ValueError):
        contextual_windows(rows(60), reference, kind, stride=0)
    with pytest.raises(ValueError):
        contextual_windows(rows(3), reference, kind)


def test_cohort_metrics_and_stress_loading(tmp_path):
    from ml.compare import cohort_summary
    from simulator.generate_stress import generate
    scores = {'a':.8, 'b':.2, 'c':.8}
    metadata = {'a':dict(cohort='noise',scenario='normal'),
                'b':dict(cohort='noise',scenario='normal'),
                'c':dict(cohort='repeated',scenario='wandering')}
    result = cohort_summary(scores, metadata, .5)
    assert result['noise']['false_alarm_rate'] == .5
    assert result['noise']['recall'] is None
    assert result['repeated']['recall'] == 1
    assert result['repeated']['false_alarm_rate'] is None
    generate(tmp_path/'stress', per_cohort=1)
    data, metadata = load_dataset(tmp_path/'stress', splits=('test',))
    assert len(data['test']) == 6
