import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Maximize2, PencilLine, Trophy } from 'lucide-react';
import {
  benchSpots, draftLayout, draftSeat, bracketCodes, bracketSections, draftNote, gameLabel, gameTitle, matchLabel,
  sectionGames, sourceLabel, teamMarker, type BracketSection, type BracketGame, type LeagueState,
} from '@howieszn/domain';
import { Button, Panel } from './controls';
import './bracket.css';

type Navigate = (game: BracketGame) => void;
type Zoom = (section: BracketSection) => void;
interface Props {
  rounds: BracketGame[][];
  viewerId: string;
  open: Navigate;
}
interface Draw {
  codes: Map<string, string>;
  viewerId: string;
}

export function sectionTitle(section: BracketSection) {
  return section === 'final' ? 'Final four' : 'Section ' + section;
}

function Cup() {
  return <span className="bt-cup" aria-hidden="true">
    <svg viewBox="0 0 96 62" fill="none">
      <defs>
        <path id="bt-leaf" d="M0 0Q-9 -3 -8 -12Q0 -10 0 0" fill="currentColor" />
        <g id="bt-sprig">
          <path d="M35 55Q3 43 17 10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <use href="#bt-leaf" transform="translate(16 16) rotate(55)" />
          <use href="#bt-leaf" transform="translate(13 27) rotate(16)" />
          <use href="#bt-leaf" transform="translate(15 37) rotate(-10)" />
          <use href="#bt-leaf" transform="translate(20 46) rotate(-30)" />
          <use href="#bt-leaf" transform="translate(29 52) rotate(-49)" />
        </g>
      </defs>
      <use href="#bt-sprig" />
      <use href="#bt-sprig" transform="translate(96 0) scale(-1 1)" />
    </svg>
    <Trophy strokeWidth={1.65} />
  </span>;
}

// Only the enclosing section is interactive at this scale. Percentages keep
// each team centered on its connector, including the reflected right side.
function Chip({ draw, game, slot, x, y, fallback }: {
  draw: Draw; game: BracketGame; slot: 0 | 1 | 'winner'; x: number; y: number; fallback?: string;
}) {
  const team = slot === 'winner' ? game.teams.find(t => t?.id === game.winnerId) : game.teams[slot];
  const code = team && draw.codes.get(team.id);
  const active = team && (!game.winnerId || game.winnerId === team.id);
  return <span className="bt-chip" style={{ '--x': x + '%', '--y': y + '%' } as CSSProperties}
    data-code={code || undefined} data-chars={code && Array.from(code).length} data-mine={team?.managerId === draw.viewerId}
    data-out={active === false} title={team?.name}>
    {team ? <><b>{code}</b><span>{teamMarker(team).name}</span></> : fallback}
  </span>;
}

function Quarter({ games, section, draw, zoom }: {
  games: BracketGame[]; section: BracketSection; draw: Draw; zoom: Zoom;
}) {
  const [top, bottom, division] = games;
  const title = sectionTitle(section);
  return <button type="button" className="bt-quarter" data-section={section}
    aria-label={'Zoom into ' + title + ', ' + games.slice(0, 2).map(g => g.teams.map(t => t?.name).join(' versus ')).join(', ')}
    onClick={() => zoom(section)}>
    <svg aria-hidden="true" className="bt-wires" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d="M17 11H33.5V32H17M33.5 21.5H50 M17 68H33.5V89H17M33.5 78.5H50 M50 21.5H66.5V78.5H50M66.5 50H83" />
    </svg>
    <Chip draw={draw} game={top} slot={0} x={17} y={11} />
    <Chip draw={draw} game={top} slot={1} x={17} y={32} />
    <Chip draw={draw} game={bottom} slot={0} x={17} y={68} />
    <Chip draw={draw} game={bottom} slot={1} x={17} y={89} />
    <Chip draw={draw} game={division} slot={0} x={50} y={21.5} />
    <Chip draw={draw} game={division} slot={1} x={50} y={78.5} />
    <Chip draw={draw} game={division} slot="winner" x={83} y={50} />
    <span className="bt-region"><Maximize2 aria-hidden size={13} />{title}</span>
  </button>;
}

function FinalFour({ games, draw, zoom }: { games: BracketGame[]; draw: Draw; zoom: Zoom }) {
  const [left, right, final] = games;
  const champion = final.teams.find(team => team?.id === final.winnerId);
  return <button type="button" className="bt-center" data-section="final" onClick={() => zoom('final')}
    aria-label={'Zoom into Final four, Conference games and Super Bowl' + (champion ? '. Champion ' + champion.name : '')}>
    <svg aria-hidden="true" className="bt-wires" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d="M9 25H17V75H9M17 50H83M91 25H83V75H91" />
    </svg>
    <Chip draw={draw} game={left} slot={0} x={9} y={25} fallback="A" />
    <Chip draw={draw} game={left} slot={1} x={9} y={75} fallback="B" />
    <Chip draw={draw} game={right} slot={0} x={91} y={25} fallback="C" />
    <Chip draw={draw} game={right} slot={1} x={91} y={75} fallback="D" />
    <Chip draw={draw} game={final} slot={0} x={25} y={50} />
    <Chip draw={draw} game={final} slot={1} x={75} y={50} />
    <span className="bt-medallion">
      <span className="bt-region"><Maximize2 aria-hidden size={13} />Final four</span>
      <Cup />
      {champion && <strong title={champion.name}>{draw.codes.get(champion.id)}</strong>}
    </span>
  </button>;
}

function MatchupCard({ game, draw, open }: { game: BracketGame; draw: Draw; open: Navigate }) {
  const title = matchLabel(game.round) + (game.round === 4 ? '' : ' ' + game.number);
  return <button type="button" className="bt-game" data-game={game.round + '-' + game.number}
    aria-label={gameLabel(game, draw.viewerId)} onClick={() => open(game)}>
    <span className="bt-game-label">{title}<ChevronRight size={16} aria-hidden /></span>
    {game.teams.map((team, index) => {
      const won = game.winnerId === team?.id;
      const source = game.round === 3 ? 'Section ' + bracketSections[(game.number - 1) * 2 + index] + ' winner'
        : sourceLabel(game, index).replace(' matchup', '');
      return team ? <span key={index} className="bt-side" data-mine={team.managerId === draw.viewerId}
        data-won={won} data-out={!!game.winnerId && !won}>
        <b>{draw.codes.get(team.id)}</b>
        <span>{teamMarker(team).name}</span>
        {game.scores && <strong>{game.scores[index].toFixed(2)}{won && <i />}</strong>}
      </span> : <span key={index} className="bt-side bt-wait">{source}</span>;
    })}
    {game.matchup?.status === 'review' && <span className="bt-review">Under review</span>}
  </button>;
}

function ZoomControls({ section, zoom }: { section: BracketSection; zoom: Zoom }) {
  const index = bracketSections.indexOf(section);
  const count = bracketSections.length;
  return <div className="bt-zoom-bar">
    <Button variant="quiet" className="bt-return" onClick={() => window.history.back()}>
      <ArrowLeft size={16} aria-hidden />Full bracket
    </Button>
    <h1 aria-live="polite">{sectionTitle(section)}</h1>
    <div>
      <button type="button" aria-label="Previous section" onClick={() => zoom(bracketSections[(index + count - 1) % count])}>
        <ChevronLeft size={18} aria-hidden />
      </button>
      <button type="button" aria-label="Next section" onClick={() => zoom(bracketSections[(index + 1) % count])}>
        <ChevronRight size={18} aria-hidden />
      </button>
    </div>
  </div>;
}

// Scale from the actual tapped region, rather than the center of the page.
// Keeping the overview mounted lets us reverse the move on browser Back.
function useZoom(section?: BracketSection) {
  const field = useRef<HTMLDivElement>(null);
  const previous = useRef(section);
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = section;
    if (before === section || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const tile = field.current?.querySelector<HTMLElement>(`[data-section="${section ?? before}"]`);
    const node = section ? field.current?.querySelector<HTMLElement>('.bt-zoom') : tile;
    if (!tile || !node?.animate || !field.current) return;
    const small = tile.getBoundingClientRect(), large = field.current.getBoundingClientRect();
    const x = small.left - large.left, y = small.top - large.top;
    const transform = section
      ? `translate(${x}px, ${y}px) scale(${small.width / large.width}, ${small.height / large.height})`
      : `translate(${-x}px, ${-y}px) scale(${large.width / small.width}, ${large.height / small.height})`;
    const frames = before && section ? [{ opacity: .6 }, { opacity: 1 }] :
      [{ transformOrigin: '0 0', transform, opacity: .5 }, { transformOrigin: '0 0', transform: 'none', opacity: 1 }];
    const animation = node.animate(frames, { duration: section ? 260 : 200, easing: 'cubic-bezier(.2,.75,.25,1)' });
    return () => animation.cancel();
  }, [section]);
  return field;
}

export function PlayoffBracket({ rounds, viewerId, open, section, zoom, edit }: Props & { edit?: () => void; section?: BracketSection; zoom: Zoom }) {
  const field = useZoom(section);
  const draw = { codes: bracketCodes(rounds), viewerId };
  const mine = rounds[0].filter(game => game.teams.some(team => team?.managerId === viewerId));
  const opponents = new Set(mine.flatMap(game => game.teams.flatMap(team =>
    team && team.managerId !== viewerId ? [team.managerId] : [])));
  const legend = mine.length === 1 ? 'Your team' : !section && !rounds[1][0].matchup && opponents.size ?
    'Your ' + mine.length + ' teams · ' + opponents.size + (opponents.size === 1 ? ' opponent' : ' opponents') : 'Your teams';
  return <>
    {section && <ZoomControls section={section} zoom={zoom} />}
    <section className="bt-board" aria-label="Playoff bracket">
      <div className="bt-field" ref={field}>
        <div className="bt-map" inert={!!section}>
          {bracketSections.map(id => id === 'final' ?
            <FinalFour key={id} games={sectionGames(rounds, id)} draw={draw} zoom={zoom} /> :
            <Quarter key={id} section={id} games={sectionGames(rounds, id)} draw={draw} zoom={zoom} />)}
        </div>
        {section && <div className="bt-zoom" data-zoom={section} role="group" aria-label={sectionTitle(section)}>
          {sectionGames(rounds, section).map(game =>
            <MatchupCard key={game.round + '-' + game.number} game={game} draw={draw} open={open} />)}
        </div>}
      </div>
      <div className="bt-legend"><span><i />{legend}</span>{edit && !section ?
        <button type="button" className="bt-edit" onClick={edit}><PencilLine size={14} aria-hidden />Edit matchups</button>
        : <span>{section ? 'Choose a matchup' : 'Tap a section to zoom'}</span>}</div>
    </section>
  </>;
}

function Source({ game, open, label }: { game: BracketGame; open: Navigate; label?: string }) {
  return <button type="button" className="bt-link" onClick={() => open(game)}>
    <span><small>{label ?? gameTitle(game)}</small><strong>{game.teams.map((t, i) => t?.name ?? sourceLabel(game, i)).join(' vs. ')}</strong></span>
    <ChevronRight size={18} aria-hidden />
  </button>;
}

export function NextMatchup({ rounds, game, open }: Omit<Props, 'viewerId'> & { game: BracketGame }) {
  if (game.round === 4) return null;
  const next = rounds[game.round][Math.floor((game.number - 1) / 2)];
  const sibling = rounds[game.round - 1][game.number % 2 ? game.number : game.number - 2];
  const opponent = sibling.teams.find(t => t?.id === sibling.winnerId);
  return <Panel className="bt-path">
    <button className="bt-link" type="button" onClick={() => open(next)}>
      <span><small>{game.winnerId ? 'Next matchup' : 'Winner advances to'}</small>
        <strong>{gameTitle(next)}{opponent && ' against ' + opponent.name}</strong></span>
      <ChevronRight size={18} aria-hidden />
    </button>
    {!opponent && <Source game={sibling} open={open}
      label={'Opponent · Winner of ' + matchLabel(sibling.round) + ' matchup ' + sibling.number} />}
  </Panel>;
}

export function MatchupPreview({ state, rounds, game, open, viewerId }: Props & { state: LeagueState; game: BracketGame }) {
  const lobby = state.draft.status === 'lobby';
  const pooled = state.rules.draftDestination === 'pool';
  const beforeDraft = game.round === 1;
  const reserves = benchSpots(state.rules);
  const { starterRounds } = draftLayout(state);
  const sources = rounds[game.round - 2];
  const first = (game.number - 1) * 2;
  return <div className="bt-preview">
    <Panel className="matchup-detail">
      <div className="gd-board">
        <div className="matchup-header"><p>{state.liveWeek ? 'Week 16 · Matchup ' + game.number : gameTitle(game)}</p>
          <span>{beforeDraft ? lobby ? 'Before the draft' : state.draft.status === 'paused' ? 'Draft paused' : 'Draft in progress' :
            game.teams.every(Boolean) ? 'Awaiting round start' : 'Teams to be decided'}</span></div>
        <div className="matchup-score">
          {game.teams.map((team, i) => <div key={i}>
            <h2>{team?.name ?? sourceLabel(game, i)}</h2>
            {team && <span>{team.managerId === viewerId && 'Your team · '}{beforeDraft ? lobby ? 'Seat ' + draftSeat(state, team.id) : draftNote(state, team) : 'Advanced'}</span>}
          </div>)}
        </div>
      </div>
      {beforeDraft ? <div className="panel-body bt-pregame">
        {pooled ? 'Each manager drafts into one pool. Team lineups appear once the pool is split at the end of the draft.' :
          lobby ? reserves ? `Each team drafts six starters and ${reserves} for the bench. Only starters score.`
            : 'Each team drafts six starters. Follow their picks here during the draft.' :
          <div className="bt-picks">{game.teams.map(team => team && <div key={team.id}><h3>{team.name}</h3>
            {state.draft.picks.filter(pick => pick.teamId === team.id && pick.playerId).map(({ playerId: id, round }) => {
              const player = state.players.find(p => p.id === id);
              return player && <p key={id}>{player.name} <small>{player.position} · {player.nflTeam}{round > starterRounds && (state.rules.benchAllocation === 'manager' ? ' · Shared bench' : ' · Bench')}</small></p>;
            })}
            {!team.playerIds.length && <p>Waiting for first pick</p>}
          </div>)}</div>}
      </div> : sources.slice(first, first + 2).map(source =>
        <Source game={source} key={source.number} open={open} />)}
    </Panel>
    {!state.liveWeek && <NextMatchup game={game} rounds={rounds} open={open} />}
  </div>;
}
