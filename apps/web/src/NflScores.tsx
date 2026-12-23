import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { STAT_DEFINITIONS } from '@howieszn/domain';
import type { Game, LeagueState, StatKey, Team } from '@howieszn/domain';
import type { FeedStatus } from '@howieszn/client';
import { Modal } from './controls';
import { feedDelayed, playerLines, regularSeasonLeagueId, starterTeams, usesScoreFeed } from './nflScoresModel';
import type { NflWeek, PlayerLine } from './nflScoresModel';
import './nfl-scores.css';

interface Props {
  state: LeagueState;
  viewerId: string;
  round?: number;
  feed?: FeedStatus;
}
const rounds = ['', 'Wild Card', 'Divisional', 'Conference', 'Super Bowl'];
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const stamp = (at: number) => day.format(at) + ' · ' + clock.format(at);

// A small team-color stripe lets fans scan a scoreboard without relying on color alone.
const jersey: Record<string, string> = {
  ARI: '#97233f', ATL: '#a71930', BAL: '#241773', BUF: '#00338d', CAR: '#0085ca',
  CHI: '#c83803', CIN: '#fb4f14', CLE: '#5c2e14', DAL: '#003594', DEN: '#fb4f14',
  DET: '#0076b6', GB: '#203731', HOU: '#03202f', IND: '#002c5f', JAX: '#006778',
  KC: '#e31837', LAC: '#0080c6', LAR: '#003594', LV: '#101010', MIA: '#008e97',
  MIN: '#4f2683', NE: '#002244', NO: '#b79d69', NYG: '#0b2265', NYJ: '#125740',
  PHI: '#004c54', PIT: '#ffb612', SEA: '#002244', SF: '#aa0000', TB: '#d50a0a',
  TEN: '#4b92db', WAS: '#5a1414', WSH: '#5a1414',
};

function useRegularSeason(leagueId?: string) {
  const [week, setWeek] = useState<NflWeek>();
  useEffect(() => {
    setWeek(undefined);
    if (!leagueId) return;
    const endpoint = '/api/nfl/week?league=' + encodeURIComponent(leagueId);
    const controller = new AbortController();
    let timer: number, loading = false;
    async function check() {
      if (document.hidden || loading) return;
      loading = true;
      window.clearTimeout(timer);
      try {
        const response = await fetch(endpoint, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        if (!response.ok) throw new Error();
        const snapshot: NflWeek = await response.json();
        if (snapshot.feed.unavailable && !snapshot.games.length) throw new Error();
        if (!controller.signal.aborted) setWeek(snapshot.week && snapshot.games.length ? snapshot : undefined);
      } catch {
        if (!controller.signal.aborted) setWeek(last => last && { ...last, feed: { ...last.feed, unavailable: true } });
      } finally {
        loading = false;
        if (!controller.signal.aborted) timer = window.setTimeout(check, 30_000);
      }
    }
    void check();
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [leagueId]);
  return leagueId ? week : undefined;
}

function GameStatus({ game, delayed, rehearsal }: { game: Game; delayed: boolean; rehearsal?: boolean }) {
  if (rehearsal) return <span>{game.status === 'final' ? 'Final' : 'Halftime'}</span>;
  if (game.detail && /delay|suspend|postpone|cancel/i.test(game.detail)) return <span className="nfl-delayed">{game.detail}</span>;
  if (game.status === 'scheduled') return <time dateTime={new Date(game.startsAt).toISOString()}>{stamp(game.startsAt)}</time>;
  if (game.status === 'final') return <span>{game.detail || 'Final'}</span>;
  return <span className={delayed ? 'nfl-delayed' : 'nfl-live'}>{delayed ? 'Delayed' : 'Live'}{game.detail && ' · ' + game.detail}</span>;
}

function Freshness({ feed, delayed }: { feed?: FeedStatus; delayed: boolean }) {
  return <span className={delayed ? 'nfl-delayed' : undefined}>
    ESPN · {delayed ? 'Updates delayed' : feed?.lastSuccess != null ? 'Checked' : 'Awaiting update'}
    {feed?.lastSuccess != null && (delayed ? ' · Last checked ' : ' ') + stamp(feed.lastSuccess)}
  </span>;
}

function PlayoffField({ state, onView }: { state: LeagueState; onView: () => void }) {
  const field = state.nfl!;
  const [expanded, setExpanded] = useState(false);
  const conferences = ['AFC', 'NFC'] as const;
  const seeds = (conference: string) => field.teams.filter(t => t.conference === conference).sort((a, b) => a.seed - b.seed);
  return <div className="nfl-field">
    <div className="nfl-head">
      <h2>{state.rehearsal ? 'Rehearsal field' : field.projected ? 'Projected playoff field' : 'Playoff field'}</h2>
      <button type="button" className="button quiet" onClick={() => { onView(); setExpanded(true); }}>View seeds <ArrowRight aria-hidden size={16} /></button>
    </div>
    <div className="nfl-seeds">
      {conferences.map(conference => <div key={conference}>
        <strong>{conference}</strong>
        {seeds(conference).map(team => <span key={team.code} data-bye={team.seed === 1}>
          <small><span className="sr-only">Seed </span>{team.seed}</small>{team.code}
        </span>)}
      </div>)}
    </div>
    <p>{field.projected && !state.rehearsal ? 'Projected' : 'Wild Card'} byes · {field.teams.filter(t => t.seed === 1).map(t => t.code).join(' and ')}.{' '}
      {state.rehearsal ? 'Simulated scores appear when the commissioner starts the round.' : 'Games appear once scheduled.'}</p>
    {expanded && <Modal title={field.season + ' playoff field'} className="nfl-modal" onClose={() => setExpanded(false)}>
      <div className="nfl-draw">
        <p>{field.projected ? 'Projected seeds' : 'Playoff seeds'} · {field.source} · {new Date(field.asOf).toLocaleDateString()}</p>
        <p>The top seed in each conference skips Wild Card weekend. Players on a bye score zero that round.</p>
        {state.rehearsal ? <p>The seeds and players are fixed for this rehearsal. All playoff scores are simulated.</p>
          : field.projected && <p>The player pool locks when the draft starts. Players who miss the playoffs score zero.</p>}
        <div>
          {conferences.map(conference => <section key={conference}>
            <h3>{conference}</h3>
            <ol>{seeds(conference).map(team => <li key={team.code}>
              <b>{team.seed}</b><span>{team.name}{team.seed === 1 && <small>{field.projected && !state.rehearsal ? 'Projected bye' : 'Bye'}</small>}</span>
            </li>)}</ol>
          </section>)}
        </div>
      </div>
    </Modal>}
  </div>;
}

function PlayerBreakdown({ line, state }: { line: PlayerLine; state: LeagueState }) {
  const { score, fact, game, player, status } = line;
  if (!score || !fact || !game) {
    return <p>{status === 'out' ? 'Out of the playoffs. No points this round.'
      : status === 'bye' ? 'Wild Card bye. No points this round.'
      : status === 'unscheduled' ? state.rehearsal ? 'Waiting for the commissioner to start this round.' : 'Waiting for a confirmed game.'
      : status === 'scheduled' ? 'Points will appear after kickoff.'
      : status === 'unlisted' ? 'No stat line in the final box score.'
      : 'Waiting for player stats.'}</p>;
  }
  const { base, positions } = state.rules.scoring;
  const special = positions[player.position];
  const winRule = special?.nflTeamWins ?? base.nflTeamWins;
  const winPending = game.status !== 'final' || fact.winBonusEligible === null;
  const winAwarded = score.parts.some(part => part.key === 'nflTeamWins');
  const disabled = (Object.keys(fact.stats) as StatKey[]).filter(key => fact.stats[key] && !(special?.[key] ?? base[key]).enabled);
  return <>
    {score.parts.map(part => {
      if (part.key === 'roundingAdjustment') return <div key={part.key}><span>{part.label}</span><b>{part.points.toFixed(2)}</b></div>;
      const rule = special?.[part.key] ?? base[part.key];
      return <div key={part.key}>
        <span>{part.key === 'fieldGoals' ? 'Field goals' : part.label}
          <small>{part.raw} {rule.mode === 'yardsPerPoint' ? 'yd ÷' : '×'} {part.value}
            {rule.mode === 'yardsPerPoint' && !state.rules.fractionalYardage && ' · Whole points'}
            {special?.[part.key] && ' · ' + player.position + ' rule'}
          </small>
        </span>
        <b>{part.points.toFixed(2)}</b>
      </div>;
    })}
    {disabled.map(key => <div key={key}>
      <span>{key === 'fieldGoals' ? 'Field goals' : STAT_DEFINITIONS[key].label} · {fact.stats[key]}</span><b>Off</b>
    </div>)}
    {!score.parts.length && !disabled.length && <p>No scoring stats recorded.</p>}
    {winRule.enabled && !winAwarded && <p>NFL team win · {winPending
      ? game.status === 'final' ? 'Checking eligibility' : 'Pending final result'
      : !game.winner ? 'Game tied' : player.nflTeam !== game.winner ? 'Team lost' : 'Player ineligible'}</p>}
    {winRule.enabled && player.position !== 'DEF' && <p>To qualify, a player needs a passing, rushing, receiving, kicking, return or fumble entry in the box score.</p>}
    {score.provisional && <p>Points are provisional.</p>}
  </>;
}

interface StatsProps extends Props {
  round: number;
  games: Game[];
  initialGame: string;
  week?: NflWeek;
  delayed: boolean;
  starters: Map<string, Team>;
  close: () => void;
}

const metrics: Record<Exclude<StatKey, 'nflTeamWins'>, string> = {
  passingYards: 'pass yd', passingTouchdowns: 'pass TD', interceptions: 'INT',
  rushingYards: 'rush yd', rushingTouchdowns: 'rush TD', receptions: 'rec', receivingYards: 'rec yd',
  receivingTouchdowns: 'rec TD', fumblesLost: 'fum lost', fieldGoals: 'FG', extraPoints: 'XP',
  sacks: 'sacks', defensiveInterceptions: 'INT', defensiveTouchdowns: 'TD',
};
function StatLine({ line }: { line: PlayerLine }) {
  if (!line.fact) return null;
  const stats = line.fact.stats;
  const values = (Object.keys(metrics) as (keyof typeof metrics)[]).filter(k => stats[k]);
  if (!values.length) return null;
  return <small>{values.slice(0, 3).map(k => stats[k] + ' ' + metrics[k]).join(' · ')}</small>;
}

function StatRow({ line, state, delayed, starter, viewerId, selected }: {
  line: PlayerLine; state: LeagueState; delayed: boolean; starter?: Team; viewerId?: string; selected?: boolean;
}) {
  const { player, score, game, status } = line;
  const opponent = game?.nflTeams.find(code => code !== player.nflTeam);
  return <details>
    <summary>
      <span className={'position pos-' + player.position.toLowerCase()}>{player.position}</span>
      <span>
        <b>{player.name}</b>
        <small>{player.nflTeam}{!selected && <>{opponent && ' vs ' + opponent} · {game ? <GameStatus game={game} delayed={delayed} rehearsal={state.rehearsal} />
          : status === 'out' ? 'Eliminated' : status === 'bye' ? 'Bye' : 'TBD'}</>}</small>
        <StatLine line={line} />
        {starter && <small data-mine={starter.managerId === viewerId}>
          {starter.managerId === viewerId ? 'Your starter' : 'Starter'} · {starter.name}
        </small>}
      </span>
      <strong>{score ? score.total.toFixed(2) : status === 'waiting' ? <small>Pending</small> : '—'}</strong>
      <ChevronDown aria-hidden size={14} />
    </summary>
    <div className="nfl-breakdown"><PlayerBreakdown state={state} line={line} /></div>
  </details>;
}

function WeekLeaders({ state, week, delayed }: { state: LeagueState; week: NflWeek; delayed: boolean }) {
  const leaders = useMemo(() => playerLines(state, 1, week).filter(line => line.score).slice(0, 5), [state, week]);
  if (!leaders.length) return null;
  return <div className="nfl-lines nfl-leaders">
    <div className="nfl-caption"><b>Draft pool leaders · Week {week.week}</b><b>Fantasy pts</b></div>
    {leaders.map(line => <StatRow key={line.player.id} line={line} state={state} delayed={delayed} />)}
  </div>;
}

function PlayerStats({ state, round, games, week, initialGame, feed, delayed, starters, viewerId, close }: StatsProps) {
  const [gameId, setGameId] = useState(initialGame);
  const [query, setQuery] = useState('');
  const [mine, setMine] = useState(false);
  const selected = games.find(g => g.id === gameId);
  const lines = useMemo(() => playerLines(state, round, week), [state, round, week]);
  const visible = lines.filter(({ player, game }) => (!selected || game?.id === selected.id)
    && (!mine || starters.get(player.id)?.managerId === viewerId)
    && [player.name, player.nflTeam, player.position].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const label = state.liveWeek ? 'Week 16' : week ? 'Week ' + week.week : rounds[round];
  return <Modal title={label + ' player stats'} onClose={close} className="nfl-modal">
    <div className="nfl-toolbar">
      <div className="nfl-filter">
        <select aria-label="Filter by NFL game" value={selected?.id ?? ''} onChange={e => setGameId(e.target.value)}>
          <option value="">All games</option>
          {games.map(g => <option key={g.id} value={g.id}>{g.nflTeams.join(' @ ')}</option>)}
        </select>
        {starters.size > 0 && <button type="button" aria-pressed={mine} onClick={() => setMine(!mine)}>My starters</button>}
      </div>
      <div className="nfl-search">
        <Search aria-hidden size={17} />
        <input type="search" aria-label="Find a player, team or position" placeholder="Player, team or position" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      {selected && <div className="nfl-selected">
        <b>{selected.nflTeams.map((team, i) => team + (selected.status !== 'scheduled' && selected.scores ? ' ' + selected.scores[i] : '')).join(' · ')}</b>
        <GameStatus game={selected} delayed={delayed} rehearsal={state.rehearsal} />
      </div>}
      <p>{week ? 'League scoring preview. Regular-season points stay out of the bracket.' : 'Fantasy points use your league rules. Only starters count.'}</p>
      {state.rehearsal ? <span>Rehearsal · Simulated player stats</span> : <Freshness feed={feed} delayed={delayed} />}
    </div>
    <div className="nfl-lines" key={JSON.stringify([query, mine, selected?.id])}>
      <div className="nfl-caption"><b>Draft pool · {visible.length}</b><b>Fantasy pts</b></div>
      {!visible.length && <p>{mine || query ? 'No matching players. Try another filter.' : 'No players in this game are in your league’s draft pool.'}</p>}
      {visible.map(line => <StatRow key={line.player.id} line={line} state={state} delayed={delayed}
        starter={starters.get(line.player.id)} viewerId={viewerId} selected={!!selected} />)}
    </div>
  </Modal>;
}

function GameArrows({ rail }: { rail: RefObject<HTMLDivElement | null> }) {
  const [ends, setEnds] = useState({ start: true, end: true });
  useEffect(() => {
    const row = rail.current!;
    const update = () => setEnds({ start: row.scrollLeft < 1, end: row.scrollWidth - row.clientWidth - row.scrollLeft < 1 });
    const observer = new ResizeObserver(update);
    observer.observe(row);
    row.addEventListener('scroll', update);
    return () => { observer.disconnect(); row.removeEventListener('scroll', update); };
  }, [rail]);
  if (ends.start && ends.end) return null;
  return <div>
    {[-1, 1].map(direction => <button type="button" key={direction} disabled={direction === -1 ? ends.start : ends.end}
      aria-label={direction === -1 ? 'Previous NFL games' : 'Next NFL games'}
      onClick={() => rail.current?.scrollBy({ left: direction * rail.current.clientWidth * .8 })}>
      {direction === -1 ? <ChevronLeft aria-hidden size={18} /> : <ChevronRight aria-hidden size={18} />}
    </button>)}
  </div>;
}

export function NflScores({ state, viewerId, feed, round = state.round }: Props) {
  const [screen, setScreen] = useState<'playoffs' | 'week'>();
  const [stats, setStats] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const rail = useRef<HTMLDivElement>(null);
  const playoffs = state.games.filter(g => g.round === round);
  const week = useRegularSeason(regularSeasonLeagueId(state, round));
  const current = screen === 'week' || (!screen && !playoffs.length) ? week : undefined;
  const source = current ? current.feed : feed;
  const games = (current?.games ?? playoffs).slice().sort((a, b) => Number(b.status === 'live') - Number(a.status === 'live') || a.startsAt - b.startsAt);
  const starters = starterTeams(state, round);
  const delayed = usesScoreFeed(state) && feedDelayed(source, games, now);
  const live = usesScoreFeed(state) && games.some(game => game.status === 'live');
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [live]);
  const heading = state.liveWeek ? 'NFL Week 16' : current ? 'NFL Week ' + current.week : rounds[round] + ' scores';
  if (!state.nfl) return null;
  const tabs = week && <div className="nfl-tabs">
    <button type="button" aria-pressed={!current} onClick={() => setScreen('playoffs')}>Playoffs</button>
    <button type="button" aria-pressed={!!current} onClick={() => setScreen('week')}>NFL Week {week.week}</button>
  </div>;
  return <section className="panel nfl-scores" aria-label="NFL scoreboard">
    {games.length ? <>
      <div className="nfl-head nfl-status">
        {tabs ?? <h2>{heading}</h2>}
        {state.rehearsal ? <span>Rehearsal · Simulated scores</span> : <Freshness feed={source} delayed={delayed} />}
        <button type="button" className="button quiet" onClick={() => setStats('')}>Player stats <ArrowRight size={16} aria-hidden /></button>
      </div>
      <div ref={rail} className="nfl-games" key={heading}>
        {games.map(game => {
          const pool = state.players.filter(p => game.nflTeams.includes(p.nflTeam));
          const myCount = pool.filter(p => starters.get(p.id)?.managerId === viewerId).length;
          return <button key={game.id} type="button" onClick={() => setStats(game.id)} aria-haspopup="dialog">
            <GameStatus game={game} delayed={delayed} rehearsal={state.rehearsal} />
            {game.nflTeams.map((code, i) => <span key={code} className="nfl-team" data-winner={game.winner === code}>
              <span><i aria-hidden style={{ backgroundColor: jersey[code] }} />{code}
                {game.winner === code && <><span aria-hidden="true">▸</span><span className="sr-only"> winner</span></>}
              </span>
              <b>{game.status === 'scheduled' ? '—' : game.scores?.[i] ?? '—'}</b>
            </span>)}
            <span data-mine={myCount > 0}>{myCount ? myCount + ' of your starters'
              : pool.length ? pool.length + (pool.length === 1 ? ' player' : ' players') : 'No pool players'}</span>
          </button>;
        })}
      </div>
      <div className="nfl-foot">
        <p>{state.liveWeek ? 'Week 16 · Tap a game for stats from your draft pool.' : current ? 'Regular season · Only the playoffs count in your bracket.'
          : state.byeTeams?.[String(round)]?.length ? 'Bye · ' + state.byeTeams[String(round)].join(' and ') : 'Choose a game for player stats.'}</p>
        {games.length > 1 && <GameArrows key={heading + games.length} rail={rail} />}
      </div>
      {current && state.draft.status !== 'complete' && <WeekLeaders state={state} week={current} delayed={delayed} />}
      {stats !== undefined && <PlayerStats state={state} viewerId={viewerId} round={round} games={games} feed={source} delayed={delayed}
        starters={starters} week={current} initialGame={stats} close={() => setStats(undefined)} />}
    </> : <>
      {tabs}
      {round === 1 ? <PlayoffField state={state} onView={() => setScreen('playoffs')} />
        : <p>{rounds[round]} {state.rehearsal ? 'scores appear when the commissioner starts the simulation.' : 'games will appear when the schedule is confirmed.'}</p>}
      {delayed && <Freshness feed={feed} delayed={delayed} />}
    </>}
  </section>;
}
