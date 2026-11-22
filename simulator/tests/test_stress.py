from datetime import datetime
import pytest

from simulator.generate_stress import generate, stress_journey, COHORTS


def test_paired_noise_dropout_and_unfamiliar():
    normal, _ = stress_journey('normal_control', 80, 0)
    noisy, _ = stress_journey('noisy_gps', 80, 0)
    dropout, metadata = stress_journey('gps_dropout', 80, 0)
    unfamiliar, _ = stress_journey('legitimate_unfamiliar', 80, 0)
    assert len(noisy) == len(normal) == len(unfamiliar)
    assert all(a['timestamp'] == b['timestamp'] for a,b in zip(normal,noisy))
    assert all(a['accuracy_m'] < b['accuracy_m'] for a,b in zip(normal,noisy))
    assert len(dropout) == len(normal)-metadata['removed_observations']
    assert metadata['maximum_gap_seconds'] > 5
    original = {r['timestamp']:r for r in normal}
    for row in dropout:
        assert row['latitude'] == original[row['timestamp']]['latitude']
        assert row['longitude'] == original[row['timestamp']]['longitude']
    assert unfamiliar[0]['longitude'] == normal[0]['longitude']
    assert unfamiliar[-1]['longitude'] == pytest.approx(normal[-1]['longitude'])
    assert abs(unfamiliar[len(normal)//2]['longitude']-normal[len(normal)//2]['longitude']) > .003


def test_repeated_familiar_route_preserves_prefix():
    control, _ = stress_journey('normal_control', 80, 0)
    repeated, metadata = stress_journey('familiar_route_repetition', 80, 0)
    assert metadata['circuits'] == 3
    assert len(repeated) > 2*len(control)
    assert [r['latitude'] for r in repeated[:len(control)]] == [r['latitude'] for r in control]
    times = [datetime.fromisoformat(row['timestamp']) for row in repeated]
    assert all(b>a for a,b in zip(times,times[1:]))


def test_stress_files_reproducible_and_no_overwrite(tmp_path):
    for name in ('a','b'):
        manifest = generate(tmp_path/name, seed=80, per_cohort=2)
        assert manifest['counts'] == {'test':12}
        assert {j['cohort'] for j in manifest['journeys']} == set(COHORTS)
        assert all(j['scenario']==COHORTS[j['cohort']] for j in manifest['journeys'])
    for filename in ('manifest.json','test.csv'):
        assert (tmp_path/'a'/filename).read_bytes() == (tmp_path/'b'/filename).read_bytes()
    assert not (tmp_path/'a'/'train.csv').exists()
    with pytest.raises(FileExistsError):
        generate(tmp_path/'a')
    with pytest.raises(ValueError):
        generate(tmp_path/'bad', per_cohort=0)
