import { lazy, Suspense, useContext, useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Plus, Radio, Trophy, Whistle } from 'lucide-react';
import type { LeagueState, NflField } from '@howieszn/domain';
import { Button, Modal, RecoveryContext } from './controls';
import './league-hub.css';

const CreateLeague = lazy(() => import('./CreateLeague').catch(() => ({
  default: ({ onClose }: { onClose: () => void }) => <Modal title="Create league" onClose={onClose}>
    <p className="modal-body">Reconnect and reload to create a league.</p>
  </Modal>,
})));

export interface Directory {
  liveWeek?: { week: 16; firstKickoffAt: number | null; closed: boolean; available: boolean };
  leagues: { id: string; name: string; fixture: boolean; rehearsal?: true; liveWeek?: 16; phase: LeagueState['phase']; season?: number }[];
  field: Omit<NflField, 'players'>;
  playerCount: number;
}

const phaseLabels = { setup: 'Setting up', draft: 'Drafting', active: 'In play', archived: 'Season complete' };

class CommissionerRequired extends Error {}

async function directory(): Promise<Directory> {
  const response = await fetch('/api/leagues', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (response.status === 401 || response.status === 403) throw new CommissionerRequired();
  if (!response.ok) throw new Error();
  return response.json();
}

function useFootballDirectory(active: boolean) {
  const [data, setData] = useState<Directory | null>(null);
  const [failed, setFailed] = useState<'access' | 'network'>();
  useEffect(() => {
    if (!active || failed || data) return;
    let ignore = false;
    directory().then(value => { if (!ignore) setData(value); }).catch(error => {
      if (!ignore) setFailed(error instanceof CommissionerRequired ? 'access' : 'network');
    });
    return () => { ignore = true; };
  }, [active, failed, data]);
  return { data, failed, reset: () => { setData(null); setFailed(undefined); } };
}

function DirectoryError({ access, retry }: { access: boolean; retry: () => void }) {
  return <>
    <p role="alert" className="inline-error">{access
      ? <><a href="/sign-in" target="_blank" rel="noreferrer">Sign in as commissioner</a> in a new tab, then try again here.</>
      : 'Couldn’t load your leagues. Check your connection and try again.'}</p>
    <Button onClick={retry}>Try again</Button>
  </>;
}

// The platform directory and football home share one commissioner flow.
export function NewFootballLeague({ onClose, onList, initialName }: {
  onClose: () => void; onList: () => void; initialName: string;
}) {
  const { data, failed, reset } = useFootballDirectory(true);
  const loading = <Modal title="NFL playoffs" onClose={onClose}>
    <div className="modal-body">{failed ? <DirectoryError access={failed === 'access'} retry={reset} />
      : <p role="status">Loading playoff teams…</p>}</div>
  </Modal>;
  return data ? <Suspense fallback={loading}>
    <CreateLeague data={data} directory={directory} initialName={initialName} commissioner="" onClose={onClose}
      serverOffsetMs={0} onList={onList} />
  </Suspense> : loading;
}

export function LeagueHub({ state, setupDirty = false, serverOffsetMs = 0 }: { state: LeagueState; setupDirty?: boolean; serverOffsetMs?: number }) {
  const [mode, setMode] = useState<'list' | 'new' | null>(null);
  const { data, failed, reset } = useFootballDirectory(!!mode);
  const recovery = useContext(RecoveryContext);

  function close() { setMode(null); reset(); }
  function canLeave() { return !setupDirty || window.confirm('Leaving this league will discard your unsaved setup changes. Continue?'); }
  function create() { if (canLeave()) setMode('new'); }

  return <section className="league-hub" aria-label="League options">
    <Button disabled={recovery.pending || recovery.uncertain} onClick={() => setMode('list')}>
      My leagues
      <ChevronDown aria-hidden="true" size={16} />
    </Button>
    <Button variant={state.fixture ? 'primary' : 'secondary'} disabled={recovery.pending || recovery.uncertain} onClick={create}>
      <Plus aria-hidden="true" size={17} /> Create league
    </Button>
    {mode && (!data ? <Modal title={mode === 'list' ? 'My leagues' : 'Create league'} onClose={close}>
      <div className="modal-body">{failed ? <DirectoryError access={failed === 'access'} retry={reset} />
        : <p role="status">Loading your leagues…</p>}</div>
    </Modal> : mode === 'new' ?
      <Suspense fallback={<Modal title="Create league" onClose={close}><p className="modal-body" role="status">Loading league options…</p></Modal>}>
        <CreateLeague data={data} directory={directory} commissioner={state.fixture ? '' : state.managers.find(m => m.commissioner)?.name ?? ''} onClose={close}
          serverOffsetMs={serverOffsetMs} onList={() => { reset(); setMode('list'); }} />
      </Suspense> :
      <Modal className="league-dialog" title="My leagues" onClose={close}>
        <div className="league-list">
          {data.leagues.map(item => <button key={item.id} aria-current={state.id === item.id}
            onClick={() => {
              if (item.id === state.id) close();
              else if (canLeave()) window.location.assign('/?league=' + encodeURIComponent(item.id));
            }}>
            {item.liveWeek ? <Radio size={18} aria-hidden="true" /> : item.rehearsal ? <Whistle size={18} aria-hidden="true" /> : <Trophy size={18} aria-hidden="true" />}
            <span><strong>{item.name}</strong>
              <small>{item.liveWeek ? 'Week 16 live rehearsal' : item.rehearsal ? 'Multiplayer rehearsal' : item.fixture ? 'Sample league' : item.season ? `${item.season} NFL season` : 'NFL playoffs'} · {phaseLabels[item.phase]}</small>
            </span>
            {state.id === item.id ? <b><Check aria-hidden="true" size={15} /> Current</b> : <ChevronRight size={17} aria-hidden="true" />}
          </button>)}
        </div>
        <div className="league-actions"><Button onClick={close}>Close</Button><Button variant="primary" onClick={create}><Plus aria-hidden="true" size={17} />Create league</Button></div>
      </Modal>)}
  </section>;
}
