import type { Season } from './leagueDirectory';

// Small sport-specific marks work at the same sizes as team avatars.
export function LeagueMark({ mode }: { mode: Season['mode'] }) {
  return <svg className={'ld-mark ' + mode} width="44" height="44" viewBox="0 0 44 44"
    aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    {mode === 'playoffs' ? <>
      <path d="M6 11h3m-3 7h3m-3 7h3m-3 7h3m26-21h3m-3 7h3m-3 7h3m-3 7h3" opacity=".45" strokeWidth="1.3" />
      <circle cx="16" cy="32" r="3" />
      <path d="M16 29v-6l12-8V9m-4 4 4-4 4 4M25 26l5 5m0-5-5 5" />
    </> : mode === 'bracket' ? <>
      <path d="M8 10h8v10H8m8-5h9v14h-9M8 24h8v10H8m17-12h6" />
      <circle cx="34" cy="22" r="2.6" />
    </> : <>
      <path d="M10 20h24M15 10v5m14-5v5M15 26h3m6 0h3" />
      <rect x="10" y="13" width="24" height="20" rx="3" />
    </>}
  </svg>;
}
