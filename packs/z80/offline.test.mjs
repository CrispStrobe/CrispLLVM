import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { watchOfflineRequests } from './offline.mjs';

test('offline gate allows exact cached shell reads and local blob modules only', () => {
  const context = new EventEmitter();
  const base = 'http://127.0.0.1:8080/';
  const attempt = (url, method = 'GET') => context.emit('request', { url: () => url, method: () => method });
  attempt(base + 'pack/manifest.json'); // initial online install
  const unexpected = watchOfflineRequests(context, base, ['/', '/client/worker.mjs']);
  attempt(base);
  attempt(base + 'client/worker.mjs');
  attempt('blob:' + base + 'abc');
  assert.deepEqual(unexpected, []);
  // The browser can block each of these before the server sees a request.
  attempt(base + 'pack/clang.wasm');
  attempt('https://example.org/client/worker.mjs');
  attempt(base + 'client/worker.mjs?reload');
  attempt(base, 'POST');
  assert.deepEqual(unexpected, [
    'GET ' + base + 'pack/clang.wasm',
    'GET https://example.org/client/worker.mjs',
    'GET ' + base + 'client/worker.mjs?reload',
    'POST ' + base,
  ]);
});
