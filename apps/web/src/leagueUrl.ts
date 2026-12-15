// Keep each tab pinned to its league, even when the commissioner has several open.
const selected = new URLSearchParams(location.search).get('league');
export const leagueId = selected && selected !== 'demo-league' ? selected : undefined;
export const leagueQuery = leagueId ? '?league=' + encodeURIComponent(leagueId) : '';
