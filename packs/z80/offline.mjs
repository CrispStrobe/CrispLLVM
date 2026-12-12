// Playwright emits "request" even for a failed offline fetch. Observe the
// whole context so a Worker cannot silently try a network fallback. The page
// and its static modules are reloaded from the test service worker's cache.
export function watchOfflineRequests(context, pageUrl, shell) {
  const cached = new Set(shell.map(path => new URL(path, pageUrl).href));
  const unexpected = [];
  context.on('request', request => {
    const url = request.url();
    if (!/^https?:/.test(url)) return;
    if (request.method() === 'GET' && cached.has(url)) return;
    unexpected.push(request.method() + ' ' + url);
  });
  return unexpected;
}
