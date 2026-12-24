const lime = '#cbf564';
const ink = '#102e29';

export function Trophy() {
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
