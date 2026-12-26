import { useRef, useState } from 'react';
import { DomainError, HISTORY_CSV_HEADER, historyRecord, MAX_HISTORY_ROWS, parseHistoryCsv, reviewHistory } from '@howieszn/domain';
import type { HistoryBatch, HistoryRow } from '@howieszn/domain';
import { Confirm } from './shared.tsx';
import type { SeasonProps } from './shared.tsx';
import { YahooRecaps } from './YahooRecaps.tsx';
import './history.css';

const template = 'data:text/csv;charset=utf-8,' + encodeURIComponent(HISTORY_CSV_HEADER + '\r\n');
const points = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3, useGrouping: false });
const matchups = (n: number) => `${n} matchup${n === 1 ? '' : 's'}`;
const years = (rows: HistoryRow[]) => [...new Set(rows.map(row => row.year))].sort((a, b) => b - a);

function Games({ rows, review = false }: { rows: (HistoryRow & { batchId?: number })[]; review?: boolean }) {
  return <ol className="sz-history-games" aria-label={review ? 'Import rows' : 'Saved matchups'}>
    {rows.map((row, i) => <li key={i}>
      <div className="sz-history-date">
        {review && <small>Row {i + 2} · {row.year}</small>}
        <b>Week {row.week}</b>
      </div>
      <div className="sz-history-pair">
        <span>{row.team}</span><b>{points.format(row.pointsFor)}</b>
        <span>{row.opponent}</span><b>{points.format(row.pointsAgainst)}</b>
      </div>
      <div className="sz-history-source">
        <small>Source{row.batchId !== undefined && ` · Import #${row.batchId}`}</small>
        {row.source}
      </div>
    </li>)}
  </ol>;
}

export function LeagueHistory({ state, send, pending }: SeasonProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [readingRecaps, setReadingRecaps] = useState(false);
  const [proposal, setProposal] = useState<{ name: string; rows: HistoryRow[] }>();
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState('');
  const [undo, setUndo] = useState<HistoryBatch>();
  const [year, setYear] = useState<number>();
  const [team, setTeam] = useState('');
  const batches = state.history ?? [];
  const saved = batches.flatMap(batch => batch.rows.map(row => ({ ...row, batchId: batch.id })));
  const seasons = years(saved);
  const selectedYear = year && seasons.includes(year) ? year : seasons[0];
  const season = saved.filter(row => row.year === selectedYear);
  const teams = [...new Set(season.flatMap(row => [row.team, row.opponent]))].sort((a, b) => a.localeCompare(b));
  const selectedTeam = teams.includes(team) ? team : '';
  const visible = season.filter(r => !selectedTeam || r.team === selectedTeam || r.opponent === selectedTeam)
    .sort((a, b) => a.week - b.week);
  const weeks = [...new Set(visible.map(row => row.week))];
  const coverage = weeks.length > 2 && weeks.at(-1)! - weeks[0] + 1 === weeks.length
    ? weeks[0] + '–' + weeks.at(-1) : weeks.join(', ');
  const record = selectedTeam && historyRecord(visible, selectedYear, selectedTeam);
  const review = proposal && reviewHistory(state, proposal.rows);

  async function readFile(csv: File) {
    setError('');
    setReceipt('');
    setReading(true);
    try {
      if (csv.size > 1024 * 1024) {
        setError('Choose a CSV file up to 1 MB.');
        return;
      }
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await csv.arrayBuffer());
      setProposal({ name: csv.name, rows: parseHistoryCsv(text) });
    } catch (e) {
      setError(e instanceof DomainError ? e.message : 'Could not read this file. Save it as a UTF-8 CSV and try again.');
    } finally {
      setReading(false);
    }
  }

  async function save() {
    if (!proposal || !review || review.conflicts.length || !review.additions.length) return;
    if (await send({ type: 'history.import', rows: review.additions })) {
      const skipped = review.duplicates ? ` Skipped ${review.duplicates} duplicate ${review.duplicates === 1 ? 'row' : 'rows'}.` : '';
      setReceipt(`Saved ${matchups(review.additions.length)}.${skipped}`);
      setYear(years(review.additions)[0]);
      setTeam('');
      setProposal(undefined);
      window.scrollTo(0, 0);
    }
  }

  return <div className="sz-history">
    <div className="sz-title">
      <div><div className="eyebrow">{state.name} / Season-long</div><h1>League history</h1></div>
      {!proposal && <div className="sz-history-actions">
        <a href={template} download="league-matchups.csv">Download template</a>
        <input type="file" hidden aria-label="Matchup CSV" accept=".csv,text/csv" ref={fileInput} disabled={pending || readingRecaps || reading}
          onChange={e => {
            const csv = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (csv) void readFile(csv);
          }} />
        <button className="button primary" disabled={reading || readingRecaps || pending} onClick={() => fileInput.current?.click()}>
          {reading ? 'Reading…' : 'Choose CSV'}
        </button>
      </div>}
    </div>
    {!proposal && <YahooRecaps pending={pending || reading} reading={readingRecaps} setReading={setReadingRecaps} onReview={rows => {
      setProposal({ name: 'Yahoo recaps', rows });
      setError('');
      setReceipt('');
      window.scrollTo(0, 0);
    }} />}
    {receipt && <p role="status" className="notice">{receipt}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    {proposal && review ? <section className="panel">
      <div className="panel-heading">
        <div><h2>Review import</h2><p className="muted">{proposal.name} · {years(proposal.rows).join(', ')}</p></div>
        <button className="button" disabled={pending} onClick={() => setProposal(undefined)}>Cancel</button>
      </div>
      <div className="panel-body">
        <h3 role="status">{review.additions.length} new · {review.duplicates} duplicate{review.duplicates === 1 ? '' : 's'} · {review.conflicts.length} conflict{review.conflicts.length === 1 ? '' : 's'}</h3>
        {review.conflicts.length > 0 ? <div role="alert" className="inline-error">
          <b>Nothing saved. Resolve these conflicts and try again.</b>
          {review.conflicts.map(message => <p key={message}>{message}</p>)}
        </div> : !review.additions.length ? <p>No changes. All these matchups are already saved.</p>
          : <p>Check the team names, scores and sources. Duplicate rows will be skipped. Anyone with access to this preview can see saved results.</p>}
      </div>
      <Games rows={proposal.rows} review />
      <div className="sz-history-save">
        <span>{matchups(review.additions.length)} to add</span>
        <button className="button primary" disabled={pending || !!review.conflicts.length || !review.additions.length}
          onClick={save}>{pending ? 'Saving…' : 'Save matchups'}</button>
      </div>
    </section> : !saved.length ? <section className="panel panel-body sz-history-empty">
        <div>
          <h2>Bring past matchups into your league</h2>
          <p>Download the template and enter one matchup per row. Choose the CSV to review up to {MAX_HISTORY_ROWS} results before saving.</p>
          <p>Imported results stay separate from simulated seasons. Everyone with access to this preview can see them.</p>
        </div>
        <div className="sz-history-sample">
          <div className="eyebrow">Example CSV row</div>
          {[HISTORY_CSV_HEADER, '2024,1,Hawks,Foxes,98.25,114.75,League archive'].map(line =>
            <code key={line}>{line.split(',').map((cell, i) => <span key={i}>{i > 0 && <>,<wbr /></>}{cell}</span>)}</code>)}
        </div>
      </section> : <>
        <section className="panel">
          <div className="sz-history-filters">
            <label>Season year
              <select value={selectedYear} onChange={e => { setYear(Number(e.target.value)); setTeam(''); }}>
                {seasons.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label>Filter by team
              <select value={selectedTeam} onChange={e => setTeam(e.target.value)}>
                <option value="">All teams</option>
                {teams.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <span className="status-pill warn">Partial history</span>
          </div>
          <div className="sz-caption" role="status">
            <b>{matchups(visible.length)} · {weeks.length === 1 ? 'Week' : 'Weeks'} {coverage}</b>
            {record && <dl className="sz-history-stats">
              <div><dt>W–L–T</dt><dd>{record.wins}–{record.losses}–{record.ties}</dd></div>
              <div><dt>Points for</dt><dd>{points.format(record.pointsFor)}</dd></div>
              <div><dt>Points against</dt><dd>{points.format(record.pointsAgainst)}</dd></div>
            </dl>}
            <p>{record ? 'Totals cover these imported games only, including any postseason games.' : 'Only imported scores appear here. Some matchups may be missing. Simulated games stay separate.'}</p>
          </div>
          <Games rows={visible} />
        </section>
        <details className="panel sz-history-imports">
          <summary>Manage imports</summary>
          {batches.slice().reverse().map(batch => <div key={batch.id}>
            <span><b>Import #{batch.id}</b> · {matchups(batch.rows.length)}<br />{years(batch.rows).join(', ')}</span>
            <button className="button" disabled={pending || reading || readingRecaps} onClick={() => setUndo(batch)}>Undo import</button>
          </div>)}
        </details>
        <p className="muted">This preview is shared. Only import data that everyone here can see.</p>
    </>}
    {undo && <Confirm title={`Undo import #${undo.id}?`} action="Undo import" destructive pending={pending}
      onCancel={() => setUndo(undefined)} onConfirm={async () => {
        if (await send({ type: 'history.undo', batchId: undo.id })) {
          setReceipt(`Removed ${matchups(undo.rows.length)} from import #${undo.id}.`);
          setError('');
          window.scrollTo(0, 0);
        }
        setUndo(undefined);
      }}>
      <p>This removes {matchups(undo.rows.length)} from {years(undo.rows).join(', ')} for everyone. Other imports and the simulated season stay saved.</p>
    </Confirm>}
  </div>;
}
