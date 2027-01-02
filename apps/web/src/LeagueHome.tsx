import { useEffect, useState, type ReactNode } from 'react';
import { Archive, CalendarDays, ChevronRight, Clock3, GitFork, Layers, Plus, SlidersHorizontal, Trophy, UsersRound } from 'lucide-react';
import type { FriendHistory } from '@howieszn/domain';
import { Button, Modal, Panel } from './controls';
import { LeagueMark } from './LeagueMark';
import { timingLabel } from './leagueJump.mjs';
import { games, message, useAction, type Directory, type Group, type Opening, type Season } from './leagueDirectory';
import { browseLeagues, initialLeagueView, isPastSeason, leagueList, priorityShortcuts, seasonProgress, type League, type LeagueView, type SeasonScope } from './leagueList';
import { FriendRecords } from './FriendRecords';
import { Problem } from './LeagueAccess';

const icons = { playoffs: Trophy, bracket: GitFork, 'season-long': CalendarDays };
const quantity = (n: number, label: string) => n + ' ' + label + (n === 1 ? '' : 's');

type Props = {
  directory: Directory;
  // The standalone rehearsal can keep the list position while a game is open.
  viewState?: [LeagueView, (next: LeagueView) => void];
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

function LeagueRow({ league, options, season, select, open, renew, archive, extra, visit }: Pick<Props, 'open' | 'renew' | 'extra' | 'archive'> & {
  league: League; options: Season[]; season: Season; select: (id: string) => void; visit: (group: Group) => void;
}) {
  const { name, seasons, group } = league;
  const football = season.mode === 'playoffs';
  const { status, detail, action } = seasonProgress(season);
  const when = timingLabel(season);
  const game = season.footballType === 'push' ? 'Playoff Push' : games[season.mode];
  const week = season.footballType === 'push' && season.week && ['lobby', 'draft'].includes(season.phase)
    ? ' · Week ' + season.week : '';
  const direct = !extra && !season.href && !!action;
  const href = season.href || (direct ? '/leagues.html?draft=' + encodeURIComponent(season.id) : '');
  const label = <>
    <LeagueMark mode={season.mode} />
    <span className="ld-season-name"><strong>{name}</strong>
      <small>{game}{football && season.footballType !== 'push' && season.name !== games.playoffs && ' · ' + season.name}{season.year && options.length === 1 ? ' · ' + season.year : ''}{week}</small>
      {when && <small className="ld-time"><Clock3 size={14} aria-hidden />{when}</small>}
    </span>
    <span className="ld-count"><UsersRound size={15} aria-hidden />
      {season.footballType === 'push' || season.count === season.capacity ? quantity(season.count, 'manager') : season.count + ' of ' + season.capacity + ' joined'}
      {detail && <span>{detail}</span>}
    </span>
    <span className={season.yourPick ? 'ld-status ld-turn' : 'ld-status'}>{status}</span>
    <ChevronRight size={19} aria-hidden />
  </>;
  const title = 'Open ' + name + (season.year ? ' ' + season.year : '') + ' · '
    + game + week + ' · ' + status + (when ? ' · ' + when : '') + (detail ? ' · ' + detail : '')
    + ' · ' + quantity(season.count, 'manager') + (direct ? ' · ' + action : '');
  return <article className="ld-league">
    {href ? <a className="ld-season" href={href} aria-label={title}>{label}</a>
      : <button className="ld-season" onClick={() => open(season.id)} aria-label={title}>{label}</button>}
    <div className="ld-season-tools">
      {options.length > 1 && <select aria-label={'Season for ' + name} value={season.id} onChange={e => select(e.target.value)}>
        {options.map(s => <option value={s.id} key={s.id}>{s.year} season{s.yourPick ? ' · Your pick' : ''}</option>)}
      </select>}
      {group && <Button variant="quiet" onClick={() => visit(group)}><UsersRound size={15} />{group.name}</Button>}
      {archive && season.mode === 'season-long' && <Button variant="quiet" onClick={() => archive(season)}
        aria-label={'League history for ' + name}><Archive size={16} />League history</Button>}
      {renew && !football && !(season.organizer && season.phase === 'lobby' && seasons.length === 1) && <Button variant="quiet" onClick={() => renew(seasons[0])} aria-label={'New season for ' + name}>
        <Plus size={16} />New season</Button>}
      {extra?.(season)}
      {direct && <Button variant="quiet" aria-haspopup="dialog" onClick={() => open(season.id)}
        aria-label={'League details for ' + name + ' ' + season.year}>League details</Button>}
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

export function LeagueHome({ directory, viewState, actions, spotlight, toolbar, open, renew, archive, extra, history, follow, enroll }: Props) {
  const [section, setSection] = useState('leagues');
  const [filtersOpen, showFilters] = useState(false);
  const localView = useState(initialLeagueView);
  const [view, setView] = viewState ?? localView;
  const change = (patch: Partial<LeagueView>) => setView({ ...view, ...patch });
  const clear = () => { setView(initialLeagueView()); showFilters(false); };
  const [choice, choose] = useState('');
  const [decision, decide] = useState<{ group: Group; opening?: Opening }>();
  const admin = directory.role === 'commissioner';
  const leagues = leagueList(directory.groups);
  const { items, count: turns } = priorityShortcuts(leagues);
  const firstLeague = !leagues.length && !directory.pushUnavailable;
  const groups = directory.groups.filter(g => g.social);
  const group = groups.find(g => g.id === choice)
    ?? groups.find(g => directory.openings?.some(o => o.groupId === g.id)) ?? groups.find(g => g.joined) ?? groups[0];
  const social = section === 'groups';
  const openings = directory.openings?.filter(o => o.groupId === group?.id) ?? [];
  const available = [...new Set(leagues.map(l => l.seasons[0].mode))];
  const scopeGroup = groups.find(g => g.id === view.groupId);
  const hasPast = leagues.some(l => l.seasons.some(isPastSeason));
  const showSearch = leagues.length >= 4 || !!view.search;
  const showModes = (available.length > 1 && (!directory.username || showSearch)) || !!view.mode;
  const showSeasons = hasPast || (!!turns && (leagues.length > 1 || turns > 1)) || view.scope !== 'all';
  const compact = showSearch && (showModes || showSeasons);
  const filterCount = Number(!!view.mode) + Number(view.scope !== 'all');
  const atHome = !view.groupId && view.scope === 'all' && (!directory.username || !view.mode && !view.search.trim());
  const filtering = !!(view.search.trim() || view.groupId || view.mode || view.scope !== 'all');
  const visible = browseLeagues(leagues, view);
  // Picks already sort first. Keep a shortcut for a turn hidden under a
  // different season, without duplicating every league above the list.
  const shortcuts = directory.username
    ? items.filter(({ season }) => season.yourPick && !visible.some(row => row.season.id === season.id))
    : items;
  function jumpToGroupLeagues(g: Group) {
    setView({ ...initialLeagueView(), groupId: g.id });
    setSection('leagues');
    window.scrollTo(0, 0);
  }
  function visit(g: Group) {
    choose(g.id);
    setSection('groups');
    window.scrollTo(0, 0);
  }
  return <>
    <section className="ld-heading">
      <div className="ld-title">
        <h1>{social ? 'Friend groups' : 'My leagues'}</h1>
        {!social && !firstLeague && (actions || turns > 1) && <div className="ld-links">
          {turns > 1 && <Button variant="accent" onClick={() => setView({ ...initialLeagueView(), scope: 'picks' })}>
            {turns} picks waiting
          </Button>}
          {actions}
        </div>}
      </div>
      {!social && atHome && shortcuts.length > 0 && <nav className="ld-shortcuts" aria-label="Game shortcuts">
        {shortcuts.map(({ league, season, label, progress, action }) => {
          const Icon = icons[season.mode];
          const href = season.href || (!extra && action ? '/leagues.html?draft=' + encodeURIComponent(season.id) : '');
          const description = [league.name, season.year, season.footballType === 'rehearsal' && 'Rehearsal', progress].filter(Boolean).join(' · ');
          const caption = season.yourPick ? 'Make pick' : season.mode === 'bracket' && season.phase === 'complete' && !isPastSeason(season)
            ? 'View bracket' : season.mode === 'playoffs' && season.phase === 'active' ? 'View round' : action;
          const contents = <>
            <span><Icon aria-hidden size={17} />{label}{season.year && <span className="ld-year">{season.year}</span>}</span>
            <strong>{league.name}</strong>
            <small>{season.footballType === 'rehearsal' ? 'Simulated · ' : ''}{progress}
              {caption && caption !== progress && <span className="ld-next">{caption}</span>}
            </small>
          </>;
          const shared = { 'aria-label': shortcuts.some(s => s.label === label && s.season.id !== season.id)
              ? label + ' · ' + league.name + ' ' + (season.year ?? '') : label, 'aria-description': description, title: description,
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
      <p>{admin || directory.username ? 'Choose New group when you create a league.' : 'When a commissioner connects a league, you can join its group here.'}</p>
    </Panel> : <>
      <div className="ld-group-title">
        {groups.length > 1 ? <select aria-label="Friend group" value={group.id} onChange={e => choose(e.target.value)}>
          {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select> : <h2>{group.name}</h2>}
        {leagues.some(l => l.group?.id === group.id) && <Button variant="quiet" onClick={() => jumpToGroupLeagues(group)}>
          <Layers size={16} />My leagues in this group
        </Button>}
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
      {atHome && spotlight && group && (admin || group.joined) && <button className="ld-spotlight" onClick={() => visit(group)}>
        <span><UsersRound size={18} aria-hidden />{group.name}</span><strong>{spotlight}</strong>
        <span>See rivalries <ChevronRight size={16} aria-hidden /></span>
      </button>}
      {leagues.length > 0 && <div className={compact && !filtersOpen ? 'ld-filters ld-compact' : 'ld-filters'} role="search" aria-label="Filter leagues">
        {showSearch && <div className="ld-search">
          <input className="hz-input" type="search" aria-label="Find a league, group or year"
            placeholder="Find a league" value={view.search} onChange={e => change({search: e.target.value})} />
          {compact && <button className="ld-filter-toggle" type="button" aria-expanded={filtersOpen}
            onClick={() => showFilters(!filtersOpen)}>
            <SlidersHorizontal size={16} aria-hidden />Filters{filterCount ? ' (' + filterCount + ')' : ''}
          </button>}
        </div>}
        {showModes && <select aria-label="Filter game modes" value={view.mode}
          onChange={e => change({mode: e.target.value as LeagueView['mode']})}>
          <option value="">All game modes</option>
          {available.map(value => <option key={value} value={value}>{value === 'playoffs' ? 'Playoffs' : games[value]}</option>)}
          {view.mode && !available.includes(view.mode) && <option value={view.mode}>Unavailable</option>}
        </select>}
        {showSeasons && <select aria-label="Filter seasons" value={view.scope}
          onChange={e => change({scope: e.target.value as SeasonScope})}>
          <option value="all">All seasons</option>
          <option value="current">Current</option>
          <option value="past">Past seasons</option>
          {(turns > 0 || view.scope === 'picks') && <option value="picks">Your picks ({turns})</option>}
        </select>}
      </div>}
      {filtering && <div className="ld-match-count">
        <span role="status">{view.groupId && (scopeGroup?.name ?? 'Group unavailable') + ' · '}
          {view.mode && (view.mode === 'playoffs' ? 'Playoffs' : games[view.mode]) + ' · '}
          {view.scope !== 'all' && ({ past: 'Past seasons', current: 'Current', picks: 'Your picks' }[view.scope] + ' · ')}
          {visible.length ? quantity(visible.length, 'league') + ' · ' + quantity(visible.reduce((n, row) => n + row.options.length, 0), 'season')
            : view.scope === 'picks' && !turns ? 'You’re caught up.' : 'No leagues match.'}</span>
        <Button variant="quiet" onClick={clear}>Clear filters</Button>
      </div>}
      {firstLeague ? <section className="ld-empty">
        <div className="ld-marks"><LeagueMark mode="bracket" /><LeagueMark mode="playoffs" /><LeagueMark mode="season-long" /></div>
        <h2>No leagues yet</h2>
        <p>{admin ? 'Create a league to invite your managers.'
          : directory.username ? 'Start a league with friends or open an invite from your commissioner.'
          : 'Open an invitation from your commissioner to join a season.'}</p>
        {actions && <div className="ld-links">{actions}</div>}
      </section>
        : visible.length > 0 && <Panel className="ld-list">{visible.map(({ league, options, season }) =>
          <LeagueRow key={league.id} league={league} options={options} season={season}
            select={id => change({selected: {...view.selected, [league.id]: id}})} open={open}
            renew={admin || season.organizer ? renew : undefined} archive={admin ? archive : undefined} extra={extra} visit={visit} />)}</Panel>}
    </>}
    {decision && <GroupDecision {...decision} directory={directory} follow={follow} enroll={enroll} close={() => decide(undefined)} />}
  </>;
}
