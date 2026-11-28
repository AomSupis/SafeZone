"""Sends check-in prompts to a companion through the LINE Messaging API.

Needs a LINE Official Account: set LINE_CHANNEL_ACCESS_TOKEN, and SAFEZONE_PUBLIC_URL so the
buttons can open the one-tap page. Without a token nothing is sent and push() returns False.
Buttons are postbacks: a tap is sent to POST /line/webhook (needs LINE_CHANNEL_SECRET and a public HTTPS URL)."""
import base64
import hashlib
import hmac
import json
import logging
import os
import urllib.error
import urllib.request

PUSH_URL = 'https://api.line.me/v2/bot/message/push'
log = logging.getLogger('uvicorn.error')
last_error = ''          # why the latest send failed, for the demo console
REPLY_URL = 'https://api.line.me/v2/bot/message/reply'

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


def postback_data(token, action):
    return f'a={action}&t={token}'


def verify_signature(body, signature, secret):
    """LINE signs the raw request body with the channel secret (HMAC-SHA256, base64) in X-Line-Signature."""
    if not secret or not signature:
        return False
    digest = base64.b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()
    return hmac.compare_digest(digest, signature)


def build_message(outing, kind, lang='en'):
    title_text, body, buttons = TEXT.get(lang, TEXT['en'])[kind]
    return {
        'type': 'template', 'altText': title_text,
        # A buttons card with a title allows only 60 characters of text, so the heading goes in the text (limit 160).
        'template': {'type': 'buttons', 'text': f"{title_text}\n{body.format(title=outing['title'])}"[:160],
                     'actions': [{'type': 'postback', 'label': label[:20], 'displayText': label[:20],
                                  'data': postback_data(outing['companion_token'], action)} for label, action in buttons]},
    }


def _post(url, payload):
    token = os.environ.get('LINE_CHANNEL_ACCESS_TOKEN')
    if not token:
        return False
    request = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                     headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {token}'})
    return _send(request)


def _send(request):
    global last_error
    try:
        with urllib.request.urlopen(request, timeout=10):
            last_error = ''
            return True
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors='replace')[:500]
        last_error = f'LINE refused it ({error.code}): {detail}'
        log.warning('LINE rejected %s: %s %s', request.full_url, error.code, detail)
        return False
    except (urllib.error.URLError, TimeoutError) as error:
        last_error = f'Could not reach LINE: {error}'
        log.warning('LINE request to %s failed: %s', request.full_url, error)
        return False


def reply(reply_token, messages):
    """Answer an incoming event. Replies do not count against the monthly push quota."""
    return bool(reply_token) and _post(REPLY_URL, {'replyToken': reply_token, 'messages': messages})


def text(content):
    return {'type': 'text', 'text': content[:5000]}


def push(user_id, messages):
    global last_error
    token = os.environ.get('LINE_CHANNEL_ACCESS_TOKEN')
    if not token:
        last_error = 'LINE_CHANNEL_ACCESS_TOKEN is not set in the API'
        return False
    if not user_id:
        last_error = 'No LINE account is linked to this companion'
        return False
    request = urllib.request.Request(PUSH_URL, data=json.dumps({'to': user_id, 'messages': messages}).encode(),
                                     headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {token}'})
    return _send(request)


def set_webhook(url):
    """Point the channel's webhook at url (what the Webhook URL box in the LINE console does)."""
    token = os.environ.get('LINE_CHANNEL_ACCESS_TOKEN')
    if not token:
        return False
    request = urllib.request.Request('https://api.line.me/v2/bot/channel/webhook/endpoint', method='PUT',
                                     data=json.dumps({'endpoint': url}).encode(),
                                     headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {token}'})
    return _send(request)


if __name__ == '__main__':
    import sys
    try:
        from . import envfile
    except ImportError:
        import envfile
    envfile.load()
    if len(sys.argv) == 3 and sys.argv[1] == 'set-webhook':
        ok = set_webhook(sys.argv[2])
        print(('Webhook set to ' if ok else 'Could not set the webhook to ') + sys.argv[2])
        sys.exit(0 if ok else 1)
    sys.exit('usage: python -m backend.line_notify set-webhook https://host/line/webhook')
