// Entry pages run before the authenticated app or font files are available.
// Keep the presentation shared and self-contained under each page's own CSP.
const mark = 'M9 2H18L14.6 13H23L26.4 2H35L26 30H17.3L20.7 19H12.4L9 30H.5Z';

export const entryIcon = `<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='-4 -6 44 44'%3E%3Crect x='-4' y='-6' width='44' height='44' rx='9' fill='%23102e29'/%3E%3Cpath fill='%23cbf564' d='${mark}'/%3E%3C/svg%3E">`;

export const entryHeader = `<header>
  <svg class="field" aria-hidden="true" viewBox="0 0 440 540" fill="none">
    <defs>
      <pattern id="yards" width="420" height="94" patternUnits="userSpaceOnUse">
        <rect width="420" height="94" fill="#124136" />
        <path d="M0 0H420" stroke="#81bfa7" stroke-width="3" />
        <path d="M30 19V94M197 19V94M223 19V94M390 19V94" stroke="#b8dbc8" stroke-width="10" stroke-dasharray="2 16.8" />
      </pattern>
      <pattern id="grain" width="5" height="5" patternUnits="userSpaceOnUse">
        <circle cx="2.5" cy="2.5" r="1" fill="#102e29" />
      </pattern>
      <path id="ball" d="M-160 0C-149-61-86-103 0-103S149-61 160 0C149 61 86 103 0 103S-149 61-160 0Z"/>
      <clipPath id="skin"><use href="#ball"/></clipPath>
    </defs>
    <g transform="translate(14 8) rotate(17 210 280)" opacity=".32">
      <rect x="-840" y="-388" width="1680" height="1316" fill="url(#yards)" />
      <g fill="#b8dbc8" font-family="Arial, sans-serif" font-size="37" font-weight="900" text-anchor="middle">
        <text x="55" y="106" transform="rotate(90 55 106)">40</text>
        <text x="365" y="106" transform="rotate(-90 365 106)">40</text>
        <text x="55" y="294" transform="rotate(90 55 294)">50</text>
        <text x="365" y="294" transform="rotate(-90 365 294)">50</text>
        <text x="55" y="482" transform="rotate(90 55 482)">40</text>
        <text x="365" y="482" transform="rotate(-90 365 482)">40</text>
      </g>
    </g>
    <g transform="translate(233 279) rotate(-31)">
      <path d="M-340-51H-95M-388-41H-136M-311 67H-85M-399 78H-171" stroke="#cbf564" stroke-width="2" />
      <path d="M-409-8H-100M-320 17H-138M-295 58H-62" stroke="#79a548" stroke-width="6" />
      <path d="M-278-67H-87M-365 31H-188M-279 91H-120" stroke="white" stroke-width="3" />
      <use href="#ball" transform="translate(-8 13)" fill="#091f1a" />
      <use href="#ball" fill="#cbf564" />
      <g clip-path="url(#skin)">
        <path d="M-172 0Q-8 114 165-3V116H-172Z" fill="#7fa736" />
        <path d="M-160-26Q10 72 160-30V125H-160Z" fill="url(#grain)" opacity=".34" />
        <path d="M-101-100Q-145-13-85 99M101-100Q145-13 85 99" stroke="#102e29" stroke-width="17"/>
        <path d="M-156 0Q-110-58 0-58T156 0M-164-6Q0-32 164-6" stroke="#102e29" stroke-width="3"/>
        <path d="M-89-77Q0-118 89-77Q0-108-89-77Z" fill="#f5ffd6" />
      </g>
      <use href="#ball" stroke="#102e29" stroke-width="5" />
      <g stroke-linecap="round">
        <path d="M-65-54Q0-74 65-54" stroke="#102e29" stroke-width="9" />
        <path d="M-54-65L-50-46M-39-69L-36-50M-24-71L-22-52M-8-73L-7-54M8-73L7-54M24-71L22-52M39-69L36-50M54-65L50-46"
          stroke="#102e29" stroke-width="7" />
      </g>
      <path d="${mark}" transform="translate(-24 12) scale(1.4)" fill="#102e29" />
    </g>
  </svg>
  <div class="brand">
    <svg aria-hidden="true" viewBox="0 0 36 32" fill="#cbf564"><path d="${mark}" /></svg>
    howieszn
  </div>
</header>`;

export const entryStyles = `
  * { box-sizing: border-box }
  [hidden] { display: none }
  body {
    --ink: #142b27; --muted: #586961; --green: #00664e;
    --line: #dce3df; --forest: #102e29; --paper: #f3f5f4;
    margin: 0; min-height: 100vh; min-height: 100dvh; padding: 24px;
    display: grid; place-items: center; background: var(--paper); color: var(--ink);
    font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  main {
    width: min(100%, 936px); min-width: 0; min-height: 538px;
    display: grid; grid-template-columns: 46% minmax(0, 1fr);
    border-radius: 18px; overflow: hidden; background: white;
    box-shadow: 0 0 0 1px #102e2910, 0 14px 44px #102e2910;
  }
  header { position: relative; isolation: isolate; overflow: hidden; background: var(--forest); padding: 36px }
  .brand {
    display: flex; align-items: center; gap: 9px; color: white; line-height: 1;
    font-size: 25px; font-weight: 850; font-style: italic; letter-spacing: -1.2px;
  }
  .brand svg { width: 32px }
  .field {
    position: absolute; z-index: -1; top: 50%; left: 50%; transform: translate(-50%, -50%);
    display: block; width: 100%; overflow: visible; pointer-events: none;
  }
  .content { align-self: center; padding: 44px clamp(32px, 5.25vw, 64px); min-width: 0 }
  small { display: block; font-size: 11px; font-weight: 750; color: var(--green); letter-spacing: 1.3px; text-transform: uppercase }
  h1 { margin: 6px 0 12px; font-size: clamp(30px, 5vw, 38px); font-weight: 750; line-height: 1.1; letter-spacing: -1.3px; overflow-wrap: anywhere }
  p { color: var(--muted); margin: 0; font-size: 15px; overflow-wrap: anywhere }
  #spots { color: var(--green); margin-bottom: 8px; font-weight: 700; font-size: 14px }
  [role=alert]:not(:empty) { margin-top: 14px; border-radius: 8px; padding: 12px; background: #fff1ec; color: #913725; font-size: 14px }
  label { display: block; margin: 20px 0 6px; font-size: 14px; font-weight: 650 }
  input, button, a {
    display: block; width: 100%; min-height: 48px; padding: 11px 13px;
    font: inherit; border-radius: 8px;
  }
  input { min-width: 0; background: white; border: 1px solid #81928a; color: inherit }
  input[aria-invalid=true] { border-color: #9e3e2f }
  button, a {
    display: flex; align-items: center; justify-content: center; gap: 12px;
    margin-top: 24px; border: 0; cursor: pointer; font-weight: 650;
    background: var(--green); color: white; text-decoration: none;
  }
  button:enabled::after, a::after {
    content: ""; width: 16px; height: 16px; background: currentColor;
    clip-path: polygon(0 44%, 75% 44%, 43% 12%, 52% 3%, 99% 50%, 52% 97%, 43% 88%, 75% 56%, 0 56%);
  }
  button:hover, a:hover { background: #004f3c }
  button:disabled { cursor: wait; opacity: .72 }
  input:focus, button:focus-visible, a:focus-visible { outline: 3px solid #2876a0; outline-offset: 3px }
  footer { border-top: 1px solid var(--line); margin-top: 26px; padding-top: 20px; font-size: 14px }
  footer p { margin-top: 3px; font-size: inherit }
  @media (max-width: 760px) {
    body { padding: 16px }
    main { width: min(100%, 450px); min-height: 0; grid-template-columns: minmax(0, 1fr) }
    header { display: flex; align-items: center; padding: 22px clamp(20px, 6vw, 32px); min-height: clamp(104px, 32vw, 138px) }
    .brand { font-size: clamp(20px, 5.8vw, 24px); gap: 7px }
    .brand svg { width: 1.25em }
    .field { left: 77%; width: 50% }
    .content { padding: 28px clamp(20px, 6vw, 32px) }
  }
  @media (max-height: 680px) {
    body { padding: 12px }
    header { min-height: clamp(88px, 29vw, 138px) }
    .content { padding-block: 22px }
    label { margin-top: 14px }
    footer, button, a { margin-top: 18px }
    footer { padding-top: 14px }
  }
`;
