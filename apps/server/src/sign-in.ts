import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { entryHeader, entryIcon, entryStyles } from './entry-layout.ts';

// Both the form action and the post-login location come from this fixed list.
export const APP_PAGES = [
  ...[8, 4, 2, 1].flatMap((count, index) => {
    const round = index + 1;
    return ['matchups/scores/' + round, ...Array.from({ length: count }, (_, i) => 'matchups/' + round + '/' + (i + 1))]
      .map(slug => ({ path: '/' + slug, action: '/sign-in?next=' + slug }));
  }),
  { path: '/teams', action: '/sign-in?next=teams' },
  { path: '/draft', action: '/sign-in?next=draft' },
  { path: '/matchups/scores', action: '/sign-in?next=matchups/scores' },
  { path: '/matchups/nfl', action: '/sign-in?next=matchups/nfl' },
  { path: '/setup/timing', action: '/sign-in?next=setup/timing' },
  { path: '/matchups', action: '/sign-in?next=matchups' },
  { path: '/practice', action: '/sign-in?next=practice' },
  { path: '/setup', action: '/sign-in?next=setup' },
  { path: '/setup/rosters', action: '/sign-in?next=setup/rosters' },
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
  const sharedPage = options.page?.path.startsWith('/matchups/') || options.page?.path === '/draft';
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
  <meta name="theme-color" content="#102e29">
  <title>${options.error ? 'Sign-in error' : 'Commissioner sign-in'} · Howieszn</title>
  ${entryIcon}
  <style nonce="${nonce}">${entryStyles}</style>
</head>
<body>
  <main>
    ${entryHeader}
    <div class="content">
      <form method="post" action="${escapeHtml(action)}" enctype="application/x-www-form-urlencoded" aria-labelledby="title">
        <small>Commissioner access</small>
        <h1 id="title">Sign in</h1>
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
        ${sharedPage ? `<strong>Playing as a manager?</strong>
        <p>Open this link in the browser you joined with. On a new device, ask your commissioner for a private invite.</p>` :
        `<strong>Joining as a manager?</strong>
        <p>Open your commissioner’s invite link.</p>`}
      </footer>
    </div>
  </main>
</body>
</html>`);
}
