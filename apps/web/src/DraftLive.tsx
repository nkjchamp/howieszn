import type { LeagueState } from '@howieszn/domain';
import { latestPick } from './draftLiveModel';
import './draft-live.css';

export function LastPick({ state }: { state: LeagueState }) {
  const pick = latestPick(state);
  return <div className="dr-last-pick" role="status" aria-atomic="true">
    {pick && <>
      <span>Last · {pick.label} · {pick.manager} </span>
      <strong>{pick.player}{pick.automatic && <small> Auto</small>}</strong>
    </>}
  </div>;
}
