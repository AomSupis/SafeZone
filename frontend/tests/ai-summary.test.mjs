import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {REPORT_WORDS} from '../lib/care-overview.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const code = ts.transpileModule(readFileSync(new URL('../components/companion/AIReportSummary.tsx', import.meta.url), 'utf8'), {
  compilerOptions: {jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
}).outputText;
const module = {exports: {}};
runInNewContext(code, {exports: module.exports, require: name => name === '../../lib/care-overview' ? {REPORT_WORDS} : require(name)});
const AIReportSummary = module.exports.default;
const text = {en: 'They would welcome some company.', th: 'เจ้าตัวอยากมีเพื่อนคุย', evidence_ids: [2]};
const report = {ai_summary_status: 'ready', ai_summary: {overall: text, observations: [text], follow_up: [text], unknown: []}};

test('switching an existing AI report selects all headings and content in the new language', () => {
  const thai = renderToStaticMarkup(React.createElement(AIReportSummary, {report, lang: 'th'}));
  assert.ok(thai.includes(text.th));
  assert.ok(thai.includes(REPORT_WORDS.th.overall));
  assert.ok(!thai.includes(text.en) && !thai.includes('Suggested follow-up'));
  const english = renderToStaticMarkup(React.createElement(AIReportSummary, {report, lang: 'en'}));
  assert.ok(english.includes(text.en) && english.includes(REPORT_WORDS.en.overall));
  assert.ok(!english.includes(text.th));
});

test('unavailable AI analysis is never rendered as a successful generated report', () => {
  assert.equal(renderToStaticMarkup(React.createElement(AIReportSummary, {
    report: {...report, ai_summary_status: 'unavailable'}, lang: 'en',
  })), '');
});
