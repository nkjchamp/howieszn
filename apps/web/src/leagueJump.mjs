// Shared by the account app and Playoff Push. Always build destinations from
// the signed-in directory. Invites, recovery codes and local seats stay out.
const names = { 'season-long': 'Season Long', bracket: 'Fantasy Bracket', playoffs: 'Playoff Push' };
const draft = s => ['draft', 'supplemental', 'running'].includes(s.phase);
const date = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

export function timingLabel(s) {
  if (s.yourPick && draft(s) && Number.isSafeInteger(s.pickDueAt)) return 'Pick by ' + date.format(s.pickDueAt);
  if (s.phase === 'lobby' || s.phase === 'cut') {
    if (Number.isSafeInteger(s.draftAt)) return (s.phase === 'cut' ? 'Playoff draft' : 'Draft') + ' · ' + date.format(s.draftAt);
    if (s.pendingKickoff) return 'Kickoff pending';
    if (Number.isSafeInteger(s.kickoffAt)) return 'Kickoff · ' + date.format(s.kickoffAt);
  }
  return '';
}

export function priority(a, b) {
  if (!!a.yourPick !== !!b.yourPick) return a.yourPick ? -1 : 1;
  if (a.yourPick) return (a.pickDueAt ?? Infinity) - (b.pickDueAt ?? Infinity) || 0;
  if (draft(a) !== draft(b)) return draft(a) ? -1 : 1;
  const meeting = s => s.phase === 'lobby' || s.phase === 'cut' ? s.draftAt ?? s.kickoffAt : undefined;
  if (meeting(a) !== meeting(b)) return (meeting(a) ?? Infinity) - (meeting(b) ?? Infinity);
  const past = s => ['closed','archived'].includes(s.phase);
  return Number(past(a)) - Number(past(b));
}

export function switchEntries(directory, currentId, query = '') {
  if (!directory?.username) return [];
  const words = query.toLowerCase().trim().split(/\s+/);
  const entries = [];
  for (const group of directory.groups) {
    for (const s of group.seasons) {
      if (!s.id || !Object.hasOwn(names, s.mode)) continue;
      const push = s.footballType === 'push';
      if (s.mode === 'playoffs' && !push) continue;
      const name = push ? group.name : s.name;
      const mode = names[s.mode];
      const groupName = group.social ? group.name : '';
      const haystack = [name,mode,s.year,groupName].join(' ').toLowerCase();
      if (!words.every(w => haystack.includes(w))) continue;
      const id = encodeURIComponent(s.id);
      const href = push ? '/push?seat=' + id : s.phase === 'lobby'
        ? '/leagues.html?season=' + id : '/leagues.html?draft=' + id;
      const description = [mode, s.year, groupName].filter(Boolean).join(' · ');
      entries.push({ name, description, href, season: s, active: currentId === s.id });
    }
  }
  return entries.sort((a,b) => priority(a.season,b.season) ||
    (b.season.year ?? 0) - (a.season.year ?? 0) || a.name.localeCompare(b.name));
}

function node(tag, cls, label) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (label) el.textContent = label;
  return el;
}

export function closeSwitcher() {
  document.querySelector('dialog.hz-jump[open]')?.close();
}

export function openSwitcher(currentId, expectedViewer, canLeave = () => true) {
  if (!expectedViewer || document.querySelector('dialog[open]')) return;
  const dialog = node('dialog', 'hz-jump');
  dialog.setAttribute('aria-labelledby','hz-jump-heading');
  const top = node('div', 'hz-jump-top');
  const heading = node('h2', '', 'Switch league');
  heading.id = 'hz-jump-heading';
  const close = node('button', '', '×');
  close.type = 'button';
  close.setAttribute('aria-label','Close league switcher');
  close.addEventListener('click', () => dialog.close());
  top.append(heading,close);
  const search = node('input', 'hz-jump-search');
  search.type = 'search';
  search.placeholder = 'Find a league, game or year';
  search.setAttribute('aria-label', search.placeholder);
  search.hidden = true;
  const list = node('div','hz-jump-list');
  const info = node('p','hz-jump-info','Loading leagues…');
  info.setAttribute('role','status');
  const home = node('a','hz-jump-home','View all leagues');
  home.href = '/';
  dialog.append(top, search, info, list, home);
  document.body.append(dialog);
  dialog.addEventListener('click', event => {
    if (event.target.closest('a') && !canLeave()) event.preventDefault();
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientY < r.top || event.clientY > r.bottom || event.clientX < r.left || event.clientX > r.right) dialog.close();
  });
  const hide = () => { if (document.hidden) dialog.close(); };
  document.addEventListener('visibilitychange', hide);
  dialog.addEventListener('close', () => {
    document.removeEventListener('visibilitychange', hide);
    dialog.remove();
  }, { once: true });
  dialog.showModal();
  function render(data) {
    const entries = switchEntries(data, currentId, search.value);
    list.replaceChildren();
    for (const { name, description, href, active, season } of entries) {
      const item = node(active ? 'div' : 'a', 'hz-jump-item');
      if (active) item.setAttribute('aria-current', 'page');
      else item.href = href;
      const initials = (name.match(/[\p{L}\p{N}]+/gu) ?? []).slice(0,2)
        .map(word => Array.from(word)[0]).join('').toUpperCase() || 'H';
      const mark = node('span','hz-jump-mark ' + season.mode,initials);
      mark.setAttribute('aria-hidden','true');
      const body = node('span', 'hz-jump-body');
      body.append(node('strong','',name),node('small','',description));
      const timing = timingLabel(season);
      if (timing) body.append(node('small','hz-jump-time',timing));
      const cue = node('span', 'hz-jump-cue', active ? 'Current' : season.yourPick ? 'Your pick' : '›');
      if (season.yourPick && !active) cue.classList.add('turn');
      else if (!active) cue.setAttribute('aria-hidden','true');
      item.append(mark,body,cue);
      list.append(item);
    }
    info.textContent = !entries.length ? 'No leagues match.' : data.pushUnavailable ? 'Some Playoff Push leagues are unavailable.' : '';
    info.hidden = !info.textContent;
    list.scrollTop = 0;
  }
  async function refresh() {
    try {
      const response = await fetch('/api/platform', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Error();
      if (response.headers.get('X-Howieszn-Viewer') !== expectedViewer) {
        info.textContent = 'Your session changed. Open My leagues to continue.';
        return;
      }
      const data = await response.json();
      if (!dialog.open) return;
      search.hidden = switchEntries(data, currentId).length < 5;
      search.addEventListener('input', () => render(data));
      render(data);
    } catch {
      info.textContent = 'Couldn’t load leagues. Close and try again.';
    }
  }
  void refresh();
}
