"""Browser origins the API trusts, from SAFEZONE_CORS_ORIGINS (comma list). One rule for CORS and for
routes that check Origin themselves (the companion's paid realtime voice call)."""
import os

DEFAULT_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000']


def allowed_origins() -> list[str]:
    origins = [entry.strip().removesuffix('/') for entry in os.environ.get('SAFEZONE_CORS_ORIGINS', '').split(',') if entry.strip()]
    if any('*' in origin for origin in origins):
        raise RuntimeError('Wildcard origins are not allowed')
    return origins or list(DEFAULT_ORIGINS)
