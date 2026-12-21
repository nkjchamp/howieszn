import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Command, LeagueState } from '@howieszn/domain';
export { everyoneReady, draftStartIssue } from './draftStart.ts';
export { startOptions, sharedBenchClosed, type StartOption } from './lineupMoves.ts';
export { nextDraftSort, sortDraftPlayers, type DraftSort, type DraftSortKey } from './draftSort.ts';
export { wildCardMatchups, type WildCardMatchup } from './wildCard.ts';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';
export interface FeedStatus { lastSuccess: number | null; lastAttempt: number | null; unavailable: boolean }
export interface LeagueEnvelope {
  feed?: FeedStatus;
  state: LeagueState;
  viewerId: string;
  commissionerSession?: boolean;
  serverTime: number;
  capabilities?: { fixture: boolean; liveProvider: boolean; storage: string };
  duplicate?: boolean;
  committedRevision?: number;
}
export class ClientError extends Error {
  code: string;
  details: Record<string, unknown>;
  envelope?: LeagueEnvelope;
  constructor(code: string, message: string, details: Record<string, unknown> = {}, envelope?: LeagueEnvelope) {
    super(message); this.name = 'ClientError'; this.code = code; this.details = details; this.envelope = envelope;
  }
}
export function createCommandId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `command-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
function apiUrl(baseUrl: string, path: string): string { return baseUrl.replace(/\/$/, '') + path; }
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function isEnvelope(value: unknown): value is LeagueEnvelope {
  if (!record(value) || !record(value.state) || typeof value.viewerId !== 'string' || !Number.isSafeInteger(value.serverTime)) return false;
  const state = value.state;
  return typeof state.id === 'string' && typeof state.name === 'string' && Number.isSafeInteger(state.revision) && Number(state.revision) >= 0
    && ['setup', 'draft', 'active', 'archived'].includes(String(state.phase)) && Number.isInteger(state.round)
    && ['managers', 'teams', 'players', 'games', 'stats', 'matchups', 'audit'].every(key => Array.isArray(state[key]))
    && record(state.draft) && Array.isArray(state.draft.picks) && Array.isArray(state.draft.order) && record(state.draft.queues)
    && record(state.rules) && record(state.rules.scoring) && record(state.rules.scoring.base) && record(state.rules.scoring.positions);
}
export function createLeagueClient(baseUrl: string, options: { requestTimeoutMs?: number; leagueId?: string } = {}) {
  const leagueQuery = options.leagueId ? '?league=' + encodeURIComponent(options.leagueId) : '';
  async function request(path: string, options?: RequestInit, timeoutMs = requestTimeoutMs): Promise<LeagueEnvelope> {
    let response: Response;
    let body: unknown;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      response = await fetch(apiUrl(baseUrl, path + leagueQuery), { ...options, signal: controller.signal });
      try { body = await response.json(); }
      catch { throw new ClientError(options?.method === 'POST' ? 'UNCERTAIN_DELIVERY' : 'INVALID_RESPONSE', 'The server response could not be read. A submitted action may need confirmation.'); }
    }
    catch (cause) {
      if (cause instanceof ClientError) throw cause;
      throw new ClientError(options?.method === 'POST' ? 'UNCERTAIN_DELIVERY' : 'NETWORK_UNAVAILABLE', options?.method === 'POST' ? 'Connection lost before confirmation. The action may have reached the server. Review or retry the same action.' : 'Cannot reach the league server.');
    }
    finally { clearTimeout(timeout); }
    if (options?.method === 'POST' && response.status >= 500) throw new ClientError('UNCERTAIN_DELIVERY', 'The server could not confirm the action. Review or retry the same action.', { status: response.status });
    if (!record(body)) throw new ClientError(options?.method === 'POST' ? 'UNCERTAIN_DELIVERY' : 'INVALID_RESPONSE', 'The league server returned an incomplete response.');
    if (!response.ok) {
      const error = body.error as { code?: string; message?: string; details?: Record<string, unknown> } | undefined;
      throw new ClientError(error?.code ?? 'REQUEST_FAILED', error?.message ?? 'The action was not accepted.', error?.details ?? {}, isEnvelope(body) ? body : undefined);
    }
    if (!isEnvelope(body)) throw new ClientError(options?.method === 'POST' ? 'UNCERTAIN_DELIVERY' : 'INVALID_RESPONSE', 'The league response is incomplete.');
    return body;
  }
  const requestTimeoutMs = Math.max(1, options.requestTimeoutMs ?? 10_000);
  // A commissioner refresh waits on the upstream roster and game logs, which can take 12s.
  const fieldTimeoutMs = Math.max(1, options.requestTimeoutMs ?? 25_000);
  return {
    load: () => request('/api/league'),
    send: (command: Command, expectedRevision: number, commandId = createCommandId()) => request('/api/commands', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commandId, expectedRevision, command }) }, command.type === 'nfl.refresh' ? fieldTimeoutMs : requestTimeoutMs),
    subscribe(
      onSnapshot: (envelope: LeagueEnvelope) => void,
      onStatus: (status: ConnectionStatus) => void,
      getRevision: () => number = () => -1,
      onReadError?: (error: ClientError) => void,
      onDraftReady?: (ids: string[] | undefined) => void,
    ) {
      let stopped = false, socket: WebSocket | undefined, synchronized = false;
      let lobby: Set<string> | undefined;
      let reconnectTimer: ReturnType<typeof setTimeout> | undefined, reloadTimer: ReturnType<typeof setTimeout> | undefined;
      let reconnects = 0, reloads = 0, readId = 0, requiredRevision = -1;
      const backoff = (attempt: number) => 1000 * 2 ** Math.min(attempt, 3);

      function clearLobby() {
        if (!lobby) return;
        lobby = undefined;
        onDraftReady?.(undefined);
      }
      function updateReady(ids: unknown) {
        if (!lobby || !Array.isArray(ids) || ids.length > lobby.size ||
            !ids.every(id => lobby?.has(id)) || new Set(ids).size !== ids.length) return;
        onDraftReady?.(ids);
      }
      function setDraftReady(ready: boolean) {
        // Check-ins are bound to this live connection. Never replay one after reconnecting.
        if (stopped || !synchronized || !lobby || socket?.readyState !== WebSocket.OPEN) return;
        try { socket.send(JSON.stringify({ type: 'draft.ready', ready })); }
        catch { socket.close(); }
      }

      function accept(value: LeagueEnvelope): boolean {
        if (value.state.revision < Math.max(requiredRevision, getRevision())) return false;
        // A socket snapshot supersedes outstanding HTTP reads, including late failures.
        readId++;
        clearTimeout(reloadTimer);
        requiredRevision = -1;
        reloads = 0;
        if (value.state.phase !== 'setup') clearLobby();
        // A demo can change its manager count while this socket stays connected.
        // Validate subsequent check-ins against the saved seats, even on HTTP refresh.
        else if (lobby && lobby.size !== value.state.managers.length) {
          lobby = new Set(value.state.managers.map(manager => manager?.id));
        }
        onSnapshot(value);
        if (synchronized) onStatus('connected');
        return true;
      }

      async function refresh() {
        if (stopped) return;
        clearTimeout(reloadTimer);
        const id = ++readId;
        let value: LeagueEnvelope;
        try { value = await request('/api/league'); }
        catch (cause) {
          if (stopped || id !== readId) return;
          if (cause instanceof ClientError && (cause.code === 'INVALID_SESSION' || cause.code === 'PREVIEW_AUTH_REQUIRED')) {
            endAccess();
            return;
          }
          onReadError?.(cause as ClientError);
          retryRead();
          return;
        }
        if (stopped || id !== readId) return;
        if (!accept(value)) retryRead();
      }
      function retryRead() {
        onStatus(requiredRevision < 0 ? 'offline' : 'reconnecting');
        if (synchronized) reloadTimer = setTimeout(refresh, backoff(reloads++));
      }

      function connect() {
        if (stopped) return;
        onStatus(reconnects ? 'reconnecting' : 'connecting');
        const origin = baseUrl || (typeof location !== 'undefined' ? location.origin : '');
        if (!origin) { onStatus('offline'); return; }
        const url = new URL('/events', origin); url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'; url.searchParams.set('since', String(getRevision()));
        if (options.leagueId) url.searchParams.set('league', options.leagueId);
        if (onDraftReady) url.searchParams.set('draftReady', '1');
        let current: WebSocket;
        try { current = new WebSocket(url.toString()); }
        catch { retry(); return; }
        socket = current;
        // Opening the transport alone doesn't establish that we caught up.
        current.onmessage = event => {
          if (stopped || current !== socket) return;
          let data: unknown;
          try { data = JSON.parse(String(event.data)); } catch { return; }
          if (!record(data) || typeof data.type !== 'string') return;
          if (data.type === 'snapshot' && isEnvelope(data)) {
            reconnects = 0;
            synchronized = true;
            if (onDraftReady && data.state.phase === 'setup' && Array.isArray(data.draftReady)) {
              lobby = new Set(data.state.managers.map(manager => manager?.id));
              updateReady(data.draftReady);
            } else clearLobby();
            if (!accept(data)) void refresh();
          }
          if (data.type === 'draft.ready' && synchronized) updateReady(data.draftReady);
          if (data.type === 'changed' && synchronized) {
            requiredRevision = Math.max(requiredRevision, Number.isSafeInteger(data.revision) ? Number(data.revision) : 0);
            void refresh();
          }
        };
        current.onclose = event => {
          if (stopped || current !== socket) return;
          if (event?.code === 4001) { endAccess(); return; }
          retry();
        };
        current.onerror = () => {
          if (stopped || current !== socket) return;
          retry();
          current.close();
        };
      }
      function retry() {
        if (stopped) return;
        clearLobby();
        socket = undefined;
        if (synchronized) readId++;
        synchronized = false;
        clearTimeout(reloadTimer);
        onStatus('reconnecting');
        reconnectTimer = setTimeout(connect, backoff(reconnects++));
      }
      function unsubscribe() {
        stopped = true;
        clearTimeout(reconnectTimer);
        clearTimeout(reloadTimer);
        socket?.close();
      }
      function endAccess() {
        clearLobby();
        unsubscribe();
        onStatus('offline');
        onReadError?.(new ClientError('INVALID_SESSION', 'This session ended. Sign in again or use a fresh invitation.'));
      }
      connect();
      return Object.assign(unsubscribe, { refresh, setDraftReady });
    }
  };
}
export function useLeague(baseUrl: string, leagueId?: string) {
  const client = useMemo(() => createLeagueClient(baseUrl, { leagueId }), [baseUrl, leagueId]);
  const [feed, setFeed] = useState<FeedStatus>();
  const clientRef = useRef(client); clientRef.current = client;
  const [state, setState] = useState<LeagueState | null>(null);
  const [viewerId, setViewerId] = useState('alex');
  const [commissionerSession, setCommissionerSession] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [checkIns, setCheckIns] = useState<{ client: typeof client; ids: string[] }>();
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [uncertainCommand, setUncertainCommand] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);
  const revision = useRef(-1);
  const pendingRef = useRef<{ owner: typeof client; id: string } | null>(null);
  const uncertain = useRef<{ payload: string; command: Command; revision: number; id: string } | null>(null);
  const receive = useCallback((value: LeagueEnvelope) => {
    if (value.state.revision < revision.current) return;
    // Align the displayed clock with each accepted snapshot, including on reconnect.
    // The server checks the actual deadline under the write lock.
    setFeed(value.feed);
    setServerOffsetMs(value.serverTime - Date.now());
    setCommissionerSession(value.commissionerSession === true);
    revision.current = value.state.revision; setState(value.state); setViewerId(value.viewerId); setLoading(false);
  }, []);
  const subscription = useRef<ReturnType<typeof client.subscribe> | null>(null);
  const refresh = useCallback(async () => { await subscription.current?.refresh(); }, []);
  const draftReady = status === 'connected' && state?.phase === 'setup' && checkIns?.client === client ? checkIns.ids : undefined;
  const setDraftReady = useCallback((ready: boolean) => {
    if (draftReady && clientRef.current === client) subscription.current?.setDraftReady(ready);
  }, [draftReady, client]);
  useEffect(() => {
    setCheckIns(undefined);
    revision.current = -1; uncertain.current = null; pendingRef.current = null; setPending(false); setUncertainCommand(false); setLoading(true); setState(null); setError(null);
    const active = client.subscribe(
      value => { receive(value); if (!uncertain.current) setError(null); },
      setStatus,
      () => revision.current,
      error => {
        if (error.code === 'INVALID_SESSION') {
          setState(null);
          setError(error);
        } else if (!uncertain.current) setError(error);
        setLoading(false);
      },
      ids => setCheckIns(ids ? { client, ids } : undefined),
    );
    subscription.current = active;
    void active.refresh();
    return () => { subscription.current = null; active(); };
  }, [client, receive]);
  const send = useCallback(async (command: Command, expectedRevision = revision.current, commandId?: string): Promise<void> => {
    if (pendingRef.current?.owner === client) throw new ClientError('COMMAND_PENDING', 'Wait for the current action to finish.');
    const payload = JSON.stringify(command);
    const previous = uncertain.current;
    if (previous && (previous.payload !== payload || (commandId && commandId !== previous.id))) {
      const failure = new ClientError('UNCONFIRMED_COMMAND', 'Confirm the previous action before making another change.');
      setError(failure); throw failure;
    }
    // A realtime snapshot can advance the revision after a committed action loses
    // its HTTP acknowledgement. Retrying must retain BOTH original identity and
    // original intent revision; otherwise an autopick could affect the next team.
    const requestRevision = previous?.revision ?? expectedRevision;
    const id = previous?.id ?? commandId ?? createCommandId();
    const marker = { owner: client, id };
    pendingRef.current = marker; setPending(true); setError(null);
    try {
      const value = await client.send(command, requestRevision, id);
      if (clientRef.current === client) { uncertain.current = null; setUncertainCommand(false); receive(value); }
    } catch (cause) {
      const failure = cause instanceof ClientError ? cause : new ClientError('REQUEST_FAILED', 'The action failed.');
      if (clientRef.current === client) {
        if (failure.envelope) receive(failure.envelope);
        uncertain.current = failure.code === 'UNCERTAIN_DELIVERY' ? { payload, command, revision: requestRevision, id } : null;
        setUncertainCommand(uncertain.current !== null);
        setError(failure);
      }
      throw failure;
    } finally { if (pendingRef.current === marker) { pendingRef.current = null; if (clientRef.current === client) setPending(false); } }
  }, [client, receive]);
  const retryLastCommand = useCallback(async (): Promise<void> => {
    const previous = uncertain.current;
    if (previous) await send(previous.command, previous.revision, previous.id);
  }, [send]);
  return { state, feed, viewerId, commissionerSession, serverOffsetMs, status, draftReady, setDraftReady, loading, pending, uncertainCommand, error, send, retryLastCommand, refresh };
}
