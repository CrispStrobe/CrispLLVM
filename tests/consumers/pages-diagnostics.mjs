// Keep browser transport evidence separate from passing package receipts.
// Only package responses and bounded error/progress metadata are retained.
const limit = 24;
const textLimit = 2048;
const headerNames = ['access-control-allow-origin', 'access-control-allow-credentials',
  'content-type', 'content-length', 'content-encoding', 'cache-control', 'vary', 'age', 'x-cache'];
const clip = (value, maximum = textLimit) => String(value ?? '').slice(0, maximum);

export function pagesDiagnostics() {
  const consoleErrors = [], requestFailures = [], responses = [];
  const counts = { consoleErrors: 0, requestFailures: 0, responses: 0 };
  let base, progress = null;
  const relevant = url => base && url.startsWith(base);
  const append = (name, list, entry) => {
    counts[name]++;
    list.push({ at: new Date().toISOString(), ...entry });
    if (list.length > limit) list.shift();
  };
  return {
    packageBase(url) { base = url; },
    attach(context, page) {
      page.on('console', message => {
        if (message.type() !== 'error') return;
        const location = message.location();
        append('consoleErrors', consoleErrors, { type: 'console', text: clip(message.text()),
          url: clip(location.url), line: location.lineNumber, column: location.columnNumber });
      });
      page.on('pageerror', error => {
        append('consoleErrors', consoleErrors, { type: 'pageerror', text: clip(error.message) });
      });
      context.on('requestfailed', request => {
        const url = request.url();
        if (!relevant(url)) return;
        append('requestFailures', requestFailures, { url: clip(url), method: request.method(),
          errorText: clip(request.failure()?.errorText) });
      });
      context.on('response', response => {
        const url = response.url();
        if (!relevant(url)) return;
        const available = response.headers();
        const headers = Object.fromEntries(headerNames.filter(name => available[name] !== undefined)
          .map(name => [name, clip(available[name], 512)]));
        append('responses', responses, { url: clip(url), status: response.status(), headers });
      });
    },
    installProgress(value) {
      if (!value || typeof value !== 'object') return;
      progress = { file: clip(value.file), ...Object.fromEntries(
        ['done', 'total', 'bytes', 'totalBytes'].filter(key => Number.isSafeInteger(value[key]))
          .map(key => [key, value[key]])) };
    },
    snapshot() {
      return { limit, counts: { ...counts }, consoleErrors: [...consoleErrors],
        requestFailures: [...requestFailures], responses: [...responses], progress };
    },
  };
}
