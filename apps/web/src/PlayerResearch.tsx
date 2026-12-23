import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeftRight, ChevronRight, Search, Star } from 'lucide-react';
import { eligibleSlots, recentForm, type LeagueRules, type LeagueState, type Player } from '@howieszn/domain';
import type { WildCardMatchup } from '@howieszn/client';
import { Button, Modal, PositionBadge } from './controls';
import { comparisonOptions, openerCaution, openerLabel } from './draftResearchModel';
import './player-research.css';

type Form = ReturnType<typeof recentForm>;

function RecentGames({ form, max }: { form: Form; max?: number }) {
  if (!form) return <p className="pr-missing">Recent scores unavailable</p>;
  const peak = max ?? Math.max(1, ...form.games.map(game => Math.abs(game.points)));
  return <div className="pr-games" aria-label="Recent fantasy points by NFL week">
    {form.games.map(({ week, points }) => <span key={week}>
      <small>Wk {week}</small>
      <b>{Number(points.toFixed(2)).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}</b>
      <span className="pr-meter" aria-hidden="true"><i data-negative={points < 0} style={{ width: Math.abs(points) / peak * 100 + '%' }} /></span>
    </span>)}
  </div>;
}

function kickoff(match: WildCardMatchup) {
  const game = match.game;
  if (!game) return;
  if (game.status !== 'scheduled') return game.status === 'live' ? 'Live' : 'Final';
  return new Date(game.startsAt).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });
}

export function Opener({ match }: { match?: WildCardMatchup }) {
  const warning = openerCaution(match);
  if (warning) return <p className="pr-warning">{warning}</p>;
  if (!match || match.kind !== 'game') return <p className="pr-missing">{match?.liveWeek ? 'Week 16' : 'Wild Card'} opponent pending</p>;
  const when = kickoff(match);
  return <div className="pr-opener">
    <span>{match.liveWeek ? 'Week 16' : match.projected ? 'Projected Wild Card' : 'Wild Card'}</span>
    <strong>{match.home ? 'vs' : 'at'} {match.opponent}</strong>
    {when && <small>{when}</small>}
  </div>;
}

export function RecentScores({ player, rules }: { player: Player; rules: LeagueRules }) {
  const form = recentForm(player, rules);
  if (!form) return <p className="pr-missing">Recent scores unavailable</p>;
  return <div className="pr-recent">
    <div><b>{form.games.length === 1 ? 'Last game' : 'Last ' + form.games.length + ' games'}</b>
      <strong>{form.average.toFixed(1)} FPPG</strong></div>
    <RecentGames form={form} />
  </div>;
}

export function ResearchTools({ favorite, toggle, compare }: { favorite: boolean; toggle: () => void; compare: () => void }) {
  return <div className="pr-tools">
    <button type="button" aria-pressed={favorite} onClick={toggle} title={favorite ? 'Remove from My ranks' : 'Add to My ranks'}>
      <Star size={15} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />{favorite ? 'Starred' : 'Star'}
    </button>
    <button type="button" onClick={compare} aria-haspopup="dialog">
      <ArrowLeftRight size={15} aria-hidden="true" />Compare
    </button>
  </div>;
}

interface ComparisonProps {
  first: Player;
  state: LeagueState;
  rules: LeagueRules;
  rates: ReadonlyMap<string, number>;
  taken: ReadonlySet<string | null>;
  openers: ReadonlyMap<string, WildCardMatchup>;
  timer: ReactNode;
  turn: string;
  onView: (id: string) => void;
  onClose: () => void;
}

function numbers(value?: number) { return value?.toFixed(1) ?? '—'; }

export function PlayerComparison({ first, state, rules, rates, taken, openers, timer, turn, onView, onClose }: ComparisonProps) {
  const [search, setSearch] = useState('');
  const [rivalId, setRivalId] = useState('');
  const second = state.players.find(p => p.id === rivalId);
  const pair = second ? [first, second] : [];
  const forms = pair.map(player => recentForm(player, rules));
  const scale = Math.max(1, ...forms.flatMap(form => form?.games.map(g => Math.abs(g.points)) ?? []));
  const shown = second ? [] : comparisonOptions(state.players, first, taken, rates, search);
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rivalId && !second) setRivalId('');
    if (heading.current) {
      heading.current.scrollTop = 0;
      heading.current.focus({ preventScroll: true });
    }
  }, [rivalId, !!second]);
  function row(label: string, value: (p: Player, i: number) => ReactNode) {
    return <div className="pr-row"><dt>{label}</dt>{pair.map((p, i) => <dd key={p.id}>{value(p, i)}</dd>)}</div>;
  }
  return <Modal title="Compare players" className="pr-compare" onClose={onClose}>
    {turn && <div className="pr-turn"><b role="status">{turn}</b>{timer}</div>}
    <div ref={heading} tabIndex={-1} className="pr-content" aria-label={second ? 'Player comparison' : 'Choose another player'}>
      {!second ? <>
        <div className="pr-first">
          <span>Compare with</span>
          <strong>{first.name}</strong>
          <small>{first.position} · {first.nflTeam} · {numbers(rates.get(first.id))} FPPG{taken.has(first.id) && ' · Drafted'}</small>
        </div>
        <div className="dr-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="Find a player to compare" placeholder="Name, position or NFL team" value={search}
            onChange={event => setSearch(event.target.value)} />
        </div>
        <p className="pr-caption">{search.trim() ? 'Search results' : 'Available players · ' + first.position + ' first'}<span>FPPG</span></p>
        <div className="pr-options">
          {!shown.length && <p className="empty-state">{search.trim() ? 'No other players match. Try a team or position.' : 'Search by name to compare drafted players.'}</p>}
          {shown.map(player => <button type="button" key={player.id} onClick={() => setRivalId(player.id)}>
            <PositionBadge position={player.position} />
            <span><b>{player.name}</b><small>{player.nflTeam} · {openerLabel(openers.get(player.nflTeam))}{taken.has(player.id) && ' · Drafted'}</small></span>
            <strong>{numbers(rates.get(player.id))}</strong><ChevronRight size={16} aria-hidden="true" />
          </button>)}
        </div>
      </> : <>
        <div className="pr-pair">
          {pair.map(player => <div key={player.id}>
            <div><PositionBadge position={player.position} /> {player.nflTeam}</div>
            <h3>{player.name}</h3>
            <small role="status">{taken.has(player.id) ? 'Drafted' : 'Available'}{player.inactive && (state.rehearsal ? ' · Inactive' : ' · Inactive last game')}</small>
          </div>)}
        </div>
        <dl className="pr-metrics">
          {row('FPPG', p => numbers(rates.get(p.id)))}
          {row(state.liveWeek ? 'Week 16' : 'Wild Card', p => {
            const m = openers.get(p.nflTeam);
            return <span className={openerCaution(m) ? 'pr-caution' : undefined}>{openerLabel(m)}</span>;
          })}
          {row('Seed', p => {
            const club = state.nfl?.teams.find(t => t.code === p.nflTeam);
            return club ? club.conference + ' #' + club.seed : '—';
          })}
          {row('Rank', p => '#' + p.rank)}
          {row('Games', p => p.regularSeason?.games ?? '—')}
          {row('Slots', p => eligibleSlots(p).join(' · '))}
        </dl>
        <div className="pr-section-title">Last 3 games</div>
        <div className="pr-trends">{pair.map((player, i) => <div key={player.id}>
          {forms[i] && <b>{numbers(forms[i]?.average)} FPPG{forms[i]!.games.length < 3 && ' (' + forms[i]!.games.length + ' played)'}</b>}
          <RecentGames form={forms[i]} max={scale} />
        </div>)}</div>
        <p className="pr-footnote">Regular season · League scoring{state.liveWeek ? ' · Week 16' : state.rehearsal ? ' · Rehearsal' : state.nfl?.projected && ' · Projected seeds'}</p>
        {pair.some(p => openers.get(p.nflTeam)?.kind === 'bye') && <p className="pr-warning">A player on a bye scores zero in the Wild Card round.</p>}
        <button className="pr-change" type="button" onClick={() => { setSearch(''); setRivalId(''); }}>
          <ArrowLeftRight size={15} aria-hidden="true" />Change comparison
        </button>
      </>}
    </div>
    {second && <div className="modal-actions pr-view">
      {pair.map(player => <Button key={player.id} onClick={() => onView(player.id)} aria-label={'View ' + player.name}>
        View {player.name}<ChevronRight size={15} aria-hidden="true" />
      </Button>)}
    </div>}
  </Modal>;
}
