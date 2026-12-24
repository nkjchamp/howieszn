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
  { path: '/how-to-play', action: '/sign-in?next=how-to-play' },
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
    'Content-Security-Policy': `default-src 'none'; connect-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
  });
  response.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#102e29">
  <title>${options.error ? 'Sign-in error' : 'Sign in'} · Howieszn</title>
  ${entryIcon}
  <style nonce="${nonce}">${entryStyles}
    #manager-access { margin-top: 14px; padding-bottom: 18px; border-bottom: 1px solid var(--line); margin-bottom: 20px }
    #manager-access button { margin-top: 10px }
    #manager-access details { margin-top: 5px; font-size: 14px }
    #manager-access summary { cursor: pointer; font-weight: 650; color: var(--green); padding: 10px 0 }
    #manager-access label { margin: 0 0 6px }
    #manager-access input { font-size: 16px }
    #manager-access p { font-size: 14px }
    #manager-access details p { margin-top: 6px }
    #passkey { background: var(--forest) }
    #passkey:hover { background: #194a40 }
    form label { margin-top: 10px }
    form button { margin-top: 16px }
    footer { margin-top: 18px; padding-top: 14px }
    footer a { display: inline-block; margin-top: 12px; font-weight: 650; color: var(--green) }
    @media (max-width: 760px) { .content { padding-block: 20px } header { min-height: 92px } }
  </style>
</head>
<body>
  <main>
    ${entryHeader}
    <div class="content">
      <h1 id="title">Sign in</h1>
      <section id="manager-access" aria-label="Manager sign-in" hidden>
        <small>Returning managers</small>
        <button type="button" id="passkey">Sign in with a passkey</button>
        <details>
          <summary>Use a backup code</summary>
          <label for="backup">One-time backup code</label>
          <input type="password" id="backup" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="64">
          <p>This signs out your other browser and removes the old passkey. Save a new sign-in method after you return.</p>
          <button type="button" id="use-backup">Recover my teams</button>
        </details>
        <p role="alert" id="manager-error"></p>
      </section>
      <form method="post" action="${escapeHtml(action)}" enctype="application/x-www-form-urlencoded" aria-labelledby="title">
        <small>Commissioner access</small>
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
        <p>Try the browser you joined with. If you didn’t save a sign-in method, ask your commissioner for a private link.</p>` :
        `<strong>Joining as a manager?</strong>
        <p>Open your league invitation. If you’ve lost access, ask your commissioner for a private link.</p>`}
        <a href="/leagues.html">My leagues and guest sign-in</a>
      </footer>
    </div>
  </main>
  <script nonce="${nonce}">${managerScript(options.page?.path ?? '/', destination)}</script>
</body>
</html>`);
}

// The manager controls never post to the commissioner's password endpoint.
// Only fixed APP_PAGES paths are accepted for the return destination.
function managerScript(page: string, query: string) {
  return `
  (() => {
    const passkey = document.getElementById('passkey');
    const input = document.getElementById('backup');
    const backup = document.getElementById('use-backup');
    const alert = document.getElementById('manager-error');
    const encode = value => btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
    const decode = value => Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
    const send = async body => {
      const res = await fetch('/api/return${query}', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        redirect: 'error', signal: AbortSignal.timeout(15000)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || 'Try signing in again.');
      return data;
    };
    async function enter(usingCode) {
      if (passkey.disabled) return;
      alert.textContent = '';
      passkey.disabled = backup.disabled = true;
      try {
        let result;
        if (usingCode) {
          if (!input.value.trim()) { input.focus(); throw new Error('Enter the backup code you saved.'); }
          result = await send({ action: 'recover', code: input.value });
          input.value = '';
        } else {
          if (!window.PublicKeyCredential) throw new Error('Open in Safari or Chrome to use a passkey, or use a backup code.');
          const { flow, options } = await send({ action: 'options' });
          options.challenge = decode(options.challenge);
          const auth = await navigator.credentials.get({ publicKey: options });
          const r = auth.response;
          result = await send({ action: 'passkey', flow, credential: {
            id: auth.id, rawId: encode(auth.rawId), type: auth.type, clientExtensionResults: auth.getClientExtensionResults(),
            response: { authenticatorData: encode(r.authenticatorData), clientDataJSON: encode(r.clientDataJSON),
              signature: encode(r.signature), userHandle: r.userHandle && encode(r.userHandle) }
          }});
        }
        location.replace('${page}?league=' + encodeURIComponent(result.leagueId));
      } catch (e) {
        alert.textContent = e.name === 'NotAllowedError' ? 'Passkey sign-in canceled. Try again or use a backup code.'
          : e.name === 'Error' ? e.message : 'Couldn’t sign in. Check your connection or try a backup code.';
        passkey.disabled = backup.disabled = false;
      }
    }
    passkey.addEventListener('click', () => enter(false));
    backup.addEventListener('click', () => enter(true));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); enter(true); } });
    document.getElementById('manager-access').hidden = false;
  })();`;
}
