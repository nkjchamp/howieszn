import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';

/** The invitation opens before authentication. Keep it separate from the league app. */
export function serveJoin(response: ServerResponse): void {
  const nonce = randomBytes(18).toString('base64');
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  });
  response.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>League invitation · Howieszn</title>
  <style nonce="${nonce}">
    * { box-sizing: border-box }
    body {
      margin: 0; min-height: 100vh; min-height: 100dvh; padding: 16px;
      display: grid; place-items: center; background: #f6f7f3; color: #202b29;
      font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    main {
      width: min(100%, 440px); min-width: 0; overflow: hidden;
      border: 1px solid #dce2da; border-radius: 20px; background: white;
      box-shadow: 0 12px 36px #202b2910; --inset: clamp(22px, 6vw, 36px);
    }
    header {
      display: flex; align-items: center; gap: 10px; position: relative;
      padding: 26px var(--inset); background: #202b29; color: white;
      font-size: 20px; font-weight: 800; letter-spacing: -.7px;
    }
    header b {
      display: grid; place-items: center; width: 32px; height: 32px;
      border-radius: 8px; color: #202b29; background: #ddf3b8;
    }
    svg { position: absolute; right: 0; width: min(40%, 150px) }
    section { padding: var(--inset) }
    small { font-size: 11px; font-weight: 750; color: #23614c; letter-spacing: 1.4px; text-transform: uppercase }
    h1 { margin: 6px 0 14px; font-size: clamp(28px, 6vw, 34px); line-height: 1.12; letter-spacing: -1px }
    p { margin: 0; color: #53625b; overflow-wrap: anywhere }
    button {
      margin-top: 26px; width: 100%; padding: 13px; font: inherit; font-weight: 650;
      cursor: pointer; background: #23614c; color: white; border: 0; border-radius: 9px;
    }
    button:hover { background: #194a3a }
    button:focus-visible { outline: 3px solid #2876a0; outline-offset: 3px }
    button:disabled { opacity: .72; cursor: wait }
    [role=alert]:not(:empty) { margin-top: 16px; color: #9e3e2f; font-size: 14px }
  </style>
</head>
<body>
  <main>
    <header><b aria-hidden="true">h</b>howieszn
      <svg aria-hidden="true" viewBox="0 0 150 84" fill="none" stroke="#ddf3b8" stroke-width="2" stroke-linecap="round">
        <path d="M6 84Q20 40 72 63T141 36" stroke-dasharray="4 7" opacity=".55"/>
        <g transform="translate(85 36) rotate(-30)">
          <path d="M-36 0Q0-40 36 0Q0 40-36 0Z" fill="#23614c"/>
          <path d="M-22-12V12M22-12V12M-12 0H12M-7-4V4M0-4V4M7-4V4"/>
        </g>
      </svg>
    </header>
    <section>
      <small>Manager invitation</small>
      <h1>You’re invited</h1>
      <p id="info">Use this one-time link to manage your teams here. Joining signs you out on other devices.</p>
      <button type="button" hidden>Join league</button>
      <p role="alert"></p>
      <noscript>Enable JavaScript and reopen your invitation link to join.</noscript>
    </section>
  </main>
  <script nonce="${nonce}">
    (() => {
      // Keep the secret in this closure only. Opening the link never redeems it.
      const token = location.hash.slice(1);
      const league = new URLSearchParams(location.search).get('league');
      const query = league ? '?league=' + encodeURIComponent(league) : '';
      history.replaceState(null, '', '/api/join' + query);
      // Pasting a replacement link into the same tab may only change the fragment.
      window.addEventListener('hashchange', () => location.reload());
      const button = document.querySelector('button');
      const error = document.querySelector('[role=alert]');
      function unavailable(message) {
        document.querySelector('h1').textContent = 'Invitation unavailable';
        document.getElementById('info').textContent = message;
        button.hidden = true;
        error.textContent = 'Ask your commissioner for a fresh link.';
      }
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
        unavailable('This page is missing a valid invitation. Open the complete link your commissioner sent.');
        return;
      }
      button.hidden = false;
      button.addEventListener('click', async () => {
        button.disabled = true;
        button.textContent = 'Joining…';
        error.textContent = '';
        try {
          const response = await fetch('/api/join' + query, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token })
          });
          const result = await response.json();
          if (response.ok && result?.ok === true) {
            location.replace('/' + query);
            return;
          }
          if (response.status >= 400 && response.status < 500 && response.status !== 429) {
            if (response.status === 409) {
              document.querySelector('h1').textContent = 'Already signed in';
              document.getElementById('info').textContent = result.error.message;
              button.hidden = true;
              error.textContent = 'This action did not use your invitation.';
              return;
            }
            unavailable(result?.error?.message || 'This link has expired or has already been used.');
            return;
          }
        } catch {
          // A failed response can leave the outcome unknown. Never retry automatically.
        }
        error.textContent = 'We couldn’t confirm you joined. Check your connection and try again.';
        button.textContent = 'Try again';
        button.disabled = false;
      });
    })();
  </script>
</body>
</html>`);
}
