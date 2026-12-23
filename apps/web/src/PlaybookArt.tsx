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

function Trophy() {
  return <>
    {[1, -1].map(sign => <g key={sign} transform={`translate(210 0) scale(${sign} 1)`}>
      <path d="M159 32H111V132H159M111 82H56" fill="none" stroke="#97cbb1" strokeWidth="3" />
      <path d="M159 32H135M159 132H135" stroke="#f3f6ef" strokeWidth="12" strokeLinecap="round" />
      <path d="M119 82H97" stroke={lime} strokeWidth="12" strokeLinecap="round" />
      <path d="M37 40H69Q69 85 28 90" fill="none" stroke="#98cd3e" strokeWidth="10" strokeLinejoin="round" />
      <path d="M37 37H70Q69 77 36 86" fill="none" stroke="#e3ff91" strokeWidth="4" strokeLinejoin="round" />
      <path fill={lime} d="M84 12L87 21L96 24L87 27L84 36L81 27L72 24L81 21ZM73 103L75 110L82 112L75 114L73 121L71 114L64 112L71 110Z" />
    </g>)}
    <path fill="#86b834" d="M199 91H221Q218 133 243 140H177Q202 133 199 91" />
    <path fill={lime} d="M204 104H212V139H188Q202 129 204 104" />
    <path fill={lime} d="M159 24H261Q259 109 210 111Q161 109 159 24" />
    <path fill="#a3d537" d="M248 24H261Q259 109 210 111Q243 103 248 24" />
    <path fill="#efffc0" d="M167 25H178Q178 68 190 89Q170 72 167 25" />
    <rect x="153" y="17" width="114" height="10" rx="4" fill="#e8ff99" />
    <path transform="translate(191 47) scale(1.1)" fill={ink} d="M9 2H18L14.6 13H23L26.4 2H35L26 30H17.3L20.7 19H12.4L9 30H.5Z" />
    <path fill={lime} d="M176 137H244V148H176Z" />
    <rect x="166" y="145" width="88" height="25" rx="4" fill="#0b211c" stroke="#80ab90" strokeWidth="2" />
    <rect x="188" y="154" width="44" height="7" rx="1" fill="#def18d" />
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
