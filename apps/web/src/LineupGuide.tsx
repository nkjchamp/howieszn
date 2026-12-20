import { useState } from 'react';
import { ArrowDownUp, Check, ChevronDown, LockKeyhole } from 'lucide-react';
import { SLOTS, canArrangePool, draftLayout, draftPickCount, draftRounds, draftSeat, draftedRoster, draftTeamIdAt, nflAlive } from '@howieszn/domain';
import type { LeagueState, Player, Slot, Team } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { pickLabel } from './pickScheduleModel';
import { planLineup } from './lineupPlan';
import './lineup-guide.css';

function slotLabel(player: Player | undefined, alive: Set<string>, bye: Set<string>, rehearsal?: boolean) {
  if (!player) return 'Empty';
  if (!alive.has(player.nflTeam)) return 'Eliminated';
  if (bye.has(player.nflTeam)) return 'Bye';
  return rehearsal && player.inactive ? 'Inactive' : null;
}

export function TeamTabs({ state, selected, viewerId, change, unsaved }: {
  state: LeagueState; selected: Team; viewerId: string; change: (id: string) => void; unsaved: Team[];
}) {
  const teams = state.teams.filter(team => team.managerId === viewerId);
  const alive = nflAlive(state, state.round - 1), bye = new Set(state.byeTeams?.[String(state.round)]);
  const players = new Map(state.players.map(player => [player.id, player]));
  if (teams.length === 1 && selected.id === teams[0].id) return null;
  return <div className="team-tabs lineup-teams" data-count={teams.length} role="group" aria-label="Your teams">
    {teams.map((team, i) => {
      const count = Object.values(team.lineup).filter(id => !slotLabel(players.get(id), alive, bye, state.rehearsal)).length;
      const out = !!team.eliminatedRound;
      const edited = unsaved.includes(team);
      return <button key={team.id} aria-pressed={selected.id === team.id} data-out={out} onClick={() => change(team.id)}
        aria-label={state.fixture ? team.name + (out ? ' · Out' : edited ? ' · Unsaved' : '') : undefined}>
        <b>Team {String(i + 1).padStart(2, '0')}</b>
        <span>{edited ? 'Unsaved' : out ? 'Out · R' + team.eliminatedRound : state.phase === 'archived' ? 'Champion' :
          state.phase === 'active' ? count + '/6 in play' : draftedRoster(state, team.id).length + '/' + draftRounds(state.rules) + ' drafted'}</span>
      </button>;
    })}
  </div>;
}

export function LineupChoice({ player, locked, editable, note }: {
  player?: Player; locked: boolean; editable: boolean; note: string;
}) {
  return <div className="lg-choice">
    <div>
      <b>{player?.name ?? 'Empty slot'}</b>
      <small>{player && player.position + ' · ' + player.nflTeam}{note && (player ? ' · ' : '') + note}</small>
    </div>
    {locked ? <LockKeyhole size={15} aria-label="Locked" /> : editable && <ChevronDown size={17} aria-hidden="true" />}
  </div>;
}

export function DraftPath({ state, team }: { state: LeagueState; team: Team }) {
  const seat = draftSeat(state, team.id);
  const { width, starterRounds } = draftLayout(state);
  const picks = Array.from({ length: draftPickCount(state) }, (_, i) => i)
    .filter(index => draftTeamIdAt(state, index) === team.id);
  return <div className="lg-path">
    <div><h2>Draft picks</h2><span>Seat {seat}</span></div>
    <ol>{picks.map(index => {
      const round = Math.floor(index / width) + 1;
      const pick = state.draft.picks[index];
      const player = pick?.playerId && state.players.find(p => p.id === pick.playerId);
      return <li key={index} data-current={index === state.draft.picks.length && state.phase === 'draft'}>
        <span>{round > starterRounds ? 'Bench' : 'Pick'} {pickLabel(index, width)}</span>
        <strong>{player ? player.name : pick ? 'Passed' : '#' + (index + 1) + ' overall'}</strong>
        {pick && <Check aria-hidden="true" size={15} />}
      </li>;
    })}</ol>
    <p>Set your starters after the last pick.</p>
  </div>;
}

export function LineupGuide({ state, team, now, writable, apply, reserved }: {
  state: LeagueState; team: Team; now: number; writable: boolean; apply: (lineup: Team['lineup']) => void;
  reserved: ReadonlyMap<string, string>;
}) {
  const [review, setReview] = useState<ReturnType<typeof planLineup>>(null);
  const alive = nflAlive(state, state.round - 1), bye = new Set(state.byeTeams?.[String(state.round)]);
  const players = new Map(state.players.map(p => [p.id, p]));
  const missing = SLOTS.filter(slot => slotLabel(players.get(team.lineup[slot] ?? ''), alive, bye, state.rehearsal));
  if (!missing.length) return null;
  const plan = planLineup(state, team.id, now, reserved);
  const expired = review && JSON.stringify(review.lineup) !== JSON.stringify(plan?.lineup);
  function explanation(slot: Slot) {
    const status = slotLabel(players.get(team.lineup[slot] ?? ''), alive, bye, state.rehearsal);
    return status === 'Bye' && state.nfl?.projected && !state.rehearsal ? 'Projected bye' : status;
  }
  return <div className="lg-note">
    <div>
      <strong>{6 - missing.length} of 6 starters in play</strong>
      <p>{missing.map(slot => slot + ' · ' + explanation(slot)).join(' / ')}</p>
      {!plan && <p>{state.managers.length < 16 && canArrangePool(state, team.managerId, now)
        ? 'Use Arrange teams to swap players across your rosters.'
        : 'No eligible replacements available right now.'}</p>}
    </div>
    {plan && <Button onClick={() => setReview(plan)}><ArrowDownUp aria-hidden="true" size={16} />Review swaps</Button>}
    {review && <Modal title="Review lineup swaps" onClose={() => setReview(null)}>
      <div className="modal-body lg-body">
        <div className="eyebrow">{team.name}</div>
        <p>Keep every starter still in play. Fill gaps with eligible reserves, using your league’s regular-season FPPG to break ties.</p>
        <div className="lg-rows">
          {review.changes.map(({ slot, before, after }) => <div key={slot}>
            <b>{slot}</b><div>
              <span>{before?.name ?? 'Empty slot'}{explanation(slot) && ' · ' + explanation(slot)}</span>
              <strong>{after?.name ?? 'Empty slot'}{after && ' · ' + after.nflTeam}</strong>
              {after?.inactive && <span>Inactive last game</span>}
            </div>
          </div>)}
        </div>
        {review.unfilled.length > 0 && <p>Still without a player in action · {review.unfilled.join(', ')}</p>}
        {expired ? <p role="alert">Availability changed. Close this preview to review your latest options.</p>
          : <p>Check injuries before saving. You can still edit these swaps.</p>}
      </div>
      <div className="modal-actions">
        <Button onClick={() => setReview(null)}>Cancel</Button>
        <Button disabled={!!expired || !writable} variant="primary" onClick={() => {
          apply(review.lineup);
          setReview(null);
        }}>Use swaps</Button>
      </div>
    </Modal>}
  </div>;
}
