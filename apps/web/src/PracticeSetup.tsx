import { useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, LockKeyhole } from 'lucide-react';
import { Button } from './controls';
import { BackHeader } from './BackHeader';
import { draftRounds, type LeagueState, type PracticeLayout, type PracticeOrder } from '@howieszn/domain';
import { practicePreview, type ProposedPractice } from './practiceOrder';
import { buildPickSchedule } from './pickScheduleModel';
import { PickSchedule } from './PickSchedule';
import './practice-setup.css';

interface PracticeSetupProps {
  nfl?: LeagueState['nfl'];
  rehearsal?: boolean;
  liveWeek?: 16;
  leagueOrder: PracticeOrder | null;
  leagueRules?: LeagueState['rules'];
  benchSpots: number;
  proposal: ProposedPractice | null;
  backLabel: string;
  onStart: (layout: PracticeLayout) => void;
  onBack: () => void;
}

function FieldIllustration() {
  return <svg className="practice-field" viewBox="0 0 360 290" fill="none" aria-hidden="true">
    <defs>
      <pattern id="practice-yard-lines" width="94" height="280" patternUnits="userSpaceOnUse">
        <path d="M1 0V280" stroke="white" strokeWidth="2" />
        <path d="M20 46v12m18-12v12m19-12v12m18-12v12M20 220v12m18-12v12m19-12v12m18-12v12"
          stroke="white" strokeWidth="2.5" />
      </pattern>
      <linearGradient id="practice-turf" x2="0" y2="1">
        <stop stopColor="var(--green)" stopOpacity="0" />
        <stop offset="1" stopColor="var(--green)" />
      </linearGradient>
      <linearGradient id="practice-fade" x2="0" y2="1">
        <stop stopColor="white" stopOpacity="0" />
        <stop offset=".45" stopColor="white" />
      </linearGradient>
      <mask id="practice-lines"><path fill="url(#practice-fade)" d="M0 0h360v290H0z" /></mask>
    </defs>
    <path fill="url(#practice-turf)" d="M0 0h360v290H0z" />
    <g mask="url(#practice-lines)">
      <path transform="rotate(17 180 140)" opacity=".2" fill="url(#practice-yard-lines)" d="M-60-60h480v420H-60z" />
      <g stroke="var(--lime)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path opacity=".7" strokeDasharray="5 10" d="M-8 226Q36 186 72 228T154 259Q202 249 259 204T378 202" />
        <circle cx="72" cy="228" r="10" fill="var(--forest)" />
        <path d="M35 122l15 15m0-15-15 15m245 78 15 15m0-15-15 15" opacity=".7" />
        <path d="m79 81 41 12 62-34 80 19m-12-15 12 15-18 6" opacity=".8" />
      </g>
    </g>
    <g transform="translate(184 149) rotate(-28)" strokeLinejoin="round" strokeLinecap="round">
      <path d="M-119 0Q-86-61 0-61T119 0Q86 61 0 61T-119 0Z" fill="var(--forest)" transform="translate(-3 12)" />
      <path d="M-119 0Q-86-61 0-61T119 0Q86 61 0 61T-119 0Z" fill="var(--lime)" stroke="var(--forest)" strokeWidth="4" />
      <path d="M-115 2C-68 27 56 51 116 0 84 57 32 59 0 59-53 59-93 39-115 2" fill="#a7d04d" />
      <path d="M-84-34q13 29 0 68l14 8q17-45 0-84zM84-34Q71-5 84 34l-14 8Q53-3 70-42Z" fill="var(--green)"/>
      <path d="M-117 0Q-1-35 117 0" stroke="var(--forest)" strokeWidth="3" />
      <path d="M-41-12Q0-22 41-12" stroke="var(--forest)" strokeWidth="8" />
      <path d="m-31-23 2 18m10-20 1 18m11-19v18m14-18v18m12-17-1 18m13-16-2 18" stroke="var(--forest)" strokeWidth="6" />
      <path d="M-49-45q31-13 68-8" stroke="#fff" strokeWidth="5" opacity=".78"/>
    </g>
  </svg>;
}

const seatsAt = (seat: number, teams: 1 | 4) => Array.from({ length: teams }, (_, i) => seat + i * 4);

function PickPreview({ preview, layout }: { preview: ReturnType<typeof practicePreview>; layout: PracticeLayout }) {
  const { seating, managerId, draftPlan } = preview;
  const schedule = buildPickSchedule({ ...seating, rules: layout }, managerId);
  if (!schedule) return null;
  const picks = schedule.rounds.flatMap(round => round.turns).slice(0, 6);
  return <div className="practice-picks">
    <div aria-live="polite" aria-atomic="true">
      <h2>{schedule.total === picks.length ? 'Your picks' : 'Your first six picks'} <span>Round.pick / overall</span></h2>
      <ol>
        {picks.map(pick => <li key={pick.overall}>
          <strong>{pick.label}</strong>
          <span>#{pick.overall}</span>
        </li>)}
      </ol>
    </div>
    <PickSchedule rules={layout} seating={seating} managerId={managerId} label={'All ' + schedule.rounds.length + ' rounds'} />
    {draftPlan.rounds > draftPlan.starterRounds && <p className="practice-bench">Bench picks start in round {draftPlan.starterRounds + 1}. Any position is eligible. Only starters score.</p>}
  </div>;
}

const formats = { team: 'By team', manager: 'Shared bench', pool: 'Draft pool' } as const;
type Format = keyof typeof formats;

export function PracticeSetup({ nfl, rehearsal, liveWeek, onStart, onBack, backLabel, proposal, leagueOrder, leagueRules, benchSpots }: PracticeSetupProps) {
  const [mode, setMode] = useState<'league' | 1 | 4>(leagueOrder ? 'league' : 1);
  const [seat, setSeat] = useState(1);
  const [draftStyle, setDraftStyle] = useState(proposal?.order.draftStyle ?? leagueRules?.draftStyle ?? 'snake');
  const [format, setFormat] = useState<Format>(proposal
    ? proposal.pooled ? 'pool' : proposal.order.benchAllocation ?? 'team'
    : leagueRules?.draftDestination === 'pool' ? 'pool' : leagueRules?.benchAllocation ?? 'team');
  const teams = mode === 4 ? 4 : 1;
  const choices = 16 / teams;
  const order = proposal?.order ?? (mode === 'league' ? leagueOrder : null);
  const count = order ? 16 / order.managerCount : teams;
  const layout: PracticeLayout = {
    ...(order ?? { teams, seat }), benchSpots, draftStyle,
    ...(format === 'pool' && count > 1 && { draftDestination: 'pool' }),
    ...(format === 'manager' && (count > 1 || !!order) && { benchAllocation: 'manager' }),
  };
  const perTeam = draftRounds(layout);
  const preview = practicePreview(layout);
  const { managerRounds, rounds, width } = preview.draftPlan;
  const options = [
    ...(leagueOrder ? [{ mode: 'league' as const, title: 'My league', picks: perTeam * 16 / leagueOrder.managerCount }] : []),
    { mode: 1 as const, title: 'One team', picks: perTeam },
    { mode: 4 as const, title: 'Four teams', picks: 4 * perTeam },
  ];
  const explanation = {
    team: 'Each team picks once per round and keeps its own bench.',
    manager: 'Pick once per round, rotating through your teams. They share one bench.',
    pool: `Pick once per round. Split your ${count * perTeam} players into ${count} teams after the draft.`,
  };
  return <section className="practice-setup" aria-labelledby="practice-title">
    <BackHeader onBack={onBack} label={backLabel} />
    <div className="practice-container">
      <div className="practice-card">
        <header className="practice-hero" data-proposal={!!proposal}>
          <FieldIllustration />
          <div>
            <span>{width} picks per round · {rounds} rounds · {draftStyle === 'linear' ? 'Linear' : 'Snake'}</span>
            <h1 id="practice-title">{proposal ? 'Practice as ' + proposal.managerName : 'Practice draft'}</h1>
            <p>{liveWeek ? 'Try the Week 16 pool against simulated opponents. Picks here stay out of your league.' : rehearsal ? 'Try the same player pool against simulated opponents. Your picks here stay out of the multiplayer rehearsal.' : nfl
              ? `Try the ${nfl.projected ? 'projected ' : ''}NFL playoff field against simulated opponents. No timer.`
              : 'Draft against simulated opponents using sample rankings. No timer.'}</p>
          </div>
        </header>
        <form onSubmit={event => { event.preventDefault(); onStart(layout); }}>
          {!proposal && <fieldset>
            <legend>Practice with</legend>
            <div className="practice-team-options">
              {options.map(option => <label key={option.mode}>
                <input type="radio" name="practice-teams" value={option.mode} checked={mode === option.mode}
                  onChange={() => {
                    setMode(option.mode);
                    if (option.mode === 4) setSeat((seat - 1) % 4 + 1);
                  }} />
                <strong>{option.title}</strong>
                <span>{option.picks} picks</span>
              </label>)}
            </div>
          </fieldset>}
          {'order' in layout ? <div className="practice-order">
            <div>
              <h2>{proposal ? 'Proposed' : 'Your draft'} {preview.seats.length === 1 ? 'seat' : 'seats'}</h2>
              <span>{count === 1 ? '1 team' : count + ' teams'} · {count * perTeam} picks</span>
            </div>
            <ol aria-label="Your first-round seats">{preview.seats.map(n => <li key={n}>{n}</li>)}</ol>
          </div> : <div className="practice-seats">
            <label htmlFor="practice-seat">Draft seat{teams === 4 && !managerRounds && 's'}</label>
            <div>
              <Button aria-label="Previous seat" onClick={() => setSeat(seat === 1 ? choices : seat - 1)}><ChevronLeft size={18} aria-hidden="true" /></Button>
              <select className="hz-select" id="practice-seat" value={seat} onChange={event => setSeat(Number(event.target.value))}>
                {Array.from({ length: choices }, (_, i) => <option value={i + 1} key={i}>
                  {teams === 1 || managerRounds ? `Seat ${i + 1} of ${width}` : `Seats ${seatsAt(i + 1, teams).join(', ')}`}
                </option>)}
              </select>
              <Button aria-label="Next seat" onClick={() => setSeat(seat === choices ? 1 : seat + 1)}><ChevronRight size={18} aria-hidden="true" /></Button>
            </div>
          </div>}
          {count > 1 && <fieldset className="practice-destination">
            <legend>{proposal ? formats[format] : 'How do you want to draft?'}</legend>
            {!proposal && <div className="practice-team-options">
              {(Object.keys(formats) as Format[]).map(id => <label key={id}>
                <input type="radio" name="practice-draft-mode" checked={format === id} onChange={() => setFormat(id)} />
                <strong>{formats[id]}</strong>
              </label>)}
            </div>}
            <p aria-live="polite">{explanation[format]}</p>
          </fieldset>}
          {!proposal && <fieldset className="practice-destination">
            <legend>Draft format</legend>
            <div className="practice-team-options">
              {(['snake', 'linear'] as const).map(style => <label key={style}>
                <input type="radio" name="practice-style" value={style} checked={draftStyle === style}
                  aria-label={style === 'snake' ? 'Snake' : 'Linear'} aria-describedby={'practice-' + style} onChange={() => setDraftStyle(style)} />
                <strong>{style === 'snake' ? 'Snake' : 'Linear'}</strong>
                <span id={'practice-' + style}>{style === 'snake' ? 'Reverse each round' : 'Repeat each round'}</span>
              </label>)}
            </div>
          </fieldset>}
          <PickPreview preview={preview} layout={layout} />
          <div className="practice-submit">
            <Button type="submit" variant="primary">Start practice <ArrowRight size={18} aria-hidden="true" /></Button>
            <p><LockKeyhole size={13} aria-hidden="true" /> Private to this tab. Your league stays unchanged.</p>
          </div>
        </form>
      </div>
    </div>
  </section>;
}
