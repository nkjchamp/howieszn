import { Fragment, type CSSProperties } from 'react';
import { draftTeamIdAt, type draftLayout, type LeagueState, type Player } from '@howieszn/domain';
import { pickLabel } from './pickScheduleModel';

type BoardProps = {
  state: LeagueState;
  layout: ReturnType<typeof draftLayout>;
  viewerId: string;
  practice: boolean;
  onPlayer: (id: string) => void;
  onTeam: (id: string) => void;
};

function boardLabel(player: Player) {
  if (player.position === 'DEF') return player.nflTeam + ' DEF';
  return player.name.replace(/^\S+ /, '');
}

export function DraftBoard({ state, layout, viewerId, practice, onTeam, onPlayer }: BoardProps) {
  const { order, style, rounds, width, starterRounds, managerRounds } = layout;
  const pooled = state.rules.draftDestination === 'pool';
  const rotating = managerRounds && !pooled && state.managers.length < state.teams.length;
  const teams = new Map(state.teams.map(team => [team.id, team]));
  const players = new Map(state.players.map(player => [player.id, player]));
  const managers = new Map(state.managers.map(manager => [manager.id, manager.name]));
  const pickIndex = state.draft.picks.length;
  const activeRound = Math.min(rounds - 1, Math.floor(pickIndex / width));
  const reverse = (round: number) => style === 'snake' && round % 2 === 1;
  // Columns stay in first-round order. Turn numbers can run right to left.
  const indexAt = (round: number, column: number) => round * width + (reverse(round) ? width - 1 - column : column);
  const teamAt = (round: number, column: number) => teams.get(
    rotating ? draftTeamIdAt(state, indexAt(round, column))! : order[column]
  )!;

  return <div className="board-grid" data-compact={width <= 4} style={{ '--seats': width } as CSSProperties}>
    <div />
    {order.map((id, column) => {
      const team = teamAt(activeRound, column);
      const manager = managers.get(team.managerId);
      const detail = pooled ? 'View pool for ' + manager : 'View roster for ' + team.name;
      return <button key={id} className={`board-team ${team.managerId === viewerId ? 'mine' : ''}`}
        aria-label={detail} title={detail} onClick={() => onTeam(team.id)}>
        <b>{manager}</b>
        <span>{managerRounds || pooled || practice || state.managers.length === 16 ? `Seat ${column + 1}` : `#${column + 1} · Team ${team.name.match(/\d+$/)?.[0]}`}</span>
      </button>;
    })}
    {Array.from({ length: rounds }, (_, round) => {
      const bench = round >= starterRounds;
      return <Fragment key={round}>
        <div className="board-round" data-bench={bench}>{round + 1} {reverse(round) ? '←' : '→'}</div>
        {order.map((id, column) => {
          const index = indexAt(round, column);
          const pick = state.draft.picks[index];
          const player = pick?.playerId ? players.get(pick.playerId) : undefined;
          const current = index === pickIndex && state.draft.status !== 'complete';
          const label = player?.name ?? (pick ? 'Pass' : current ? 'On clock' : 'Not picked');
          const team = teamAt(round, column);
          const owner = pooled ? managers.get(team.managerId) + ' · Seat ' + (column + 1)
            : bench && state.rules.benchAllocation === 'manager' ? managers.get(team.managerId) + ' · Shared bench' : team.name;
          const number = pickLabel(index, width);
          const detail = [number + (bench ? ' · Bench' : ''), owner, label].join(' · ');
          return <button key={id} title={detail} aria-label={detail}
            className={`board-pick ${current ? 'current' : ''} ${player ? `picked pos-border-${player.position.toLowerCase()}` : ''}`}
            onClick={() => { if (player) onPlayer(player.id); }} disabled={!player}>
            {rotating && <small>{bench ? 'Bench' : 'Team ' + team.name.match(/\d+$/)?.[0]}</small>}
            {player ? <>
              <span className="board-short">{boardLabel(player)}</span>
              <span className="board-full">{player.name}<span> · {player.position} · {player.nflTeam}</span></span>
            </> : pick || current ? label : number}
          </button>;
        })}
      </Fragment>;
    })}
  </div>;
}
