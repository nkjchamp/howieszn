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
  <meta name="theme-color" content="#202b29">
  <title>League invitation · Howieszn</title>
  <style nonce="${nonce}">
    * { box-sizing: border-box }
    [hidden] { display: none }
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
      display: flex; align-items: center; gap: 10px; position: relative; overflow: hidden;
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
    h1 { margin: 6px 0 14px; font-size: clamp(28px, 6vw, 34px); line-height: 1.12; letter-spacing: -1px; overflow-wrap: anywhere }
    p { margin: 0; color: #53625b; overflow-wrap: anywhere }
    #spots { margin-bottom: 6px; font-size: 14px; color: #23614c; font-weight: 700 }
    label { display: block; margin: 20px 0 6px; font-size: 14px; font-weight: 650 }
    input {
      width: 100%; min-height: 48px; padding: 11px 13px; border-radius: 9px;
      font: inherit; background: white; border: 1px solid #9caea1; color: inherit;
    }
    input[aria-invalid=true] { border-color: #9e3e2f }
    button, a {
      display: block; margin-top: 22px; width: 100%; padding: 13px; font: inherit; font-weight: 650;
      text-align: center; text-decoration: none;
      cursor: pointer; background: #23614c; color: white; border: 0; border-radius: 9px;
    }
    button:hover, a:hover { background: #194a3a }
    input:focus, button:focus-visible, a:focus-visible { outline: 3px solid #2876a0; outline-offset: 3px }
    button:disabled { opacity: .72; cursor: wait }
    [role=alert]:not(:empty) { margin-top: 10px; color: #9e3e2f; font-size: 14px }
    footer { background: #f6f9f2; border-top: 1px solid #dce2da; padding: 16px var(--inset); font-size: 14px }
    @media (max-height: 680px) {
      header { padding-block: 16px }
      section { padding-block: 18px }
      label, button { margin-top: 14px }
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
    <section>
      <small>Manager invitation</small>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="title" dir="auto">You’re invited</h1>
        <p id="spots" hidden></p>
        <p id="info"></p>
      </div>
      <form aria-labelledby="title" hidden>
        <div id="identity" hidden>
          <label for="name">Your display name</label>
          <input id="name" autocomplete="nickname" autocapitalize="words" autocorrect="off"
            spellcheck="false" enterkeyhint="go" maxlength="32" required disabled aria-describedby="error">
        </div>
        <p id="error" role="alert"></p>
        <button type="submit">Join league</button>
      </form>
      <a href="/" hidden>Open my league</a>
      <noscript>Enable JavaScript and reopen your invitation link to join.</noscript>
    </section>
    <footer hidden>
      <strong>Already joined on another device?</strong>
      <p>Ask your commissioner for a private link to get back to your teams.</p>
    </footer>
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
      const group = !!league && /^g[.][A-Za-z0-9_-]{43}$/.test(token);
      let preview = group;
      const title = document.getElementById('title');
      const info = document.getElementById('info');
      const spots = document.getElementById('spots');
      const form = document.querySelector('form');
      const input = document.getElementById('name');
      const button = document.querySelector('button');
      const error = document.getElementById('error');
      const footer = document.querySelector('footer');

      function stop(heading, message) {
        form.hidden = true;
        spots.hidden = true;
        footer.hidden = true;
        title.textContent = heading;
        info.textContent = message;
      }
      if (!group && !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        stop('Invitation unavailable', 'Open the complete link your commissioner sent or ask for a fresh link.');
        return;
      }
      function nameError(message) {
        input.setAttribute('aria-invalid', 'true');
        error.textContent = message;
        input.focus();
      }
      input.addEventListener('input', () => {
        input.removeAttribute('aria-invalid');
        error.textContent = '';
      });
      function showLeague({ name, managerCount, openCount }) {
        const teams = 16 / managerCount;
        title.textContent = name;
        spots.textContent = (openCount === 1 ? '1 spot left' : openCount + ' of ' + managerCount + ' spots open') + ' · ' +
          teams + (teams === 1 ? ' team' : ' teams') + ' each';
        spots.hidden = false;
        info.textContent = 'Join in the browser you’ll use for the draft. Your friends will see the name you choose.';
        document.getElementById('identity').hidden = false;
        footer.hidden = false;
        input.disabled = false;
        preview = false;
      }
      function problem({ code, message, details } = {}) {
        if (code === 'ACTIVE_MANAGER' || code === 'COMMISSIONER_BROWSER') {
          stop('Already signed in', 'You can return to your league here. To join a different league, open your invitation in another browser.');
          document.querySelector('a').hidden = false;
        } else if (code === 'LEAGUE_FULL') {
          if (details?.reserved) {
            stop('No open spots', 'The remaining spots are reserved. If one is yours, use the private link from your commissioner.');
          } else {
            stop('League full', 'All manager spots have been claimed. If you already joined, ask your commissioner for a private link to your teams.');
          }
        } else if (code === 'GROUP_CLOSED') {
          stop('Signups closed', 'The draft has started. Contact your commissioner if you need access to your teams.');
        } else if (group && !preview && (code === 'NAME_TAKEN' || code === 'INVALID_NAME')) {
          nameError(message || 'Choose a different name.');
        } else {
          stop('Invitation unavailable', 'This link no longer works. Ask your commissioner for a fresh link.');
        }
      }
      async function send() {
        if (button.disabled) return;
        const joiningGroup = group && !preview;
        if (joiningGroup && !input.value.trim()) return nameError('Enter your display name.');
        button.disabled = true;
        input.readOnly = true;
        button.textContent = preview ? 'Checking…' : 'Joining…';
        error.textContent = '';
        try {
          const response = await fetch('/api/join' + (preview ? '/preview' : '') + query, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(joiningGroup ? { token, name: input.value.trim() } : { token })
          });
          const result = await response.json();
          if (response.ok && !preview && result?.ok === true) {
            location.replace('/' + query);
            return;
          }
          button.disabled = false;
          input.readOnly = false;
          button.textContent = 'Join league';
          if (response.ok && preview && result?.name && result.openCount > 0) {
            showLeague(result);
            return;
          }
          if (response.status >= 400 && response.status < 500 && response.status !== 429) {
            problem(result?.error);
            return;
          }
        } catch {
          // A failed response can leave the outcome unknown. Never retry automatically.
        }
        if (preview) info.textContent = 'We couldn’t check this invitation. Check your connection and try again.';
        else error.textContent = 'We couldn’t confirm you joined. Check your connection and try again.';
        button.textContent = 'Try again';
        button.disabled = false;
        input.readOnly = false;
      }
      form.addEventListener('submit', event => {
        event.preventDefault();
        void send();
      });
      form.hidden = false;
      if (preview) {
        info.textContent = 'Checking your league invitation…';
        void send();
      } else {
        info.textContent = 'Use this one-time link to manage your teams here. Joining signs you out on other devices.';
      }
    })();
  </script>
</body>
</html>`);
}
