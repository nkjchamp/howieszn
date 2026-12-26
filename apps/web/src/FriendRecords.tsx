import { useState } from 'react';
import { Trophy } from 'lucide-react';
import type { FriendHistory, FriendMeeting, FriendStats, Rivalry, SeasonDraftMode } from '@howieszn/domain';
import { Button, Panel } from './controls';
import { games } from './leagueDirectory';
import './friendRecords.css';

const rounds = ['Round of 64', 'Round of 32', 'Round of 16', 'Quarterfinals', 'Semifinals', 'Final'];
type Labels = Map<string, string>;

// Names may repeat. Keep the same labels in both game filters and never display account IDs.
function friendLabels(records: FriendStats['records']): Labels {
  const labels: Labels = new Map();
  const counts = new Map<string, number>();
  for (const friend of [...records].sort((a, b) => a.id.localeCompare(b.id))) {
    const n = (counts.get(friend.name) ?? 0) + 1;
    counts.set(friend.name, n);
    labels.set(friend.id, friend.name + (n > 1 ? ' (' + n + ')' : ''));
  }
  return labels;
}

// Different leagues can post scores for the same year without a known play order.
// Describe the series as a whole, without inferring streaks from row order.
function seriesStory(pair: Rivalry, labels: Labels) {
  const { a, b, aWins, bWins, ties, meetings } = pair;
  const gap = Math.abs(aWins - bWins);
  const leagues = new Set(meetings.map(m => m.leagueId)).size;
  const scope = leagues > 1 ? ' across ' + leagues + ' leagues' : '';
  const leader = labels.get(aWins > bWins ? a.id : b.id);
  if (!gap) return 'The series is tied' + scope + '.';
  if (meetings.length === 1) return leader + ' has the first win.';
  if (Math.min(aWins, bWins) === 0 && !ties) return leader + ' has won all ' + meetings.length + ' meetings' + scope + '.';
  return leader + ' leads by ' + gap + (gap === 1 ? ' win' : ' wins') + scope + '.';
}

function Meeting({ game, left, right, flipped, winner }: {
  game: FriendMeeting; left: string; right: string; flipped: boolean; winner?: string;
}) {
  const { mode, round, aTeam, bTeam, aScore, bScore, reason, line } = game;
  const bracket = mode === 'bracket';
  const leftScore = flipped ? bScore : aScore, rightScore = flipped ? aScore : bScore;
  const first = flipped ? bTeam : aTeam, second = flipped ? aTeam : bTeam;
  const margin = Math.abs(aScore - bScore);
  const spread = Math.abs(line ?? 0);
  return <li className="fr-game">
    <div className="fr-caption">{game.year} · {game.name} · {bracket ? rounds[round - 1] : 'Week ' + round}</div>
    <div className="fr-sides">
      <span>{left}{first && <small>{first}</small>}</span>
      <b>{leftScore}–{rightScore}</b>
      <span>{right}{second && <small>{second}</small>}</span>
    </div>
    <p>{reason === 'transfer'
      ? <><b>{winner} took control.</b> {(aScore > bScore ? aTeam : bTeam) || 'The favorite'} won by {margin},
        short of the {spread}-point spread.</>
      : reason === 'push' ? <><b>{winner} kept control.</b> The margin matched the {spread}-point spread.</>
      : <b>{winner ? winner + ' won' + (reason === 'cover' ? ' against the spread' : '') : 'Tie'}</b>}</p>
  </li>;
}

function Rivalries({ stats, labels }: { stats: FriendStats; labels: Labels }) {
  const [selection, select] = useState<[string, string]>();
  const [limit, show] = useState(3);
  const [favorite] = stats.rivalries;
  if (!favorite) return <Panel title="Head-to-head">
    <div className="empty-state"><b>No meetings yet</b>
      A rivalry starts when two group members play each other and the score goes final.
    </div>
  </Panel>;
  const friends = stats.records.map(f => f.id).sort((a, b) => labels.get(a)!.localeCompare(labels.get(b)!));
  const [left, right] = selection?.every(id => friends.includes(id)) ? selection : [favorite.a.id, favorite.b.id];
  const pair = stats.rivalries.find(({ a, b }) => a.id === left && b.id === right || b.id === left && a.id === right);
  const flipped = pair?.b.id === left;
  const leftWins = (flipped ? pair?.bWins : pair?.aWins) ?? 0;
  const rightWins = (flipped ? pair?.aWins : pair?.bWins) ?? 0;
  const ties = pair?.ties ?? 0, total = pair?.meetings.length ?? 0;
  function picker(first: boolean) {
    return <select aria-label={first ? 'First manager' : 'Second manager'} value={first ? left : right}
      onChange={e => {
        select(first ? [e.target.value, right] : [left, e.target.value]);
        show(3);
      }}>
      {friends.map(id => <option key={id} value={id} disabled={id === (first ? right : left)}>{labels.get(id)}</option>)}
    </select>;
  }
  return <Panel>
    <div className="fr-board">
      <h2>Head-to-head</h2>
      <div className="fr-select">{picker(true)}<span>vs</span>{picker(false)}</div>
      <div className="fr-total" role="status">
        <b><span className="sr-only">{labels.get(left)} </span>{leftWins}<small>{leftWins === 1 ? ' win' : ' wins'}</small></b>
        <span>{total} {total === 1 ? 'meeting' : 'meetings'}<br />{ties} {ties === 1 ? 'tie' : 'ties'}</span>
        <b><span className="sr-only">{labels.get(right)} </span>{rightWins}<small>{rightWins === 1 ? ' win' : ' wins'}</small></b>
      </div>
      {pair && <div className="fr-split" aria-hidden>
        <i style={{ flex: leftWins }} /><i style={{ flex: ties }} /><i style={{ flex: rightWins }} />
      </div>}
    </div>
    {pair ? <>
      <p className="fr-story">{seriesStory(pair, labels)}</p>
      <ol className="fr-games" aria-label="Meeting history">
        {pair.meetings.slice(0, limit).map(game => <Meeting key={game.seasonId + '/' + game.gameId} game={game}
          left={labels.get(left)!} right={labels.get(right)!} flipped={flipped}
          winner={game.winnerId ? labels.get(game.winnerId) : undefined} />)}
      </ol>
      {total > 3 && <Button className="fr-more" variant="quiet" onClick={() => show(limit >= total ? 3 : limit + 10)}>
        {limit >= total ? 'Show fewer meetings' : 'Show more meetings'}
      </Button>}
    </> : <p className="empty-state">No finals between these two yet. Try another opponent.</p>}
  </Panel>;
}

export function FriendRecords({ history }: { history: FriendHistory }) {
  const [mode, filter] = useState<'all' | SeasonDraftMode>('all');
  const stats = mode === 'all' ? history.all : history.modes[mode];
  const labels = friendLabels(history.all.records);
  const bracket = mode !== 'season-long';
  return <section className="fr-history" aria-label="Group history">
    <div className="fr-toolbar">
      <h2>Rivalries</h2>
      <select aria-label="Filter group history by game mode" value={mode} onChange={e => filter(e.target.value as typeof mode)}>
        <option value="all">All game modes</option>
        <option value="bracket">{games.bracket}</option>
        <option value="season-long">{games['season-long']}</option>
      </select>
    </div>
    <div className="fr-layout">
      <Rivalries key={mode} stats={stats} labels={labels} />
      <div>
        <Panel title="All-time records">
          {stats.records.length > 0 && <table aria-label="All-time records">
            <thead><tr><th scope="col">Manager</th><th scope="col">W</th><th scope="col">L</th><th scope="col">T</th>
              {bracket && <th scope="col">Titles</th>}</tr></thead>
            <tbody>{stats.records.map(row => <tr key={row.id}>
              <th scope="row">{labels.get(row.id)}</th><td>{row.wins}</td><td>{row.losses}</td><td>{row.ties}</td>
              {bracket && <td>{row.titles}</td>}
            </tr>)}</tbody>
          </table>}
          <p className="fr-note">Only finals between group members count toward wins, losses and ties.
            {bracket && ' Bracket wins go to the manager who controls the advancing team.'}</p>
        </Panel>
        {bracket && stats.titles.length > 0 && <Panel title="Bracket champions">
          {stats.titles.map(t => <div key={t.seasonId} className="fr-title">
            <Trophy size={18} aria-hidden /><b>{labels.get(t.friendId)}</b><span>{t.year} · {t.name}</span>
          </div>)}
        </Panel>}
      </div>
    </div>
  </section>;
}
