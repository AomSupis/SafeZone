import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CARE_WORDS, DEFAULT_SERVICES, careRows} from '../lib/care-services.ts';
import {paths} from '../lib/api.ts';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('both future integrations show with a Coming soon / demo badge, in EN and TH', () => {
  for (const lang of ['en', 'th']) {
    const rows = careRows(lang, null);
    assert.deepEqual(rows.map((r) => r.id), DEFAULT_SERVICES);
    for (const r of rows) assert.ok(r.name && r.description && r.badge);
  }
  assert.equal(careRows('en', null)[0].name, 'Hospital transport');
  assert.match(CARE_WORDS.en.badge, /Coming soon · demo/);
  assert.match(CARE_WORDS.en.sent, /Nothing was booked or sent/);
});

test('rows follow the API list, ignoring unknown services', () => {
  const view = {patient_id: 'p', demo: true, label: '', writable: true, services: [
    {id: 'checkup_booking', name: 'x', description: 'y', state: 'coming_soon'}, {id: 'taxi', name: 't', description: 't', state: 'coming_soon'}]};
  assert.deepEqual(careRows('en', view).map((r) => r.id), ['checkup_booking']);
});

test('paths and wiring: the caregiver Health screen renders Care services; the shared cards stay API-free', () => {
  assert.equal(paths.careServices('patient_001'), '/patients/patient_001/care-services');
  assert.equal(paths.careServiceRequest('patient_001', 'hospital_transport'), '/patients/patient_001/care-services/hospital_transport/request');
  assert.match(read('../components/caregiver/Health.tsx'), /<CareServices lang=\{lang\}/);
  assert.doesNotMatch(read('../components/health/HealthCards.tsx'), /useCareServices|apiFetch/);
});
