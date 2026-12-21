import { draftLayout, draftSeat, type LeagueState } from '@howieszn/domain';
import { pickLabel } from './pickScheduleModel.ts';

// Draft results must use the original seat, even after a roster changes hands.
export function pickRows(state: LeagueState) {
  const { width, starterRounds } = draftLayout(state);
  const athletes = new Map(state.players.map(player => [player.id, player]));
  const teams = new Map(state.teams.map(team => [team.id, team]));
  const managers = new Map(state.managers.map(manager => [manager.id, manager.name]));
  return state.draft.picks.map(pick => {
    const team = teams.get(pick.teamId)!;
    const manager = managers.get(team.managerId)!;
    const player = pick.playerId === null ? undefined : athletes.get(pick.playerId);
    const bench = pick.round > starterRounds;
    const destination = state.rules.draftDestination === 'pool' ? manager + ' · Pool'
      : bench && state.rules.benchAllocation === 'manager' ? manager + ' · Shared bench' : team.name;
    const name = pick.playerId === null ? 'Passed' : player?.name ?? 'Unavailable player';
    const source = pick.source === 'manager' ? 'Manager' : pick.source === 'autopick' ? 'Autopick' : 'Simulation';
    return { pick, manager, managerId: team.managerId, destination, name, player, source, bench,
      seat: draftSeat(state, team.id), position: pick.index % width + 1, label: pickLabel(pick.index, width) };
  });
}

function csvCell(value: string | number) {
  const text = String(value).replace(/[\u0000-\u001f]/g, ' ');
  // Names are manager-supplied. Quoting by itself does not neutralize spreadsheet formulas.
  const safe = /^\s*[=+@-]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function picksCsv(rows: ReturnType<typeof pickRows>) {
  const cells = [
    ['Overall', 'Round', 'Pick in round', 'Seat', 'Manager', 'Draft destination', 'Round type', 'Player', 'Position', 'NFL team', 'Selection'],
    ...rows.map(({ pick, manager, destination, name, player, source, bench, seat, position }) => [
      pick.index + 1, pick.round, position, seat, manager, destination, bench ? 'Bench' : 'Starter',
      name, player?.position ?? '', player?.nflTeam ?? '', source,
    ]),
  ];
  return '\uFEFF' + cells.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function downloadPicks(rows: ReturnType<typeof pickRows>) {
  const href = URL.createObjectURL(new Blob([picksCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.download = 'howieszn-draft-' + rows.length + '-picks.csv';
  link.href = href;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}
