import pytest
from backend.geofencing import assess, polygon_edge_distance_m
from backend.tests.test_demo import demo  # noqa: F401
from backend.tests.test_api import client, send, risk  # noqa: F401  (fixture and helpers)

# Roughly a 200 m square around (0, 0): 0.0009 degrees is about 100 m.
SQUARE = [[-0.0009, -0.0009], [-0.0009, 0.0009], [0.0009, 0.0009], [0.0009, -0.0009]]
POLY = dict(shape='polygon', name='Drawn', points=SQUARE)


def test_polygon_edge_distance_sign():
    assert polygon_edge_distance_m(0, 0, SQUARE) == pytest.approx(-100.08, abs=0.5)
    assert polygon_edge_distance_m(0.0018, 0, SQUARE) == pytest.approx(100.08, abs=0.5)


@pytest.mark.parametrize('latitude,accuracy,state', [
    (0, 8, 'inside'), (0.002, 8, 'outside'), (0.0009, 15, 'uncertain'), (0, 150, 'uncertain'),
])
def test_polygon_accuracy(latitude, accuracy, state):
    assert assess(latitude, 0, accuracy, [POLY])['geofence_state'] == state


def test_polygon_and_circle_union():
    circle = dict(name='Far', latitude=1, longitude=0, radius_m=100)
    assert assess(1, 0, 1, [POLY, circle])['geofence_state'] == 'inside'
    assert assess(0.002, 0, 1, [POLY], 'inside')['crossing'] == 'exit'


def test_polygon_zone_api(client):
    response = client.put('/patients/p/safe-zones', json={'zones': [POLY, {'name': 'Home', 'latitude': 5, 'longitude': 5, 'radius_m': 50}]})
    assert response.status_code == 200
    zones = client.get('/patients/p/safe-zones').json()['zones']
    assert [z['shape'] for z in zones] == ['polygon', 'circle']
    send(client, 0)
    send(client, 1, lat=0.002)
    assert risk(client)['crossing'] == 'exit'
    assert client.get('/patients/p/alerts').json()


@pytest.mark.parametrize('points', [
    SQUARE[:2],
    [[0, 0], [0, 0], [0, 0]],
    [[91, 0], [0, 1], [1, 1]],
])
def test_invalid_polygon(client, points):
    assert client.put('/patients/p/safe-zones', json={'zones': [dict(POLY, points=points)]}).status_code == 422


def test_places_roundtrip(client):
    assert client.get('/patients/p/places').json()['places'] == []
    body = {'places': [{'name': "Tom's house", 'kind': 'family', 'latitude': 51.5, 'longitude': -0.12}]}
    assert client.put('/patients/p/places', json=body).status_code == 200
    place = client.get('/patients/p/places').json()['places'][0]
    assert place['name'] == "Tom's house" and place['use_in_alerts'] is True
    assert client.put('/patients/p/places', json={'places': [dict(body['places'][0], kind='castle')]}).status_code == 422
    assert client.put('/patients/bad%20id/places', json={'places': []}).status_code == 422


def test_contacts_keep_order(demo):
    client = demo
    body = {'contacts': [
        {'name': 'Tom', 'role': 'Son', 'phone': '+44 7700 900123'},
        {'name': 'Priya', 'role': 'Neighbour', 'phone': '020 7946 0000'},
    ], 'helper_note': 'Answers to Maggie'}
    assert client.put('/patients/p/contacts', json=body).status_code == 200
    saved = client.get('/patients/p/contacts').json()
    assert [c['name'] for c in saved['contacts']] == ['Tom', 'Priya']
    assert saved['helper_note'] == 'Answers to Maggie'
    bad = {'contacts': [{'name': 'X', 'phone': 'call me'}]}
    assert client.put('/patients/p/contacts', json=bad).status_code == 422
