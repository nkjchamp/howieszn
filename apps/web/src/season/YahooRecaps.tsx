import { useState } from 'react';
import { createYahooRecapReader, DomainError } from '@howieszn/domain';
import type { HistoryRow } from '@howieszn/domain';
import './yahoo-recaps.css';

export function YahooRecaps({ onReview, pending, reading, setReading }: {
  onReview: (rows: HistoryRow[]) => void;
  pending: boolean;
  reading: boolean;
  setReading: (reading: boolean) => void;
}) {
  const [error, setError] = useState('');

  async function review(form: HTMLFormElement) {
    const data = new FormData(form);
    const league = String(data.get('league')).trim();
    const year = Number(data.get('year'));
    const files = data.getAll('recaps').filter(file => file instanceof File);
    if (!league || !files.length || files.length > 22) {
      setError('Enter the league name and select up to 22 weekly recaps from one season.');
      return;
    }
    setReading(true);
    setError('');
    const rows: HistoryRow[] = [];
    const read = createYahooRecapReader(league, year);
    for (const file of files) {
      try {
        if (file.size > 1024 * 1024) throw new DomainError('INVALID_HISTORY', 'Choose a recap smaller than 1 MB.');
        // Never mount the message or follow links. Only the parsed matchup leaves this component.
        const html = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        rows.push(read(html));
      } catch (e) {
        const message = e instanceof DomainError ? e.message : 'Choose a UTF-8 HTML recap or use the CSV template.';
        setError(file.name + ' — ' + message);
        setReading(false);
        return;
      }
    }
    setReading(false);
    onReview(rows);
  }

  return <details className="panel sz-recaps">
    <summary>Import Yahoo weekly recaps</summary>
    <p>Use the HTML body of each Yahoo Fantasy email from a single season. Enter the year the season began and the exact league name shown in the recaps.</p>
    <form onSubmit={event => { event.preventDefault(); void review(event.currentTarget); }}>
      <fieldset disabled={pending || reading}>
        <label>Yahoo league name<input required name="league" autoComplete="off" /></label>
        <label>Season start year<input required name="year" inputMode="numeric" type="number" min="1900" max="2100" /></label>
        <label>Recap files (.html)<input required multiple name="recaps" type="file" accept=".html,.htm,text/html" /></label>
        <button className="button" type="submit">{reading ? 'Reading…' : 'Review recaps'}</button>
      </fieldset>
    </form>
    {error && <div className="inline-error" role="alert">{error}</div>}
    <p>The email files stay on this device. Only matchups you save will appear in the shared preview. Check scores against any later stat corrections.</p>
  </details>;
}
