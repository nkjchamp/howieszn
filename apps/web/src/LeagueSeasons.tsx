import { seasonProgress } from './leagueList';
import { useState } from 'react';
import { Ban, ChevronDown, Link2, RefreshCw, UserMinus, UsersRound } from 'lucide-react';
import { Button, Modal } from './controls';
import { NewFootballLeague } from './LeagueHub';
import { LeagueMark } from './LeagueMark';
import { CopyValue, Problem } from './LeagueAccess';
import { games, platform, useAction, type Group, type Season } from './leagueDirectory';

function FormatGuide({ mode, push }: { mode: Season['mode']; push: boolean }) {
  const guide = mode === 'bracket'
    ? ['Draft teams or split 64 tournament slots at random.', 'Record the results. Track who owns each team as the bracket narrows.']
    : mode === 'season-long'
      ? ['Draft eight players each. Set six starters and simulate weekly matchups.', 'For a shorter game, pick three players and enter team scores yourself.']
      : push
        ? ['Draft before the NFL playoffs. Earn a place above your league’s cutoff.', 'Qualifiers keep their players and draft again for the playoffs. Players on eliminated NFL teams score zero.']
        : ['Draft NFL playoff players and set a lineup for each round.', 'Win a matchup to take over your opponent’s players. The last team standing wins.'];
  return <details className="ld-format-guide">
    <summary>How it works <ChevronDown size={18} aria-hidden /></summary>
    {guide.map(step => <p key={step}>{step}</p>)}
  </details>;
}

type Changes = { close: () => void; refresh: (seasonId?: string) => Promise<void> };

export function CreateSeason({ groups, latest, close, refresh, personal, pushEnabled }: Changes & { personal?: boolean; pushEnabled?: boolean; groups: Group[]; latest?: Season }) {
  const [group, setGroup] = useState('');
  const [mode, setMode] = useState<Season['mode']>(latest?.mode ?? (personal && !pushEnabled ? 'bracket' : 'playoffs'));
  const [nfl, setupNFL] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [name, setName] = useState('');
  const [year, setYear] = useState(String(latest?.year ? latest.year + 1 : new Date().getFullYear()));
  const [capacity, setCapacity] = useState(String(latest?.capacity ?? 16));
  const { busy, disabled, error, uncertain, run } = useAction();
  function create() {
    if (mode === 'playoffs') {
      if (personal) return location.assign('/push?create=1');
      return setupNFL(true);
    }
    void run(async () => {
      const settings = { year: Number(year), capacity: Number(capacity) };
      const result = await platform<{ seasonId: string }>(latest ? {
        action: 'renew', leagueId: latest.leagueId, ...settings,
      } : {
        action: 'create', mode, name: name.trim(), ...settings,
        ...(group === 'new' ? { friendGroupName: groupName.trim() } : group ? { groupId: group } : {}),
      });
      await refresh(result.seasonId);
    });
  }
  function dismiss() {
    if (busy) return;
    if (uncertain) refresh();
    else if (!(groupName || name || latest && (Number(year) !== Number(latest.year) + 1 || Number(capacity) !== latest.capacity)) || window.confirm('Discard this new season?')) close();
  }
  if (nfl) return <NewFootballLeague initialName={name.trim()} onClose={() => setupNFL(false)} onList={() => void refresh()} />;
  return <Modal title={latest ? 'New season' : 'New league'} className="ld-modal" onClose={dismiss}>
    <form onSubmit={event => { event.preventDefault(); create(); }}>
      <div className="modal-body ld-stack">
        {latest ? <div><h3>{latest.name}</h3><p>{games[latest.mode]}</p></div> : <>
        <fieldset className="ld-games" disabled={disabled}>
          <legend>Game mode</legend>
          {(['playoffs', 'bracket', 'season-long'] as const).filter(value => value !== 'playoffs' || !personal || pushEnabled).map(value => {
            const title = personal && value === 'playoffs' ? 'Playoff Push' : games[value];
            const caption = value === 'playoffs' ? personal ? 'Live NFL · Two drafts, one playoff race' : 'NFL playoffs · Live or rehearsal'
              : value === 'bracket' ? 'Draft or random draw · Sample games' : 'Weekly lineups or quick draft · Sample games';
            return <label key={value}>
              <LeagueMark mode={value} />
              <span>{title}<small id={'mode-' + value}>{caption}</small></span>
              <input type="radio" name="mode" checked={mode === value} aria-label={title} aria-describedby={'mode-' + value}
                onChange={() => { setMode(value); setCapacity(value === 'bracket' ? '16' : '12'); }} />
            </label>;
          })}
        </fieldset>
        <FormatGuide mode={mode} push={!!personal} />
        {(!personal || mode !== 'playoffs') && <label>League name
          <input className="hz-input" maxLength={64} value={name} disabled={disabled} required
            onChange={e => setName(e.target.value)} placeholder={mode === 'playoffs' ? 'Winter Classic' : mode === 'bracket' ? 'Spring Invitational' : 'Sunday League'} />
        </label>}
        </>}
        {mode === 'playoffs' && personal ? <p className="small">2–32 managers. Choose your rules and roster after you name the league.</p>
          : mode === 'playoffs' ? <p>Choose live NFL playoffs or a four-round rehearsal on the next screen. This standalone league supports 2, 4, 8 or 16 managers, including you.</p> : <>
        {!latest && <>
        <label>Friend group (optional)
          <select disabled={disabled} value={group} onChange={e => setGroup(e.target.value)}>
            <option value="">Standalone league</option>
            {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            <option value="new">New group</option>
          </select>
        </label>
        {group === 'new' && <label>Group name
          <input required className="hz-input" maxLength={64} value={groupName} disabled={disabled}
            onChange={e => setGroupName(e.target.value)} placeholder="Fourth & Friends" />
        </label>}
        {group && <p className="small">Players can join the group to share results across leagues. You decide which seasons to open to friends.</p>}
        </>}
        <div className="ld-pair">
          <label>Season year<input required type="number" min={2000} max={2100} value={year} disabled={disabled}
            onChange={e => setYear(e.target.value)} /></label>
          <label>Member limit{mode === 'bracket'
            ? <select value={capacity} disabled={disabled} onChange={e => setCapacity(e.target.value)}>
              {[2, 4, 8, 16, 32, 64].map(n => <option key={n}>{n}</option>)}
            </select>
            : <input required type="number" min={2} max={32} value={capacity} disabled={disabled} onChange={e => setCapacity(e.target.value)} />}</label>
        </div>
        <p className="small">Choose a draft time after creation or start on demand. All spots must be filled to start.</p>
        </>}
        <Problem error={error} retry={uncertain ? () => refresh() : undefined} />
      </div>
      <div className="modal-actions">
        <Button disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={disabled || mode !== 'playoffs' && group === 'new' && !groupName.trim() || !latest && !(personal && mode === 'playoffs') && !name.trim()}>
          {busy ? 'Creating…' : mode === 'playoffs' ? personal ? 'Set up Playoff Push' : 'Set up NFL league' : latest ? 'Create season' : 'Create league'}
        </Button>
      </div>
    </form>
  </Modal>;
}

type Confirm = { action: 'remove'; memberId: string; name: string } | { action: 'invite' | 'disable' };

export function SeasonLobby({ group, season, commissioner, close, refresh, renew }: Changes & {
  renew?: () => void;
  group: Group; season: Season; commissioner: boolean;
}) {
  const [invite, setInvite] = useState<{ url: string; expiresAt: number }>();
  const [confirm, setConfirm] = useState<Confirm>();
  const [notice, setNotice] = useState('');
  const { busy, disabled, error, uncertain, run } = useAction();
  const expires = season.inviteExpiresAt;
  const active = !!expires && expires > Date.now();
  const full = season.count >= season.capacity;
  const started = season.phase !== 'lobby';

  function changeAccess() {
    void run(async () => {
      await platform({ action: season.open ? 'close' : 'open', seasonId: season.id });
      await refresh(season.id);
    });
  }
  function update(change: Confirm) {
    setNotice('');
    void run(async () => {
      if (change.action === 'invite') {
        const response = await platform<{ token: string; expiresAt: number }>({ action: 'invite', seasonId: season.id });
        const url = new URL('/leagues.html', location.origin);
        url.hash = new URLSearchParams({ join: response.token }).toString();
        setInvite({ url: url.href, expiresAt: response.expiresAt });
        setNotice('Link ready. Copy it now. You won’t see it again after closing.');
      } else {
        await platform({ action: change.action, seasonId: season.id, ...(change.action === 'remove' && { memberId: change.memberId, draftStarted: started }) });
        setInvite(undefined);
        setNotice(change.action === 'remove' ? change.name + ' removed from this season. Invitations are off.' : 'Invitation link disabled.');
      }
      setConfirm(undefined);
      await refresh(season.id);
    });
  }
  function dismiss() {
    if (busy) return;
    if (uncertain) refresh();
    else if (confirm) setConfirm(undefined);
    else close();
  }
  return <Modal title={season.name} className="ld-modal" onClose={dismiss}>
    <div className="modal-body ld-stack">
      <div>
        {group.social && <div className="eyebrow">{group.name}</div>}
        <h2>{games[season.mode]} · {season.year}</h2>
      </div>
      {confirm ? <div className="ld-stack">
        <h3>{confirm.action === 'remove' ? 'Remove ' + confirm.name + '?' : confirm.action === 'invite' ? 'Replace invitation link?' : 'Disable invitation link?'}</h3>
        <p>{confirm.action === 'remove'
          ? started ? 'They’ll lose access and their private queue. Their picks stay. Use Autopick for their remaining turns. You can’t refill this spot.'
            : 'They’ll lose access to this season only. The current link will stop working for everyone.'
          : 'Anyone with the current link will no longer be able to use it. Members who joined keep their spots.'}</p>
      </div> : <>
        <p className="small">{started ? 'Rehearsal in this season only. The draft order is locked.'
          : 'Rehearse a draft with fictional ' + (season.mode === 'bracket' ? 'tournament teams.' : 'football players.')}</p>
        {started && notice && <p role="status">{notice}</p>}
        {commissioner && !started && <section className="ld-invites ld-stack">
          <h3><Link2 size={18} aria-hidden /> Invitation link</h3>
          {active ? <>
            <p>Anyone with the link can join until {new Date(expires).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} or until the season fills up.</p>
            {invite?.expiresAt === expires && <CopyValue label="link" value={invite.url} />}
          </> : <p>{full ? 'All spots are taken.' : 'Anyone with the link can join this season for the next 7 days.'}</p>}
          <div className="ld-links">
            {active ? <>
              {!full && <Button disabled={disabled} onClick={() => setConfirm({ action: 'invite' })}><RefreshCw size={15} />Replace link</Button>}
              <Button disabled={disabled} onClick={() => setConfirm({ action: 'disable' })}><Ban size={15} />Disable link</Button>
            </> : !full && <Button variant="primary" disabled={disabled} onClick={() => update({ action: 'invite' })}>Create invite link</Button>}
          </div>
          {notice && <p role="status">{notice}</p>}
        </section>}
        {commissioner && group.social && !started && <section className="ld-invites ld-stack">
          <h3><UsersRound size={18} aria-hidden />{group.name}</h3>
          <p>{season.open ? 'Group members can see this opening and join without a link until the draft starts or the season fills up.'
            : 'Open this season to let group members find and join it without an invitation link.'}</p>
          <div><Button disabled={disabled || !season.open && full} onClick={changeAccess}>{season.open ? 'Close to friends' : 'Open to friends'}</Button></div>
        </section>}
        {!commissioner && group.social && !group.joined && <p className="small">To share results and see openings in {group.name}, choose Groups on My leagues.</p>}
        <section className="ld-members">
          <h3><UsersRound size={18} aria-hidden />Members <span>{season.count} / {season.capacity}</span></h3>
          {!season.count && <p className="small">No one has joined yet.</p>}
          {season.members?.map(member => <div key={member.id}>
            <span className="avatar" aria-hidden>{Array.from(member.name)[0]?.toUpperCase()}</span>
            <strong>{member.name}</strong>
            {commissioner && member.id !== season.mySeat && <Button variant="quiet" aria-label={'Remove ' + member.name} disabled={disabled}
              onClick={() => setConfirm({ action: 'remove', memberId: member.id, name: member.name })}>
              <UserMinus size={15} aria-hidden />Remove
            </Button>}
          </div>)}
        </section>
      </>}
      {renew && !started && !confirm && <Button variant="quiet" disabled={busy} onClick={renew}>Add another season</Button>}
      {busy && <p role="status">Saving…</p>}
      <Problem error={error} retry={uncertain ? () => refresh() : undefined} />
    </div>
    <div className="modal-actions">
      <Button disabled={busy} onClick={dismiss}>{confirm ? 'Cancel' : 'Done'}</Button>
      {!confirm && <Button disabled={disabled} variant="primary" onClick={() => location.assign('/leagues.html?draft=' + encodeURIComponent(season.id) + (season.organizer && !started ? '&manage=1' : ''))}>
        {season.phase === 'complete' ? seasonProgress(season).action : started ? 'View draft' : commissioner ? 'Draft setup' : 'Draft room'}
      </Button>}
      {confirm && <Button variant={confirm.action === 'invite' ? 'primary' : 'danger'} disabled={disabled} onClick={() => update(confirm)}>
        {confirm.action === 'remove' ? 'Remove member' : confirm.action === 'invite' ? 'Replace link' : 'Disable link'}
      </Button>}
    </div>
  </Modal>;
}
