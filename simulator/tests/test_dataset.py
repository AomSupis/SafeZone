import csv
from collections import defaultdict
from datetime import datetime
from random import Random

import pytest

from simulator.generate_dataset import generate, SCENARIOS
from simulator.simulate import points


def read(path):
    with path.open() as stream:
        return list(csv.DictReader(stream))


def test_reproducibility_and_seed_variation(tmp_path):
    for name, seed in [('a', 42), ('b', 42), ('c', 43)]:
        generate(tmp_path/name, seed, train=3, validation=3, test=3)
    for name in ['train.csv', 'validation.csv', 'test.csv', 'manifest.json']:
        assert (tmp_path/'a'/name).read_bytes() == (tmp_path/'b'/name).read_bytes()
        assert (tmp_path/'a'/name).read_bytes() != (tmp_path/'c'/name).read_bytes()


def test_journey_splits_labels_and_observations(tmp_path):
    output = tmp_path/'data'
    manifest = generate(output, train=5, validation=7, test=8)
    all_ids = set()
    for split, count in manifest['counts'].items():
        rows = read(output/f'{split}.csv')
        grouped = defaultdict(list)
        for row in rows:
            assert 'scenario' not in row and 'split' not in row
            assert -90 <= float(row['latitude']) <= 90
            assert -180 <= float(row['longitude']) <= 180
            assert float(row['accuracy_m']) > 0
            grouped[row['journey_id']].append(row)
        assert len(grouped) == count
        assert not all_ids.intersection(grouped)
        all_ids.update(grouped)
        entries = [j for j in manifest['journeys'] if j['split'] == split]
        assert {j['scenario'] for j in entries} == ({'normal'} if split == 'train' else set(SCENARIOS))
        for entry in entries:
            observations = grouped[entry['journey_id']]
            assert len(observations) == entry['observations']
            times = [datetime.fromisoformat(row['timestamp']) for row in observations]
            assert all(t.tzinfo is not None for t in times)
            assert all((b-a).total_seconds() == 5 for a,b in zip(times,times[1:]))
    assert len(all_ids) == 20


@pytest.mark.parametrize('kwargs', [{'train': 0}, {'test': 2}, {'sample_seconds': 0},
                                   {'sample_seconds': float('nan')}, {'sample_seconds': 61}])
def test_invalid_configuration_does_not_write(tmp_path, kwargs):
    with pytest.raises(ValueError):
        generate(tmp_path/'data', **kwargs)
    assert not (tmp_path/'data').exists()


def test_refuses_overwrite(tmp_path):
    output = tmp_path/'data'
    generate(output, train=3, validation=3, test=3)
    before = (output/'manifest.json').read_bytes()
    with pytest.raises(FileExistsError):
        generate(output, seed=100)
    assert (output/'manifest.json').read_bytes() == before


def test_live_simulator_stays_reproducible():
    for scenario in SCENARIOS:
        a = list(points(scenario, Random(42)))
        assert a == list(points(scenario, Random(42)))
        assert len(a) > 10
