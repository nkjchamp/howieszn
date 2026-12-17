import React, { useMemo, useRef } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { nextDraftSort, sortDraftPlayers, type DraftSort } from '@howieszn/client';
import type { DraftRates, LeagueState, Player } from '@howieszn/domain';
import { tokens } from '@howieszn/tokens';

const C = tokens.colors;
const columns = [
  ['rank', 'Rank', 'draft rank'],
  ['player', 'Player', 'player name'],
  ['position', 'Pos', 'position'],
  ['team', 'NFL', 'NFL team'],
  ['fppg', 'FPPG', 'fantasy points per game'],
] as const;
const rateLabel = (rate?: number) => rate == null ? '—' : rate.toFixed(1);

export function DraftRateDetails({ player, ratings }: { player: Player; ratings: DraftRates }) {
  const rate = ratings.rates.get(player.id);
  const games = player.regularSeason?.games;
  const reason = ratings.reason === 'winBonus' ? 'Season totals omit eligibility for team-win bonuses.'
    : ratings.reason === 'wholeYards' ? 'Season totals cannot reproduce per-game yardage rounding.'
    : 'Detailed season totals are unavailable.';
  const reference = player.position === 'K' ? '1 per extra point and 3 per field goal'
    : player.position === 'DEF' ? '1 per sack, 2 per interception and 6 per touchdown'
    : 'full PPR (one point per reception)';
  return <View style={s.details}>
    <View style={s.row}>
      <Text style={[s.name, s.player]}>FPPG · Fantasy points per game</Text>
      <Text style={[s.number, s.fppg]}>{rateLabel(rate)}</Text>
    </View>
    <Text style={s.note}>{rate == null ? 'Regular-season stats unavailable.'
      : ratings.basis === 'league' ? 'Regular-season points under your league rules divided by games played.'
      : 'Regular-season reference using ' + reference + '. ' + reason + ' Playoff scores use your league rules.'}</Text>
    {rate != null && games != null && <Text style={s.note}>{games} {games === 1 ? 'game' : 'games'} played</Text>}
  </View>;
}

export function DraftPlayers({ state, query, position, sort, onSort, ratings, queue, header, footer, onPlayer }: {
  state: LeagueState; query: string; position: string; sort: DraftSort; onSort: (sort: DraftSort) => void;
  ratings: DraftRates; queue: readonly string[];
  header: React.ReactNode; footer: React.ReactNode; onPlayer: (id: string) => void;
}) {
  const list = useRef<SectionList<Player>>(null);
  const { players, draft } = state;
  const { rates, basis } = ratings;
  const available = useMemo(() => {
    const drafted = new Set(draft.picks.map(pick => pick.playerId));
    const search = query.trim().toLowerCase();
    const visible = players.filter(player => !drafted.has(player.id) &&
      (position === 'ALL' || player.position === position) &&
      (player.name + ' ' + player.nflTeam).toLowerCase().includes(search));
    return sortDraftPlayers(visible, sort, { rates, queue, picks: draft.picks });
  }, [players, draft.picks, query, position, sort, rates, queue]);

  return <SectionList ref={list} sections={[{ data: available }]} keyExtractor={player => player.id}
    contentContainerStyle={s.content} stickySectionHeadersEnabled keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<View style={s.heading}>
      {header}
      <Text style={s.note}>{basis === 'league' ? 'FPPG · Regular season with your league scoring'
        : basis === 'reference' ? 'FPPG · Regular season with full PPR for offense'
        : 'FPPG · Regular-season stats unavailable'}</Text>
    </View>}
    renderSectionHeader={() => <View style={[s.row, s.headings]}>
      {columns.map(([key, label, description]) => {
        const selected = sort.key === key;
        const next = nextDraftSort(sort, key);
        return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }}
          accessibilityLabel={'Sort by ' + description}
          accessibilityValue={selected ? { text: sort.direction } : undefined}
          accessibilityHint={'Sorts ' + next.direction}
          style={({ pressed }) => [s[key], s.button, (selected || pressed) && s.highlight]}
          onPress={() => {
            onSort(next);
            // Return to the first result without scrolling through the draft controls.
            list.current?.scrollToLocation({ sectionIndex: 0, itemIndex: 0, animated: false });
          }}>
          <Text style={[s.label, selected && s.active]}>{label}{selected && (sort.direction === 'ascending' ? ' ↑' : ' ↓')}</Text>
        </Pressable>;
      })}
    </View>}
    renderSectionFooter={() => !available.length ? <Text style={s.empty}>No available players match.</Text> : null}
    ListFooterComponent={<View style={s.footer}>{footer}</View>}
    renderItem={({ item }) => {
      const rate = rates.get(item.id);
      return <Pressable accessibilityRole="button" onPress={() => onPlayer(item.id)}
        accessibilityLabel={`View ${item.name}, ${item.position}, ${item.nflTeam}, rank ${item.rank}, ` +
          (rate == null ? 'FPPG unavailable' : rateLabel(rate) + ' fantasy points per game')}
        style={({ pressed }) => [s.row, s.entry, pressed && s.highlight]}>
        <Text style={[s.rank, s.cell]}>{item.rank}</Text>
        <Text style={[s.player, s.name]}>{item.name}</Text>
        <Text style={[s.position, s.cell, { color: tokens.positions[item.position] }]}>{item.position}</Text>
        <Text style={[s.team, s.cell]}>{item.nflTeam}</Text>
        <Text style={[s.fppg, s.number]}>{rateLabel(rate)}</Text>
      </Pressable>;
    }}
  />;
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 14, paddingTop: 18, paddingBottom: 28 },
  heading: { gap: 14, paddingHorizontal: 4, paddingBottom: 8 },
  note: { color: C.muted, fontSize: 12, lineHeight: 17 },
  details: { backgroundColor: C.white, padding: 12, gap: 4, borderRadius: 10 },
  row: { flexDirection: 'row', alignItems: 'center' },
  headings: { backgroundColor: C.paper, borderColor: C.line, borderBottomWidth: 1, alignItems: 'stretch' },
  button: { minHeight: 44, justifyContent: 'center', borderRadius: 6 },
  label: { fontSize: 11, color: C.green, textAlign: 'center', fontWeight: '600' },
  highlight: { backgroundColor: '#eaf2df' },
  active: { color: C.ink, fontWeight: '700' },
  entry: { minHeight: 52, paddingVertical: 9, borderBottomWidth: 1, borderColor: C.line },
  rank: { width: 45 }, player: { flex: 1 }, position: { width: 44 }, team: { width: 44 }, fppg: { width: 56 },
  name: { paddingHorizontal: 5, fontWeight: '600', fontSize: 14, color: C.ink },
  cell: { textAlign: 'center', fontSize: 12, fontWeight: '600', color: C.muted, fontVariant: ['tabular-nums'] },
  number: { textAlign: 'right', paddingRight: 8, fontSize: 14, fontWeight: '600', color: C.ink, fontVariant: ['tabular-nums'] },
  empty: { padding: 18, color: C.muted, fontSize: 13 },
  footer: { marginTop: 16 },
});
