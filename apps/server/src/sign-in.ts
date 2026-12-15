import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';

// Both the form action and the post-login location come from this fixed list.
export const APP_PAGES = [
  { path: '/practice', action: '/sign-in?next=practice' },
  { path: '/setup', action: '/sign-in?next=setup' },
  { path: '/setup/order', action: '/sign-in?next=setup/order' },
  { path: '/setup/scoring', action: '/sign-in?next=setup/scoring' },
  { path: '/updates', action: '/sign-in?next=updates' },
] as const;

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

/** A standard form also works in mobile browsers without HTTP authentication prompts. */
export function serveSignIn(response: ServerResponse, options: { username: string; destination?: string; error?: string; status?: number; page?: typeof APP_PAGES[number] }): void {
  const destination = options.destination && /^\?league=[a-f0-9-]{36}$/.test(options.destination) ? options.destination : '';
  const action = (options.page?.action ?? '/sign-in') + (options.page ? destination.replace('?', '&') : destination);
  const nonce = randomBytes(18).toString('base64');
  response.writeHead(options.status ?? 200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  });
  response.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#202b29">
  <title>${options.error ? 'Sign-in error' : 'Commissioner sign-in'} · Howieszn</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23202b29'/%3E%3Cpath fill='%23ddf3b8' d='M9 6h4v8q2-3 5-3 6 0 6 7v8h-4v-8q0-3-3-3-4 0-4 4v7H9Z'/%3E%3C/svg%3E">
  <style nonce="${nonce}">
    * { box-sizing: border-box }
    body {
      margin: 0; min-height: 100vh; min-height: 100dvh; padding: 16px;
      display: grid; place-items: center; background: #f6f7f3; color: #202b29;
      font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    main {
      --inset: clamp(22px, 6vw, 36px);
      width: min(100%, 440px); min-width: 0; overflow: hidden;
      border: 1px solid #dce2da; border-radius: 20px; background: white;
      box-shadow: 0 12px 36px #202b2910;
    }
    header {
      display: flex; align-items: center; gap: 10px; position: relative; overflow: hidden;
      padding: 26px var(--inset); background: #202b29; color: white;
      font-size: 20px; font-weight: 800; letter-spacing: -.7px;
    }
    header b {
      display: grid; place-items: center; width: 32px; height: 32px;
      border-radius: 8px; color: #202b29; background: #ddf3b8;
    }
    header svg { position: absolute; right: 0; width: min(40%, 150px) }
    form { padding: var(--inset) }
    small { display: block; font-size: 11px; font-weight: 750; color: #23614c; letter-spacing: 1.4px; text-transform: uppercase }
    h1 { margin: 6px 0 10px; font-size: clamp(30px, 7vw, 36px); line-height: 1.12; letter-spacing: -1px }
    p { color: #53625b; margin: 0; font-size: 15px; overflow-wrap: anywhere }
    [role=alert] { margin-top: 16px; border-radius: 8px; padding: 12px; background: #fff1ec; color: #913725; font-size: 14px }
    label { display: block; margin: 18px 0 6px; font-size: 14px; font-weight: 650 }
    input, button { display: block; width: 100%; min-height: 48px; padding: 11px 13px; font: inherit; border-radius: 9px }
    input { min-width: 0; background: white; border: 1px solid #9caea1; color: inherit }
    button { margin-top: 24px; border: 0; cursor: pointer; font-weight: 650; background: #23614c; color: white }
    button:hover { background: #194a3a }
    input:focus, button:focus-visible { outline: 3px solid #2876a0; outline-offset: 3px }
    footer { background: #f6f9f2; border-top: 1px solid #dce2da; padding: 18px var(--inset); font-size: 14px }
    footer p { margin-top: 3px; font-size: inherit }
    @media (max-height: 680px) {
      header { padding-block: 16px }
      form { padding-block: 18px }
      label, button { margin-top: 14px }
      footer { padding-block: 14px }
    }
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
    <form method="post" action="${escapeHtml(action)}" enctype="application/x-www-form-urlencoded" aria-labelledby="title">
      <small>Commissioner access</small>
      <h1 id="title">Sign in</h1>
      <p>Use your existing preview username and password.</p>
      ${options.error ? `<p role="alert" id="error">${escapeHtml(options.error)}</p>` : ''}
      <label for="username">Username</label>
      <input id="username" name="username" type="text" autocomplete="username" autocapitalize="none"
        autocorrect="off" spellcheck="false" enterkeyhint="next" required${options.username === 'preview' ? ' value="preview"' : ''}>
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" enterkeyhint="go"
        required${options.error ? ' aria-describedby="error"' : ''}>
      <button type="submit">Sign in</button>
    </form>
    <footer>
      <strong>Joining as a manager?</strong>
      <p>Open the private invitation link your commissioner sent you.</p>
    </footer>
  </main>
</body>
</html>`);
}
