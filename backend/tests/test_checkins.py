import base64
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.checkins import register_checkins

PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=')


@pytest.fixture
def setup(tmp_path, monkeypatch):
    monkeypatch.setenv('CHECKIN_MEDIA_PATH', str(tmp_path / 'media'))
    app = FastAPI()
    register_checkins(app, tmp_path / 'test.db')
    return TestClient(app), tmp_path


def data(role='patient', key='one', text='A lovely afternoon'):
    return dict(author_name='สาย' if role == 'patient' else 'Nok', author_role=role, client_id=key, text=text)


def test_shared_feed_comments_retry_and_restart(setup):
    client, path = setup
    base = '/patients/p/checkins'
    post = client.post(base, data=data()).json()
    assert post['text'] == 'A lovely afternoon'
    assert post['author_name'] == 'สาย'
    assert client.post(base, data=data()).json()['id'] == post['id']
    comment = dict(author_name='Nok', author_role='caregiver', client_id='reply1', text='Good to see you!')
    result = client.post(f"{base}/{post['id']}/comments", json=comment)
    assert result.status_code == 201
    assert client.post(f"{base}/{post['id']}/comments", json=comment).json() == result.json()
    assert client.get(base).json()['posts'][0]['comments'][0]['text'] == comment['text']
    assert client.get('/patients/other/checkins').json()['posts'] == []
    assert client.post(f"/patients/other/checkins/{post['id']}/comments", json=comment).status_code == 404
    assert client.post(f"{base}/{post['id']}/comments", json={**comment, 'text': '   '}).status_code == 422
    app = FastAPI()
    register_checkins(app, path / 'test.db')
    persisted = TestClient(app).get(base).json()['posts']
    assert len(persisted) == 1 and len(persisted[0]['comments']) == 1


def test_story_both_roles_post_into_one_feed(setup):
    client, _ = setup
    base = '/patients/p/checkins'
    mine = client.post(base, data=data('patient', 'sai1', 'Tea in the garden')).json()
    theirs = client.post(base, data=data('caregiver', 'nok1', 'Thinking of you')).json()
    posts = client.get(base).json()['posts']
    assert [(p['author_role'], p['text']) for p in posts] == [('caregiver', 'Thinking of you'), ('patient', 'Tea in the garden')]
    assert {p['id'] for p in posts} == {mine['id'], theirs['id']}


def test_image_video_storage_and_range_requests(setup):
    client, path = setup
    base = '/patients/p/checkins'
    mp4 = b'\x00\x00\x00\x18ftypisom' + bytes(24)
    response = client.post(base, data=data(text=''), files=[('files', ('../../unsafe.png', PNG, 'image/png')), ('files', ('clip.mp4', mp4, 'video/mp4'))])
    assert response.status_code == 201
    media = response.json()['media']
    assert len(media) == 2
    image = client.get(f"{base}/media/{media[0]['id']}")
    assert image.content == PNG and image.headers['content-type'] == 'image/png'
    video = client.get(f"{base}/media/{media[1]['id']}", headers={'Range': 'bytes=0-11'})
    assert video.status_code == 206 and video.content == mp4[:12]
    assert client.get(f"/patients/other/checkins/media/{media[0]['id']}").status_code == 404
    assert all(p.parent == path / 'media' for p in (path / 'media').iterdir())
    assert not (path / 'unsafe.png').exists()
    retry = client.post(base, data=data(text=''), files=[('files', ('a.png', PNG, 'image/png'))])
    assert retry.json()['id'] == response.json()['id']
    assert len(list((path / 'media').iterdir())) == 2


def test_rejected_uploads_leave_no_files_or_posts(setup, monkeypatch):
    client, path = setup
    base = '/patients/p/checkins'
    assert client.post(base, data=data(text='   ')).status_code == 422
    assert client.post(base, data=data(), files={'files': ('bad.svg', b'<svg/>', 'image/svg+xml')}).status_code == 415
    assert client.post(base, data=data(), files={'files': ('fake.png', b'<script>bad</script>', 'image/png')}).status_code == 415
    assert client.post(base, data=data(), files={'files': ('empty.png', b'', 'image/png')}).status_code == 422
    assert client.post(base, data=data(), files=[('files', ('a.png', PNG, 'image/png'))] * 5).status_code == 422
    monkeypatch.setattr('backend.checkins.MAX_FILE_BYTES', 10)
    assert client.post(base, data=data(), files={'files': ('large.png', PNG, 'image/png')}).status_code == 413
    assert client.get(base).json()['posts'] == []
    assert list((path / 'media').iterdir()) == []


def test_pagination_no_overlap(setup):
    client, _ = setup
    base = '/patients/p/checkins'
    for i in range(4):
        assert client.post(base, data=data(key=str(i))).status_code == 201
    first = client.get(base + '?limit=2').json()
    assert first['has_more']
    second = client.get(base + f"?limit=2&before_id={first['posts'][-1]['id']}").json()
    assert not second['has_more']
    assert {p['id'] for p in first['posts']}.isdisjoint(p['id'] for p in second['posts'])
