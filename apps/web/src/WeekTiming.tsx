import { Clock3, Radio } from 'lucide-react';
import type { LeagueState } from '@howieszn/domain';
import './week-timing.css';

const local = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

// The draft deadline covers the entire slate. The first chance to score may
// come later if neither club in the opener was in the projected field.
export function WeekTiming({ state, now }: { state: LeagueState; now: number }) {
  const slate = state.games.slice().sort((a, b) => a.startsAt - b.startsAt);
  const clubs = new Set(state.players.map(player => player.nflTeam));
  const first = slate[0];
  if (!first) return null;
  const closed = first.startsAt <= now || slate.some(game => game.status !== 'scheduled');
  const scoring = slate.find(game => game.nflTeams.some(code => clubs.has(code)));
  const items = [
    { game: first, label: closed ? 'Drafts closed' : 'Draft deadline', Icon: Clock3 },
    ...(scoring && scoring !== first ? [{ game: scoring, label: 'First game in pool', Icon: Radio }] : []),
  ];
  return <section className="week-timing" aria-label="Week 16 schedule">
    {items.map(({ game, label, Icon }) => <div key={game.id}>
      <Icon size={18} aria-hidden />
      <div><strong>{label}</strong><span>{game.nflTeams.join(' @ ')}</span>
        <time dateTime={new Date(game.startsAt).toISOString()}>{local.format(game.startsAt)}</time>
      </div>
    </div>)}
  </section>;
}
