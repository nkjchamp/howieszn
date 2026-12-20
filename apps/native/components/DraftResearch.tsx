import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { WildCardMatchup } from '@howieszn/client';
import { recentForm, type DraftRates, type LeagueState, type Player } from '@howieszn/domain';
import { tokens } from '@howieszn/tokens';
import { localDraftTime } from './draftLobby';
import { draftWarning, wildCardLabel } from './draftOutlook';

const C = tokens.colors;
type Form = ReturnType<typeof recentForm>;

function Games({ form, compact = false }: { form: Form; compact?: boolean }) {
  if (!form) return <Text style={s.note}>Recent scores unavailable</Text>;
  const count = form.games.length;
  return <View style={s.stack}>
    <Text style={s.label}>Last {count} {count === 1 ? 'game' : 'games'} · {form.average.toFixed(1)} FPPG</Text>
    <View style={compact ? s.stack : s.row}>
      {form.games.map(({ week, points }) => <View key={week} style={compact ? s.line : s.stat}>
        <Text style={s.note}>Wk {week}</Text>
        <Text style={s.number}>{points.toFixed(2)}</Text>
      </View>)}
    </View>
  </View>;
}

export function DraftOutlook({ match, player, rules }: {
  match?: WildCardMatchup; player: Player; rules: LeagueState['rules'];
}) {
  const warning = draftWarning(player, match);
  return <View style={s.stack}>
    {match?.kind === 'game' && <Text style={s.label}>
      {match.projected ? 'Projected Wild Card' : 'Wild Card'} · {player.nflTeam} {match.home === false ? 'at' : 'vs'} {match.opponent}
    </Text>}
    {match?.game && <Text style={s.note}>{localDraftTime(match.game.startsAt)}</Text>}
    {match?.kind === 'unknown' && <Text style={s.note}>Wild Card opponent TBD</Text>}
    {!!warning && <Text style={s.warning}>{warning}</Text>}
    <Games form={recentForm(player, rules)} />
  </View>;
}

export function ComparePlayers({ players, state, ratings, matchups, onView }: {
  players: [Player, Player]; state: LeagueState; ratings: DraftRates;
  matchups: ReadonlyMap<string, WildCardMatchup>; onView: (playerId: string) => void;
}) {
  const both = (cell: (player: Player) => React.ReactNode) => <View style={s.row}>
    {players.map(player => <View style={s.column} key={player.id}>{cell(player)}</View>)}
  </View>;
  return <View style={s.comparison}>
    {both(player => <>
      <Text style={s.name}>{player.name}</Text>
      <Text style={s.note}>{player.position} · {player.nflTeam} · #{player.rank}</Text>
      <Text style={s.label}>{state.draft.picks.some(p => p.playerId === player.id) ? 'Drafted' : 'Available'}</Text>
    </>)}
    <Text style={s.metric}>Regular season · League scoring</Text>
    {both(player => <>
      <Text style={s.value}>{ratings.rates.get(player.id)?.toFixed(1) ?? '—'} <Text style={s.note}>FPPG</Text></Text>
      {player.regularSeason && <Text style={s.note}>{player.regularSeason.games} {player.regularSeason.games === 1 ? 'game' : 'games'}</Text>}
    </>)}
    {state.nfl && <>
      <Text style={s.metric}>Wild Card</Text>
      {both(player => {
        const match = matchups.get(player.nflTeam);
        return <>
          <Text style={match?.kind === 'bye' || match?.kind === 'out' ? s.warning : s.label}>
            {match ? wildCardLabel(match) : 'Opponent TBD'}
          </Text>
          {player.inactive && <Text style={s.warning}>Inactive last game</Text>}
        </>;
      })}
      <Text style={s.metric}>Recent games · Fantasy points</Text>
      {both(player => <Games form={recentForm(player, state.rules)} compact />)}
    </>}
    {both(player => <Pressable accessibilityRole="button" accessibilityLabel={'View details for ' + player.name}
      onPress={() => onView(player.id)} style={({ pressed }) => [s.open, pressed && s.pressed]}>
      <Text style={s.label}>View player</Text>
    </Pressable>)}
  </View>;
}

const s = StyleSheet.create({
  comparison: { gap: 10, padding: 12, backgroundColor: C.white, borderRadius: 12, borderWidth: 1, borderColor: C.line },
  row: { flexDirection: 'row', gap: 12 },
  column: { flex: 1, gap: 3, minWidth: 0 },
  stack: { gap: 6 },
  line: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 },
  stat: { flex: 1, gap: 2, alignItems: 'center', borderRadius: 8, paddingVertical: 6, backgroundColor: C.paper },
  name: { fontSize: 15, fontWeight: '700', color: C.ink },
  value: { fontSize: 21, color: C.ink, fontWeight: '700', fontVariant: ['tabular-nums'] },
  number: { fontSize: 14, color: C.ink, fontWeight: '600', fontVariant: ['tabular-nums'] },
  label: { fontSize: 12, lineHeight: 17, color: C.green, fontWeight: '600' },
  warning: { fontSize: 12, lineHeight: 17, color: C.warning, fontWeight: '600' },
  note: { color: C.muted, fontSize: 11, lineHeight: 16 },
  metric: { fontSize: 12, color: C.muted, paddingTop: 10, borderTopWidth: 1, borderColor: C.line },
  open: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: C.line, borderRadius: 10 },
  pressed: { backgroundColor: '#eaf2df' },
});
