"""Sends check-in prompts to a companion through the LINE Messaging API.

Needs a LINE Official Account: set LINE_CHANNEL_ACCESS_TOKEN, and SAFEZONE_PUBLIC_URL so the
buttons can open the one-tap page. Without a token nothing is sent and push() returns False.
The buttons are links to that page, which needs no webhook; in-chat postback buttons would."""
import json
import os
import urllib.error
import urllib.request

PUSH_URL = 'https://api.line.me/v2/bot/message/push'

TEXT = {
    'en': {
        'depart': ('Ready to set off?', "{title}. Tap when you leave. Mum's left-safe-zone alert pauses while you travel.",
                   [("We're on our way", 'depart'), ('Not yet', 'not_yet')]),
        'arrive': ('Have you arrived?', "{title}. Tap to confirm she is there and settled.",
                   [("We've arrived", 'arrived'), ('I need a hand', 'need_help'), ("I can't see her", 'cannot_see')]),
        'checkin': ('Is Mum okay?', '{title}. One tap is enough.',
                    [('All fine', 'ok'), ('I need a hand', 'need_help'), ("I can't see her", 'cannot_see')]),
        'reminder': ('Check-in waiting', "Mum's check-in for {title} is still waiting. One tap is enough.",
                     [('All fine', 'ok'), ('I need a hand', 'need_help'), ("I can't see her", 'cannot_see')]),
    },
}


def public_url():
    return os.environ.get('SAFEZONE_PUBLIC_URL', 'http://localhost:3000').rstrip('/')


def action_url(token, action):
    return f'{public_url()}/checkin/{token}?action={action}'


def build_message(outing, kind, lang='en'):
    title_text, body, buttons = TEXT.get(lang, TEXT['en'])[kind]
    return {
        'type': 'template', 'altText': title_text,
        'template': {'type': 'buttons', 'title': title_text[:40], 'text': body.format(title=outing['title'])[:160],
                     'actions': [{'type': 'uri', 'label': label[:20], 'uri': action_url(outing['companion_token'], action)}
                                 for label, action in buttons]},
    }


def push(user_id, messages):
    token = os.environ.get('LINE_CHANNEL_ACCESS_TOKEN')
    if not token or not user_id:
        return False
    request = urllib.request.Request(PUSH_URL, data=json.dumps({'to': user_id, 'messages': messages}).encode(),
                                     headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {token}'})
    try:
        with urllib.request.urlopen(request, timeout=10):
            return True
    except (urllib.error.URLError, TimeoutError):
        return False
