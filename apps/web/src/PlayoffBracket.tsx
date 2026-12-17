import type { CSSProperties } from 'react';
import { ChevronRight, Trophy } from 'lucide-react';
import { draftNote, gameLabel, gameTitle, matchLabel, sourceLabel, teamMarker } from '@howieszn/domain';
import type { BracketGame, LeagueState, Team } from '@howieszn/domain';
import { Panel } from './controls';
import './bracket.css';

type Navigate = (game: BracketGame) => void;
interface Props {
  rounds: BracketGame[][];
  viewerId: string;
  open: Navigate;
}

function TeamLine({ team, game, index, viewerId }: {
  team: Team | null; game: BracketGame; index: number; viewerId: string;
}) {
  if (!team) return <span className="bt-line bt-pending"><i /></span>;
  const marker = teamMarker(team);
  const won = game.winnerId === team.id;
  return <span className="bt-line" data-mine={team.managerId === viewerId}
    data-result={won ? 'won' : game.winnerId ? 'out' : undefined}>
    <span className="bt-name">{marker.name}</span>
    {marker.number && <span className="bt-number">{marker.number.padStart(2, '0')}</span>}
    {game.scores && <strong>{game.scores[index].toFixed(2)}</strong>}
    {won && <i className="bt-winner" />}
  </span>;
}

// Each game spans twice as many grid tracks as its two sources. On a wide
// board fold the second half inwards so both finalists meet in the middle.
function placement(game: BracketGame, count: number) {
  const half = count / 2;
  const index = game.number - 1;
  const span = 2 ** game.round;
  return {
    '--round': game.round, '--span': span, '--start': index * span + 1,
    '--wide-col': index < half ? game.round : 8 - game.round,
    '--wide-start': (index % half) * span + 1,
  } as CSSProperties;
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

export function PlayoffBracket({ rounds, viewerId, open }: Props) {
  const champion = rounds[3][0].teams.find(t => t && t.id === rounds[3][0].winnerId);
  const active = rounds.filter(r => r.some(game => game.matchup)).length;
  const mine = rounds[0].filter(game => game.teams.some(team => team?.managerId === viewerId));
  const opponents = new Set(mine.flatMap(game => game.teams.flatMap(team =>
    team && team.managerId !== viewerId ? [team.managerId] : [])));
  const legend = mine.length === 1 ? 'Your team' : active === 1 && opponents.size ?
    'Your ' + mine.length + ' teams · ' + opponents.size + (opponents.size === 1 ? ' opponent' : ' opponents') : 'Your teams';
  // Use a single set of controls in both layouts for predictable tab order.
  return <section className="bt-board" data-active={active} aria-label="Playoff bracket">
    <div className="bt-labels" aria-hidden="true">
      {[1, 2, 3, 4, 3, 2, 1].map((round, i) => <span key={i}>
        <span>{matchLabel(round)}</span><b>{['Wild Card', 'Div.', 'Conf.', 'Final'][round - 1]}</b>
      </span>)}
    </div>
    <div className="bt-tree">
      {rounds.map(games => games.map(game => {
        const final = game.round === 4;
        const right = game.number > games.length / 2 && !final;
        const label = gameLabel(game, viewerId);
        return <div key={game.round + '-' + game.number} className="bt-node" style={placement(game, games.length)}
          data-round={game.round} data-active={game.round === active} data-right={right} data-top={game.number % 2 === 1}
          data-through={!!game.winnerId}>
          {final && <Cup />}
          <button type="button" data-game={game.round + '-' + game.number}
            className="bt-game" data-empty={!game.teams.some(Boolean)} data-review={game.matchup?.status === 'review'}
            aria-label={label} title={label} onClick={() => open(game)}>
            {game.teams.map((team, i) => <TeamLine key={i} team={team} game={game} viewerId={viewerId} index={i} />)}
          </button>
          {final && champion && <p className="bt-champion"><span>Champion</span>{champion.name}</p>}
        </div>;
      }))}
    </div>
    <div className="bt-legend"><span><i />{legend}</span><span>Choose a matchup</span></div>
  </section>;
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
  const sources = rounds[game.round - 2];
  const first = (game.number - 1) * 2;
  return <div className="bt-preview">
    <Panel className="matchup-detail">
      <div className="gd-board">
        <div className="matchup-header"><p>{gameTitle(game)}</p>
          <span>{beforeDraft ? lobby ? 'Before the draft' : state.draft.status === 'paused' ? 'Draft paused' : 'Draft in progress' :
            game.teams.every(Boolean) ? 'Awaiting round start' : 'Teams to be decided'}</span></div>
        <div className="matchup-score">
          {game.teams.map((team, i) => <div key={i}>
            <h2>{team?.name ?? sourceLabel(game, i)}</h2>
            {team && <span>{team.managerId === viewerId && 'Your team · '}{beforeDraft ? lobby ? 'Seat ' + (state.draft.order.indexOf(team.id) + 1) : draftNote(state, team) : 'Advanced'}</span>}
          </div>)}
        </div>
      </div>
      {beforeDraft ? <div className="panel-body bt-pregame">
        {pooled ? 'Each manager drafts into one pool. Team lineups appear once the pool is split at the end of the draft.' :
          lobby ? 'Each team drafts six starters. Follow their picks here during the draft.' :
          <div className="bt-picks">{game.teams.map(team => team && <div key={team.id}><h3>{team.name}</h3>
            {team.playerIds.map(id => {
              const player = state.players.find(p => p.id === id);
              return player && <p key={id}>{player.name} <small>{player.position} · {player.nflTeam}</small></p>;
            })}
            {!team.playerIds.length && <p>Waiting for first pick</p>}
          </div>)}</div>}
      </div> : sources.slice(first, first + 2).map(source =>
        <Source game={source} key={source.number} open={open} />)}
    </Panel>
    <NextMatchup game={game} rounds={rounds} open={open} />
  </div>;
}
