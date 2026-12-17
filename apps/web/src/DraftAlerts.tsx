import { Bell, BellRing, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { draftLayout, getCurrentDraftTeam, type LeagueState } from '@howieszn/domain';
import { Button, Modal } from './controls';
import { pickLabel } from './pickScheduleModel';
import { usePickExpired } from './PickClock';

async function chime(context: AudioContext) {
  if (context.state !== 'running') await context.resume();
  for (const [i, frequency] of [523.25, 783.99].entries()) {
    const start = context.currentTime + 0.14 * i;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.13, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.46);
  }
}

type Props = { state: LeagueState; viewerId: string; connected: boolean; serverOffsetMs: number; onDraft: () => void };

// Mounted for the life of this league tab, including while the manager reviews other teams.
// No remote push subscription, persistent preferences or OS prompts on page load.
export function DraftAlerts({ state, viewerId, connected, serverOffsetMs, onDraft }: Props) {
  const [open, setOpen] = useState(false);
  const [sound, setSound] = useState(false);
  const [desktop, setDesktop] = useState(false);
  const [message, setMessage] = useState('');
  const context = useRef<AudioContext | null>(null);
  const lastTurn = useRef<number | null>(null);
  const popup = useRef<Notification | null>(null);
  const { status, clock, picks } = state.draft;
  const expired = usePickExpired(status === 'running' && clock?.deadlineAt != null ? clock.deadlineAt - serverOffsetMs : null);
  const { width } = draftLayout(state);
  const turn = status === 'running' && !expired && getCurrentDraftTeam(state)?.managerId === viewerId ? picks.length : null;
  const available = typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function';
  const canPlay = typeof AudioContext !== 'undefined';

  function audioError() { setMessage('Sound is unavailable. Check your browser settings and try again.'); setSound(false); }
  async function toggleSound() {
    setMessage('');
    if (sound) { setSound(false); return; }
    try {
      context.current ??= new AudioContext();
      await chime(context.current);
      setSound(true);
    } catch { audioError(); }
  }
  async function toggleDesktop() {
    setMessage('');
    if (desktop) { setDesktop(false); popup.current?.close(); return; }
    try {
      const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if (permission !== 'granted') {
        setMessage('Notifications are off. You can change this in your browser settings.');
        return;
      }
      // Several mobile browsers expose the API but require a service worker. Verify on opt-in.
      const test = new Notification('Howieszn draft alerts on', { body: 'Keep the draft open in this tab.', silent: true });
      setTimeout(() => test.close(), 3500);
      setDesktop(true);
    } catch { setMessage('This browser doesn’t support tab notifications.'); }
  }
  useEffect(() => {
    function dismiss() { popup.current?.close(); popup.current = null; }
    function visible() { if (!document.hidden) dismiss(); }
    document.addEventListener('visibilitychange', visible);
    return () => { document.removeEventListener('visibilitychange', visible); dismiss(); void context.current?.close(); };
  }, []);
  useEffect(() => {
    if (!connected || turn === null) {
      popup.current?.close();
      if (connected) lastTurn.current = null;
      return;
    }
    // A queue edit, timer refresh or reconnect on the same pick must never alert twice.
    if (turn === lastTurn.current) return;
    lastTurn.current = turn;
    if (sound && context.current) void chime(context.current).catch(audioError);
    if (desktop && document.hidden) {
      try {
        popup.current?.close();
        popup.current = new Notification('Your turn to draft', { body: 'Howieszn · Pick ' + pickLabel(turn, width), silent: sound });
        popup.current.onclick = () => { window.focus(); onDraft(); popup.current?.close(); };
      } catch {
        setDesktop(false);
        setMessage('The browser couldn’t show a notification. Check your permissions.');
      }
    }
  }, [connected, turn, sound, desktop, onDraft, width]);

  const active = sound || desktop;
  const Icon = active ? BellRing : Bell;
  return <>
    <button type="button" className="dr-alerts" data-active={active} onClick={() => setOpen(true)}
      title="Turn alerts" aria-label={'Turn alerts' + (active ? ' on' : '')}>
      <Icon size={18} aria-hidden />
    </button>
    {open && <Modal title="Turn alerts" onClose={() => setOpen(false)}>
      <div className="modal-body dr-alert-options">
        <p>Get a heads-up when it’s your pick. Keep this tab open and connected. Alerts reset when you reload or close the tab.</p>
        {canPlay && <button type="button" role="switch" aria-checked={sound} onClick={() => void toggleSound()}>
          <Volume2 size={18} aria-hidden /><span>Play a chime<small>You’ll hear a sample when you turn it on.</small></span><b>{sound ? 'On' : 'Off'}</b>
        </button>}
        {available && <button type="button" role="switch" aria-checked={desktop} onClick={() => void toggleDesktop()}>
          <Bell size={18} aria-hidden /><span>Browser notification<small>When you’re in another tab. Your browser may ask for permission.</small></span><b>{desktop ? 'On' : 'Off'}</b>
        </button>}
        {!canPlay && !available && <p>Only on-screen alerts are available in this browser.</p>}
        {message && <p role="status" className="field-warning">{message}</p>}
      </div>
      <div className="modal-actions"><Button variant="primary" onClick={() => setOpen(false)}>Done</Button></div>
    </Modal>}
  </>;
}

export function TurnBanner({ state, viewerId, connected, serverOffsetMs, onDraft, show }: Props & { show: boolean }) {
  const { status, clock, picks } = state.draft;
  const expired = usePickExpired(status === 'running' && clock?.deadlineAt != null ? clock.deadlineAt - serverOffsetMs : null);
  const mine = connected && status === 'running' && !expired && getCurrentDraftTeam(state)?.managerId === viewerId;
  const label = pickLabel(picks.length, draftLayout(state).width);
  useEffect(() => {
    if (!mine) return;
    const title = document.title;
    document.title = 'Your pick ' + label + ' · Howieszn';
    return () => { document.title = title; };
  }, [mine, label]);
  return mine && show ? <div role="status" className="dr-turn-banner">
    <b>Your turn · Pick {label}</b>
    <Button variant="accent" onClick={onDraft}>Go to draft</Button>
  </div> : null;
}
