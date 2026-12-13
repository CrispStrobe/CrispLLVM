import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { pagesDiagnostics } from './pages-diagnostics.mjs';

const base = 'https://crispstrobe.github.io/CrispLLVM/packs/0.6.0/';
function fixture() {
  const context = new EventEmitter(), page = new EventEmitter();
  const diagnostics = pagesDiagnostics();
  diagnostics.packageBase(base);
  diagnostics.attach(context, page);
  return { context, page, diagnostics };
}

test('captures failed public fetches and useful response headers without secrets or bodies', () => {
  const { context, diagnostics } = fixture();
  const url = base + 'resource/include/__float_header_macro.h';
  context.emit('response', { url: () => url, status: () => 200,
    headers: () => ({ 'access-control-allow-origin': '*', 'content-length': '449',
      'content-type': 'text/plain', 'set-cookie': 'not retained' }) });
  context.emit('requestfailed', { url: () => url, method: () => 'GET',
    failure: () => ({ errorText: 'net::ERR_HTTP2_PROTOCOL_ERROR' }) });
  // App-shell and unrelated provider requests do not fill package diagnostics.
  context.emit('response', { url: () => 'http://127.0.0.1:1234/', status: () => 200 });
  context.emit('requestfailed', { url: () => 'https://example.com/', failure: () => null });
  const report = diagnostics.snapshot();
  assert.equal(report.responses.length, 1);
  assert.deepEqual(report.responses[0].headers, {
    'access-control-allow-origin': '*', 'content-type': 'text/plain', 'content-length': '449' });
  assert.equal(report.responses[0].status, 200);
  assert.equal(report.requestFailures[0].url, url);
  assert.equal(report.requestFailures[0].errorText, 'net::ERR_HTTP2_PROTOCOL_ERROR');
  assert.equal(report.requestFailures.length, 1);
});

test('bounds recent metadata and preserves the original counts and last completed member', () => {
  const { context, page, diagnostics } = fixture();
  for (let i = 0; i < 40; i++) {
    const url = base + i;
    context.emit('response', { url: () => url, status: () => 200,
      headers: () => ({ 'access-control-allow-origin': '*', vary: 'x'.repeat(5000) }) });
    context.emit('requestfailed', { url: () => url, method: () => 'GET',
      failure: () => ({ errorText: 'e'.repeat(5000) }) });
    page.emit('console', { type: () => 'error', text: () => 'c'.repeat(5000),
      location: () => ({ url, lineNumber: 1, columnNumber: 2 }) });
  }
  page.emit('console', { type: () => 'log', text: () => 'ignored' });
  diagnostics.installProgress({ file: 'previous.h', done: 15, total: 287, bytes: 42, totalBytes: 104110800,
    extra: 'not retained' });
  const report = diagnostics.snapshot();
  assert.deepEqual(report.counts, { consoleErrors: 40, requestFailures: 40, responses: 40 });
  for (const key of ['consoleErrors', 'requestFailures', 'responses']) assert.equal(report[key].length, report.limit);
  assert.equal(report.responses[0].url, base + '16');
  assert.equal(report.responses.at(-1).url, base + '39');
  assert.equal(report.responses[0].headers.vary.length, 512);
  assert.equal(report.requestFailures[0].errorText.length, 2048);
  assert.equal(report.consoleErrors[0].text.length, 2048);
  assert.deepEqual(report.progress, { file: 'previous.h', done: 15, total: 287, bytes: 42, totalBytes: 104110800 });
});

test('captures browser exceptions and permits changing from index to exact package scope', () => {
  const { context, page, diagnostics } = fixture();
  diagnostics.packageBase('https://crispstrobe.github.io/CrispLLVM/packs/');
  context.emit('requestfailed', { url: () => 'https://crispstrobe.github.io/CrispLLVM/packs/index.json',
    method: () => 'GET', failure: () => null });
  diagnostics.packageBase(base);
  page.emit('pageerror', new Error('browser detail'));
  diagnostics.installProgress(null);
  const report = diagnostics.snapshot();
  assert.equal(report.requestFailures[0].errorText, '');
  assert.equal(report.consoleErrors[0].type, 'pageerror');
  assert.equal(report.consoleErrors[0].text, 'browser detail');
  assert.equal(report.progress, null);
});
