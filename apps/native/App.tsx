import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, AppState, KeyboardAvoidingView, Modal, Platform,
  Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { sharedBenchClosed, startOptions, useLeague, wildCardMatchups, type DraftSort } from '@howieszn/client';
import {
  draftNote, draftRates, gameLabel, gameTitle, matchLabel, sourceLabel, playoffBracket, type BracketGame,
  benchSpots, draftLayout, draftPickCount, draftRounds, isBenchRound, maxBenchSpots, SLOTS,
  canArrangePool, draftPool, draftQueueKey, poolAssignmentDeadline, remainingPoolSlots,
  canAssignLineup, computeMatchup, DRAFT_CLOCK_SECONDS, draftClockLabel, getCurrentDraftTeam, hasPublishedResult, scorePlayer, scoreTeam, settledLineup,
  draftCutoff, draftScheduleCutoff,
  type Command, type Draft, type DraftPick, type LeagueState, type Matchup, type Player, type Slot, type Team,
} from '@howieszn/domain';
import { tokens } from '@howieszn/tokens';
import { getCaptureReceipt } from './components/rosterReceipt';
import { readPickTimer } from './components/pickTimer';
import { draftDestination, draftPickIssue, poolSwaps } from './components/draftPool';
import { PlayoffBracket } from './components/PlayoffBracket';
import { readDraftSeats } from './components/draftSeats';
import { DraftOrder } from './components/DraftOrder';
import { DraftPlayers, DraftRateDetails } from './components/DraftPlayers';
import { ComparePlayers, DraftOutlook } from './components/DraftResearch';
import { draftWarning } from './components/draftOutlook';
import { DraftSchedule } from './components/DraftSchedule';
import { playerStatus, startCommand, type MoveReview } from './components/rosterMoves';
import { gameStatus, lineupNotice, personalGames } from './components/personalGames';
import { initialSchedule, lobbyStart, localDraftTime, pickLabel, readSchedule, reviewUndo, undoCommand, type Schedule, type UndoReview } from './components/draftLobby';

const C = tokens.colors;
const TABS = ['League', 'Matchups', 'Team', 'Draft'] as const;
type Tab = typeof TABS[number];
type Sheet =
  | { kind: 'connection' }
  | { kind: 'schedule'; value: Schedule; revision: number }
  | { kind: 'early'; revision: number }
  | { kind: 'undo'; review: UndoReview }
  | ({ kind: 'startPlayer' } & MoveReview)
  | { kind: 'player'; playerId: string }
  | { kind: 'compare'; firstId: string; secondId: string }
  | { kind: 'confirm'; playerId: string; teamId: string; pickIndex: number; revision: number }
  | { kind: 'teams' }
  | { kind: 'swap'; teamId: string; revision: number; playerId?: string; replacementId?: string }
  | { kind: 'queue' }
  | { kind: 'board' }
  | { kind: 'lineup'; teamId: string; slot: Slot; revision: number }
  | { kind: 'game'; round: number; number: number }
  | { kind: 'roster'; teamId: string; matchupId: string }
  | { kind: 'settle'; matchupId: string; revision: number }
  | { kind: 'keepPublished'; matchupId: string; revision: number }
  | null;

function Button({ title, onPress, disabled, secondary = false, danger = false }: {
  title: string; onPress: () => void; disabled?: boolean; secondary?: boolean; danger?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondaryButton,
      danger && { backgroundColor: C.danger }, (disabled || pressed) && { opacity: disabled ? 0.45 : 0.8 }]}>
    <Text style={[styles.buttonText, secondary && { color: C.green }]}>{title}</Text>
  </Pressable>;
}
function Card({ title, children, note }: { title?: string; children: React.ReactNode; note?: string }) {
  return <View style={styles.card}>{title && <Text style={styles.cardTitle}>{title}</Text>}{children}
    {note && <Text style={styles.note}>{note}</Text>}</View>;
}
function Pill({ children, active = false }: { children: React.ReactNode; active?: boolean }) {
  return <View style={[styles.pill, active && { backgroundColor: C.lime }]}><Text style={styles.pillText}>{children}</Text></View>;
}

function BenchSetting({ spots, max, blocked, onChange }: {
  spots: number; max: number; blocked: boolean; onChange: (spots: number) => void;
}) {
  function step(delta: number) {
    // A field refresh can lower the maximum before the draft starts.
    const next = delta < 0 ? Math.min(max, spots - 1) : spots + 1;
    const disabled = blocked || next < 0 || next > max;
    return <Pressable accessibilityRole="button" accessibilityState={{ disabled }}
      accessibilityLabel={delta < 0 ? 'Remove a bench spot per team' : 'Add a bench spot per team'}
      disabled={disabled} onPress={() => onChange(next)}
      style={({ pressed }) => [styles.teamChip, styles.clockOption, (disabled || pressed) && { opacity: disabled ? 0.4 : 0.8 }]}>
      <Text style={styles.step}>{delta < 0 ? '−' : '+'}</Text>
    </Pressable>;
  }
  return <View>
    <Text style={styles.eyebrow}>COMMISSIONER · BENCH SPOTS PER TEAM</Text>
    <View style={styles.between}>
      {step(-1)}
      <Text accessibilityLiveRegion="polite" style={styles.cardTitle}>{spots} <Text style={styles.note}>/ {max} max</Text></Text>
      {step(1)}
    </View>
    {spots > max && <Text style={styles.warning}>The player pool changed. Reduce bench spots before starting.</Text>}
  </View>;
}

// Keep ticks local to this strip so the player list and confirmation stay mounted.
function PickTimer({ draft, teamName, serverOffsetMs, connected, action }: {
  draft: Draft; teamName: string; serverOffsetMs: number; connected: boolean; action?: React.ComponentProps<typeof Button>;
}) {
  const { clock, status } = draft;
  const [time, setTime] = useState(() => readPickTimer(draft, Date.now(), serverOffsetMs));
  useEffect(() => {
    if (!connected) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function tick() {
      const next = readPickTimer({ clock, status }, Date.now(), serverOffsetMs);
      setTime(next);
      if (next?.nextTickMs) timer = setTimeout(tick, next.nextTickMs);
    }
    tick();
    return () => clearTimeout(timer);
  }, [clock, status, connected, serverOffsetMs]);
  const paused = status === 'paused';
  const synced = connected && time !== null;
  const label = !synced ? 'Waiting for the server' : paused ? 'Paused' : time.seconds === 0 ? 'Waiting for the pick' : 'Time left';
  const urgent = synced && !paused && time.seconds <= 10;
  return <>
    <View style={[styles.between, styles.clock, urgent && { backgroundColor: '#fbf2df' }]}>
      <View style={styles.flex}><Text style={styles.playerName}>{teamName}</Text><Text style={styles.note}>{label}</Text></View>
      <Text accessibilityRole="timer" accessibilityLabel={synced ? `${time.seconds} seconds remaining` : 'Clock unavailable'}
        style={[styles.score, { color: urgent ? C.warning : C.green }]}>{synced ? time.display : '—'}</Text>
    </View>
    {action && <Button {...action} disabled={action.disabled || !synced || paused || time.seconds === 0} />}
  </>;
}
function formatScore(value: number) { return Number.isFinite(value) ? value.toFixed(2) : '—'; }
function correctionTime(value: number) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' }).format(new Date(value));
}

export default function App() {
  return <SafeAreaProvider><LeagueApp /></SafeAreaProvider>;
}

function LeagueApp() {
  const initialAddress = process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:4000';
  const [address, setAddress] = useState(initialAddress);
  const [addressDraft, setAddressDraft] = useState(initialAddress);
  const { state, viewerId, status, serverOffsetMs, loading, pending, error, send, refresh,
    draftReady, setDraftReady, uncertainCommand, retryLastCommand } = useLeague(address);
  const [tab, setTab] = useState<Tab>('League');
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState('ALL');
  const [sort, setSort] = useState<DraftSort>({ key: 'rank', direction: 'ascending' });
  const [compareId, setCompareId] = useState('');
  const [showReplay, setShowReplay] = useState(false);
  const [reason, setReason] = useState('');
  const [manualWinner, setManualWinner] = useState('');
  const [localError, setLocalError] = useState('');

  const ownTeams = state?.teams.filter(team => team.managerId === viewerId) || [];
  const teamRotation = state?.draft.order.filter(id => ownTeams.some(value => value.id === id)) ?? [];
  const firstSeat = teamRotation[0];
  const team = ownTeams.find(value => value.id === (selectedTeamId || firstSeat)) || ownTeams[0];
  const currentTeam = state && state.draft.status !== 'lobby' ? getCurrentDraftTeam(state) : null;
  const pooled = state?.rules.draftDestination === 'pool';
  const pooling = pooled && state.draft.status !== 'complete';
  const spots = state ? benchSpots(state.rules) : 0;
  const rosterSize = state ? draftRounds(state.rules) : 0;
  const layout = state && draftLayout(state);
  const draftSummary = layout && `${layout.style === 'linear' ? 'Linear' : 'Snake'} · ${layout.rounds} rounds`;
  const benchRound = (layout?.starterRounds ?? SLOTS.length) + 1;
  const benchTurn = state && isBenchRound(state);
  const shared = state?.rules.benchAllocation === 'manager';
  const rosterPlan = `${SLOTS.length} starters` + (spots ? ` + ${spots} bench ${spots === 1 ? 'spot' : 'spots'}` : '') + ' per team';
  const queueIds = state && team ? state.draft.queues[draftQueueKey(state, team.id)] ?? [] : [];
  const pool = useMemo(() => pooling ? draftPool(state, viewerId) : [], [pooling, state, viewerId]);
  const destinationName = state && currentTeam ? draftDestination(state, currentTeam) : null;
  const now = Date.now() + serverOffsetMs;
  const arrangement = pooled && ownTeams.length > 1 && canArrangePool(state, viewerId, now);
  const deadline = arrangement ? poolAssignmentDeadline(state) : null;
  const draftAt = state?.rules.draftAt;
  const start = state && lobbyStart(state, viewerId, draftReady, now);
  const previouslyReady = React.useRef(start?.allReady);
  useEffect(() => {
    if (previouslyReady.current && !start?.allReady) {
      setSheet(current => current?.kind === 'early' ? null : current);
    }
    previouslyReady.current = start?.allReady;
  }, [start?.allReady]);
  const draftClose = state ? draftCutoff(state) : null;
  const nextKickoff = state?.phase === 'active'
    ? Math.min(...state.games.filter(g => g.round === state.round && g.status === 'scheduled' && g.startsAt > now).map(g => g.startsAt))
    : Infinity;
  const nextChange = Math.min(...[deadline, nextKickoff, draftClose, state?.roundFirstKickoffAt?.[state.round],
    start?.cutoff, start ? draftAt : null].map(at => at != null && at > now ? at : Infinity));
  const [, refreshDeadline] = React.useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!Number.isFinite(nextChange)) return;
    const timer = setTimeout(refreshDeadline, Math.min(86_400_000, nextChange - now));
    return () => clearTimeout(timer);
  }, [nextChange, now]);
  const bracket = useMemo(() => state && (tab === 'Matchups' || (tab === 'League' && state.draft.status === 'complete'))
    ? playoffBracket(state) : null, [state, tab]);
  const seats = state && tab === 'Draft' ? readDraftSeats(state, viewerId) : [];
  const commissioner = state?.managers.find(manager => manager.id === viewerId)?.commissioner || false;
  const blocked = pending || uncertainCommand || status !== 'connected';
  const playerById = useMemo(() => new Map(state?.players.map(player => [player.id, player]) || []), [state?.players]);
  const needRates = tab === 'Draft' || sheet?.kind === 'player' || sheet?.kind === 'compare';
  const wildCards = useMemo(() => state && wildCardMatchups(state), [state]);
  const comparing = playerById.get(compareId);
  useEffect(() => { setCompareId(''); }, [address, state?.id, tab, viewerId, state?.draft.status === 'complete']);
  const ratings = useMemo(() => state && needRates ? draftRates(state) : null, [state, needRates]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active') void refresh().catch(() => {});
    });
    return () => subscription.remove();
  }, [refresh]);

  async function run(command: Command, revision = state?.revision) {
    setLocalError('');
    if (uncertainCommand) { setLocalError('Confirm the previous action before making another change.'); return false; }
    try { await send(command, revision); return true; }
    catch (failure) {
      setLocalError(failure instanceof Error ? failure.message : 'The action could not be confirmed. Review the current league state.');
      return false;
    }
  }
  async function confirmPreviousAction() {
    setLocalError('');
    try { await retryLastCommand(); }
    catch (failure) { setLocalError(failure instanceof Error ? failure.message : 'The previous action is still unconfirmed.'); }
  }
  function uncertainPrompt() {
    if (!uncertainCommand) return null;
    return <View style={styles.errorBanner}>
      <Text style={styles.errorText}>The previous action may have reached the server. Confirm its outcome before making another change.</Text>
      {localError && <Text style={styles.errorText}>{localError}</Text>}
      <Button title={pending ? 'Confirming previous action…' : 'Confirm previous action'} disabled={pending}
        onPress={() => { void confirmPreviousAction(); }} />
    </View>;
  }
  function openSheet(next: Sheet) { setLocalError(''); setSheet(next); }
  function startDraft() {
    if (!state || !start?.command || blocked) return;
    if (!start.allReady && draftAt != null && draftAt > Date.now() + serverOffsetMs) {
      openSheet({ kind: 'early', revision: state.revision });
    } else void run(start.command, state.revision);
  }
  async function saveSchedule(clear: boolean) {
    if (!state || sheet?.kind !== 'schedule') return;
    const result = readSchedule(sheet.value, Date.now() + serverOffsetMs, draftScheduleCutoff(state), draftAt);
    if (!clear && result.error) { setLocalError(result.error); return; }
    const rules = { ...state.rules, draftAt: clear ? null : result.at };
    if (await run({ type: 'rules.update', rules }, sheet.revision)) setSheet(null);
  }
  async function confirmUndo() {
    if (!state || sheet?.kind !== 'undo') return;
    const command = undoCommand(state, viewerId, Date.now() + serverOffsetMs, sheet.review, reason);
    if (!command) { setLocalError('Review the latest pick and enter a short reason.'); return; }
    if (await run(command, sheet.review.revision)) setSheet(null);
  }
  function startComparison(player: Player) {
    setCompareId(player.id);
    setSheet(null);
  }
  function openDraftPlayer(playerId: string) {
    setCompareId('');
    openSheet(comparing && comparing.id !== playerId
      ? { kind: 'compare', firstId: comparing.id, secondId: playerId } : { kind: 'player', playerId });
  }
  function pickConfirmation(player: Player) {
    if (!state || !currentTeam || currentTeam.managerId !== viewerId) return;
    openSheet({ kind: 'confirm', playerId: player.id, teamId: currentTeam.id,
      pickIndex: state.draft.picks.length, revision: state.revision });
  }
  async function confirmDraft() {
    if (!state || sheet?.kind !== 'confirm') return;
    const snapshot = sheet;
    if (state.draft.picks.length !== snapshot.pickIndex || currentTeam?.id !== snapshot.teamId) {
      setLocalError('The turn changed. Review the current pick destination.'); return;
    }
    if (await run({ type: 'draft.pick', teamId: snapshot.teamId, playerId: snapshot.playerId,
      expectedPickIndex: snapshot.pickIndex }, snapshot.revision)) setSheet(null);
  }
  async function setLineup(playerId?: string) {
    if (!state || sheet?.kind !== 'lineup') return;
    const snapshot = sheet, source = state.teams.find(value => value.id === snapshot.teamId);
    if (!source) return;
    const lineup = { ...source.lineup };
    if (playerId) lineup[snapshot.slot] = playerId; else delete lineup[snapshot.slot];
    if (await run({ type: 'lineup.set', teamId: source.id, lineup }, snapshot.revision)) setSheet(null);
  }
  async function confirmStartPlayer() {
    if (!state || sheet?.kind !== 'startPlayer') return;
    const command = startCommand(state, viewerId, Date.now() + serverOffsetMs, sheet);
    if (!command) { setLocalError('This move is no longer available. Check the latest lineup.'); return; }
    if (await run(command, sheet.revision)) setSheet(null);
  }
  async function toggleQueue(playerId: string) {
    if (!state || !team) return;
    await run({ type: 'draft.queue', teamId: team.id,
      playerIds: queueIds.includes(playerId) ? queueIds.filter(id => id !== playerId) : [...queueIds, playerId] });
  }
  async function reorderQueue(index: number, direction: number) {
    if (!state || !team) return;
    const queue = [...queueIds], destination = index + direction;
    if (destination < 0 || destination >= queue.length) return;
    [queue[index], queue[destination]] = [queue[destination], queue[index]];
    await run({ type: 'draft.queue', teamId: team.id, playerIds: queue });
  }

  const teamSelector = team && <View style={styles.teamSelector}>
    <Text style={styles.eyebrow}>VIEWING MY TEAM</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
      {ownTeams.map(value => <Pressable key={value.id} onPress={() => setSelectedTeamId(value.id)} accessibilityRole="button"
        accessibilityState={{ selected: team.id === value.id }} style={[styles.teamChip, team.id === value.id && styles.teamChipActive]}>
        <Text style={[styles.teamChipText, team.id === value.id && { color: C.green }]}>{value.name}</Text>
        {tab === 'Draft' && <Text style={styles.note}>{layout?.managerRounds
          ? 'First pick · Round ' + (teamRotation.indexOf(value.id) + 1)
          : 'Seat ' + (seats.find(row => row.team?.id === value.id)?.seat ?? '—')}</Text>}
      </Pressable>)}
    </ScrollView>
  </View>;

  function pickTimer(action?: React.ComponentProps<typeof Button>) {
    const draft = state?.draft;
    if (!draft?.clock || !currentTeam || (draft.status !== 'running' && draft.status !== 'paused')) {
      return action ? <Button {...action} /> : null;
    }
    return <PickTimer key={draft.picks.length} draft={draft} teamName={destinationName!}
      serverOffsetMs={serverOffsetMs} connected={status === 'connected'} action={action} />;
  }

  function replayTools() {
    if (!state || !commissioner || state.draft.clock || state.draft.status === 'paused') return null;
    return <Card>
      <Pressable accessibilityRole="button" onPress={() => setShowReplay(value => !value)} style={styles.disclosure}>
        <Text style={styles.link}>Local replay tools</Text><Text style={styles.muted}>{showReplay ? '−' : '+'}</Text>
      </Pressable>
      {showReplay && <View style={styles.stack}>
        <Text style={styles.note}>Fixture actions use the configured league rules and sample NFL results.</Text>
        {start && <Button title="Start fixture draft" disabled={blocked || !start.command} onPress={startDraft} />}
        {state.draft.status === 'running' && <>
          <Button title={pooled ? "Autopick this turn" : "Autopick current team"} secondary disabled={blocked} onPress={() => { void run({ type: 'draft.autopick' }); }} />
          <Button title="Fill remaining draft with fixtures" secondary disabled={blocked} onPress={() => { void run({ type: 'fixture.draftRemaining' }); }} />
        </>}
        {state.phase === 'active' && <>
          <Button title="Replay this NFL round" secondary disabled={blocked} onPress={() => { void run({ type: 'fixture.playRound' }); }} />
          <Button title="Advance settled round" secondary disabled={blocked} onPress={() => { void run({ type: 'round.advance' }); }} />
        </>}
      </View>}
    </Card>;
  }

  function poolOverview() {
    if (!state || !pooling) return null;
    const remaining = remainingPoolSlots(state, viewerId);
    const total = ownTeams.length * rosterSize;
    return <Card title={`My pool · ${pool.length} of ${total} drafted`}>
      <Text style={styles.bodyMuted}>{rosterPlan}. {ownTeams.length > 1
        ? 'Swap players between teams after the draft until the first playoff kickoff.'
        : 'Review your starting lineup after the draft.'}</Text>
      <Text style={styles.eyebrow}>OPEN SLOTS</Text>
      <View style={styles.rowButtons}>{SLOTS.map(slot => <Pill key={slot}>{slot} · {remaining[slot]}</Pill>)}
        {spots > 0 && <Pill active={!!benchTurn}>Bench · {Math.min(ownTeams.length * spots, total - pool.length)}</Pill>}
      </View>
      {tab === 'League' && <Button secondary title="View my pool" onPress={() => setTab('Team')} />}
    </Card>;
  }

  function scheduleInfo(editable: boolean) {
    if (!state || state.draft.status !== 'lobby') return null;
    const canEdit = editable && commissioner;
    if (draftAt == null) return canEdit && <Button title="Schedule draft" secondary disabled={blocked}
      onPress={() => openSheet({ kind: 'schedule', value: initialSchedule(now), revision: state.revision })} />;
    return <View style={styles.inset}>
      <View>
        <Text style={styles.eyebrow}>DRAFT TIME · YOUR TIME ZONE</Text>
        <Text style={styles.playerName}>{localDraftTime(draftAt)}</Text>
        <Text style={styles.note}>{draftAt <= now
          ? commissioner ? 'Start the draft when everyone is ready.' : 'Waiting for the commissioner to start.'
          : 'The commissioner starts the draft manually.'}</Text>
      </View>
      {canEdit && <Button title="Edit draft time" secondary disabled={blocked}
        onPress={() => openSheet({ kind: 'schedule', value: initialSchedule(now, draftAt), revision: state.revision })} />}
    </View>;
  }
  function pickSummary(pick: DraftPick) {
    if (!state || !layout) return null;
    const seat = state.teams.find(value => value.id === pick.teamId);
    const player = pick.playerId && playerById.get(pick.playerId);
    return <View key={pick.index} style={styles.lineupRow}>
      <Text style={styles.boardRank}>{pickLabel(pick, layout.width)}</Text>
      <View style={styles.flex}>
        <Text style={styles.playerName}>{player ? player.name + ' · ' + player.position : 'Skipped pick'}</Text>
        <Text style={styles.note}>{seat && draftDestination(state, seat, pick.round)} · {pick.source}</Text>
      </View>
    </View>;
  }
  function home() {
    if (!state) return null;
    const pendingCorrections = state.matchups.filter(value => value.correction?.status === 'pending');
    const lineupReviews = state.matchups.filter(value => value.correction?.requiresLineupReview);
    const games = bracket ? personalGames(bracket, viewerId) : [];
    const alive = ownTeams.filter(t => !t.eliminatedRound);
    const championId = bracket?.[3][0].winnerId;
    const champion = state.teams.find(t => t.id === championId);
    const openTeam = (id: string) => { setSelectedTeamId(id); setTab('Team'); };
    return <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { void refresh().catch(() => {}); }} />}>
      <View><Text style={styles.eyebrow}>{state.draft.status === 'complete' ? matchLabel(state.round).toUpperCase() : 'DRAFT ROOM'}</Text><Text style={styles.hero}>{state.name}</Text></View>
      <Card>
        <View style={styles.rowButtons}><Pill active>{state.phase}</Pill><Pill>{state.managers.length} managers</Pill><Pill>{state.teams.length} teams</Pill></View>
        <Text style={styles.bodyMuted}>{state.phase === 'setup' ? `${draftSummary} · ${rosterPlan}`
          : state.phase === 'draft' ? (state.draft.status === 'paused' ? 'The draft is paused.' : `Picking now · ${destinationName}`)
          : champion ? 'Super Bowl winner · ' + champion.name + (bracket?.[3][0].matchup?.status === 'review' ? ' · Under review' : '')
          : alive.length ? ownTeams.length === 1 ? 'Your team is still in the playoffs.' : `Your teams still in the playoffs · ${alive.length} of ${ownTeams.length}`
          : 'Your playoff run is over. Follow the rest of the bracket.'}</Text>
        {scheduleInfo(false)}
        {!sheet && pickTimer()}
        {state.draft.status !== 'complete' ? <Button title="Open draft room" onPress={() => setTab('Draft')} />
          : <Button title="View playoff bracket" onPress={() => setTab('Matchups')} />}
      </Card>
      {pendingCorrections.length > 0 && <Card title={`${pendingCorrections.length} correction${pendingCorrections.length === 1 ? '' : 's'} need review`}>
        <Text style={styles.bodyMuted}>Published winners and captured rosters are retained while these corrections await commissioner review.</Text>
        <Button title="Review corrections" secondary onPress={() => setTab('Matchups')} />
      </Card>}
      {lineupReviews.length > 0 && <Card title="Check affected lineups">
        <Text style={styles.bodyMuted}>A roster correction was applied. Review starters before their games lock.</Text>
        <Button title="Review my teams" secondary onPress={() => setTab('Team')} />
      </Card>}
      {games.length ? <>
        <Text style={styles.sectionTitle}>{games[0].round < state.round ? 'My last matchups' : 'My matchups'}</Text>
        {games.map(game => <Card key={game.matchup!.id}>
          <Pressable accessibilityRole="button" accessibilityLabel={gameLabel(game, viewerId) + '. ' + gameStatus(game)}
            accessibilityHint="Open matchup details" onPress={() => showGame(game)}>
            <View style={styles.between}>
              <Text style={[styles.link, styles.flex]}>{gameTitle(game)} ›</Text>
              <Pill active={!!game.winnerId}>{gameStatus(game)}</Pill>
            </View>
            {game.teams.map((side, i) => side && <View key={side.id} style={styles.matchSide}>
              <Text style={[styles.playerName, styles.flex, side.managerId === viewerId && styles.mine]}>
                {side.name}{game.winnerId === side.id && ' ✓'}
              </Text>
              {game.scores && <Text style={styles.cardTitle}>{formatScore(game.scores[i])}</Text>}
            </View>)}
          </Pressable>
          {!game.winnerId && game.round === state.round && game.teams.map(side => {
            if (!side || side.managerId !== viewerId) return null;
            const notice = lineupNotice(state, side, now);
            return <View key={side.id}>
              {notice && <Text style={[styles.body, styles.caution]}>{notice}</Text>}
              <Button title={'Lineup · ' + side.name} secondary onPress={() => openTeam(side.id)} />
            </View>;
          })}
        </Card>)}
      </> : pooling ? poolOverview() : <>
      <Text style={styles.sectionTitle}>My teams</Text>
      {ownTeams.map(value => {
        const count = state.draft.picks.filter(pick => pick.teamId === value.id).length;
        return <Pressable key={value.id} accessibilityRole="button" onPress={() => openTeam(value.id)}>
          <Card><View style={styles.between}><View style={styles.flex}><Text style={styles.cardTitle}>{value.name}</Text>
            <Text style={styles.note}>{count} of {rosterSize} drafted</Text></View>
            <Text style={styles.link}>View ›</Text></View></Card>
        </Pressable>;
      })}</>}
      {replayTools()}
      {state.audit.length > 0 && <Card title="League activity">{state.audit.slice(-4).reverse().map(event => <View key={event.id} style={styles.activityRow}>
        <Text style={styles.body}>{event.summary}</Text><Text style={styles.note}>{event.type}</Text>
      </View>)}</Card>}
    </ScrollView>;
  }

  function draftHeader() {
    if (!state || !layout) return null;
    const lobby = state.draft.status === 'lobby';
    const paused = state.draft.status === 'paused';
    const checkedIn = draftReady?.includes(viewerId);
    const closed = draftClose !== null && now >= draftClose;
    const last = state.draft.picks.at(-1);
    const review = reviewUndo(state, viewerId, now);
    const lastControl = paused && state.audit.slice().reverse().find(event => event.type === 'draft.pause' || event.type === 'draft.undo');
    const maxSpots = maxBenchSpots(state.players);
    const mine = seats.filter(row => row.mine).map(row => row.seat);
    return <View style={styles.stack}>
      <View><Text style={styles.eyebrow}>DRAFT ROOM</Text><Text style={styles.heroSmall}>{lobby ? 'Plan your picks.' : paused ? 'Draft paused' : currentTeam?.managerId === viewerId ? 'Your turn' : 'On the clock'}</Text></View>
      <Card title={destinationName || (state.draft.status === 'complete' ? 'Draft complete' : 'Draft lobby')}>
        <View style={styles.rowButtons}><Pill active>{state.draft.status}</Pill><Pill>{state.draft.picks.length}/{draftPickCount(state)} picks</Pill><Pill>{draftSummary}</Pill></View>
        {start?.issue && <Text accessibilityRole="alert" style={styles.warning}>{start.issue}</Text>}
        {lobby && !start?.issue && <Text accessibilityLiveRegion="polite" style={styles.playerName}>
          {mine.length === 1 ? 'Your seat' : 'Your seats'} · {mine.join(', ')}{layout.managerRounds && ' · One pick each round'}
        </Text>}
        <Text style={styles.bodyMuted}>{currentTeam ? `${paused ? 'Up next' : 'Picking now'} · Pick ${pickLabel({ index: state.draft.picks.length }, layout.width)}` : rosterPlan}</Text>
        {lobby && <Button title="Draft order" secondary onPress={() => openSheet({ kind: 'board' })} />}
        {scheduleInfo(true)}
        {start && draftReady !== undefined && <View style={styles.inset}>
          <View style={styles.between}>
            <Text accessibilityLiveRegion="polite" style={[styles.playerName, styles.flex]}>{start.ready.length} of {state.managers.length} ready</Text>
            <Pressable accessibilityRole="checkbox" accessibilityLabel="Ready to draft"
              accessibilityState={{ checked: checkedIn, disabled: blocked }} disabled={blocked}
              style={[styles.button, checkedIn && styles.secondaryButton]}
              onPress={() => setDraftReady(!checkedIn)}>
              <Text style={[styles.buttonText, checkedIn && styles.mine]}>{checkedIn ? 'Ready ✓' : 'I’m ready'}</Text>
            </Pressable>
          </View>
          {start.allReady && commissioner && <Button title="Start draft now" disabled={blocked || !start.command} onPress={startDraft} />}
          {!start.allReady && start.ready.length > 0 && <Text style={styles.body}>{start.ready.map(m => m.name).join(', ')}</Text>}
          <Text style={styles.note}>{!start.allReady ? 'Optional check-in. If you disconnect, check in again.'
            : commissioner ? 'Starting locks league setup and opens the first pick.' : 'Waiting for the commissioner to start.'}</Text>
        </View>}
        {closed && <Text style={styles.warning}>The playoffs have started. Remaining picks are being filled.</Text>}
        {last && <View>
          <Text style={styles.eyebrow}>LAST PICK</Text>
          {pickSummary(last)}
          {commissioner && !paused && !closed && <Text style={styles.note}>Pause to undo the latest pick before the draft ends.</Text>}
          {review && <Button title="Review undo" secondary disabled={blocked}
            onPress={() => { setReason(''); openSheet({ kind: 'undo', review }); }} />}
        </View>}
        {lastControl && lastControl.type === 'draft.undo' && <Text accessibilityLiveRegion="polite" style={styles.body}>{lastControl.summary}</Text>}
        {commissioner && lobby && <BenchSetting spots={spots} max={maxSpots} blocked={blocked}
          onChange={benchSpots => { void run({ type: 'rules.update', rules: { ...state.rules, benchSpots } }); }} />}
        {spots > 0 && state.draft.status !== 'complete' && <Text style={styles.note}>
          {benchTurn ? 'Bench pick · Any position.' : `Draft starters first, then any position from round ${benchRound}.`}{' '}
          {shared && ownTeams.length > 1 && `Your teams share ${ownTeams.length * spots} bench picks. `}Only starters score.
        </Text>}
        {commissioner && !closed && (lobby || paused) && <View>
          <Text style={styles.eyebrow}>COMMISSIONER · TIME PER PICK</Text>
          <View style={styles.rowButtons} accessibilityRole="radiogroup" accessibilityLabel="Time per pick">
            {DRAFT_CLOCK_SECONDS.map(seconds => {
              const selected = (state.draft.clock?.seconds ?? 0) === seconds;
              return <Pressable key={seconds} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: blocked || selected }}
                accessibilityLabel={seconds ? `${draftClockLabel(seconds)} per pick` : 'Turn off the pick timer'}
                style={[styles.teamChip, styles.clockOption, selected && styles.teamChipActive]}
                disabled={blocked || selected} onPress={() => { void run({ type: 'draft.clock', seconds }); }}>
                <Text style={styles.teamChipText}>{draftClockLabel(seconds, true)}</Text>
              </Pressable>;
            })}
          </View>
          {state.draft.status === 'paused' && <Text style={styles.note}>Choosing a new time gives this turn the full interval when you resume.</Text>}
        </View>}
        {state.draft.clock
          ? <Text style={styles.note}>{draftClockLabel(state.draft.clock.seconds, true)} per pick, even with the app closed. At zero, the server picks the first eligible player in {pooled ? 'the manager’s pool queue' : 'this team’s queue'}. If none qualify, it takes the highest-ranked eligible player.</Text>
          : pooled ? <Text style={styles.note}>One private queue covers all your picks.</Text>
          : <Text style={styles.note}>The pick destination follows the turn, independently of the team you are viewing.</Text>}
        {(!lobby || (commissioner && !start?.allReady)) && <View style={styles.rowButtons}>
          {!lobby && <Button title="Board" secondary onPress={() => openSheet({ kind: 'board' })} />}
          {commissioner && lobby && <Button title="Start draft" disabled={blocked || !start?.command} onPress={startDraft} />}
          {commissioner && ['running', 'paused'].includes(state.draft.status) && <Button title={state.draft.status === 'paused' ? 'Resume' : 'Pause'} secondary disabled={blocked || closed}
            onPress={() => { void run({ type: state.draft.status === 'paused' ? 'draft.resume' : 'draft.pause' }); }} />}
        </View>}
      </Card>
      {pooled ? <Button title={`My pool · ${pool.length} / ${ownTeams.length * rosterSize}`} secondary onPress={() => setTab('Team')} /> : teamSelector}
      <Button title={pooled ? `My queue · ${queueIds.length}` : `Queue for ${team?.name || 'my team'}`} secondary onPress={() => openSheet({ kind: 'queue' })} />
      <TextInput accessibilityLabel="Search players" style={styles.input} placeholder="Search players or NFL team" placeholderTextColor={C.muted}
        value={query} onChangeText={setQuery} autoCapitalize="none" returnKeyType="search" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {['ALL', 'QB', 'RB', 'WR', 'TE', 'K', 'DEF'].map(value => <Pressable key={value} onPress={() => setPosition(value)} accessibilityRole="button"
          accessibilityState={{ selected: position === value }} style={[styles.filterChip, position === value && styles.teamChipActive]}>
          <Text style={styles.teamChipText}>{value}</Text></Pressable>)}
      </ScrollView>
      {state.fixture && <Text style={styles.note}>Sample players and ranks · NFL eligibility is unverified</Text>}
    </View>;
  }
  function draft() {
    if (state?.draft.status === 'complete') {
      return <ScrollView contentContainerStyle={styles.content}>
        <Card title="Draft complete">
          <Text style={styles.bodyMuted}>{arrangement ? 'Your picks are divided into teams. You can still swap players before kickoff.' : 'Manage each team’s own lineup and bench.'}</Text>
          <Button title="Review my teams" onPress={() => setTab('Team')} />
          <Button title="View draft board" secondary onPress={() => openSheet({ kind: 'board' })} />
        </Card>
        {replayTools()}
      </ScrollView>;
    }
    if (!state || !ratings || !wildCards) return null;
    return <>{pickTimer()}
      {comparing && <View style={[styles.between, styles.clock]}>
        <View style={styles.flex} accessibilityLiveRegion="polite">
          <Text style={styles.playerName}>{comparing.name}</Text>
          <Text style={styles.note}>Select another player to compare.</Text>
        </View>
        <Button title="Cancel" secondary onPress={() => setCompareId('')} />
      </View>}
      <DraftPlayers state={state} query={query} position={position}
        sort={sort} onSort={setSort} ratings={ratings} queue={queueIds} matchups={wildCards} comparing={comparing}
        header={draftHeader()} footer={replayTools()} onPlayer={openDraftPlayer} /></>;
  }

  function rosterStatus(player: Player) {
    if (!state || state.phase === 'setup' || state.phase === 'draft') return null;
    const info = playerStatus(state, player, now);
    return <Text style={[styles.note, info.warning && styles.caution]}>{info.label}</Text>;
  }
  function rosterRows(source: Team, lineup: Team['lineup'], editable: boolean) {
    if (!state) return null;
    return SLOTS.map(slot => {
      const player = playerById.get(lineup[slot] || '');
      const locked = !!player && playerStatus(state, player, now).locked;
      const canEdit = editable && !locked;
      return <Pressable key={slot} accessibilityRole="button" disabled={canEdit ? blocked : !player}
        onPress={() => {
          if (canEdit) openSheet({ kind: 'lineup', teamId: source.id, slot, revision: state.revision });
          else if (player) openSheet({ kind: 'player', playerId: player.id });
        }}
        style={styles.lineupRow}>
        <Text style={styles.slot}>{slot}</Text><View style={styles.flex}><Text style={styles.playerName}>{player?.name || 'Empty slot'}</Text>
          <Text style={styles.note}>{player ? `${player.position} · ${player.nflTeam}` : 'Allowed by this league'}</Text>
          {player && rosterStatus(player)}</View>
        {canEdit ? <Text style={styles.link}>Edit</Text> : player && <View>
          {locked && <Text style={styles.playerName}>{formatScore(scorePlayer(state, player.id).total)}</Text>}
          <Text style={styles.note}>{locked ? 'Locked' : 'View'}</Text>
        </View>}
      </Pressable>;
    });
  }
  function teamScreen() {
    if (!state || !team) return null;
    if (pooling) return <ScrollView contentContainerStyle={styles.content}>
      {poolOverview()}
      <Button title="Open draft room" onPress={() => setTab('Draft')} />
      <Card title="Drafted players">
        {pool.length === 0 && <Text style={styles.note}>Your picks will appear here.</Text>}
        {pool.map((player, index) => <Pressable key={player.id} accessibilityRole="button" style={styles.lineupRow}
          onPress={() => openSheet({ kind: 'player', playerId: player.id })}>
          <Pill>{player.position}</Pill>
          <View style={styles.flex}><Text style={styles.playerName}>{player.name}</Text><Text style={styles.note}>{player.nflTeam}
            {index >= ownTeams.length * SLOTS.length && ' · Bench pick'}</Text></View>
        </Pressable>)}
      </Card>
    </ScrollView>;
    const published = hasPublishedResult(state, team.id, state.round);
    const lineup = settledLineup(state, team.id, state.round) ?? team.lineup;
    const score = scoreTeam(state, team.id), starters = new Set(Object.values(lineup));
    const editable = !published && state.phase === 'active' && !team.eliminatedRound;
    const lineupNote = published
      ? 'This round’s lineup is locked.' + (!team.eliminatedRound && state.round < 4 ? ' You can set starters once the next round opens.' : '')
      : 'Players whose games have started cannot be moved. Server validation determines final eligibility.';
    const benchIds = shared ? state.managers.find(value => value.id === viewerId)?.benchPlayerIds || [] : team.playerIds.filter(id => !starters.has(id));
    const bench = benchIds.map(id => playerById.get(id)).filter((p): p is Player => Boolean(p));
    const sharedClosed = shared && sharedBenchClosed(state, now);
    const initialSpots = spots * (shared ? ownTeams.length : 1);
    return <ScrollView contentContainerStyle={styles.content}>
      <View><Text style={styles.eyebrow}>MY TEAMS</Text><Text style={styles.heroSmall}>{matchLabel(state.round)} lineup</Text></View>
      {teamSelector}
      {arrangement && <Card title={state.draft.arrangedBy?.includes(viewerId) ? 'Teams saved' : 'Suggested teams'}>
        <Text style={styles.bodyMuted}>Swap players between your teams until {deadline === null ? 'the first playoff kickoff' : correctionTime(deadline)}. Each team then keeps its own roster and bench.</Text>
        <Button title={`Swap from ${team.name}`} secondary disabled={blocked} onPress={() => openSheet({ kind: 'swap', teamId: team.id, revision: state.revision })} />
      </Card>}
      <Card title={team.name}><View style={styles.between}><Text style={styles.bodyMuted}>{score.provisional ? 'Provisional points' : 'Round points'}</Text><Text style={styles.score}>{formatScore(score.total)}</Text></View>
        {team.eliminatedRound && <Text style={styles.warning}>This team was eliminated in round {team.eliminatedRound}. Historical results remain available.</Text>}
        {score.issues.map((issue, i) => <Text key={i} style={styles.note}>{issue}</Text>)}
      </Card>
      <Card title="Starting lineup" note={lineupNote}>
        {rosterRows(team, lineup, editable)}
      </Card>
      <Card title={`${shared ? 'Shared bench' : 'Team bench'} · ${bench.length}${initialSpots && state.draft.status !== 'complete' ? ' of ' + initialSpots : ''}`}
        note={editable && !sharedClosed ? 'Only starters score. Tap Start to review a move before saving.' : 'Only starters count toward the team score.'}>
        {editable && sharedClosed && <Text style={styles.note}>Shared bench assignments closed at the first kickoff of this round.</Text>}
        {bench.length ? bench.map(player => {
          const locked = sharedClosed || playerStatus(state, player, now).locked;
          const canStart = editable && !locked && startOptions(state, team.id, team.lineup, player.id, now).length > 0;
          return <View key={player.id} style={styles.lineupRow}>
            <Pressable style={styles.flex} onPress={() => openSheet({ kind: 'player', playerId: player.id })} accessibilityRole="button">
              <Text style={styles.playerName}>{player.name}</Text>
              <Text style={styles.note}>{player.position} · {player.nflTeam}</Text>
              {rosterStatus(player)}
            </Pressable>
            {canStart ? <Button title="Start" secondary disabled={blocked} onPress={() =>
              openSheet({ kind: 'startPlayer', teamId: team.id, playerId: player.id, revision: state.revision })} />
              : editable && <Text style={styles.note}>{locked ? 'Locked' : 'No open move'}</Text>}
          </View>;
        })
          : <Text style={styles.note}>{initialSpots && state.draft.status !== 'complete'
            ? `Draft any position starting in round ${benchRound}.` : 'No reserves yet.'}</Text>}
      </Card>
    </ScrollView>;
  }
  function correctionDetails(matchup: Matchup) {
    const correction = matchup.correction;
    if (!state || !correction) return null;
    const correctedWinner = state.teams.find(value => value.id === correction.proposedWinnerTeamId)?.name;
    return <View style={styles.inset}>
      <Text style={styles.cardTitle}>{correction.status === 'applied' ? 'Correction applied' : correction.status === 'kept' ? 'Published result retained' : 'Correction needs review'}</Text>
      <Text style={styles.note}>{correction.reason}</Text>
      <Text style={styles.note}>Previously published → Corrected statistics</Text>
      {matchup.teamIds.map((id, index) => <View key={id} style={styles.between}>
        <Text style={[styles.note, styles.flex]}>{state.teams.find(value => value.id === id)?.name}</Text>
        <Text style={styles.playerName}>{formatScore(correction.previousScores[index])} → {formatScore(correction.proposedScores[index])}</Text>
      </View>)}
      <Text style={styles.note}>{correctedWinner ? `Corrected statistics favor ${correctedWinner}.` : 'The corrected statistics do not identify a winner.'}</Text>
      <Text style={styles.note}>{correction.status === 'applied' ? 'The published result above reflects this correction.' : 'The published winner and captured roster have not been automatically changed.'}</Text>
      {correction.windowClosesAt !== null && <Text style={styles.note}>Correction window: {correctionTime(correction.windowClosesAt)} · {correction.nextRoundStarted ? 'Next NFL round started' : 'Next NFL round not started'}</Text>}
      {correction.requiresLineupReview && <Text style={styles.warning}>Review affected next-round lineups. Players whose games started remain locked.</Text>}
      {correction.decisionReason && <Text style={styles.note}>Commissioner decision: {correction.decisionReason}</Text>}
      {correction.status === 'pending' && commissioner && <Button title="Review keeping published result" secondary disabled={blocked}
        onPress={() => { setReason(''); openSheet({ kind: 'keepPublished', matchupId: matchup.id, revision: state.revision }); }} />}
    </View>;
  }

  function showGame(game: BracketGame) {
    openSheet({ kind: 'game', round: game.round, number: game.number });
  }

  function matchups() {
    if (!state || !bracket) return null;
    const updates = bracket.flat().filter(({ matchup }) => matchup?.status === 'review' ||
      matchup?.correction?.requiresLineupReview || (commissioner && (matchup?.status === 'ready' || matchup?.status === 'tied')));
    return <PlayoffBracket rounds={bracket} viewerId={viewerId} onSelect={showGame}>
      {updates.length > 0 && <Card title="Results to review">
        {updates.map(game => <Button key={game.matchup!.id} secondary onPress={() => showGame(game)}
          title={gameTitle(game) + (game.matchup?.status === 'review' ? ' · Correction' :
            game.matchup?.correction?.requiresLineupReview ? ' · Check lineup' : ' · Settle')} />)}
      </Card>}
      {replayTools()}
    </PlayoffBracket>;
  }

  function gameDetails(game: BracketGame) {
    if (!state || !bracket) return null;
    const { matchup, round, number, scores } = game;
    const ready = state.draft.status === 'complete';
    const result = matchup && scores ? computeMatchup(state, matchup.id) : null;
    const published = matchup?.scoreAtSettlement;
    const corrected = result && published?.some((value, i) => Math.abs(value - result.scores[i]) > 0.001);
    const next = bracket[round]?.[Math.floor((number - 1) / 2)];
    const sibling = bracket[round - 1][(number - 1) ^ 1];
    const opponent = sibling?.teams.find(t => t?.id === sibling.winnerId);
    return <View style={styles.stack}>
      <Text accessibilityRole="header" style={styles.modalTitle}>{gameTitle(game)}</Text>
      {!matchup ? <View style={styles.stack}>
        <Text style={styles.bodyMuted}>This round opens once all {matchLabel(round - 1)} results are settled.</Text>
        {game.teams.map((side, i) => {
          const source = bracket[round - 2]?.[2 * (number - 1) + i];
          return <Card key={i} title={side?.name ?? sourceLabel(game, i)}>
            {source && <>
              {!side && <Text style={styles.body}>{source.teams.map((team, j) => team?.name ?? sourceLabel(source, j)).join(' vs. ')}</Text>}
              <Button title={'View ' + gameTitle(source)} secondary onPress={() => showGame(source)} />
            </>}
          </Card>;
        })}
      </View> : <>
        <Card>
          <View style={styles.between}>
            <Text style={styles.eyebrow}>{published ? 'PUBLISHED RESULT' : scores ? 'CURRENT STATISTICS' : ready ? 'PREGAME' : 'DRAFT PREVIEW'}</Text>
            {scores && <Pill active={matchup.status === 'settled'}>{matchup.status}</Pill>}
          </View>
          {game.teams.map((side, i) => side && <View key={side.id} style={styles.matchSide}>
            <View style={styles.flex}>
              <Text style={[styles.playerName, side.managerId === viewerId && styles.mine]}>{side.name}</Text>
              <Text style={styles.note}>{side.managerId === viewerId && 'Your team · '}{result ? `${result.survivingStarters[i]} starters still in the playoffs`
                : !ready ? draftNote(state, side) : `${Object.keys(side.lineups[String(round)] ?? {}).length} of ${SLOTS.length} starters set`}</Text>
            </View>
            {scores && <Text style={styles.score}>{formatScore(scores[i])}</Text>}
          </View>)}
          {!ready && (pooled || state.draft.status === 'lobby') &&
            <Text style={styles.bodyMuted}>{rosterPlan}. {pooled ? 'Each manager splits their pool into teams after the draft.' : 'Picks appear here during the draft.'}</Text>}
          {matchup.status === 'review' && <Text style={styles.warning}>A correction needs commissioner review. The published result stays in place.</Text>}
          {correctionDetails(matchup)}
          {corrected && result && !matchup.correction && <View style={styles.inset}>
            <Text style={styles.cardTitle}>Corrected statistics</Text>
            {game.teams.map((side, i) => side && <View style={styles.between} key={side.id}>
              <Text style={[styles.note, styles.flex]}>{side.name}</Text><Text style={styles.playerName}>{formatScore(result.scores[i])}</Text>
            </View>)}
            <Text style={styles.note}>The published winner and captured roster remain unchanged.</Text>
          </View>}
          {result?.issues.slice(0, 3).map((issue, i) => <Text style={styles.note} key={i}>{issue}</Text>)}
          {matchup.winnerTeamId && <View style={styles.stack}>
            <Text style={styles.bodyMuted}>{round === 4 ? 'Champion' : 'Winner'} · {state.teams.find(t => t.id === matchup.winnerTeamId)?.name} · {matchup.capturedPlayerIds.length} inherited players</Text>
            <Button title="View full new roster" secondary onPress={() => openSheet({ kind: 'roster', teamId: matchup.winnerTeamId!, matchupId: matchup.id })} />
          </View>}
          {commissioner && result && matchup.status !== 'settled' && matchup.status !== 'review' && result.status !== 'provisional' && <Button
            title="Review replay settlement" secondary disabled={blocked} onPress={() => { setReason(''); setManualWinner(result.winnerTeamId || ''); openSheet({ kind: 'settle', matchupId: matchup.id, revision: state.revision }); }} />}
        </Card>
        {!ready && !pooled && state.draft.status !== 'lobby' && game.teams.map(side => side &&
          <Card key={side.id} title={side.name}>
            {state.draft.picks.filter(pick => pick.teamId === side.id).map(({ playerId, round }) => {
              const pick = playerById.get(playerId ?? '');
              return pick && <Text key={pick.id} style={styles.body}>{pick.name} · {pick.position} · {pick.nflTeam}
                {round >= benchRound && (shared ? ' · Shared bench' : ' · Bench')}</Text>;
            })}
            {!side.playerIds.length && <Text style={styles.note}>Waiting for first pick</Text>}
          </Card>)}
        {ready && game.teams.map(side => {
          if (!side) return null;
          const lineup = settledLineup(state, side.id, round) ?? side.lineups[String(round)] ?? {};
          return <Card key={side.id} title={side.name}>
            {corrected && <Text style={styles.note}>Player points use corrected statistics.</Text>}
            {SLOTS.map(slot => {
              const starter = playerById.get(lineup[slot] ?? '');
              return <View key={slot} style={styles.bracketPlayer}>
                <Text style={styles.slot}>{slot}</Text>
                <View style={styles.flex}>
                  <Text style={styles.playerName}>{starter?.name ?? 'Empty slot'}</Text>
                  {starter && <Text style={styles.note}>{starter.position} · {starter.nflTeam}</Text>}
                </View>
                {starter && scores && <Text style={styles.playerName}>{formatScore(scorePlayer(state, starter.id, round).total)}</Text>}
              </View>;
            })}
          </Card>;
        })}
      </>}
      {next && <Card title={game.winnerId ? 'Next matchup' : 'Winner advances to'}>
        <Text style={styles.bodyMuted}>{opponent ? 'Against ' + opponent.name : 'Against the winner of ' + gameTitle(sibling)}</Text>
        <Button title={gameTitle(next)} secondary onPress={() => showGame(next)} />
      </Card>}
    </View>;
  }

  function sheetContent() {
    if (sheet?.kind === 'connection') return <View style={styles.stack}><Text style={styles.modalTitle}>Connect to your server</Text>
      <Text style={styles.bodyMuted}>On a phone, use the computer’s reachable address. The local API must be available to this device.</Text>
      <TextInput accessibilityLabel="API server address" style={styles.input} value={addressDraft} onChangeText={setAddressDraft} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Button title="Connect" onPress={() => {
        try { const url = new URL(addressDraft); if (!['http:', 'https:'].includes(url.protocol)) throw new Error(); setAddress(addressDraft.replace(/\/$/, '')); setSheet(null); }
        catch { setLocalError('Enter a valid http or https server address.'); }
      }} /></View>;
    if (!sheet || !state || !layout) return null;
    if (sheet.kind === 'schedule' || sheet.kind === 'early') {
      if (!commissioner || state.draft.status !== 'lobby' || state.revision !== sheet.revision) {
        return <Text style={styles.warning}>The draft room changed. Close this sheet to review the latest details.</Text>;
      }
      if (sheet.kind === 'early') return <View style={styles.stack}>
        <Text accessibilityLiveRegion="polite" style={styles.modalTitle}>{start?.allReady ? 'Everyone’s ready' : 'Start the draft early?'}</Text>
        {draftAt != null && <Text style={styles.playerName}>Scheduled for {localDraftTime(draftAt)}</Text>}
        <Text style={styles.bodyMuted}>{start?.issue ?? 'Starting now locks league setup and opens the first pick.'}</Text>
        <Button key={start?.allReady ? 'ready' : 'manual'} title={start?.allReady ? 'Start draft now' : 'Start now'} disabled={blocked || !start?.command} onPress={() => {
          if (start?.command) void run(start.command, sheet.revision).then(started => { if (started) setSheet(null); });
        }} />
        <Button title="Keep scheduled time" secondary disabled={pending} onPress={() => setSheet(null)} />
      </View>;
      const cutoff = draftScheduleCutoff(state);
      const result = readSchedule(sheet.value, now, cutoff, draftAt);
      return <View style={styles.stack}>
        <Text accessibilityRole="header" style={styles.modalTitle}>{draftAt != null ? 'Edit draft time' : 'Schedule draft'}</Text>
        {draftAt != null && <Text style={styles.note}>Currently set for {localDraftTime(draftAt)}</Text>}
        <DraftSchedule value={sheet.value} now={now} cutoff={cutoff}
          onChange={value => openSheet({ ...sheet, value })} />
        {result.at == null ? <Text style={styles.warning}>{result.error}</Text>
          : <Text accessibilityLiveRegion="polite" style={styles.playerName}>{localDraftTime(result.at)}</Text>}
        <Text style={styles.bodyMuted}>Everyone sees this in their own time zone. You’ll still need to start the draft manually.</Text>
        <Button title="Save draft time" disabled={blocked || result.at == null || result.at === draftAt} onPress={() => { void saveSchedule(false); }} />
        {draftAt != null && <Button title="Remove draft time" secondary disabled={blocked} onPress={() => { void saveSchedule(true); }} />}
      </View>;
    }
    if (sheet.kind === 'undo') {
      const { review } = sheet;
      if (state.revision !== review.revision || !reviewUndo(state, viewerId, now)) {
        return <Text style={styles.warning}>The draft changed. Review the latest board before undoing a pick.</Text>;
      }
      return <View style={styles.stack}>
        <Text accessibilityRole="header" style={styles.modalTitle}>Undo pick {pickLabel(review.pick, layout.width)}?</Text>
        {pickSummary(review.pick)}
        <Text style={styles.bodyMuted}>{review.pick.playerId && 'The player becomes available again. '}The draft stays paused. This turn starts over when you resume.</Text>
        <Text style={styles.playerName}>Reason for the league</Text>
        <TextInput accessibilityLabel="Reason for undoing the last pick" value={reason} onChangeText={setReason}
          style={styles.input} maxLength={160} placeholder="What happened?" placeholderTextColor={C.muted} multiline />
        <Text style={styles.note}>Visible on the draft board · {reason.length}/160</Text>
        <Button title="Undo latest pick" danger disabled={blocked || !undoCommand(state, viewerId, now, review, reason)}
          onPress={() => { void confirmUndo(); }} />
        <Button title="Keep pick" secondary disabled={pending} onPress={() => setSheet(null)} />
      </View>;
    }
    if (sheet.kind === 'game') {
      const game = bracket?.[sheet.round - 1]?.[sheet.number - 1];
      return game ? gameDetails(game) : <Text style={styles.note}>This matchup is unavailable.</Text>;
    }
    if (sheet.kind === 'teams') return <View style={styles.stack}><Text style={styles.modalTitle}>My teams</Text>{ownTeams.map(value => <Button key={value.id} title={value.name} secondary onPress={() => { setSelectedTeamId(value.id); setSheet(null); }} />)}</View>;
    if (sheet.kind === 'compare') {
      const first = playerById.get(sheet.firstId), second = playerById.get(sheet.secondId);
      if (!first || !second || !ratings || !wildCards) {
        return <Text style={styles.note}>The player pool changed. Close this sheet and choose two available players.</Text>;
      }
      return <View style={styles.stack}>
        <Text style={styles.modalTitle} accessibilityRole="header">Compare players</Text>
        <ComparePlayers players={[first, second]} state={state} ratings={ratings} matchups={wildCards}
          onView={playerId => openSheet({ kind: 'player', playerId })} />
        {state.draft.status !== 'complete' && <Button title={'Compare ' + first.name + ' with someone else'} secondary
          onPress={() => startComparison(first)} />}
      </View>;
    }
    if (sheet.kind === 'player') {
      const player = playerById.get(sheet.playerId);
      if (!player) return <Text style={styles.note}>This player left the draft pool.</Text>;
      const researching = tab === 'Draft' && state.draft.status !== 'complete';
      const picked = state.draft.picks.some(value => value.playerId === player.id), score = scorePlayer(state, player.id);
      const target = currentTeam?.managerId === viewerId ? currentTeam : pooling ? team : null;
      const issue = !picked && target ? draftPickIssue(state, target, player) : null;
      const reserve = shared ? state.managers.find(m => m.id === viewerId)?.benchPlayerIds.includes(player.id)
        : team?.playerIds.includes(player.id) && !Object.values(team.lineup).includes(player.id);
      return <View style={styles.stack}><Pill>{player.position} · {player.nflTeam}</Pill><Text style={styles.modalTitle}>{player.name}</Text>
        {reserve && <Text style={styles.note}>Bench · This player’s points do not count toward the team score.</Text>}
        <Text style={styles.bodyMuted}>{state.fixture ? 'Sample rank' : 'Draft rank'} {player.rank}{state.draft.status === 'complete' && ' · ' + formatScore(score.total) + ' round points'}</Text>
        {ratings && <DraftRateDetails player={player} ratings={ratings}>
          {researching && state.nfl && <DraftOutlook player={player} rules={state.rules} match={wildCards?.get(player.nflTeam)} />}
        </DraftRateDetails>}
        {!researching && score.parts.map((part, index) => <View key={index} style={styles.between}><Text style={styles.body}>{part.label}</Text><Text style={styles.body}>{formatScore(part.points)}</Text></View>)}
        {!researching && score.issues.map((issue, index) => <Text key={index} style={styles.note}>{issue}</Text>)}
        {!picked && currentTeam && <Card title="Pick destination"><Text style={styles.playerName}>{destinationName}</Text>
          {benchTurn && <Text style={styles.note}>Any position. Only starters score.</Text>}
        </Card>}
        {!picked && issue && <Text style={styles.warning}>{issue}</Text>}
        {!picked && pickTimer({ title: currentTeam?.managerId !== viewerId ? 'Waiting for your turn'
          : pooled ? 'Draft to my pool' : benchTurn && shared ? 'Draft to shared bench' : `Draft for ${currentTeam.name}`,
          disabled: blocked || !!issue || state.draft.status !== 'running' || currentTeam?.managerId !== viewerId, onPress: () => pickConfirmation(player) })}
        {!picked && team && <Button title={`${queueIds.includes(player.id) ? 'Remove from queue' : 'Queue'} · ${pooled ? 'My pool' : team.name}`}
          secondary disabled={blocked || state.draft.status === 'complete' || (pooled && !!issue && !spots && !queueIds.includes(player.id))} onPress={() => { void toggleQueue(player.id); }} />}
        {researching && <Button title="Compare players" secondary onPress={() => startComparison(player)} />}
        {picked && <Text style={styles.note}>Already drafted · {state.draft.picks.find(value => value.playerId === player.id)?.source}</Text>}
      </View>;
    }
    if (sheet.kind === 'confirm') {
      const player = playerById.get(sheet.playerId), destination = state.teams.find(value => value.id === sheet.teamId), stale = state.revision !== sheet.revision;
      const warning = player && draftWarning(player, wildCards?.get(player.nflTeam));
      return <View style={styles.stack}><Text style={styles.eyebrow}>CONFIRM YOUR PICK</Text><Text style={styles.modalTitle}>{player?.name}</Text><Pill>{player?.position} · {player?.nflTeam}</Pill>
        <View style={styles.destination}><Text style={styles.note}>DRAFTING FOR</Text>
          <Text style={styles.heroSmall}>{destination && draftDestination(state, destination, Math.floor(sheet.pickIndex / layout.width) + 1)}</Text>
        </View>
        {!!warning && <Text style={styles.warning}>{warning}</Text>}
        {!pooled && !(shared && benchTurn) && team?.id !== sheet.teamId && <Text style={styles.note}>You are viewing {team?.name}. This pick belongs to {destination?.name}.</Text>}
        {stale && <Text style={styles.warning}>The league changed while you reviewed. Check the current player and destination before confirming again.</Text>}
        {state.draft.picks.length === sheet.pickIndex && currentTeam?.id === sheet.teamId
          ? pickTimer({ title: pending ? 'Submitting…' : 'Confirm pick', disabled: blocked || stale || state.draft.status !== 'running', onPress: () => { void confirmDraft(); } })
          : <Text style={styles.note}>This turn has ended.</Text>}
        <Button title="Review current player" secondary onPress={() => openSheet({ kind: 'player', playerId: sheet.playerId })} />
      </View>;
    }
    if (sheet.kind === 'queue') {
      const queue = queueIds;
      if (state.draft.status === 'complete') return <Text style={styles.note}>The draft is complete.</Text>;
      return <View style={styles.stack}><Text style={styles.modalTitle}>Queue · {pooled ? 'My pool' : team?.name}</Text>
        <Text style={styles.note}>{pooled ? 'These priorities apply to all your picks. Autopick skips players who no longer fit.' : 'This queue belongs to the viewed team.'}</Text>
        {queue.map((id, index) => { const player = playerById.get(id); return <View key={id} style={styles.queueRow}>
          <Text style={styles.rank}>{index + 1}</Text><View style={styles.flex}><Text style={styles.playerName}>{player?.name}</Text><Text style={styles.note}>{player?.position} · {player?.nflTeam}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Move ${player?.name} up`} disabled={blocked || index === 0} style={styles.iconButton} onPress={() => { void reorderQueue(index, -1); }}><Text>↑</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Move ${player?.name} down`} disabled={blocked || index === queue.length - 1} style={styles.iconButton} onPress={() => { void reorderQueue(index, 1); }}><Text>↓</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${player?.name} from queue`} disabled={blocked} style={styles.iconButton} onPress={() => { void toggleQueue(id); }}><Text>×</Text></Pressable>
        </View>; })}
        {!queue.length && <Text style={styles.empty}>Your queue is empty. Add players from their detail sheet.</Text>}
      </View>;
    }
    if (sheet.kind === 'swap') {
      const from = ownTeams.find(t => t.id === sheet.teamId);
      if (!from || !arrangement) return <Text style={styles.warning}>The team assignment window has closed.</Text>;
      if (sheet.revision !== state.revision) return <View style={styles.stack}>
        <Text style={styles.warning}>The league changed. Review your saved teams before swapping again.</Text>
        <Button title="Review teams" onPress={() => setSheet(null)} />
      </View>;
      const outgoing = sheet.playerId && playerById.get(sheet.playerId);
      const options = outgoing ? poolSwaps(state, viewerId, now, outgoing.id) : [];
      const selected = options.find(option => option.player.id === sheet.replacementId);
      if (outgoing && selected) return <View style={styles.stack}>
        <Text style={styles.modalTitle}>Confirm swap</Text>
        <Card title={from.name}><Text style={styles.body}>Gets {selected.player.name} · {selected.incomingSlot}</Text></Card>
        <Card title={selected.team.name}><Text style={styles.body}>Gets {outgoing.name} · {selected.outgoingSlot}</Text></Card>
        <Text style={styles.note}>Both teams will have six starters. Your other lineups stay the same.</Text>
        <Button title="Save swap" disabled={blocked} onPress={() => {
          void run(selected.command, sheet.revision).then(saved => { if (saved) setSheet(null); });
        }} />
        <Button title="Back" secondary disabled={pending} onPress={() => openSheet({ ...sheet, replacementId: undefined })} />
      </View>;
      return <View style={styles.stack}>
        <Text style={styles.modalTitle}>{outgoing ? `Swap ${outgoing.name} for…` : `Swap from ${from.name}`}</Text>
        {outgoing ? <>
          <Text style={styles.bodyMuted}>Only players who fit both lineups are shown.</Text>
          <Button title="Choose a different player" secondary onPress={() => openSheet({ ...sheet, playerId: undefined })} />
          {!options.length && <Text style={styles.note}>No eligible swaps for this player.</Text>}
          {options.map(({ player, team }) => <Button key={player.id} secondary
            title={`${player.name} · ${player.position} · ${team.name}${Object.values(team.lineup).includes(player.id) ? '' : ' · Bench'}`}
            onPress={() => openSheet({ ...sheet, replacementId: player.id })} />)}
        </> : from.playerIds.map(id => {
          const player = playerById.get(id)!;
          return <Button key={id} title={`${player.name} · ${player.position} · ${player.nflTeam}${Object.values(from.lineup).includes(id) ? '' : ' · Bench'}`} secondary
            onPress={() => openSheet({ ...sheet, playerId: id })} />;
        })}
      </View>;
    }
    if (sheet.kind === 'board' && state.draft.status === 'lobby') return <View style={styles.stack}>
      <Text style={styles.modalTitle} accessibilityRole="header">Draft order</Text>
      <DraftOrder state={state} viewerId={viewerId} blocked={blocked} onSave={(command, revision) => {
        void run(command, revision).then(saved => { if (saved) setSheet(null); });
      }} />
    </View>;
    if (sheet.kind === 'board') {
      const undos = state.audit.filter(event => event.type === 'draft.undo').reverse();
      return <View style={styles.stack}>
        <Text accessibilityRole="header" style={styles.modalTitle}>Draft board</Text>
        <Text style={styles.note}>{draftSummary} · {state.draft.picks.length} of {draftPickCount(state)} picks</Text>
        {undos.length > 0 && <Card title="Pick corrections">{undos.map(event => <View key={event.id} style={styles.activityRow}>
          <Text style={styles.body}>{event.summary}</Text>
          <Text style={styles.note}>{state.managers.find(m => m.id === event.actorId)?.name ?? 'Commissioner'} · {localDraftTime(event.at)}</Text>
        </View>)}</Card>}
        <View>{state.draft.picks.slice().reverse().map(pickSummary)}</View>
        {!state.draft.picks.length && <Text style={styles.empty}>No accepted picks yet.</Text>}
      </View>;
    }
    if (sheet.kind === 'startPlayer') {
      const source = ownTeams.find(t => t.id === sheet.teamId);
      const player = playerById.get(sheet.playerId);
      if (!source || !player || sheet.revision !== state.revision) {
        return <Text style={styles.warning}>The league changed. Close this sheet to review your latest lineup.</Text>;
      }
      const options = startOptions(state, source.id, source.lineup, player.id, now);
      const { selected } = sheet;
      const available = options.length > 0 && (!selected || !!startCommand(state, viewerId, now, sheet));
      if (!available) return <Text style={styles.warning}>This move is no longer available. Check which players have locked.</Text>;
      return <View style={styles.stack}>
        <View>
          <Text style={styles.eyebrow}>{source.name} · {matchLabel(state.round)}</Text>
          <Text style={styles.modalTitle}>Start {player.name}{selected ? '?' : ''}</Text>
          <Text style={styles.bodyMuted}>{player.position} · {player.nflTeam}</Text>
          {rosterStatus(player)}
        </View>
        {selected ? <>
          <View style={styles.inset}>
            <Text style={styles.playerName}>{player.name} → {selected.slot}</Text>
            {selected.moves.map(move => <Text key={move.from} style={styles.body}>{move.player.name} · {move.from} → {move.to}</Text>)}
            {selected.sit && <Text style={styles.body}>{selected.sit.name} → {shared ? 'Shared bench' : 'Bench'}</Text>}
          </View>
          {shared && <Text style={styles.note}>A shared reserve can start on only one of your teams at a time.</Text>}
          <Button title="Save lineup" disabled={blocked} onPress={() => { void confirmStartPlayer(); }} />
          <Button title="Review other moves" secondary disabled={pending} onPress={() => openSheet({ ...sheet, selected: undefined })} />
        </> : <>
          <Text style={styles.bodyMuted}>Choose a move to review before saving.</Text>
          {options.map(option => <Pressable key={option.destination} accessibilityRole="button"
            style={styles.choice} onPress={() => openSheet({ ...sheet, selected: option })}>
            <Text style={styles.playerName}>{option.sit ? 'Sit ' + option.sit.name : 'Fill empty ' + option.destination}</Text>
            {option.sit && rosterStatus(option.sit)}
            <Text style={styles.link}>Start at {option.slot}{option.moves.length ? ' · Moves ' + option.moves.map(m => m.player.name).join(', ') : ''}</Text>
          </Pressable>)}
        </>}
      </View>;
    }
    if (sheet.kind === 'lineup') {
      const source = state.teams.find(value => value.id === sheet.teamId); if (!source) return null;
      if (hasPublishedResult(state, source.id, state.round)) {
        return <Text style={styles.warning}>This matchup has settled. The lineup is locked for this round.</Text>;
      }
      const stale = state.revision !== sheet.revision;
      const sharedIds = shared && !sharedBenchClosed(state, now) ? state.managers.find(value => value.id === source.managerId)?.benchPlayerIds || [] : [];
      const candidateIds = [...new Set([...source.playerIds, ...sharedIds])];
      const candidates: (Player | undefined)[] = [undefined, ...candidateIds.map(id => playerById.get(id)).filter((p): p is Player => Boolean(p))];
      return <View style={styles.stack}><Text style={styles.eyebrow}>{source.name}</Text><Text style={styles.modalTitle}>Choose {sheet.slot}</Text>
        {stale && <><Text style={styles.warning}>The league changed. Refresh these choices before changing the lineup.</Text><Button title="Review updated choices" secondary onPress={() => openSheet({ ...sheet, revision: state.revision })} /></>}
        {candidates.map(player => {
          const lineup = { ...source.lineup }; if (player) lineup[sheet.slot] = player.id; else delete lineup[sheet.slot];
          const valid = canAssignLineup(state, source.id, lineup, now);
          return <Pressable key={player?.id || 'empty'} accessibilityRole="button" disabled={blocked || stale || !valid.ok}
            style={[styles.choice, (!valid.ok || stale) && { opacity: 0.45 }]} onPress={() => { void setLineup(player?.id); }}>
            <Text style={styles.playerName}>{player?.name || 'Leave empty'}</Text><Text style={styles.note}>{player ? `${player.position} · ${player.nflTeam}` : 'No starter in this slot'}{!valid.ok ? ` · ${valid.error}` : ''}</Text>
            {player && rosterStatus(player)}
          </Pressable>;
        })}
      </View>;
    }
    if (sheet.kind === 'roster') {
      const source = state.teams.find(value => value.id === sheet.teamId);
      const matchup = state.matchups.find(value => value.id === sheet.matchupId);
      if (!source || !matchup) return <Text style={styles.warning}>This historical roster record is unavailable.</Text>;
      const receipt = getCaptureReceipt(matchup, source.id);
      if (receipt.kind === 'winner-changed') return <View style={styles.stack}>
        <Text style={styles.modalTitle}>The published winner changed</Text>
        <Text style={styles.bodyMuted}>Review the current published capture rather than the earlier winner’s roster.</Text>
        <Button title="View current published roster" onPress={() => openSheet({ kind: 'roster', teamId: receipt.winnerTeamId, matchupId: matchup.id })} />
      </View>;
      if (receipt.kind === 'unavailable') return <View style={styles.stack}>
        <Text style={styles.modalTitle}>{source.name}</Text>
        <Text style={styles.warning}>The settlement roster receipt is unavailable in this record. Today’s roster cannot reconstruct that past capture.</Text>
      </View>;
      const shared = state.rules.benchAllocation === 'manager';
      const before = new Set(receipt.beforeIds);
      function receiptRows(ids: string[], inherited: boolean) {
        return ids.map(id => { const player = playerById.get(id); return <View key={id} style={styles.lineupRow}>
          <Pill>{player?.position || 'Unknown'}</Pill><View style={styles.flex}>
            <Text style={styles.playerName}>{player?.name || 'Unknown historical player'}</Text>
            <Text style={styles.note}>{player?.nflTeam || 'Source unavailable'} · {inherited ? 'Inherited at this win' : 'Rostered before this win'}</Text>
          </View>
        </View>; });
      }
      return <View style={styles.stack}>
        <Text style={styles.modalTitle}>{source.name}</Text>
        <Text style={styles.note}>Round {matchup.round} capture receipt · {receipt.allIds.length} players · Natural positions</Text>
        <Text style={styles.bodyMuted}>This receipt preserves the roster at that win. Later captures or eliminations do not rewrite it.</Text>
        <Text style={styles.cardTitle}>Winning team before capture</Text>
        {receiptRows(receipt.beforeIds, false)}
        <Text style={styles.cardTitle}>{shared ? 'Inherited manager-shared reserves' : 'Inherited team players'}</Text>
        {receiptRows(receipt.capturedIds.filter(id => !before.has(id)), true)}
        {source.managerId === viewerId && source.eliminatedRound === null && <Button title="Open current lineup"
          onPress={() => { setSelectedTeamId(source.id); setTab('Team'); setSheet(null); }} />}
      </View>;
    }
    if (sheet.kind === 'keepPublished') {
      const matchup = state.matchups.find(value => value.id === sheet.matchupId);
      if (!matchup) return null;
      const stale = state.revision !== sheet.revision;
      const winner = state.teams.find(value => value.id === matchup.winnerTeamId)?.name || 'No published winner';
      return <View style={styles.stack}>
        <Text style={styles.eyebrow}>COMMISSIONER REVIEW</Text><Text style={styles.modalTitle}>Keep the published result</Text>
        <Text style={styles.bodyMuted}>{winner} remains the published winner. The existing captured roster will be retained, and this decision will be recorded.</Text>
        <TextInput accessibilityLabel="Correction decision reason" multiline style={[styles.input, { minHeight: 90, textAlignVertical: 'top' }]}
          placeholder="Reason for keeping the published result" placeholderTextColor={C.muted} value={reason} onChangeText={setReason} />
        {stale && <Text style={styles.warning}>The league changed. Close and review the latest correction.</Text>}
        <Button title="Record decision" disabled={blocked || stale || !reason.trim() || matchup.correction?.status !== 'pending'} onPress={() => {
          void run({ type: 'matchup.keepPublished', matchupId: matchup.id, reason: reason.trim() }, sheet.revision).then(ok => { if (ok) setSheet(null); });
        }} />
      </View>;
    }
    if (sheet.kind === 'settle') {
      const matchup = state.matchups.find(value => value.id === sheet.matchupId); if (!matchup) return null;
      const result = computeMatchup(state, matchup.id), stale = state.revision !== sheet.revision;
      return <View style={styles.stack}><Text style={styles.eyebrow}>LOCAL REPLAY DECISION</Text><Text style={styles.modalTitle}>Review advancement</Text>
        <Text style={styles.bodyMuted}>Settlement transfers the losing team’s configured roster. Automatic corrections stop when the configured window closes or the next NFL round starts.</Text>
        {matchup.teamIds.map(id => <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected: manualWinner === id }}
          disabled={Boolean(result.winnerTeamId) || stale} onPress={() => setManualWinner(id)} style={[styles.choice, manualWinner === id && styles.teamChipActive]}>
          <Text style={styles.playerName}>{state.teams.find(value => value.id === id)?.name}</Text>
          <Text style={styles.note}>{id === result.winnerTeamId ? 'Computed winner' : result.winnerTeamId ? 'Defeated team' : 'Select only after reviewing the unresolved tie'}</Text>
        </Pressable>)}
        <TextInput accessibilityLabel="Settlement reason" multiline style={[styles.input, { minHeight: 90, textAlignVertical: 'top' }]}
          placeholder="Reason for this replay decision" placeholderTextColor={C.muted} value={reason} onChangeText={setReason} />
        {stale && <Text style={styles.warning}>The result changed. Close and review the current matchup.</Text>}
        <Button title="Settle replay result" disabled={blocked || stale || !manualWinner || !reason.trim()} onPress={() => {
          void run({ type: 'matchup.settle', matchupId: matchup.id, winnerTeamId: manualWinner, reason: reason.trim() }, sheet.revision).then(ok => { if (ok) setSheet(null); });
        }} />
      </View>;
    }
    return null;
  }

  return <SafeAreaView style={styles.safe} edges={['top']}>
    <View style={styles.header}><View style={styles.brand}><View style={styles.brandMark}><Text style={styles.brandLetter}>h</Text></View><Text style={styles.brandName}>howieszn</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Connection settings" onPress={() => { setAddressDraft(address); openSheet({ kind: 'connection' }); }}><Text style={[styles.connection, { color: status === 'connected' ? C.green : C.warning }]}>{status}</Text></Pressable>
    </View>
    <View style={styles.preview}><Text style={styles.previewText}>{state?.nfl ? state.nfl.season + ' NFL · ' + (state.nfl.projected ? 'Projected field' : 'Playoff field') : 'LOCAL PREVIEW · Fixture sports data · No live NFL feed'}</Text></View>
    {!sheet && uncertainPrompt()}
    {(error || localError) && !sheet && !uncertainCommand && <View style={styles.errorBanner}><Text style={styles.errorText}>{localError || error?.message}</Text><Pressable accessibilityRole="button" onPress={() => { setLocalError(''); void refresh().catch(() => {}); }}><Text style={styles.link}>Refresh</Text></Pressable></View>}
    {loading && !state ? <View style={styles.center}><ActivityIndicator color={C.green} /><Text style={styles.bodyMuted}>Connecting to your league…</Text></View>
      : !state ? <View style={[styles.center, styles.content]}><Text style={styles.heroSmall}>Your league is a connection away.</Text><Text style={styles.bodyMuted}>Start the local API, then connect this device to its reachable address.</Text><Button title="Connection settings" onPress={() => openSheet({ kind: 'connection' })} /><Button title="Retry" secondary onPress={() => { void refresh().catch(() => {}); }} /></View>
      : <View style={styles.flex}>{tab === 'League' ? home() : tab === 'Draft' ? draft() : tab === 'Team' ? teamScreen() : matchups()}</View>}
    <SafeAreaView edges={['bottom']} style={styles.tabSafe}><View style={styles.tabs}>{TABS.map(value => <Pressable key={value} accessibilityRole="tab"
      accessibilityState={{ selected: tab === value }} onPress={() => setTab(value)} style={[styles.tab, tab === value && styles.tabSelected]}><Text style={[styles.tabText, tab === value && { color: C.green }]}>{value}</Text></Pressable>)}</View></SafeAreaView>
    <Modal visible={Boolean(sheet)} animationType="slide" transparent onRequestClose={() => setSheet(null)}>
      <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <SafeAreaView edges={['bottom']} style={styles.modalCard}><View style={styles.modalHeader}><Text style={styles.eyebrow}>{state?.name || 'HOWIESZN PREVIEW'}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close sheet" onPress={() => setSheet(null)} style={styles.close}><Text style={styles.link}>Close</Text></Pressable></View>
          {(sheet?.kind === 'queue' || sheet?.kind === 'board' || sheet?.kind === 'compare') && pickTimer()}
          {uncertainPrompt()}
          {localError && !uncertainCommand && <Text accessibilityRole="alert" style={styles.modalError}>{localError}</Text>}
          <ScrollView key={sheet?.kind === 'game' ? sheet.round + '-' + sheet.number :
            sheet?.kind === 'startPlayer' && sheet.selected ? 'reviewPlayer' : sheet?.kind}
            keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalContent}>{sheetContent()}</ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.paper }, flex: { flex: 1 },
  header: { paddingHorizontal: 20, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: C.line },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 }, brandMark: { width: 30, height: 30, borderRadius: 8, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  brandLetter: { color: C.lime, fontSize: 21, fontWeight: '800' }, brandName: { fontSize: 19, fontWeight: '800', color: C.ink, letterSpacing: -0.6 }, connection: { fontSize: 12, fontWeight: '600', paddingVertical: 8 },
  preview: { backgroundColor: '#e9ede5', paddingHorizontal: 16, paddingVertical: 8 }, previewText: { color: C.muted, fontSize: 10, textAlign: 'center', letterSpacing: 0.3 },
  content: { padding: 18, gap: 16, paddingBottom: 28 }, stack: { gap: 14 }, card: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 18, gap: 12 },
  cardTitle: { fontSize: 17, fontWeight: '600', color: C.ink }, sectionTitle: { fontSize: 18, fontWeight: '600', color: C.ink }, hero: { color: C.ink, fontSize: 34, lineHeight: 38, fontWeight: '600', letterSpacing: -1 },
  heroSmall: { color: C.ink, fontSize: 27, lineHeight: 31, fontWeight: '600', letterSpacing: -0.7 }, eyebrow: { fontSize: 10, letterSpacing: 1.4, fontWeight: '700', color: C.green, marginBottom: 6 },
  body: { color: C.ink, fontSize: 14, lineHeight: 21 }, bodyMuted: { color: C.muted, fontSize: 14, lineHeight: 21 }, note: { color: C.muted, fontSize: 11, lineHeight: 16 }, muted: { color: C.muted },
  chipRow: { flexDirection: 'row', gap: 7, flexWrap: 'nowrap' }, pill: { backgroundColor: '#eff3e9', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6, alignSelf: 'flex-start' }, pillText: { color: C.ink, fontSize: 11, fontWeight: '500' },
  button: { backgroundColor: C.green, minHeight: 46, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: C.green },
  secondaryButton: { backgroundColor: C.white, borderColor: C.line }, buttonText: { color: C.white, fontSize: 13, fontWeight: '600', textAlign: 'center' }, link: { color: C.green, fontWeight: '600', fontSize: 12 },
  input: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line, color: C.ink, borderRadius: 10, paddingHorizontal: 13, paddingVertical: 12, minHeight: 46, fontSize: 14 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, score: { color: C.ink, fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  clock: { backgroundColor: '#eaf2df', paddingHorizontal: 18, paddingVertical: 9 },
  clockOption: { minWidth: 44, minHeight: 44, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  step: { fontSize: 20, fontWeight: '600', color: C.green },
  boardRank: { color: C.muted, minWidth: 36, fontSize: 11, fontVariant: ['tabular-nums'] },
  rowButtons: { gap: 8, flexDirection: 'row', flexWrap: 'wrap' }, teamSelector: { gap: 5 }, teamChip: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 9 },
  teamChipActive: { backgroundColor: '#eaf2df', borderColor: C.green }, teamChipText: { color: C.ink, fontSize: 12, fontWeight: '600' }, filterChip: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10 },
  rank: { color: C.muted, fontSize: 11, minWidth: 23 }, playerName: { fontSize: 14, lineHeight: 20, color: C.ink, fontWeight: '600' },
  lineupRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13, borderBottomWidth: 1, borderColor: C.line }, slot: { color: C.muted, width: 45, fontSize: 10, fontWeight: '600' },
  mine: { color: C.green }, bracketPlayer: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  matchSide: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderColor: C.line }, warning: { fontSize: 12, lineHeight: 18, color: C.warning, backgroundColor: '#fbf2df', padding: 12, borderRadius: 8 },
  activityRow: { gap: 3, paddingVertical: 9, borderBottomWidth: 1, borderColor: C.line }, disclosure: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 28 },
  empty: { color: C.muted, fontSize: 13, lineHeight: 20, paddingVertical: 20 }, center: { flex: 1, alignItems: 'stretch', justifyContent: 'center', gap: 16, padding: 24 },
  tabSafe: { backgroundColor: C.white, borderTopWidth: 1, borderColor: C.line }, tabs: { flexDirection: 'row', padding: 8, gap: 5 }, tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 45, borderRadius: 9 }, tabSelected: { backgroundColor: '#edf4e4' }, tabText: { fontSize: 12, color: C.muted, fontWeight: '600' },
  modalBackdrop: { flex: 1, backgroundColor: '#14241c77', justifyContent: 'flex-end' }, modalCard: { maxHeight: '92%', backgroundColor: C.paper, borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 15, paddingBottom: 10, borderBottomWidth: 1, borderColor: C.line }, close: { minHeight: 38, minWidth: 48, justifyContent: 'center', alignItems: 'flex-end' }, modalContent: { padding: 20, gap: 14, paddingBottom: 28 },
  modalTitle: { color: C.ink, fontWeight: '600', fontSize: 27, lineHeight: 31, letterSpacing: -0.6 }, destination: { backgroundColor: '#eaf2df', padding: 18, borderRadius: 13, gap: 5 },
  choice: { borderWidth: 1, borderColor: C.line, borderRadius: 11, backgroundColor: C.white, padding: 14, gap: 4 }, queueRow: { flexDirection: 'row', gap: 7, alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line },
  iconButton: { width: 34, height: 40, borderWidth: 1, borderColor: C.line, backgroundColor: C.white, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  inset: { backgroundColor: '#f0f3ea', borderRadius: 10, padding: 13, gap: 10 },
  caution: { color: C.warning, fontWeight: '600' },
  errorBanner: { backgroundColor: '#faeae5', paddingHorizontal: 18, paddingVertical: 10, gap: 7 }, errorText: { color: C.danger, fontSize: 12, lineHeight: 18 }, modalError: { color: C.danger, fontSize: 12, lineHeight: 18, marginHorizontal: 20, marginTop: 10 },
});
