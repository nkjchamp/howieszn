import { Trophy } from './TrophyArt';
import { SLOTS } from '@howieszn/domain';

const lime = '#cbf564';
const ink = '#102e29';

function DraftCards() {
  return <>
    {[
      { x: 138, tilt: -15, number: '24', color: '#70cfad' },
      { x: 282, tilt: 15, number: '88', color: '#f3f6ef' },
      { x: 210, tilt: 0, number: '12', color: lime },
    ].map(({ x, tilt, number, color }) => <g key={number}
      transform={`translate(${x} ${tilt ? 102 : 91}) rotate(${tilt}) scale(${tilt ? 0.82 : 0.96})`}>
      <rect x="-56" y="-75" width="112" height="154" rx="9" fill="#051c17" opacity=".52" />
      <rect x="-55" y="-80" width="110" height="150" rx="9" fill={color} />
      <path fill={ink} d="M-48 -73H48V63H-48Z" />
      <path fill={color} opacity=".22" d="M48 -73V-12L-48 40V-21Z M48 1V8L-48 60V53Z" />
      <path fill={color} d="M-42 -15L-34 -39L-12 -48Q0 -41 12 -48L34 -39L42 -15L26 -10L24 -16V33H-24V-16L-26 -10Z" />
      <path fill={ink} d="M-11 -48Q0 -25 11 -48M-39 -28L-30 -25L-31 -21L-40 -24M39 -28L30 -25L31 -21L40 -24" />
      <path fill="#fff" opacity=".42" d="M-33 -38L-14 -46L-28 -36L-39 -20Z" />
      <path fill={ink} opacity=".11" d="M24 -16V33H-24V29L19 19Z" />
      <text textAnchor="middle" fill={ink} fontSize="39" y="14" fontWeight="800">{number}</text>
      <path fill={color} d="M-37 44H37V47H-37Z M-23 52H23V55H-23Z" />
    </g>)}
  </>;
}

function StartingSix() {
  return <>
    <path d="M100 123V83L70 53M210 123V87M320 123H355V66" stroke="#acddc5" strokeDasharray="6 6" strokeWidth="2" fill="none" />
    <path d="M70 65V53H82M345 76L355 66L365 76" stroke={lime} fill="none" strokeWidth="3" />
    {SLOTS.map((slot, i) => <g key={slot} transform={`translate(${i < 3 ? 143 + i * 68 : 100 + (i - 3) * 110} ${i < 3 ? 57 : 131})`}>
      <rect x="-30" y="-23" width="60" height="53" rx="8" fill="#081f1c" opacity=".8" />
      <rect x="-30" y="-27" width="60" height="53" rx="8" fill={i === 0 || i === 5 ? lime : '#f3f6ef'} />
      <path d="M-6 -15L-2 -11L6 -19" stroke="#00664e" fill="none" strokeWidth="3.5" />
      <text textAnchor="middle" fill={ink} fontSize="19" y="15" fontWeight="800">{slot}</text>
    </g>)}
  </>;
}

export function PlaybookArt({ step }: { step: number }) {
  const Illustration = [DraftCards, StartingSix, Trophy][step];
  return <div className="guide-art" aria-hidden="true">
    <svg viewBox="0 0 420 184" key={step} fill="none">
      <Illustration />
    </svg>
  </div>;
}
