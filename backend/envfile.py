"""Loads KEY=value lines from .env files into os.environ without overriding variables already set.

Looks at <repo>/.env and backend/.env. Kept dependency-free on purpose."""
import os
from pathlib import Path


def parse(text):
    values = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, _, value = line.partition('=')
        key, value = key.strip().removeprefix('export ').strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in '"\'':
            value = value[1:-1]
        elif ' #' in value:
            value = value.split(' #', 1)[0].rstrip()
        if key:
            values[key] = value
    return values


def load(paths=None):
    here = Path(__file__).resolve().parent
    for path in paths or (here.parent / '.env', here / '.env'):
        if Path(path).is_file():
            for key, value in parse(Path(path).read_text()).items():
                os.environ.setdefault(key, value)
