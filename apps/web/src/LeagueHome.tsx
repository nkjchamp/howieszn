import { useEffect, useState, type ReactNode } from 'react';
import { Archive, CalendarDays, ChevronRight, GitFork, Layers, Plus, Trophy, UsersRound } from 'lucide-react';
import type { FriendHistory } from '@howieszn/domain';
import { Button, Modal, Panel } from './controls';
import { Trophy as TrophyArt } from './TrophyArt';
import { games, message, useAction, type Directory, type Group, type Opening, type Season } from './leagueDirectory';
import { filterLeagues, gameShortcuts, leagueList, seasonProgress, type League } from './leagueList';
import { FriendRecords } from './FriendRecords';
import { Problem } from './LeagueAccess';

const icons = { playoffs: Trophy, bracket: GitFork, 'season-long': CalendarDays };
const quantity = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's');

type Props = {
  directory: Directory;
  toolbar?: ReactNode;
  actions?: ReactNode;
  spotlight?: string;
  open: (id: string) => void;
  extra?: (season: Season) => ReactNode;
  renew?: (latest: Season) => void;
  archive?: (season: Season) => void;
  history: FriendHistory | ((group: Group) => Promise<FriendHistory>);
  follow: (group: Group) => Promise<void>;
  enroll: (opening: Opening, name: string) => Promise<void>;
};

function LeagueRow({ league, open, renew, archive, extra, visit }: Pick<Props, 'open' | 'renew' | 'extra' | 'archive'> & {
  league: League; visit: (group: Group) => void;
}) {
  const { name, seasons, group } = league;
  const [selected, select] = useState('');
  const season = seasons.find(s => s.id === selected) ?? seasons.find(s => s.yourPick) ?? seasons[0];
  const Icon = icons[season.mode];
  const football = season.mode === 'playoffs';
  const { status, detail, action } = seasonProgress(season);
  const label = <>
    <span className="ld-icon" aria-hidden><Icon size={22} /></span>
    <span className="ld-season-name"><strong>{name}</strong>
      <small>{games[season.mode]}{football && season.name !== games.playoffs && ' · ' + season.name}</small>
    </span>
    <span className="ld-count"><UsersRound size={15} aria-hidden />
      {season.count === season.capacity ? quantity(season.count, 'manager') : season.count + ' of ' + season.capacity + ' joined'}
      {detail && <span>{detail}</span>}
    </span>
    <span className={season.yourPick ? 'tag ld-turn' : 'tag'}>{status}</span>
    <ChevronRight size={19} aria-hidden />
  </>;
  const title = 'Open ' + name + (season.year ? ' ' + season.year : '') + ' · ' + status + (detail ? ' · ' + detail : '');
  return <article className="ld-league">
    {season.href ? <a className="ld-season" href={season.href} aria-label={title}>{label}</a>
      : <button className="ld-season" onClick={() => open(season.id)} aria-label={title}>{label}</button>}
    <div className="ld-season-tools">
      {seasons.length > 1 ? <select aria-label={'Season for ' + name} value={season.id} onChange={e => select(e.target.value)}>
        {seasons.map(s => <option value={s.id} key={s.id}>{s.year} season{s.yourPick ? ' · Your pick' : ''}</option>)}
      </select> : season.year && <span>{season.year} season</span>}
      {group && <Button variant="quiet" onClick={() => visit(group)}><UsersRound size={15} />{group.name}</Button>}
      {archive && season.mode === 'season-long' && <Button variant="quiet" onClick={() => archive(season)}
        aria-label={'League history for ' + name}><Archive size={16} />League history</Button>}
      {renew && !football && <Button variant="quiet" onClick={() => renew(seasons[0])} aria-label={'New season for ' + name}>
        <Plus size={16} />New season</Button>}
      {extra?.(season)}
      {!extra && action && <a className="ld-resume" href={'/leagues.html?draft=' + encodeURIComponent(season.id)}
        aria-label={action + ' for ' + name + ' ' + season.year}>{action}<ChevronRight size={15} aria-hidden /></a>}
    </div>
  </article>;
}

function Records({ group, history }: { group: Group; history: (group: Group) => Promise<FriendHistory> }) {
  const [data, setData] = useState<FriendHistory>();
  const [error, report] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    report('');
    setData(undefined);
    history(group).then(data => { if (active) setData(data); })
      .catch(e => { if (active) report(message(e, 'Couldn’t load group records.')); });
    return () => { active = false; };
  }, [group, history, attempt]);
  if (error) return <Problem error={error} retry={() => retry(attempt + 1)} />;
  return data ? <FriendRecords history={data} /> : <p role="status">Loading records…</p>;
}

function GroupDecision({ group, opening, close, follow, enroll, directory }: Pick<Props, 'follow' | 'enroll' | 'directory'> & {
  group: Group; opening?: Opening; close: () => void;
}) {
  const [name, setName] = useState(directory.name ?? '');
  const { busy, disabled, error, uncertain, run } = useAction();
  const dismiss = () => { if (!busy) uncertain ? location.reload() : close(); };
  const action = opening ? 'Join season' : group.joined ? 'Leave group' : 'Join group';
  return <Modal title={action} onClose={dismiss} className="ld-modal">
    <form onSubmit={event => {
      event.preventDefault();
      void run(async () => {
        if (opening) await enroll(opening, name.trim());
        else await follow(group);
        close();
      });
    }}>
      <div className="modal-body ld-stack">
        <h3>{group.name}</h3>
        {opening ? <>
          <p>{opening.name} · {games[opening.mode]} · {opening.year}</p>
          <label>Display name<input className="hz-input" maxLength={32} required value={name} disabled={disabled}
            onChange={e => setName(e.target.value)} /></label>
          <p className="small">Take one spot this season. Members can see your name. Your shared results count toward group records.</p>
        </> : group.joined
          ? <p>You keep your league spots and results. Your name and records will disappear from group history. You’ll stop seeing new openings here.</p>
          : <p>Join as <strong>{group.seasons[0].friendName ?? directory.name}</strong>. Share your name, titles and results against other participating friends across this group’s past and future seasons. See openings and decide which seasons to join. You can leave the group anytime.</p>}
        <Problem error={error} retry={uncertain ? () => location.reload() : undefined} />
      </div>
      <div className="modal-actions">
        <Button disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button type="submit" variant={!opening && group.joined ? 'danger' : 'primary'} disabled={disabled || !!opening && !name.trim()}>
          {busy ? 'Saving…' : action}
        </Button>
      </div>
    </form>
  </Modal>;
}

export function LeagueHome({ directory, actions, spotlight, toolbar, open, renew, archive, extra, history, follow, enroll }: Props) {
  const [section, setSection] = useState('leagues');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState('');
  const [choice, choose] = useState('');
  const [decision, decide] = useState<{ group: Group; opening?: Opening }>();
  const admin = directory.role === 'commissioner';
  const leagues = leagueList(directory.groups);
  const shortcuts = gameShortcuts(leagues);
  const groups = directory.groups.filter(g => g.social);
  const group = groups.find(g => g.id === choice)
    ?? groups.find(g => directory.openings?.some(o => o.groupId === g.id)) ?? groups.find(g => g.joined) ?? groups[0];
  const social = section === 'groups';
  const openings = directory.openings?.filter(o => o.groupId === group?.id) ?? [];
  const available = [...new Set(leagues.map(l => l.seasons[0].mode))];
  const filter = available.find(m => m === mode) ?? '';
  const searchable = leagues.length >= 4;
  const visible = filterLeagues(leagues, filter, searchable ? search : '');
  function visit(g: Group) {
    choose(g.id);
    setSection('groups');
    window.scrollTo(0, 0);
  }
  return <>
    <section className="ld-banner">
      <div>
        <h1>{social ? 'Friend groups' : 'My leagues'}</h1>
        <p>{social ? 'Records, rivalries and titles' : quantity(leagues.length, 'league') + ' · '
          + quantity(leagues.reduce((n, l) => n + l.seasons.length, 0), 'season')}</p>
        {!social && actions && <div className="ld-links">{actions}</div>}
      </div>
      <svg viewBox="0 0 420 184" aria-hidden><TrophyArt /></svg>
      {!social && shortcuts.length > 0 && <nav className="ld-shortcuts" aria-label="Game shortcuts">
        {shortcuts.map(({ league, season, label, progress, action }) => {
          const Icon = icons[season.mode];
          const href = season.href || (!extra && action ? '/leagues.html?draft=' + encodeURIComponent(season.id) : '');
          const description = [league.name, season.year, season.footballType === 'rehearsal' && 'Rehearsal', progress].filter(Boolean).join(' · ');
          const contents = <>
            <span><Icon aria-hidden size={17} />{label}</span>
            <strong>{league.name}</strong>
            <small>{season.footballType === 'rehearsal' ? 'Simulated · ' : ''}{progress}</small>
          </>;
          const shared = { 'aria-label': label, 'aria-description': description, title: description,
            className: season.yourPick ? 'ld-shortcut pick' : 'ld-shortcut' };
          return href ? <a key={season.id} href={href} {...shared}>{contents}</a>
            : <button key={season.id} type="button" onClick={() => open(season.id)} {...shared}>{contents}</button>;
        })}
      </nav>}
    </section>
    <div className="ld-main-nav">
      <nav aria-label="My fantasy sports">
        <button aria-pressed={!social} onClick={() => setSection('leagues')}><Layers size={17} />Leagues</button>
        <button aria-pressed={social} onClick={() => setSection('groups')}><UsersRound size={17} />Groups
          {!!directory.openings?.length && <span className="tag">{directory.openings.length} open</span>}</button>
      </nav>
      {toolbar}
    </div>
    {social ? !group ? <Panel className="panel-padding ld-stack">
      <h2>Keep score with friends</h2>
      <p>Connect leagues to see your records against the same friends every year. Joining a group is optional.</p>
      <p>{admin ? 'Choose New group when you create a league.' : 'When a commissioner connects a league, you can join its group here.'}</p>
    </Panel> : <>
      <div className="ld-group-title">
        {groups.length > 1 ? <select aria-label="Friend group" value={group.id} onChange={e => choose(e.target.value)}>
          {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select> : <h2>{group.name}</h2>}
        {group.friendName && <span className="small">Playing as {group.friendName}</span>}
        {!!openings.length && <Button variant="quiet" onClick={() => document.getElementById('openings')?.focus()}>{quantity(openings.length, 'open season')}</Button>}

      </div>
      {!admin && !group.joined ? <Panel className="panel-padding ld-stack">
        <h2>Play together again</h2>
        <p>Join to see open seasons, track rivalries and share records with friends across leagues. Your existing spots are yours either way.</p>
        <div><Button variant="primary" onClick={() => { choose(group.id); decide({ group }); }}>Join group</Button></div>
      </Panel> : <>
        {typeof history === 'function' ? <Records key={group.id} group={group} history={history} />
          : <FriendRecords key={group.id} history={history} />}
        {!!openings.length && <Panel title={<span id="openings" tabIndex={-1}>Open to friends</span>} className="ld-openings">
          {openings.map(o => <div key={o.id}>
            <div><h3>{o.name} · {o.year}</h3><p className="muted">{games[o.mode]} · {quantity(o.capacity - o.count, 'spot')} left</p></div>
            <Button onClick={() => decide({ group, opening: o })}>Join season</Button>
          </div>)}
        </Panel>}
        <div className="ld-links">
          <p className="ld-description">Rehearsal results from Fantasy Bracket and Season Long. Only participating friends appear here.</p>
          {!admin && group.joined && <Button variant="quiet" onClick={() => { choose(group.id); decide({ group }); }}>Leave group</Button>}
        </div>
      </>}
    </> : <>
      {spotlight && group && (admin || group.joined) && <button className="ld-spotlight" onClick={() => visit(group)}>
        <span><UsersRound size={18} aria-hidden />{group.name}</span><strong>{spotlight}</strong>
        <span>See rivalries <ChevronRight size={16} aria-hidden /></span>
      </button>}
      {(searchable || available.length > 1) && <div className="ld-filters">
        {searchable && <input className="hz-input" type="search" aria-label="Find a league or friend group"
          placeholder="Find a league or friend group" value={search} onChange={e => setSearch(e.target.value)} />}
        {available.length > 1 && <select aria-label="Filter game modes" value={filter} onChange={e => setMode(e.target.value)}>
          <option value="">All game modes</option>
          {available.map(value => <option key={value} value={value}>{games[value]}</option>)}
        </select>}
      </div>}
      {!leagues.length ? <p className="callout">{admin ? 'Create a league to invite members.'
        : 'Open an invitation from your commissioner to join a season.'}</p>
        : !visible.length ? <div className="ld-links" role="status">No leagues match.
          <Button onClick={() => { setMode(''); setSearch(''); }}>Clear filters</Button></div>
        : <Panel>{visible.map(league => <LeagueRow key={league.id} league={league} open={open} renew={renew} archive={admin ? archive : undefined} extra={extra} visit={visit} />)}</Panel>}
    </>}
    {decision && <GroupDecision {...decision} directory={directory} follow={follow} enroll={enroll} close={() => decide(undefined)} />}
  </>;
}
