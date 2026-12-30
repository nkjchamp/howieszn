import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { entryHeader, entryStyles } from './entry-layout.ts';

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
  <meta name="theme-color" content="#102e29">
  <title>League invitation · Howieszn</title>
  <style nonce="${nonce}">${entryStyles}
    #return { background: var(--paper); color: var(--green); margin-top: 12px }
    #draft { font-size: 14px; color: var(--forest); margin-bottom: 12px; font-weight: 600; }
    button { overflow-wrap: anywhere }
  </style>
</head>
<body>
  <main>
    ${entryHeader}
    <div class="content">
      <section>
        <small id="invitation">Manager invitation</small>
        <div aria-live="polite" aria-atomic="true">
          <h1 id="title" dir="auto">You’re invited</h1>
          <p id="spots" hidden></p>
          <p id="draft" hidden>Draft · <time></time></p>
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
        <p>Use your passkey or backup code to return to your teams.</p>
        <a id="return" href="/sign-in">Manager sign-in</a>
      </footer>
    </div>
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
      const draft = document.getElementById('draft');
      const form = document.querySelector('form');
      const input = document.getElementById('name');
      const button = document.querySelector('button');
      let joinLabel = button.textContent;
      const error = document.getElementById('error');
      const footer = document.querySelector('footer');
      document.getElementById('return').href = '/sign-in' + query;

      function stop(heading, message) {
        form.hidden = true;
        spots.hidden = true;
        draft.hidden = true;
        footer.hidden = heading === 'Already signed in';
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
      function showLeague({ name, managerCount, openCount, draftAt, rehearsal, liveWeek }) {
        const teams = 16 / managerCount;
        title.textContent = name;
        joinLabel = 'Join ' + name;
        button.textContent = joinLabel;
        spots.textContent = (openCount === 1 ? '1 spot left' : openCount + ' of ' + managerCount + ' spots open') + ' · ' +
          teams + (teams === 1 ? ' team' : ' teams') + ' each';
        spots.hidden = false;
        if (draftAt) {
          const time = draft.querySelector('time');
          const date = new Date(draftAt);
          time.dateTime = date.toISOString();
          time.textContent = date.toLocaleString(undefined, {
            weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
            hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
          });
          draft.hidden = false;
        }
        if (rehearsal) document.getElementById('invitation').textContent = 'Rehearsal · Manager invitation';
        if (liveWeek) document.getElementById('invitation').textContent = 'Week 16 · Live rehearsal';
        info.textContent = (liveWeek ? 'Draft from projected playoff teams. Real Week 16 NFL stats decide one matchup per team. ' : rehearsal ? 'Draft together with real players and simulated scores. ' : '') +
          'Your league will see this name. After joining, save a passkey to sign in on another device.';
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
            stop('League full', 'All manager spots have been claimed. If you already joined, sign in below.');
          }
        } else if (code === 'GROUP_CLOSED') {
          stop('Signups closed', 'If you already joined, sign in below to return to your teams.');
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
            const welcome = response.headers.get('X-Howieszn-Welcome') === '1';
            if (welcome) {
              try { sessionStorage.setItem('howieszn.joined', league || 'demo-league'); }
              catch { /* The redirect still works without browser storage. */ }
            }
            location.replace('/' + query + (welcome ? '#welcome' : ''));
            return;
          }
          button.disabled = false;
          input.readOnly = false;
          button.textContent = joinLabel;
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
        info.textContent = 'Use this one-time link to manage your teams here. Joining signs you out on other devices and resets any saved sign-in methods.';
      }
    })();
  </script>
</body>
</html>`);
}
