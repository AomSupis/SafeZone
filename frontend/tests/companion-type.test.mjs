import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const chat = readFileSync(new URL('../components/companion/CompanionChat.tsx', import.meta.url), 'utf8');
const words = readFileSync(new URL('../lib/companion.ts', import.meta.url), 'utf8');

test('live AI voice is opt-in: /status never switches it on, so Start is not held back by consent', () => {
  assert.match(chat, /useState\(false\);\n\s*const \[consent/);
  assert.doesNotMatch(chat, /setOnline\(info\.realtime_available\)/);
});

test('a text box, Send and quick phrases are shown for every non-realtime session, voice or not', () => {
  assert.match(chat, /chat\.mode !== 'realtime' && <form className="ai-input ai-type"/);
  assert.match(chat, /<textarea id="ai-type-box"/);
  assert.match(chat, /t\.quick\.map\(phrase =>/);
  assert.match(chat, /sendTyped\(phrase\)/);
  // The form is not inside VoicePanel, so a browser without speech APIs still gets it.
  assert.doesNotMatch(readFileSync(new URL('../components/companion/VoicePanel.tsx', import.meta.url), 'utf8'), /ai-type/);
});

test('typed-fallback copy exists in English and Thai', () => {
  assert.equal((words.match(/typeTitle: '/g) || []).length, 2);
  assert.equal((words.match(/placeholder: '/g) || []).length, 2);
});
