import { ChevronDown, Trophy } from 'lucide-react';
import { matchLabel, type LeagueState } from '@howieszn/domain';
import { PositionBadge } from './controls';
import { championshipRun, type inheritedStarters } from './playoffImpactModel';
import './playoffImpact.css';

export function InheritedStarters({ impact }: { impact: ReturnType<typeof inheritedStarters> }) {
  if (!impact?.rows.length) return null;
  const { rows, total } = impact;
  return <details className="pi-starters">
    <summary>
      <span>{rows.length} inherited {rows.length === 1 ? 'starter' : 'starters'}</span>
      {total != null && <b>{total.toFixed(2)} pts</b>}
      <ChevronDown size={15} aria-hidden />
    </summary>
    {total == null && <small>Player points are hidden because the latest stats may differ from the published result.</small>}
    <ul>{rows.map(({ player, slot, round, from, points }) =>
      <li key={player.id}>
        <PositionBadge position={player.position} />
        <div>
          <strong>{player.name}</strong> · {player.nflTeam}
          <small>From {from.name} · {matchLabel(round)}</small>
        </div>
        <span>{points?.toFixed(2)}<small>{slot}</small></span>
      </li>)}</ul>
  </details>;
}

export function ChampionshipRun({ state }: { state: LeagueState }) {
  const run = championshipRun(state);
  if (!run) return null;
  const { champion, games, total } = run;
  return <section className="pi-run" aria-label="Road to the title">
    <header>
      <Trophy size={20} aria-hidden />
      <div><h3>Road to the title</h3><span>{champion.name}</span></div>
      {total != null && <div className="pi-total"><strong>{total.toFixed(2)} pts</strong><span>from inherited starters</span></div>}
    </header>
    <ol>{games.map(({ match, opponent, scored, against, impact }) =>
      <li key={match.id}>
        <div className="pi-game">
          <div><b>{matchLabel(match.round)}</b><small>vs {opponent.name}</small></div>
          <div><strong>{scored.toFixed(2)} – {against.toFixed(2)}</strong>
            {match.status === 'review' ? <small>Under review</small>
              : match.correction?.status === 'kept' ? <small>Published result kept</small>
              : scored === against && <small>{match.manualResolution ? 'Commissioner decision' : 'Won on tiebreak'}</small>}
          </div>
        </div>
        <InheritedStarters impact={impact} />
      </li>)}</ol>
  </section>;
}
