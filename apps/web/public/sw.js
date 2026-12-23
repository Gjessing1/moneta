/* global self, fetch, Response, URL */

// Bundling the fallback in the worker keeps it available without caching any responses.
const offlinePage = /* HTML */ `<!doctype html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Moneta offline</title>
      <style>
        :root {
          color-scheme: light dark;
          font:
            16px/1.45 system-ui,
            sans-serif;
          background: #edf1ee;
          color: #17221f;
        }

        @media (prefers-color-scheme: dark) {
          :root {
            background: #0f1412;
            color: #e4ebe7;
          }
        }

        main {
          box-sizing: border-box;
          max-width: 640px;
          margin: auto;
          padding: 32px 16px;
        }

        header {
          font-size: 19px;
          font-weight: 700;
        }

        h1 {
          margin: 24px 0 8px;
        }

        p {
          margin: 0 0 20px;
        }

        a {
          display: inline-flex;
          align-items: center;
          min-height: 44px;
          color: inherit;
          font-weight: 600;
        }
      </style>
    </head>
    <body>
      <main>
        <header>Moneta</header>
        <h1>Moneta is offline</h1>
        <p>Reconnect to open your archive and bank accounts.</p>
        <a href="/">Try again</a>
      </main>
    </body>
  </html>`;

self.addEventListener('activate', function activate(event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', function navigate(event) {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.mode !== 'navigate' ||
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  // Let online requests reach SSO, including when it responds with a redirect or an error.
  event.respondWith(
    fetch(request, { cache: 'no-store' }).catch(function offline() {
      return new Response(offlinePage, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }),
  );
});
