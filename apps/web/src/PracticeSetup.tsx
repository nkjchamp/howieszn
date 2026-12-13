import { useState } from 'react';
import './practice-setup.css';

interface PracticeSetupProps {
  onStart: (teams: 1 | 4, seat: number) => void;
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
        <stop stopColor="#23614c" stopOpacity="0" />
        <stop offset="1" stopColor="#23614c" />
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
      <g stroke="#ddf3b8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path opacity=".7" strokeDasharray="5 10" d="M-8 226Q36 186 72 228T154 259Q202 249 259 204T378 202" />
        <circle cx="72" cy="228" r="10" fill="#235342" />
        <path d="M35 122l15 15m0-15-15 15m245 78 15 15m0-15-15 15" opacity=".7" />
        <path d="m79 81 41 12 62-34 80 19m-12-15 12 15-18 6" opacity=".8" />
      </g>
    </g>
    <g transform="translate(184 149) rotate(-28)" strokeLinejoin="round" strokeLinecap="round">
      <path d="M-119 0Q-86-61 0-61T119 0Q86 61 0 61T-119 0Z" fill="#132b24" transform="translate(-3 12)" />
      <path d="M-119 0Q-86-61 0-61T119 0Q86 61 0 61T-119 0Z" fill="#ddf3b8" stroke="#132b24" strokeWidth="4" />
      <path d="M-115 2C-68 27 56 51 116 0 84 57 32 59 0 59-53 59-93 39-115 2" fill="#afd68a" />
      <path d="M-84-34q13 29 0 68l14 8q17-45 0-84zM84-34Q71-5 84 34l-14 8Q53-3 70-42Z" fill="#23614c"/>
      <path d="M-117 0Q-1-35 117 0" stroke="#132b24" strokeWidth="3" />
      <path d="M-41-12Q0-22 41-12" stroke="#132b24" strokeWidth="8" />
      <path d="m-31-23 2 18m10-20 1 18m11-19v18m14-18v18m12-17-1 18m13-16-2 18" stroke="#132b24" strokeWidth="6" />
      <path d="M-49-45q31-13 68-8" stroke="#fff" strokeWidth="5" opacity=".78"/>
    </g>
  </svg>;
}

function Arrow({ back = false }: { back?: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path transform={back ? 'rotate(180 10 10)' : undefined} d="M3 10h14M11 4l6 6-6 6" />
  </svg>;
}

const seatsAt = (seat: number, teams: 1 | 4) => Array.from({ length: teams }, (_, i) => seat + i * 4);

function PickPreview({ seats }: { seats: number[] }) {
  // Each even round visits the same seats from right to left.
  const picks = Array.from({ length: 6 }, (_, index) => {
    const positions = index % 2 ? seats.map(seat => 17 - seat).reverse() : seats;
    return positions.map(position => ({
      label: `${index + 1}.${String(position).padStart(2, '0')}`,
      overall: index * 16 + position,
    }));
  }).flat().slice(0, 6);
  return <div className="practice-picks" aria-live="polite" aria-atomic="true">
    <h2>{seats.length === 1 ? 'Your picks' : 'Your first six picks'} <span>Round.pick</span></h2>
    <ol>
      {picks.map(pick => <li key={pick.overall}>
        <strong>{pick.label}</strong>
        <span>#{pick.overall}</span>
      </li>)}
    </ol>
  </div>;
}

export function PracticeSetup({ onStart, onBack }: PracticeSetupProps) {
  const [teams, setTeams] = useState<1 | 4>(1);
  const [seat, setSeat] = useState(1);
  const choices = 16 / teams;
  return <section className="practice-setup" aria-labelledby="practice-title">
    <div className="practice-container">
      <div className="practice-nav">
        <div className="wordmark"><b aria-hidden="true">h</b>howieszn</div>
        <button type="button" onClick={onBack}><Arrow back /> Back to league</button>
      </div>
      <div className="practice-card">
        <header className="practice-hero">
          <FieldIllustration />
          <div>
            <span>16 teams · 6 rounds · Snake</span>
            <h1 id="practice-title">Practice draft</h1>
            <p>No timer. Simulated opponents use fixture rankings.</p>
          </div>
        </header>
        <form onSubmit={event => { event.preventDefault(); onStart(teams, seat); }}>
          <fieldset>
            <legend>Teams to manage</legend>
            <div className="practice-team-options">
              {([1, 4] as const).map(count => <label key={count}>
                <input type="radio" name="practice-teams" value={count} checked={teams === count}
                  onChange={() => {
                    setTeams(count);
                    // Switching to four teams keeps the original seat in the group.
                    if (count === 4) setSeat((seat - 1) % 4 + 1);
                  }} />
                <strong>{count === 1 ? 'One team' : 'Four teams'}</strong>
                <span>{count * 6} picks</span>
              </label>)}
            </div>
          </fieldset>
          <div className="practice-seats">
            <label htmlFor="practice-seat">Draft seat{teams === 4 && 's'}</label>
            <div>
              <button type="button" aria-label="Previous seat" onClick={() => setSeat(seat === 1 ? choices : seat - 1)}><Arrow back /></button>
              <select id="practice-seat" value={seat} onChange={event => setSeat(Number(event.target.value))}>
                {Array.from({ length: choices }, (_, i) => <option value={i + 1} key={i}>
                  {teams === 1 ? `Seat ${i + 1} of 16` : `Seats ${seatsAt(i + 1, teams).join(', ')}`}
                </option>)}
              </select>
              <button type="button" aria-label="Next seat" onClick={() => setSeat(seat === choices ? 1 : seat + 1)}><Arrow /></button>
            </div>
          </div>
          <PickPreview seats={seatsAt(seat, teams)} />
          <div className="practice-submit">
            <button type="submit">Start practice <Arrow /></button>
            <p>Saved privately in this tab. Your league stays unchanged.</p>
          </div>
        </form>
      </div>
    </div>
  </section>;
}
