export function GameModes({ season }: { season: boolean }) {
  return <nav className="game-modes" aria-label="Game mode">
    <a href="/" aria-current={!season ? 'page' : undefined}>Playoff absorption</a>
    <a href="/season" aria-current={season ? 'page' : undefined}>Season-long</a>
  </nav>;
}
