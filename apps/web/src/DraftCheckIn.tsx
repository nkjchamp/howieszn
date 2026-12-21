import { Check, ChevronDown, Users } from 'lucide-react';
import type { Manager } from '@howieszn/domain';
import { Button } from './controls';

export interface CheckInProps {
  draftReady?: string[];
  setDraftReady?: (ready: boolean) => void;
}

export function DraftCheckIn({ managers, viewerId, draftReady, setDraftReady }: CheckInProps & {
  managers: Manager[]; viewerId: string;
}) {
  if (!draftReady || !setDraftReady) return null;
  const ready = new Set(draftReady);
  const checked = ready.has(viewerId);
  return <div className="dr-ready">
    <details>
      <summary>
        <Users size={17} aria-hidden />
        <span aria-live="polite">{managers.filter(manager => ready.has(manager.id)).length} of {managers.length} ready</span>
        <ChevronDown size={15} aria-hidden />
      </summary>
      <ul>
        {managers.map(manager => <li key={manager.id} data-ready={ready.has(manager.id)}>
          <span>{manager.name}{manager.id === viewerId && ' (you)'}</span>
          <b>{ready.has(manager.id) ? 'Ready' : 'Waiting'}</b>
        </li>)}
      </ul>
      <p>Once everyone checks in, the commissioner can start right away. Tap Ready again to withdraw. Check in again if you reload or reconnect.</p>
    </details>
    <Button aria-pressed={checked} aria-label="I’m ready" onClick={() => setDraftReady(!checked)}>
      {checked ? <><Check aria-hidden size={16} />Ready</> : 'I’m ready'}
    </Button>
  </div>;
}
