import React from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { gameLabel, matchLabel, teamMarker, type BracketGame } from '@howieszn/domain';
import { tokens } from '@howieszn/tokens';

const C = tokens.colors;

// A pair of games and their destination share the same vertical midpoint.
// The connectors occupy their own column and never cover a touch target.
function Connectors({ games, narrow }: { games: BracketGame[]; narrow: boolean }) {
  return <View style={{ width: narrow ? 10 : 16 }} pointerEvents="none">
    {games.filter((_, i) => i % 2 === 0).map((top, i) => {
      const bottom = games[2 * i + 1];
      const done = Boolean(top.winnerId && bottom.winnerId);
      return <View key={top.number} style={s.slot}>
        <View style={[s.branch, { borderTopColor: top.winnerId ? C.green : C.muted,
          borderBottomColor: bottom.winnerId ? C.green : C.muted, borderRightColor: done ? C.green : C.muted }]} />
        <View style={[s.stem, { backgroundColor: done ? C.green : C.muted }]} />
      </View>;
    })}
  </View>;
}

type Props = { rounds: BracketGame[][]; viewerId: string; onSelect: (game: BracketGame) => void };

export function PlayoffBracket({ rounds, viewerId, onSelect }: Props) {
  const { width, height, fontScale } = useWindowDimensions();
  const narrow = width < 415;
  // Scores stay available in details on short displays and with large type.
  const showScores = height >= 820 && fontScale <= 1.05 && rounds.some(games => games.some(game => game.scores));
  const gameHeight = showScores ? 58 : Math.max(height < 740 ? 44 : 50, Math.ceil(36 * fontScale));
  const pitch = gameHeight + (showScores || height < 740 ? 4 : 8);
  const final = rounds[3][0];
  const champion = final.teams.find(t => t?.id === final.winnerId);
  return <View>
    <View style={s.row}>
      {rounds.map((games, i) => <React.Fragment key={i}>
        {i > 0 && <View style={{ width: narrow ? 10 : 16 }} />}
        <Text numberOfLines={1} adjustsFontSizeToFit style={s.round} accessibilityRole="header">
          {narrow && i === 2 ? 'Conf.' : narrow && i === 3 ? 'Final' : matchLabel(i + 1)}
        </Text>
      </React.Fragment>)}
    </View>
    <View style={[s.row, { height: rounds[0].length * pitch }]}>
      {rounds.map((games, i) => <React.Fragment key={i}>
        {i > 0 && <Connectors games={rounds[i - 1]} narrow={narrow} />}
        <View style={s.column}>
          {games.map(game => <View key={game.number} style={s.slot}>
            <Pressable accessibilityRole="button" accessibilityLabel={gameLabel(game, viewerId)}
              accessibilityHint="Open matchup details" onPress={() => onSelect(game)}
              style={({ pressed }) => [s.game, { height: gameHeight }, !game.matchup && s.future,
                game.matchup?.status === 'review' && { borderColor: C.warning }, pressed && { opacity: 0.65 }]}>
              {game.teams.every(team => !team) ? <Text style={s.pending}>TBD</Text> :
                game.teams.map((team, side) => {
                  const marker = team && teamMarker(team);
                  const won = Boolean(team && team.id === game.winnerId);
                  const ink = won ? C.white : game.winnerId || !team ? C.muted : C.ink;
                  const mine = team?.managerId === viewerId;
                  return <View key={side} style={[s.team, !!side && s.divide, mine && s.mine, won && s.winner]}>
                    <View style={s.nameRow}>
                      <Text numberOfLines={1} style={[s.name, { color: ink }]}>{mine ? 'You' : marker?.name || 'TBD'}</Text>
                      {!!marker?.number && <Text maxFontSizeMultiplier={1.5} style={[s.number, { color: ink }]}>{marker.number.padStart(2, '0')}</Text>}
                      {won && <Text style={s.check}>✓</Text>}
                    </View>
                    {showScores && game.scores && <Text numberOfLines={1} adjustsFontSizeToFit
                      style={[s.score, { color: ink }]}>{game.scores[side].toFixed(2)}</Text>}
                  </View>;
                })}
            </Pressable>
          </View>)}
        </View>
      </React.Fragment>)}
    </View>
    {champion && <Text style={s.champion}>Champion · {champion.name}</Text>}
  </View>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row' }, column: { flex: 1 }, slot: { flex: 1, justifyContent: 'center' },
  round: { flex: 1, color: C.green, textAlign: 'center', fontSize: 11, fontWeight: '700', marginBottom: 5 },
  branch: { width: '50%', height: '50%', borderRightWidth: 1, borderTopWidth: 1, borderBottomWidth: 1 },
  stem: { width: '50%', height: 1, position: 'absolute', right: 0, top: '50%' },
  game: { borderWidth: 1, borderColor: C.line, backgroundColor: C.white, borderRadius: 7, overflow: 'hidden', justifyContent: 'center' },
  future: { backgroundColor: C.paper }, team: { flex: 1, justifyContent: 'center', paddingHorizontal: 4 },
  divide: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.line }, mine: { backgroundColor: C.lime },
  winner: { backgroundColor: C.green }, check: { fontSize: 11, color: C.white, fontWeight: '700' },
  pending: { fontSize: 11, color: C.muted, textAlign: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  name: { flexShrink: 1, fontSize: 12, fontWeight: '600', lineHeight: 14 },
  number: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  score: { fontSize: 11, lineHeight: 12, fontVariant: ['tabular-nums'], textAlign: 'center' },
  champion: { color: C.green, fontWeight: '700', fontSize: 16, marginTop: 12, textAlign: 'center' },
});
