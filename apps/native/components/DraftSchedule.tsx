import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { tokens } from '@howieszn/tokens';
import { localDay, type Schedule } from './draftLobby';

const C = tokens.colors;

export function DraftSchedule({ value, now, cutoff, onChange }: {
  value: Schedule; now: number; cutoff: number | null; onChange: (value: Schedule) => void;
}) {
  const today = localDay(now);
  const [week, setWeek] = useState(() => Math.max(today, localDay(value.day, -3)));
  const days = Array.from({ length: 7 }, (_, n) => localDay(week, n));
  const last = days[6];
  const finalDay = localDay(cutoff ?? Date.UTC(9999, 11, 30));
  const formatMonth = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
  const title = [...new Set([formatMonth.format(week), formatMonth.format(last)])].join(' – ');
  function weekArrow(next: boolean) {
    const disabled = next ? last >= finalDay : week <= today;
    return <Pressable accessibilityRole="button" accessibilityLabel={next ? 'Next week' : 'Previous week'}
      accessibilityState={{ disabled }} disabled={disabled}
      onPress={() => setWeek(Math.max(today, localDay(week, next ? 7 : -7)))}
      style={[s.arrow, disabled && s.disabled]}>
      <Text style={s.value}>{next ? '›' : '‹'}</Text>
    </Pressable>;
  }
  function timeInput(field: 'hour' | 'minute') {
    return <TextInput accessibilityLabel={field === 'hour' ? 'Hour' : 'Minute'}
      keyboardType="number-pad" selectTextOnFocus maxLength={2} value={value[field]} style={[s.input, s.value]}
      onChangeText={text => onChange({ ...value, [field]: text })} />;
  }
  return <View style={s.stack}>
    <View style={s.row}>
      {weekArrow(false)}
      <Text style={s.label} accessibilityLiveRegion="polite">{title}</Text>
      {weekArrow(true)}
    </View>
    <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel="Draft date">
      {days.map(day => {
        const disabled = day < today || day > finalDay;
        const selected = value.day === day;
        return <Pressable key={day} accessibilityRole="radio" disabled={disabled}
          accessibilityState={{ checked: selected, disabled }} accessibilityLabel={new Date(day).toDateString()}
          style={[s.day, selected && s.selected, disabled && s.disabled]}
          onPress={() => onChange({ ...value, day })}>
          <Text style={[s.weekday, selected && s.white]}>{weekday.format(day)}</Text>
          <Text style={[s.value, selected && s.white]}>{new Date(day).getDate()}</Text>
        </Pressable>;
      })}
    </View>
    <View style={s.time}>
      {timeInput('hour')}<Text style={s.value}>:</Text>{timeInput('minute')}
      <View style={s.period} accessibilityRole="radiogroup" accessibilityLabel="Time of day">
        {(['AM', 'PM'] as const).map(period => {
          const selected = value.period === period;
          return <Pressable key={period} accessibilityRole="radio" accessibilityState={{ checked: selected }}
            onPress={() => onChange({ ...value, period })} style={[s.arrow, selected && s.selected]}>
            <Text style={[s.label, selected && s.white]}>{period}</Text>
          </Pressable>;
        })}
      </View>
    </View>
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { minHeight: 44, minWidth: 44, borderRadius: 9, backgroundColor: C.white, justifyContent: 'center', alignItems: 'center' },
  disabled: { opacity: 0.35 },
  day: { flex: 1, alignItems: 'center', gap: 5, paddingVertical: 9, borderRadius: 9 },
  selected: { backgroundColor: C.green },
  weekday: { fontWeight: '500', color: C.muted, fontSize: 11 },
  time: { flexDirection: 'row', alignItems: 'center', gap: 7, justifyContent: 'center' },
  period: { flexDirection: 'row', marginLeft: 6, backgroundColor: C.white, borderRadius: 9 },
  input: { borderWidth: 1, borderColor: C.line, backgroundColor: C.white, borderRadius: 9, minHeight: 46, minWidth: 52, padding: 6, textAlign: 'center' },
  label: { color: C.ink, fontSize: 13, fontWeight: '600' },
  value: { color: C.ink, fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  white: { color: C.white },
});
