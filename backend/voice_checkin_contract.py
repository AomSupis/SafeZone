"""Voice check-in seam. NOT implemented: owned by Lucas (see docs/VOICE_CHECKIN_SEAM.md).

The route validates the agreed request shape, then answers 501.
Planned 201 response: {"id", "patient_id", "recorded_at", "summary", "mood", "stored": true}.
"""
from datetime import datetime
from typing import Literal, NoReturn

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

router = APIRouter()

class VoiceCheckinSummaryIn(BaseModel):
    recorded_at: datetime
    duration_s: float = Field(ge=1, le=120)
    language: Literal['th', 'en']
    transcript: str = Field(min_length=1, max_length=4000)
    summary: str = Field(min_length=1, max_length=1000)
    mood: Literal['good', 'ok', 'low', 'unknown'] | None = 'unknown'
    movement_note: str | None = Field(default=None, max_length=500)
    source: Literal['ai', 'manual'] = 'ai'

    @field_validator('recorded_at')
    @classmethod
    def timezone_required(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError('recorded_at must include a timezone')
        return value

@router.post('/patients/{pid}/checkins/voice', status_code=201, response_model=None)
def voice_checkin(pid: str, body: VoiceCheckinSummaryIn) -> NoReturn:
    raise HTTPException(status_code=501, detail='Voice check-in is not built yet (owned by Lucas). This is the agreed request shape.')
