import type { LeagueRules, Position, ScoringRule, StatKey } from '@howieszn/domain';

type Scoring = LeagueRules['scoring'];

// An off rule has no active rate. A position can still opt out when Base is on.
export function setPositionRule(scoring: Scoring, position: Position, key: StatKey, rule?: ScoringRule): Scoring {
  const base = scoring.base[key];
  const positions = { ...scoring.positions };
  const custom = { ...positions[position] };
  const differs = rule && (rule.enabled !== base.enabled ||
    (rule.enabled && (rule.value !== base.value || rule.mode !== base.mode)));
  if (differs) custom[key] = rule;
  else delete custom[key];
  if (Object.keys(custom).length) positions[position] = custom;
  else delete positions[position];
  return { ...scoring, positions };
}

// Earlier setup saves could contain an explicit Off even when Base was off.
// Clean the editor's copy only. Opening setup never writes to the league.
export function withoutDuplicateOffRules(scoring: Scoring): Scoring {
  let result = scoring;
  for (const position of Object.keys(scoring.positions) as Position[]) {
    const custom = scoring.positions[position]!;
    for (const key of Object.keys(custom) as StatKey[]) {
      if (!scoring.base[key].enabled && !custom[key]!.enabled) {
        result = setPositionRule(result, position, key);
      }
    }
  }
  return result;
}
