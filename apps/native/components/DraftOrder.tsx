import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { draftLayout, draftOrderIssue, type Command, type LeagueState } from '@howieszn/domain';
import { tokens } from '@howieszn/tokens';
import { draftSettings, moveSeat, orderCommand, previewDraft, readDraftSeats } from './draftSeats';

const C = tokens.colors;
const modes = { team: 'Team bench', manager: 'Shared bench', pool: 'Draft pool' };
const styles = { snake: 'Snake', linear: 'Linear' };

function Choices<T extends string>({ title, labels, selected, onChange, blocked }: {
  title: string; labels: Record<T, string>; selected: T; onChange: (id: T) => void; blocked: boolean;
}) {
  return <View style={s.section}>
    <Text style={s.heading}>{title}</Text>
    <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel={title}>
      {(Object.keys(labels) as T[]).map(id => <Pressable key={id} accessibilityRole="radio"
        accessibilityState={{ checked: id === selected, disabled: blocked }} disabled={blocked}
        onPress={() => onChange(id)} style={[s.button, s.choice, selected === id && s.selected]}>
        <Text style={[s.label, selected === id && s.white]}>{labels[id]}</Text>
      </Pressable>)}
    </View>
  </View>;
}

export function DraftOrder({ state, viewerId, blocked, onSave }: {
  state: LeagueState; viewerId: string; blocked: boolean;
  onSave: (command: Extract<Command, { type: 'league.configure' }>, revision: number) => void;
}) {
  // Keep edits private until the commissioner saves the complete order.
  const [edit, setEdit] = useState<ReturnType<typeof draftSettings> & { revision: number }>();
  const editable = state.managers.some(m => m.id === viewerId && m.commissioner);
  const saved = draftSettings(state);
  const settings = edit ?? saved;
  const { style, mode, order } = settings;
  const update = (change: Partial<typeof saved>) => {
    const next = { ...settings, ...change };
    setEdit(orderCommand(state, next) ? { ...next, revision: state.revision } : undefined);
  };
  if (edit && edit.revision !== state.revision) return <View style={s.section}>
    <Text accessibilityRole="alert" style={s.body}>The league changed during this edit. Reload the latest order before making changes.</Text>
    <Pressable accessibilityRole="button" style={s.button} onPress={() => setEdit(undefined)}>
      <Text style={s.label}>Reload draft order</Text>
    </Pressable>
  </View>;
  const preview = previewDraft(state, settings);
  const { rounds, width, managerRounds } = draftLayout(preview);
  const issue = draftOrderIssue(order, state.teams, state.managers);
  const rows = readDraftSeats(preview, viewerId);
  const save = orderCommand(state, settings);
  const modeNote = mode === 'pool' ? 'Draft one pool per manager. Split it into teams before kickoff.'
    : mode === 'manager' ? 'Rotate through your teams, one per round. Reserves go to your shared bench.'
    : 'Each team drafts its own starters and bench.';
  return <View style={s.stack}>
    {editable ? <>
      <Choices title="Roster format" labels={modes} selected={mode} blocked={blocked} onChange={mode => update({ mode })} />
      <Text style={s.body}>{modeNote}</Text>
      <Choices title="Draft style" labels={styles} selected={style} blocked={blocked} onChange={style => update({ style })} />
    </> : <Text style={s.heading}>{modes[mode]} · {styles[style]}</Text>}
    <View accessibilityLiveRegion="polite" style={s.summary}>
      <Text style={s.heading}>{rounds} rounds · {width} picks per round</Text>
      <Text style={s.body}>One pick per {managerRounds ? 'manager' : 'team'} each round. {style === 'snake'
        ? 'The order reverses each round.' : 'The order stays the same each round.'}</Text>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Text style={s.heading}>Round 1 · 1 → {width}</Text>
        <Text style={s.heading}>Round 2 · {style === 'snake' ? width + ' → 1' : '1 → ' + width}</Text>
      </View>
    </View>
    {issue ? <Text accessibilityRole="alert" style={s.body}>{issue}</Text> : <View>
      <Text style={s.heading}>{managerRounds ? 'Manager order' : 'Team order'}</Text>
      {editable && <Text style={s.body}>Use the arrows to move a seat. Save below to share your changes.</Text>}
      {rows.map(({ seat, team, label, mine }, index) => <View key={team?.id ?? seat} style={[s.row, s.seat]}>
        <Text style={s.number}>{seat}</Text>
        <Text style={[s.name, mine && s.mine]}>{label}{mine && ' · You'}</Text>
        {editable && ([-1, 1] as const).map(delta => {
          const disabled = blocked || !rows[index + delta];
          return <Pressable key={delta} accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
            accessibilityLabel={'Move ' + label + (delta < 0 ? ' up' : ' down')}
            style={[s.button, disabled && s.disabled]} onPress={() => update({ order: moveSeat(preview, index, index + delta) })}>
            <Text style={s.arrow}>{delta < 0 ? '↑' : '↓'}</Text>
          </Pressable>;
        })}
      </View>)}
    </View>}
    {editable && <>
      {state.managers.length < 16 && (saved.mode === 'pool') !== (mode === 'pool') && <Text style={s.body}>{mode === 'pool'
        ? 'Saving combines each manager’s team queues into one private queue.'
        : 'Saving copies each manager’s pool queue to each of their teams.'}</Text>}
      <Pressable accessibilityRole="button" disabled={blocked || !save} accessibilityState={{ disabled: blocked || !save }}
        style={[s.button, s.selected, (blocked || !save) && s.disabled]}
        onPress={() => save && onSave(save, state.revision)}>
        <Text style={[s.label, s.white]}>Save draft order</Text>
      </Pressable>
    </>}
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 14 }, section: { gap: 8 }, row: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  heading: { color: C.ink, fontSize: 14, fontWeight: '600' },
  body: { color: C.muted, fontSize: 13, lineHeight: 19 },
  summary: { backgroundColor: '#eaf2df', borderRadius: 10, gap: 6, padding: 12 },
  button: { minHeight: 44, minWidth: 44, borderRadius: 9, borderWidth: 1, borderColor: C.line,
    alignItems: 'center', justifyContent: 'center', backgroundColor: C.white },
  choice: { flex: 1, alignSelf: 'stretch', paddingVertical: 6, paddingHorizontal: 3 },
  selected: { backgroundColor: C.green, borderColor: C.green },
  label: { color: C.ink, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  seat: { paddingVertical: 7, minHeight: 46, borderBottomWidth: 1, borderColor: C.line },
  number: { color: C.muted, minWidth: 22, fontVariant: ['tabular-nums'] },
  name: { flex: 1, color: C.ink, fontSize: 14, lineHeight: 19, fontWeight: '600' },
  mine: { color: C.green }, arrow: { color: C.green, fontSize: 19 },
  white: { color: C.white }, disabled: { opacity: 0.35 },
});
