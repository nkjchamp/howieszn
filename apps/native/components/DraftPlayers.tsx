import React, { useMemo, useRef } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { nextDraftSort, sortDraftPlayers, type DraftSort, type WildCardMatchup } from '@howieszn/client';
import type { DraftRates, LeagueState, Player } from '@howieszn/domain';
import { tokens } from '@howieszn/tokens';
import { wildCardLabel } from './draftOutlook';

const C = tokens.colors;
const columns = [
  ['rank', 'Rank', 'draft rank'],
  ['player', 'Player', 'player name'],
  ['position', 'Pos', 'position'],
  ['team', 'NFL', 'NFL team'],
  ['fppg', 'FPPG', 'fantasy points per game'],
] as const;
const rateLabel = (rate?: number) => rate == null ? '—' : rate.toFixed(1);

export function DraftRateDetails({ player, ratings, children }: { player: Player; ratings: DraftRates; children?: React.ReactNode }) {
  const rate = ratings.rates.get(player.id);
  const games = player.regularSeason?.games;
  return <View style={s.details}>
    <View style={s.row}>
      <Text style={[s.name, s.player]}>FPPG · Fantasy points per game</Text>
      <Text style={[s.number, s.fppg]}>{rateLabel(rate)}</Text>
    </View>
    <Text style={s.note}>{rate == null
      ? 'We don’t have enough regular-season stats to calculate FPPG under your league rules.'
      : `${games} ${games === 1 ? 'game' : 'games'} played · Regular season under your league rules`}</Text>
    {children}
  </View>;
}

export function DraftPlayers({ state, query, position, sort, onSort, ratings, queue, header, footer, onPlayer, matchups, comparing }: {
  state: LeagueState; query: string; position: string; sort: DraftSort; onSort: (sort: DraftSort) => void;
  ratings: DraftRates; queue: readonly string[];
  matchups: ReadonlyMap<string, WildCardMatchup>; comparing?: Player;
  header: React.ReactNode; footer: React.ReactNode; onPlayer: (id: string) => void;
}) {
  const list = useRef<SectionList<Player>>(null);
  const { players, draft } = state;
  const { rates } = ratings;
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
      {state.nfl && <Text style={s.note}>Wild Card opponents appear under each name. Proj. means projected.</Text>}
      <Text style={s.note}>FPPG · Regular season with your league scoring{rates.size < players.length && '\n— means the required stats are unavailable.'}</Text>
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
      const matchup = matchups.get(item.nflTeam);
      const opponent = matchup && wildCardLabel(matchup);
      const pinned = item.id === comparing?.id;
      return <Pressable accessibilityRole="button" onPress={() => onPlayer(item.id)}
        accessibilityLabel={`View ${item.name}, ${item.position}, ${item.nflTeam}, rank ${item.rank}, ` +
          (rate == null ? 'FPPG unavailable' : rateLabel(rate) + ' fantasy points per game') +
          (opponent ? ', Wild Card ' + opponent : '') + (item.inactive ? ', inactive last game' : '')}
        accessibilityHint={comparing && !pinned ? 'Compare with ' + comparing.name : undefined}
        style={({ pressed }) => [s.row, s.entry, (pressed || pinned) && s.highlight]}>
        <Text style={[s.rank, s.cell]}>{item.rank}</Text>
        <View style={s.player}>
          <Text style={s.name}>{item.name}</Text>
          {!!opponent && <Text style={[s.note, (matchup?.kind === 'bye' || matchup?.kind === 'out') && s.caution]}>{opponent}</Text>}
          {item.inactive && <Text style={[s.note, s.caution]}>Inactive last game</Text>}
        </View>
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
  rank: { width: 45 }, player: { flex: 1, paddingHorizontal: 5 }, position: { width: 44 }, team: { width: 44 }, fppg: { width: 56 },
  caution: { color: C.warning },
  name: { fontWeight: '600', fontSize: 14, color: C.ink },
  cell: { textAlign: 'center', fontSize: 12, fontWeight: '600', color: C.muted, fontVariant: ['tabular-nums'] },
  number: { textAlign: 'right', paddingRight: 8, fontSize: 14, fontWeight: '600', color: C.ink, fontVariant: ['tabular-nums'] },
  empty: { padding: 18, color: C.muted, fontSize: 13 },
  footer: { marginTop: 16 },
});
