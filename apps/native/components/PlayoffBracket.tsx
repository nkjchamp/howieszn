import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, BackHandler, Easing, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import {
  bracketCodes, bracketSections, gameLabel, matchLabel, sectionGames, sourceLabel, teamMarker,
  type BracketGame, type BracketSection, type Team,
} from '@howieszn/domain';
import { tokens } from '@howieszn/tokens';

const C = tokens.colors;
const pine = '#102e29';
const wire = '#9bb1a8';
const field = '#e9efeb';
const title = (id: BracketSection) => id === 'final' ? 'Final four' : 'Section ' + id;
const right = (id: BracketSection) => id === 'C' || id === 'D';
type Codes = Map<string, string>;
type Props = { rounds: BracketGame[][]; viewerId: string; onSelect: (game: BracketGame) => void; children?: React.ReactNode };
type Draw = Omit<Props, 'children' | 'onSelect'> & { codes: Codes; chipHeight: number };

// The fork spans the midpoints of the two sources. Its output meets the
// destination chip on the same row, regardless of the available width.
function Fork({ reverse, length }: { reverse: boolean; length?: number }) {
  return <View pointerEvents="none" style={[s.lane, reverse && s.mirror]}>
    <View style={[s.fork, { height: length ?? '50%' }]} />
    <View style={s.stem} />
  </View>;
}

function Chip({ draw, team, placeholder }: { draw: Draw; team: Team | null; placeholder?: string }) {
  const mine = team?.managerId === draw.viewerId;
  return <View style={[s.chip, { height: draw.chipHeight }, mine && s.mine]}>
    <Text adjustsFontSizeToFit numberOfLines={1} maxFontSizeMultiplier={1.25}
      style={[s.code, !team && s.placeholder, mine && s.lime]}>
      {team ? draw.codes.get(team.id) : placeholder}
    </Text>
  </View>;
}

function Pair({ draw, game, reverse, placeholder }: {
  draw: Draw; game: BracketGame; reverse: boolean; placeholder?: string;
}) {
  const winner = game.teams.find(team => team?.id === game.winnerId);
  return <View style={[s.row, s.fill, reverse && s.reverse]}>
    <View style={s.fill}>
      {game.teams.map((team, i) => <View key={i} style={s.slot}>
        <Chip draw={draw} team={team} placeholder={placeholder?.[i]} />
      </View>)}
    </View>
    <Fork reverse={reverse} />
    <View style={s.slot}><Chip draw={draw} team={winner ?? null} /></View>
  </View>;
}

function Trophy() {
  return <View style={s.cup}>
    <View style={s.handles} /><View style={s.bowl} /><View style={s.stalk} /><View style={s.base} />
  </View>;
}

function Overview({ draw, height, zoom }: { draw: Draw; height: number; zoom: (id: BracketSection) => void }) {
  const middle = Math.max(70, Math.floor(height * 0.2));
  const quarter = (height - middle - 8) / 2;
  const caption = height < 320 ? 18 : 22;
  const [leftGame, rightGame, final] = sectionGames(draw.rounds, 'final');
  const champion = final.teams.find(team => team?.id === final.winnerId);
  function region(id: Exclude<BracketSection, 'final'>) {
    const [upper, lower, deciding] = sectionGames(draw.rounds, id);
    const winner = deciding.teams.find(team => team?.id === deciding.winnerId);
    const names = [upper, lower].flatMap(game => game.teams.map(team => team?.name)).join(', ');
    return <Pressable accessibilityRole="button" accessibilityLabel={title(id) + '. ' + names}
      accessibilityHint="Zoom in to choose a matchup" onPress={() => zoom(id)}
      style={({ pressed }) => [s.region, s.row, right(id) && s.reverse, pressed && s.pressed]}>
      <View style={s.opening}>
        <Pair draw={draw} game={upper} reverse={right(id)} />
        <View style={[s.regionTitle, { height: caption }]}>
          <View style={s.icon}>
            <View style={s.topRight} /><View style={s.bottomLeft} />
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15}
            style={s.label}>{title(id)}</Text>
        </View>
        <Pair draw={draw} game={lower} reverse={right(id)} />
      </View>
      <Fork reverse={right(id)} length={(quarter + caption) / 2} />
      <View style={s.slot}><Chip draw={draw} team={winner ?? null} /></View>
    </Pressable>;
  }
  return <View style={[s.board, { height }]}>
    <View style={[s.half, { height: quarter }]}>{region('A')}{region('C')}</View>
    <Pressable accessibilityRole="button" accessibilityLabel={champion ? 'Final four. Champion ' + champion.name : 'Final four'}
      accessibilityHint="Zoom in to choose a conference matchup or the Super Bowl" onPress={() => zoom('final')}
      style={({ pressed }) => [s.center, { height: middle }, pressed && s.pressed]}>
      <Pair draw={draw} game={leftGame} reverse={false} placeholder="AB" />
      <View style={s.final}>
        <Text style={s.label} numberOfLines={1} maxFontSizeMultiplier={1.25} adjustsFontSizeToFit>Final four</Text>
        <View style={s.trophyRow}><View style={s.stem} /><Trophy /><View style={s.stem} /></View>
        {champion && <Text style={s.best} numberOfLines={1} maxFontSizeMultiplier={1.25} adjustsFontSizeToFit>{draw.codes.get(champion.id)}</Text>}
      </View>
      <Pair draw={draw} game={rightGame} reverse placeholder="CD" />
    </Pressable>
    <View style={[s.half, { height: quarter }]}>{region('B')}{region('D')}</View>
  </View>;
}

function Game({ draw, game, open, measure }: {
  draw: Draw; game: BracketGame; open: Props['onSelect']; measure: (height: number) => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={gameLabel(game, draw.viewerId)}
    accessibilityHint="Open matchup details" onLayout={event => measure(event.nativeEvent.layout.height)} onPress={() => open(game)}
    style={({ pressed }) => [s.game, game.matchup?.status === 'review' && s.review, pressed && s.pressed]}>
    <View style={s.caption}>
      <Text style={s.captionText}>{matchLabel(game.round)}{game.round < 4 && ' ' + game.number}</Text>
      <Text style={s.next}>›</Text>
    </View>
    {game.teams.map((team, i) => {
      const mine = team?.managerId === draw.viewerId;
      const placeholder = game.round === 3 ? 'Section ' + bracketSections[(game.number - 1) * 2 + i] + ' winner'
        : sourceLabel(game, i).replace(' matchup', '');
      return <View key={i} style={[s.team, mine && s.mine]}>
        {team && <View style={s.values}>
          <Text style={[s.badge, mine && s.lime]}>{draw.codes.get(team.id)}{team.id === game.winnerId && ' ✓'}</Text>
          {game.scores && <Text style={[s.score, mine && s.lime]}>{game.scores[i].toFixed(2)}</Text>}
        </View>}
        <Text style={[s.name, !team && s.tbd, mine && s.white]}>
          {team ? teamMarker(team).name : placeholder}
        </Text>
      </View>;
    })}
    {game.matchup?.status === 'review' && <Text style={s.warning}>Under review</Text>}
  </Pressable>;
}

function Zoom({ draw, section, height, open, reduceMotion }: {
  draw: Draw; section: BracketSection; height: number; open: Props['onSelect']; reduceMotion: boolean;
}) {
  const [first, second, next] = sectionGames(draw.rounds, section);
  // Keep each fork centered when a manager has a long name or the user
  // increases text size. Grow the detail view instead of clipping a name.
  const [sizes, setSizes] = useState([0, 0, 0]);
  const measure = (index: number) => (value: number) =>
    setSizes(old => old[index] === value ? old : old.map((size, i) => index === i ? value : size));
  const minHeight = Math.max(height, 20 + 2 * (Math.max(sizes[0], sizes[1]) + 12), sizes[2] + 32);
  const scale = useRef(new Animated.Value(reduceMotion ? 1 : 0.45)).current;
  const reverse = right(section);
  const origin = section === 'final' ? 'center' :
    (reverse ? 'right' : 'left') + (section === 'A' || section === 'C' ? ' top' : ' bottom');
  useEffect(() => {
    if (reduceMotion) { scale.setValue(1); return; }
    const zoom = Animated.timing(scale, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    zoom.start();
    return () => zoom.stop();
  }, [scale, reduceMotion]);
  return <Animated.View style={[s.zoom, { minHeight, transformOrigin: origin, transform: [{ scale }] }, reverse && s.reverse]}>
    <View style={s.fill}>
      <View style={s.slot}><Game draw={draw} game={first} open={open} measure={measure(0)} /></View>
      <View style={s.slot}><Game draw={draw} game={second} open={open} measure={measure(1)} /></View>
    </View>
    <Fork reverse={reverse} />
    <View style={s.slot}><Game draw={draw} game={next} open={open} measure={measure(2)} /></View>
  </Animated.View>;
}

export function PlayoffBracket({ rounds, viewerId, onSelect, children }: Props) {
  const { height } = useWindowDimensions();
  const [viewport, setViewport] = useState(height - 210);
  const [section, setSection] = useState<BracketSection | null>(null);
  const [reduceMotion, setReduceMotion] = useState(true);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReduceMotion(value); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { mounted = false; sub.remove(); };
  }, []);
  function change(value: BracketSection | null) {
    scroll.current?.scrollTo({ y: 0, animated: false });
    setSection(value);
  }
  useEffect(() => {
    if (!section) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { change(null); return true; });
    return () => back.remove();
  }, [section]);
  const codes = useMemo(() => bracketCodes(rounds), [rounds]);
  const compact = viewport < 386;
  const space = Math.max(275, Math.min(710, viewport - (compact ? 78 : 96)));
  const draw = { rounds, viewerId, codes, chipHeight: Math.max(17, Math.min(38, Math.floor(space * 0.095) - 10)) };
  function step(direction: number) {
    if (!section) return;
    const count = bracketSections.length;
    change(bracketSections[(bracketSections.indexOf(section) + direction + count) % count]);
  }
  return <ScrollView ref={scroll} contentContainerStyle={s.scroll}
    onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <View onAccessibilityEscape={section ? () => change(null) : undefined}>
      <View style={[s.heading, compact && { minHeight: 44 }]}>
        {section && <Pressable accessibilityRole="button" accessibilityLabel="Back to bracket"
          style={s.back} onPress={() => change(null)}><Text style={s.backText}>‹ Full bracket</Text></Pressable>}
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[s.title, !!section && { fontSize: 17 }]}>
          {section ? title(section) : 'Playoff bracket'}
        </Text>
        {section && <View style={s.row}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous section" onPress={() => step(-1)}
            style={s.arrow}><Text style={s.chevron}>‹</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next section" onPress={() => step(1)}
            style={s.arrow}><Text style={s.chevron}>›</Text></Pressable>
        </View>}
      </View>
      {section ? <Zoom draw={draw} section={section} height={space} open={onSelect} reduceMotion={reduceMotion} />
        : <Overview draw={draw} height={space} zoom={change} />}
      <View style={[s.foot, compact && { minHeight: 30 }]}>
        <View style={s.key}><View style={s.swatch} /><Text style={s.hint}>Your teams</Text></View>
        <Text style={s.hint}>{section ? 'Choose a matchup' : 'Tap a section to zoom'}</Text>
      </View>
    </View>
    {children}
  </ScrollView>;
}

const s = StyleSheet.create({
  scroll: { paddingHorizontal: 12, gap: 12, paddingBottom: 24, maxWidth: 760, width: '100%', alignSelf: 'center' },
  heading: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: pine, fontSize: 22, fontWeight: '700', letterSpacing: -0.5, flexShrink: 1 },
  back: { minHeight: 44, justifyContent: 'center', paddingRight: 14 },
  backText: { color: C.green, fontWeight: '700', fontSize: 14 },
  arrow: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  chevron: { fontSize: 24, fontWeight: '600', color: C.green },
  board: { gap: 4, backgroundColor: C.white, borderRadius: 14, overflow: 'hidden' },
  half: { flexDirection: 'row', gap: 4 },
  row: { flexDirection: 'row' }, reverse: { flexDirection: 'row-reverse' }, fill: { flex: 1 },
  slot: { flex: 1, justifyContent: 'center' },
  region: { flex: 1, backgroundColor: field, paddingHorizontal: 8 },
  opening: { flex: 2.65 },
  regionTitle: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4 },
  icon: { width: 11, height: 11 },
  topRight: { position: 'absolute', right: 0, top: 0, borderRightWidth: 1.5, borderTopWidth: 1.5, width: 6, height: 6, borderColor: C.green },
  bottomLeft: { position: 'absolute', left: 0, bottom: 0, borderLeftWidth: 1.5, borderBottomWidth: 1.5, width: 6, height: 6, borderColor: C.green },
  label: { flexShrink: 1, textAlign: 'center', fontWeight: '800', fontSize: 12, color: C.green },
  center: { flexDirection: 'row', paddingHorizontal: 8, backgroundColor: field },
  final: { width: '30%', alignItems: 'center', justifyContent: 'center', gap: 3 },
  best: { color: pine, fontWeight: '800', fontSize: 13 },
  trophyRow: { alignItems: 'center', gap: 8, width: '100%', flexDirection: 'row' },
  cup: { width: 25, height: 23, alignItems: 'center' },
  handles: { position: 'absolute', top: 2, width: 25, height: 11, borderWidth: 2, borderColor: C.green, borderBottomLeftRadius: 8, borderBottomRightRadius: 8 },
  bowl: { width: 15, height: 16, borderBottomLeftRadius: 9, borderBottomRightRadius: 9, backgroundColor: C.green },
  stalk: { width: 3, height: 5, backgroundColor: C.green }, base: { width: 14, height: 2, backgroundColor: C.green },
  chip: { alignItems: 'center', justifyContent: 'center', borderRadius: 5, backgroundColor: C.white, paddingHorizontal: 2,
    shadowColor: pine, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 2, elevation: 1 },
  code: { color: C.ink, fontSize: 13, fontWeight: '700' }, placeholder: { color: C.muted, fontWeight: '500' },
  mine: { backgroundColor: pine }, lime: { color: C.lime }, white: { color: C.white }, pressed: { opacity: 0.68 },
  lane: { alignSelf: 'stretch', width: '13%', justifyContent: 'center', flexDirection: 'row', alignItems: 'center' },
  mirror: { transform: [{ scaleX: -1 }] },
  fork: { flex: 1, borderRightWidth: 1, borderTopWidth: 1, borderBottomWidth: 1, borderColor: wire },
  stem: { flex: 1, height: 1, backgroundColor: wire },
  zoom: { flexDirection: 'row', backgroundColor: field, borderRadius: 14, padding: 10, overflow: 'hidden' },
  game: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 9, overflow: 'hidden', marginVertical: 6 },
  review: { borderColor: C.warning }, warning: { fontSize: 12, textAlign: 'center', color: C.warning, paddingVertical: 4 },
  caption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 5 },
  captionText: { flexShrink: 1, fontSize: 12, color: C.green, fontWeight: '700' }, next: { color: C.green, fontSize: 18 },
  team: { padding: 8, minHeight: 55, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.line, gap: 4 },
  values: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' },
  badge: { color: C.green, fontWeight: '700', fontSize: 12 }, name: { color: C.ink, fontSize: 14, fontWeight: '600' },
  tbd: { color: C.muted, fontWeight: '500', fontSize: 13 },
  score: { color: C.ink, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36, flexWrap: 'wrap' },
  key: { flexDirection: 'row', alignItems: 'center', gap: 5 }, swatch: { width: 11, height: 11, borderRadius: 3, backgroundColor: pine },
  hint: { color: C.green, fontSize: 12, fontWeight: '500' },
});
