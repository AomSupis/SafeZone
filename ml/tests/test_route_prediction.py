from datetime import datetime, timedelta, timezone

import pytest
from ml.route_prediction import fit, forecast, transitions, cell, evaluate
from simulator.simulate import HOME


def trip(cells, times=None):
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    return [dict(patient_id='p', latitude=HOME[0] + offset * .00045, longitude=HOME[1],
                 accuracy_m=8, timestamp=(start + timedelta(seconds=(times[i] if times else 5*i))).isoformat())
            for i, offset in enumerate(cells)]


def test_repeats_gaps_and_poor_fixes_are_excluded():
    rows = trip([0, 0, 1, 2, 0, 1], [0, 5, 10, 90, 95, 100])
    rows[4]['accuracy_m'] = 100
    assert list(transitions(rows)) == [('0,0', '0,1')]


def test_separate_journey_support_and_patient_specific_probabilities():
    model = fit({'a':trip([0,1,0,1,0,1])})
    assert forecast(model, 'p', '0,0')['candidates'] == []
    model = fit({'a':trip([0,1]), 'b':trip([0,1]), 'c':trip([0,-1])})
    result = forecast(model, 'p', '0,0')
    assert result['supporting_journeys'] == 3
    assert [i['probability'] for i in result['candidates']] == pytest.approx([2/3,1/3])
    assert forecast(model, 'other', '0,0')['status'] == 'insufficient_history'
    assert forecast(model, 'p', '9,9')['candidates'] == []
    assert cell(trip([0])[0]) == '0,0'
    report = evaluate(model, {'test':trip([0,1,2])}, {'test':{'scenario':'normal'}})
    assert report['overall']['coverage'] == .5
    assert report['normal']['top_one_accuracy'] == 1


def test_direction_disambiguates_and_rare_pairs_use_current_cell():
    journeys = {f'forward_{i}': trip([-1,0,0,1]) for i in range(3)}
    journeys.update({f'reverse_{i}': trip([1,0,-1]) for i in range(3)})
    journeys['rare'] = trip([2,0,2,0,2,0,2])
    model = fit(journeys)
    for incoming, expected in [('0,-1', '0,1'), ('0,1', '0,-1')]:
        prediction = forecast(model, 'p', '0,0', incoming)
        assert prediction['source'] == 'cell_pair'
        assert prediction['candidates'] == [dict(cell=expected, probability=1)]
    fallback = forecast(model, 'p', '0,0', '0,2')
    assert fallback['source'] == 'current_cell'
    assert fallback['candidates'] == forecast(model, 'p', '0,0')['candidates']


def test_context_resets_when_segment_breaks():
    from ml.route_prediction import contextual_transitions
    rows = trip([0,1,2,3,4,5,6,7], [0,5,10,90,95,100,105,110])
    rows[5]['accuracy_m'] = 80
    assert list(contextual_transitions(rows)) == [
        (None,'0,0','0,1'), ('0,0','0,1','0,2'),
        (None,'0,3','0,4'), (None,'0,6','0,7')]


def test_legacy_artifact_can_still_predict_with_current_cell():
    model = {'version':'london-next-cell-v1', 'patients':{'p':{'0,0':{
        'journeys':3, 'counts':{'0,1':3}}}}}
    result = forecast(model, 'p', '0,0', '0,-1')
    assert result['source'] == 'current_cell'
    assert result['candidates'][0]['probability'] == 1
