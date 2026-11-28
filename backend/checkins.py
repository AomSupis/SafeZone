"""Local demo check-in feed. Roles are display labels, not authentication."""
import os
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

if __package__:
    from .clock import clock
else:
    from clock import clock

MAX_FILES = 4
MAX_FILE_BYTES = 25 * 1024 * 1024
MAX_TOTAL_BYTES = 100 * 1024 * 1024
TYPES = {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
         'image/gif': '.gif', 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov'}


def matches_media(data, mime):
    if mime == 'image/jpeg': return data.startswith(b'\xff\xd8\xff')
    if mime == 'image/png': return data.startswith(b'\x89PNG\r\n\x1a\n')
    if mime == 'image/gif': return data.startswith((b'GIF87a', b'GIF89a'))
    if mime == 'image/webp': return data.startswith(b'RIFF') and data[8:12] == b'WEBP'
    if mime == 'video/webm': return data.startswith(b'\x1aE\xdf\xa3')
    return len(data) >= 12 and data[4:8] == b'ftyp'


class Author(BaseModel):
    author_name: str = Field(min_length=1, max_length=60)
    author_role: Literal['patient', 'caregiver']
    client_id: str = Field(min_length=1, max_length=80, pattern=r'^[a-zA-Z0-9_-]+$')

    @field_validator('author_name')
    @classmethod
    def clean_name(cls, value):
        if not value.strip(): raise ValueError('Name is required')
        return value.strip()


class CommentIn(Author):
    text: str = Field(min_length=1, max_length=2000)

    @field_validator('text')
    @classmethod
    def clean_text(cls, value):
        if not value.strip(): raise ValueError('Comment is required')
        return value.strip()


def register_checkins(app, db_path):
    db_path = Path(db_path)
    media_root = Path(os.environ.get('CHECKIN_MEDIA_PATH', str(db_path.parent / 'checkin-media')))
    media_root.mkdir(parents=True, exist_ok=True)

    @contextmanager
    def database():
        connection = sqlite3.connect(db_path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute('PRAGMA foreign_keys=ON')
        try: yield connection
        finally: connection.close()

    with database() as db:
        db.executescript('''
            CREATE TABLE IF NOT EXISTS checkin_posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT NOT NULL,
                author_name TEXT NOT NULL, author_role TEXT NOT NULL, text TEXT NOT NULL,
                created_at TEXT NOT NULL, client_id TEXT NOT NULL,
                UNIQUE(patient_id, client_id)
            );
            CREATE INDEX IF NOT EXISTS checkin_patient ON checkin_posts(patient_id, id DESC);
            CREATE TABLE IF NOT EXISTS checkin_media (
                id TEXT PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES checkin_posts(id),
                mime TEXT NOT NULL, size INTEGER NOT NULL, filename TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS checkin_comments (
                id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES checkin_posts(id),
                author_name TEXT NOT NULL, author_role TEXT NOT NULL, text TEXT NOT NULL,
                created_at TEXT NOT NULL, client_id TEXT NOT NULL, UNIQUE(post_id, client_id)
            );
            CREATE INDEX IF NOT EXISTS checkin_comment_post ON checkin_comments(post_id, id);
        ''')

    def patient(value):
        if not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', value):
            raise HTTPException(422, 'invalid_patient')
        return value

    def post_data(db, rows):
        result = []
        for row in rows:
            item = dict(row)
            item.pop('client_id', None)
            item['media'] = [dict(m) for m in db.execute('SELECT id, mime, size FROM checkin_media WHERE post_id=? ORDER BY rowid', (row['id'],))]
            item['comments'] = [dict(c) for c in db.execute('SELECT id, author_name, author_role, text, created_at FROM checkin_comments WHERE post_id=? ORDER BY id', (row['id'],))]
            result.append(item)
        return result

    router = APIRouter(prefix='/patients/{patient_id}/checkins', tags=['Check-ins'])

    @router.get('')
    def list_posts(patient_id: str, limit: int = Query(50, ge=1, le=100), before_id: int | None = Query(None, ge=1)):
        with database() as db:
            rows = db.execute('SELECT * FROM checkin_posts WHERE patient_id=? AND (? IS NULL OR id<?) ORDER BY id DESC LIMIT ?',
                              (patient(patient_id), before_id, before_id, limit + 1)).fetchall()
            return {'posts': post_data(db, rows[:limit]), 'has_more': len(rows) > limit}

    @router.post('', status_code=201)
    async def create_post(patient_id: str, author_name: str = Form(..., min_length=1, max_length=60),
                          author_role: Literal['patient', 'caregiver'] = Form(...),
                          client_id: str = Form(..., min_length=1, max_length=80, pattern=r'^[a-zA-Z0-9_-]+$'),
                          text: str = Form('', max_length=4000), files: list[UploadFile] = File(default=[])):
        pid = patient(patient_id)
        if not author_name.strip(): raise HTTPException(422, 'invalid_author')
        if len(files) > MAX_FILES: raise HTTPException(422, 'too_many_files')
        if not text.strip() and not files: raise HTTPException(422, 'empty_post')
        saved = []
        completed = False
        total = 0
        try:
            # A stable client ID lets retries return the already committed post.
            with database() as db:
                existing = db.execute('SELECT * FROM checkin_posts WHERE patient_id=? AND client_id=?', (pid, client_id)).fetchone()
                if existing: return post_data(db, [existing])[0]
            for upload in files:
                mime = upload.content_type or ''
                if mime not in TYPES: raise HTTPException(415, 'unsupported_media')
                media_id = uuid4().hex
                filename = media_id + TYPES[mime]
                path = media_root / filename
                saved.append({'id': media_id, 'filename': filename, 'mime': mime, 'size': 0})
                with path.open('xb') as output:
                    first = True
                    while chunk := await upload.read(1024 * 1024):
                        if first and not matches_media(chunk, mime): raise HTTPException(415, 'unsupported_media')
                        first = False
                        saved[-1]['size'] += len(chunk)
                        total += len(chunk)
                        if saved[-1]['size'] > MAX_FILE_BYTES or total > MAX_TOTAL_BYTES:
                            raise HTTPException(413, 'file_too_large')
                        output.write(chunk)
                    if first: raise HTTPException(422, 'empty_file')
            with database() as db:
                try:
                    db.execute('BEGIN IMMEDIATE')
                    existing = db.execute('SELECT * FROM checkin_posts WHERE patient_id=? AND client_id=?', (pid, client_id)).fetchone()
                    if existing: return post_data(db, [existing])[0]
                    cur = db.execute('INSERT INTO checkin_posts(patient_id,author_name,author_role,text,created_at,client_id) VALUES(?,?,?,?,?,?)',
                                     (pid, author_name.strip(), author_role, text.strip(), clock.now().isoformat(), client_id))
                    for media in saved:
                        db.execute('INSERT INTO checkin_media(id,post_id,mime,size,filename) VALUES(?,?,?,?,?)',
                                   (media['id'], cur.lastrowid, media['mime'], media['size'], media['filename']))
                    row = db.execute('SELECT * FROM checkin_posts WHERE id=?', (cur.lastrowid,)).fetchone()
                    result = post_data(db, [row])[0]
                    db.commit()
                    completed = True
                    return result
                except Exception:
                    db.rollback()
                    raise
        finally:
            for upload in files: await upload.close()
            if not completed:
                for media in saved: (media_root / media['filename']).unlink(missing_ok=True)

    @router.post('/{post_id}/comments', status_code=201)
    def comment(patient_id: str, post_id: int, body: CommentIn):
        with database() as db:
            if not db.execute('SELECT 1 FROM checkin_posts WHERE id=? AND patient_id=?', (post_id, patient(patient_id))).fetchone():
                raise HTTPException(404, 'post_not_found')
            db.execute('INSERT OR IGNORE INTO checkin_comments(post_id,author_name,author_role,text,created_at,client_id) VALUES(?,?,?,?,?,?)',
                       (post_id, body.author_name, body.author_role, body.text, clock.now().isoformat(), body.client_id))
            result = dict(db.execute('SELECT id,author_name,author_role,text,created_at FROM checkin_comments WHERE post_id=? AND client_id=?', (post_id, body.client_id)).fetchone())
            db.commit()
            return result

    @router.get('/media/{media_id}')
    def media_file(patient_id: str, media_id: str):
        with database() as db:
            row = db.execute('SELECT m.* FROM checkin_media m JOIN checkin_posts p ON p.id=m.post_id WHERE m.id=? AND p.patient_id=?', (media_id, patient(patient_id))).fetchone()
        if not row or not (media_root / row['filename']).is_file(): raise HTTPException(404, 'media_not_found')
        return FileResponse(media_root / row['filename'], media_type=row['mime'], headers={'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600'})

    app.include_router(router)
