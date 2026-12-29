import './leagueTabs.css';

type Props = {
  items: readonly { id: string; label: string }[];
  active: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
};

/** Supply the available destinations in league, standings, team, pool, settings order. */
export function LeagueTabs({ items, active, onSelect, disabled }: Props) {
  return <nav className="league-tabs" aria-label="League navigation">
    {items.map(({ id, label }) => <button type="button" key={id}
      aria-current={active === id ? 'page' : undefined}
      disabled={disabled} onClick={() => onSelect(id)}>{label}</button>)}
  </nav>;
}
