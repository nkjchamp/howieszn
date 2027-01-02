import { useEffect, useRef, useState } from 'react';
import {
  sampleBoard, sampleFinalCount, type SampleBoard, type SampleGame, type SampleResult, type SampleRules,
  type SampleSide, type SeasonDraft,
} from '@howieszn/domain';
import { Check, ChevronDown, Trophy } from 'lucide-react';
import { Button, Panel } from './controls';
import { LeagueTabs } from './LeagueTabs';
import { TournamentTree } from './TournamentTree';
import { stages, tournamentModel } from './tournamentModel';
import { BracketTeams } from './BracketTeams';
import { nextOpponent } from './bracketRace';
import './sampleGames.css';

type Props = {
  draft: SeasonDraft;
  memberId: string | null;
  rules: SampleRules;
  results: SampleResult[];
  canRecord: boolean;
  onRecord: (result: SampleResult, rules: SampleRules) => void;
  busy: boolean;
  onDirty?: (dirty: boolean) => void;
};

const stage = (bracket: boolean, n: number) => bracket ? n === 0 ? 'Play-ins' : stages[n - 1] : 'Week ' + n;
const involves = (g: SampleGame, id: string | null) => g.home.memberId === id || g.away?.memberId === id;

function initialGame(games: SampleGame[], id: string | null) {
  const first = games.filter(g => g.round === 1 && g.away && g.away.memberId !== g.home.memberId);
  return first.find(g => involves(g, id)) ?? first[0] ?? games[0];
}

// The projected and saved explanations use the same ruling as the ownership ledger.
function Outcome({ game, draft, projected, opponent }: { game: SampleGame; draft: SeasonDraft; projected: boolean; opponent?: string }) {
  const { home, away, result, reason, ownerId, winnerId } = game;
  if (!result || !away) return null;
  const owner = draft.members.find(m => m.id === ownerId)?.name;
  const winner = home.id === winnerId ? home : away;
  const margin = Math.abs(result.homeScore - result.awayScore);
  const gap = margin + (margin === 1 ? ' point' : ' points');
  const line = Math.abs(game.line ?? 0);
  const previous = draft.members.find(m => m.id === winner.memberId)?.name;
  const title = opponent ? winner.name + ' faces ' + opponent
    : reason === 'tie' ? 'A tie' : reason === 'points' ? winner.name + ' wins'
    : reason === 'transfer' ? owner + ' takes ' + winner.name
    : reason === 'push' ? 'Push · ' + owner + ' keeps ' + winner.name
    : owner + ' keeps ' + winner.name;
  const detail = opponent ? owner + ' keeps the slot. Play-ins have no spread and don’t count toward rivalries.' : {
    transfer: winner.name + ' wins by ' + gap + ', short of the ' + line + '-point spread. The team advances and control passes from ' + previous + ' to ' + owner + '.',
    push: winner.name + ' wins by exactly ' + line + '. The spread is a tie, so the team advances with the same manager.',
    cover: winner.name + ' wins by ' + gap + (winner.id === home.id ? ' and covers the spread.' : ' as the underdog.') + ' The team advances.',
    'same-owner': owner + ' controls both teams. ' + winner.name + ' advances after winning by ' + gap + '.',
    outright: winner.name + ' wins by ' + gap + ' and advances. Outright scoring keeps the winner with its manager.',
    points: winner.name + ' leads by ' + gap + '. Both teams keep their players.',
    tie: 'Both teams receive a tie in the standings and keep their players.',
    bye: '', pending: '',
  }[reason];
  return <div className="sg-outcome">
    <div className="eyebrow">{projected ? 'Projected result' : 'Final result'}</div>
    <h3>{title}</h3>
    <p>{detail}</p>
  </div>;
}

export function Standings({ board, draft, memberId }: { board: SampleBoard; draft: SeasonDraft; memberId: string | null }) {
  const players = new Map(draft.assets.map(a => [a.id, a]));
  return <Panel title="Standings" className="sg-standings">
    <div className="sg-stats sg-head"><span>Team &amp; roster</span><span>W–L–T</span><span>Points</span></div>
    {board.standings.map(row => <details key={row.memberId}>
      <summary className="sg-stats">
        <span><ChevronDown size={16} aria-hidden="true" />{draft.members.find(m => m.id === row.memberId)?.name}
          {memberId === row.memberId && <small> · You</small>}</span>
        <span>{row.wins}–{row.losses}–{row.ties}</span><span>{draft.seasonFormat === 'lineup' ? row.points.toFixed(2) : row.points}</span>
      </summary>
      {draft.picks.filter(p => p.memberId === row.memberId).map(p => {
        const player = players.get(p.assetId);
        return <div className="sg-player" key={p.assetId}><b>{player?.name}</b><span>{player?.detail}</span></div>;
      })}
    </details>)}
  </Panel>;
}

export function SampleGames({ draft, results, rules, memberId, canRecord, busy, onRecord, onDirty }: Props) {
  const bracket = draft.mode === 'bracket';
  const configurable = canRecord && bracket && !sampleFinalCount(results);
  const [choice, choose] = useState(rules);
  const scoring = !bracket ? 'outright' : configurable ? choice : rules;
  const board = sampleBoard(draft, results, scoring);
  const { games, champion, playIns = [] } = board;
  const [tab, setTab] = useState('league');
  const [manager, setManager] = useState(memberId ?? draft.members[0].id);
  const [selected, setSelected] = useState(() => results.at(-1)?.gameId ?? initialGame(games, memberId).id);
  const playIn = playIns.find(p => p.id === selected);
  const main = games.find(g => g.id === (playIn?.matchupId ?? selected)) ?? initialGame(games, memberId);
  const feeder = playIns.find(p => p.matchupId === main.id);
  const waiting = !playIn && feeder && !feeder.result ? feeder : null;
  const game = playIn ?? main;
  const { home, away, result, round } = game;
  const spread = scoring === 'spread' && !playIn;
  const input = canRecord && !!away && !result && !waiting;
  const presets: [string, string, string][] = playIn
    ? [['Home win', '80', '77'], ['Overtime', '92', '91'], ['Away win', '74', '81']]
    : bracket
    ? [['Win by 3', '80', '77'], [spread ? 'Push' : 'Win by 6', '83', '77'], ['Upset', '74', '81']]
    : [['Home win', '112', '98'], ['Tie', '105', '105'], ['Away win', '91', '109']];
  const [scores, setScores] = useState<[string, string] | null>(null);
  const [left, right] = scores ?? [presets[0][1], presets[0][2]];
  const error = ![left,right].every(s => /^\d{1,3}$/.test(s)) ? 'Enter whole numbers from 0 to 999.'
    : bracket && Number(left) === Number(right) ? 'Tournament games need a winner. Include overtime.' : '';
  const candidate = { gameId: game.id, homeScore: Number(left), awayScore: Number(right) };
  const projected = input && !error ? sampleBoard(draft, [...results, candidate], scoring) : null;
  const projection = (playIn ? projected?.playIns : projected?.games)?.find(g => g.id === game.id);
  const dirty = input && (left !== presets[0][1] || right !== presets[0][2]);
  const focus = useRef<HTMLDivElement>(null);
  const scheduleRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = scheduleRef.current;
    const row = list?.querySelector('[aria-pressed=true]');
    if (!list || !row) return;
    const item = row.getBoundingClientRect(), region = list.getBoundingClientRect();
    if (item.bottom > region.bottom || item.top < region.top) list.scrollTop += item.top - region.top;
  }, [selected, tab]);
  useEffect(() => {
    onDirty?.(dirty);
    if (!dirty) return;
    function guard(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty, onDirty]);

  const schedule = playIn ? playIns : games.filter(g => g.round === round);
  const total = bracket && !playIn ? 64 / 2 ** round : schedule.length;
  const open = (playIn ? playIns : games).filter(g => !!g.away && !g.result);
  const next = open.find(g => g.round === round) ?? open[0];
  const name = (id: string) => draft.members.find(m => m.id === id)?.name;
  function show(g: SampleGame) {
    if (busy) return;
    if (g.id !== selected) {
      if (dirty && !window.confirm('Discard your edited score?')) return;
      setScores(null);
      setSelected(g.id);
    }
    setTab('league');
    requestAnimationFrame(() => {
      focus.current?.focus({ preventScroll: true });
      focus.current?.scrollIntoView({ block: 'nearest' });
    });
  }
  function team(side: SampleSide, index: 0 | 1) {
    const winner = side.id === game.winnerId;
    const original = bracket && draft.picks.find(pick => pick.assetId === side.id)?.memberId;
    return <div className="sg-team">
      <div>
        <div className="sg-detail">{bracket && !playIn ? side.detail : index ? 'Away' : 'Home'}
          {spread && <b>{index ? '+' : '−'}{Math.abs(game.line!)}</b>}</div>
        <strong id={'sg-side-' + index}>{side.name}</strong>
        {!playIn && <span>{bracket && result && 'At tipoff · '}{bracket ? name(side.memberId) : side.detail}{side.memberId === memberId && ' · You'}</span>}
        {original && original !== side.memberId && <span>{draft.assignment ? 'Assigned to' : 'Drafted by'} {name(original)}</span>}
      </div>
      {input ? <input type="text" inputMode="numeric" aria-label={index ? 'Away score' : 'Home score'}
        aria-describedby={'sg-side-' + index} disabled={busy} value={index ? right : left} maxLength={3}
        onFocus={e => e.target.select()} onChange={e => setScores(index ? [left,e.target.value] : [e.target.value,right])} />
        : <b className={winner ? 'sg-won' : ''}>{winner && <Check size={18} aria-label="Won" />}
          {result ? index ? result.awayScore : result.homeScore : '–'}</b>}
    </div>;
  }
  const names = (g: SampleGame) => [g.home, g.away].map((side,i) =>
    <span key={i}><b>{side?.name ?? 'Bye'}</b>
      {g.result && <strong>{i ? g.result.awayScore : g.result.homeScore}</strong>}</span>);
  const status = (g: SampleGame) => g.result ? 'Final' : !g.away ? 'Bye'
    : playIns.some(p => p.matchupId === g.id && !p.result) ? 'Play-in' : 'Pending';
  const path = bracket && result && !playIn ? nextOpponent(tournamentModel(board).rounds, game) : null;
  return <>
    <LeagueTabs items={[
      { id: 'league', label: 'League' },
      { id: 'standings', label: bracket ? 'Bracket' : 'Standings' },
      { id: 'team', label: bracket ? memberId ? 'My teams' : 'Teams' : 'Team' },
    ]} active={tab} onSelect={id => {
      if (id === 'team' && memberId) setManager(memberId);
      setTab(id);
    }} />
    {tab === 'league' && !!playIns.length && <div className="sd-tabs tt-switch" role="group" aria-label="Tournament view">
      <button type="button" aria-pressed={!playIn} onClick={() => show(main)}>Matchups</button>
      <button type="button" aria-pressed={!!playIn}
        onClick={() => show(feeder ?? playIns.find(p => !p.result) ?? playIns[0])}>Play-ins</button>
    </div>}
    <div className="sg-layout" hidden={tab !== 'league'}>
    <div>
      {champion && <div className="sg-champion"><Trophy size={26} aria-hidden="true" />
        <div><b>{champion.name} wins the tournament</b><p>Champion · {name(champion.memberId)}</p></div></div>}
      <div ref={focus} tabIndex={-1} className="panel sg-match">
        <div className="sg-score">
          <div className="sg-heading">
            <h2>{playIn ? playIn.region + ' play-in' : stage(bracket, round)}</h2>
            <span>{result ? 'Final' : !away ? 'Bye' : waiting ? 'Awaiting play-in' : input ? 'Sample score' : 'Upcoming'}</span>
          </div>
          {playIn && <div className="sg-detail">Slot · {main.away!.detail} · {name(home.memberId)}{home.memberId === memberId && ' · You'}</div>}
          {team(home,0)}
          {away && team(away,1)}
        </div>
        <div className="sg-body">
          {input && <div className="sg-presets" role="group" aria-label="Sample scores">
            {presets.map(([label,a,b]) => <Button key={label} aria-pressed={left === a && right === b}
              disabled={busy} onClick={() => setScores([a,b])}>{label}</Button>)}
          </div>}
          <div aria-live="polite" aria-atomic="true">
            {result ? <Outcome game={game} draft={draft} projected={false} opponent={playIn && main.home.name} />
              : !away ? <p>{home.name} has a bye this week. Their record stays the same.</p>
              : waiting ? <div className="sg-outcome"><h3>{waiting.home.name} or {waiting.away!.name}?</h3>
                  <p>{name(away.memberId)} has the slot. The winner will face {home.name}.</p></div>
              : !input ? <p>The commissioner will post the final score.</p>
              : projection ? <Outcome game={projection} draft={draft} projected opponent={playIn && main.home.name} />
              : <p className="sg-warning">{error}</p>}
          </div>
          {waiting && <Button variant="primary" disabled={busy} onClick={() => show(waiting)}>Open {waiting.region} play-in</Button>}
          {input && <div className="sg-post">
            {configurable && !playIn && <label><span>Scoring</span>
              <select aria-label="Scoring" value={choice} disabled={busy}
                onChange={e => choose(e.target.value as SampleRules)}>
                <option value="spread">Spread</option><option value="outright">Outright</option>
              </select></label>}
            <Button variant="primary" disabled={!!error || busy} onClick={() => onRecord(candidate, scoring)}>
              {busy ? 'Saving…' : playIn ? 'Apply play-in' : 'Apply final'}
            </Button>
          </div>}
          {input && <p className="sg-note">{configurable && !playIn && 'The first Round of 64 result locks scoring. '}Final scores can’t be edited.</p>}
          {playIn && result && <Button variant="primary" disabled={busy} onClick={() => show(main)}>Open matchup</Button>}
          {path && <div className="sg-next">
            <small>{stages[round]} · Game {path.next.number}</small>
            <strong>{game.winnerId === home.id ? home.name : away?.name} vs {'side' in path.opponent ? path.opponent.side.name : path.opponent.awaiting}</strong>
            {path.open && <Button variant="quiet" disabled={busy} onClick={() => show(path.open!)}>
              {path.next.game ? path.next.game.result ? 'View result' : 'View matchup' : 'Open game ' + path.feeder.number}
            </Button>}
          </div>}
          {!input && !waiting && next && next.id !== game.id && next.id !== path?.open?.id && <Button variant={playIn ? 'quiet' : 'primary'} disabled={busy}
            onClick={() => show(next)}>{playIn ? 'Next play-in' : path ? 'Next unscored game' : 'Next matchup'}</Button>}
          {!next && !bracket && <b>All 14 weeks complete</b>}
        </div>
      </div>
    </div>
    <div className="sg-side">
      <Panel title="Schedule" accessory={<select aria-label={bracket ? 'Round' : 'Week'} value={round} disabled={busy}
        onChange={e => {
          const options = Number(e.target.value) === 0 ? playIns : games.filter(g => g.round === Number(e.target.value));
          show(options.find(g => involves(g, memberId) && !g.result && g.away) ?? options.find(g => !g.result && g.away) ?? options[0]);
        }}>
        {!!playIns.length && <option value={0}>Play-ins</option>}
        {Array.from({ length: bracket ? 6 : 14 }, (_,i) =>
          <option key={i} value={i+1} disabled={!games.some(g => g.round === i+1)}>{stage(bracket,i+1)}</option>)}
      </select>}>
        <div className="sg-note sg-count">
          {schedule.filter(g => !!g.result).length} of {bracket ? total : schedule.filter(g => g.away).length} final
          {bracket && ' · ' + (playIn ? 'Slot owners stay put' : spread ? 'Spread' : 'Outright')}
          {bracket && schedule.length < total && <p>New pairings appear when both teams advance.</p>}
          {bracket && round < 6 && !games.some(g => g.round === round+1) && <p>Finish two paired games to open the next round.</p>}
        </div>
        <div ref={scheduleRef} className="sg-schedule" role="group" aria-label={stage(bracket,round) + ' games'}>
          {schedule.map(g => <button key={g.id} type="button" aria-pressed={g.id === game.id}
            disabled={busy} onClick={() => show(g)}>
            <span>{names(g)}</span>
            <small>{playIn && <b>{g.home.detail}</b>}{status(g)}{involves(g,memberId) && <b>You</b>}</small>
          </button>)}
        </div>
      </Panel>
    </div>
    </div>
    {bracket ? <div hidden={tab !== 'standings'}>
      <TournamentTree board={board} draft={draft} memberId={memberId} selected={main.id} busy={busy} onOpen={show} />
    </div> : tab === 'standings' && <div className="sg-layout">
      <Standings board={board} draft={draft} memberId={memberId} />
    </div>}
    {tab === 'team' && bracket && <BracketTeams board={board} draft={draft} results={results}
      manager={manager} memberId={memberId} busy={busy} onOpen={show} onManager={setManager} />}
    {tab === 'team' && !bracket && <div className="sg-layout">
      <Panel title="Roster" className="sg-standings" accessory={
        <select aria-label="Manager" value={manager} onChange={e => setManager(e.target.value)}>
          {draft.members.map(m => <option key={m.id} value={m.id}>{m.name}{m.id === memberId && ' · You'}</option>)}
        </select>
      }>
        {draft.picks.filter(p => p.memberId === manager).map(p => {
          const player = draft.assets.find(a => a.id === p.assetId)!;
          return <div key={p.assetId} className="sg-player"><b>{player.name}</b><span>{player.detail}</span></div>;
        })}
      </Panel>
    </div>}
  </>;
}
