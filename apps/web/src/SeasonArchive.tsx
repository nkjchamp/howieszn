import { useEffect, useRef, useState } from 'react';
import { Archive, CheckCircle2, ChevronLeft, Download, FileSpreadsheet, Mail, RotateCcw } from 'lucide-react';
import {
  createYahooRecapReader, DomainError, HISTORY_CSV_HEADER, historyRecord, MAX_HISTORY_FILE_BYTES,
  MAX_HISTORY_ROWS, parseHistoryCsv, reviewHistory, type HistoryBatch, type HistoryRow,
} from '@howieszn/domain';
import { Button, Modal, Panel } from './controls';
import './seasonArchive.css';

type Props = {
  leagueName: string; batches: HistoryBatch[]; demo: boolean; busy: boolean; error: string;
  onImport: (rows: HistoryRow[]) => Promise<boolean>; onUndo: (id: number) => Promise<boolean>; onExit: () => void;
};

const template = 'data:text/csv;charset=utf-8,' + encodeURIComponent(HISTORY_CSV_HEADER + '\r\n');
const example = [HISTORY_CSV_HEADER,
  '2025,1,Hawks,Foxes,98.25,114.75,Sample archive',
  '2025,2,Otters,Hawks,105.75,119.25,Sample archive',
  '2025,3,Foxes,Hawks,112.5,112.5,Sample archive',
  '2024,8,Foxes,Otters,101,87.125,Sample archive',
];
const points = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3, useGrouping: false });
const matchups = (n: number) => n + (n === 1 ? ' matchup' : ' matchups');
const years = (rows: HistoryRow[]) => [...new Set(rows.map(r => r.year))].sort((a, b) => b - a);

async function readText(file: File) {
  if (file.size > MAX_HISTORY_FILE_BYTES) throw new DomainError('INVALID_HISTORY', 'Each file must be 1 MB or smaller.');
  return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
}

function Games({ rows, statuses }: {
  rows: (HistoryRow & { batchId?: number })[]; statuses?: ReturnType<typeof reviewHistory>['statuses'];
}) {
  return <ol className="sa-games" aria-label={statuses ? 'Import rows' : 'Saved matchups'}>
    {rows.map((r, i) => <li key={i}>
      <div className="sa-date">
        <b>{r.year} · Week {r.week}</b>
        {statuses && <small>Row {i + 2} · <strong className={'sa-' + statuses[i]}>{statuses[i]}</strong></small>}
      </div>
      <div className="sa-pair">
        <span>{r.team}</span><b>{points.format(r.pointsFor)}</b>
        <span>{r.opponent}</span><b>{points.format(r.pointsAgainst)}</b>
      </div>
      <div className="sa-source">
        <small>Source{r.batchId !== undefined && ' · Import #' + r.batchId}</small>
        {r.source}
      </div>
    </li>)}
  </ol>;
}

function SavedGames({ saved, year, onYear }: {
  saved: (HistoryRow & { batchId: number })[]; year: number; onYear: (year: number) => void;
}) {
  const [team, setTeam] = useState('');
  const season = saved.filter(r => r.year === year);
  const teams = [...new Set(season.flatMap(r => [r.team, r.opponent]))].sort((a,b) => a.localeCompare(b));
  const selected = teams.includes(team) ? team : '';
  const visible = season.filter(r => !selected || r.team === selected || r.opponent === selected)
    .sort((a, b) => a.week - b.week);
  const weeks = [...new Set(visible.map(row => row.week))];
  const coverage = weeks.length > 2 && weeks.at(-1)! - weeks[0] + 1 === weeks.length
    ? weeks[0] + '–' + weeks.at(-1) : weeks.join(', ');
  const record = selected && historyRecord(visible, year, selected);

  return <Panel>
    <div className="sa-filters">
      <label>Season year
        <select value={year} onChange={e => onYear(Number(e.target.value))}>
          {years(saved).map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <label>Filter by team
        <select value={selected} onChange={e => setTeam(e.target.value)}>
          <option value="">All teams</option>
          {teams.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      <span className="status-pill warn">Partial history</span>
    </div>
    <div className="sa-caption" role="status">
      <h2>{matchups(visible.length)} · {weeks.length === 1 ? 'Week' : 'Weeks'} {coverage}</h2>
      {record && <dl>
        <div><dt>W–L–T</dt><dd>{record.wins}–{record.losses}–{record.ties}</dd></div>
        <div><dt>Points for</dt><dd>{points.format(record.pointsFor)}</dd></div>
        <div><dt>Points against</dt><dd>{points.format(record.pointsAgainst)}</dd></div>
      </dl>}
      <p>{record ? 'Totals include only the imported games shown, including any postseason games.'
        : 'Some games may be missing. Choose a team to see its record in these games.'}</p>
    </div>
    <Games rows={visible} />
  </Panel>;
}

export function SeasonArchive({ leagueName, batches, demo, busy, error, onImport, onUndo, onExit }: Props) {
  const csv = useRef<HTMLInputElement>(null);
  const leaving = useRef(false);
  const [reading, setReading] = useState(false);
  const [proposal, setProposal] = useState<{ name: string; rows: HistoryRow[] }>();
  const [recaps, setRecaps] = useState(false);
  const [editing, setEditing] = useState(false);
  const [problem, report] = useState('');
  const [receipt, announce] = useState('');
  const [undo, setUndo] = useState<HistoryBatch>();
  const [year, setYear] = useState<number>();
  const pending = busy || reading;
  const saved = batches.flatMap(b => b.rows.map(r => ({ ...r, batchId: b.id })));
  const seasons = years(saved);
  const selectedYear = year && seasons.includes(year) ? year : seasons[0];
  const review = proposal && reviewHistory(saved, proposal.rows);
  const dirty = !!proposal || editing;

  useEffect(() => {
    if (!dirty && !pending) return;
    const guard = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty, pending]);

  function present(name: string, rows: HistoryRow[]) {
    setProposal({ name, rows });
    report('');
    announce('');
    setRecaps(false);
    setEditing(false);
    window.scrollTo(0, 0);
  }
  async function read(files: File[], yahoo?: { name: string; year: number }) {
    setReading(true);
    report('');
    announce('');
    let index = 0;
    try {
      if (yahoo) {
        if (!yahoo.name || !files.length || files.length > 22) {
          report('Enter the league name and choose 1 to 22 recaps from the same season.');
          return;
        }
        const parse = createYahooRecapReader(yahoo.name, yahoo.year);
        const rows: HistoryRow[] = [];
        // Parse locally as plain text. Never load the HTML or open links in the email.
        for (const file of files) {
          rows.push(parse(await readText(file)));
          index++;
        }
        present('Yahoo weekly recaps', rows);
      } else {
        present(files[0].name, parseHistoryCsv(await readText(files[0])));
      }
    } catch (failure) {
      const message = failure instanceof DomainError ? failure.message : 'Couldn’t read the file. Save it as UTF-8 and try again.';
      report(yahoo ? 'Recap ' + (index + 1) + ' of ' + files.length + ' · ' + message : message);
    } finally {
      setReading(false);
    }
  }
  function cancelRecaps() {
    if (pending || (editing && !window.confirm('Discard these recap details?'))) return;
    setRecaps(false);
    setEditing(false);
    report('');
  }
  async function save() {
    if (!review || pending || review.conflicts.length || !review.additions.length) return;
    if (await onImport(review.additions)) {
      const skipped = review.duplicates ? ' Skipped ' + review.duplicates + ' duplicate ' + (review.duplicates === 1 ? 'row.' : 'rows.') : '';
      announce('Saved ' + matchups(review.additions.length) + '.' + skipped);
      setYear(years(review.additions)[0]);
      setProposal(undefined);
    }
    window.scrollTo(0, 0);
  }
  async function remove() {
    if (!undo || pending) return;
    if (await onUndo(undo.id)) {
      announce('Removed ' + matchups(undo.rows.length) + ' from import #' + undo.id + '.');
      report('');
    }
    setUndo(undefined);
    window.scrollTo(0, 0);
  }

  return <section className="sa-archive">
    <Button variant="quiet" disabled={pending} onClick={() => {
      if (dirty && !window.confirm('Discard the import you haven’t saved?')) return;
      leaving.current = true;
      onExit();
    }}><ChevronLeft size={16} />Back to leagues</Button>
    <header className="sa-heading">
      <div><p className="eyebrow">{leagueName} · Season Long</p><h1>League history</h1></div>
      <span className="tag">Commissioner only</span>
    </header>
    <p className="sa-intro">{demo ? 'Use fictional data. Changes stay in this tab until you reload.'
      : 'Files stay on this device. Only the matchups you confirm are sent to this league’s archive.'}
      {' '}Imports stay separate from drafts, standings and friend groups.</p>
    {receipt && <p className="callout sa-receipt" role="status"><CheckCircle2 size={18} />{receipt}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    {proposal && review ? <Panel title="Review import" className="sa-review"
      accessory={<Button disabled={pending} onClick={() => setProposal(undefined)}>Cancel</Button>}>
      <div className="sa-review-top">
        <p className="muted">{proposal.name} · {years(proposal.rows).join(', ')}</p>
        <h3 role="status">{review.additions.length} new · {review.duplicates} duplicate{review.duplicates === 1 ? '' : 's'} · {review.conflicts.length} conflict{review.conflicts.length === 1 ? '' : 's'}</h3>
        {review.conflicts.length ? <div role="alert" className="inline-error">
          <b>Nothing saved. Resolve these conflicts before importing.</b>
          {review.conflicts.map(message => <p key={message}>{message}</p>)}
        </div> : !review.additions.length ? <p>No changes. All these matchups are already saved.</p>
          : <p>Check the team names, scores and sources before saving to <b>{leagueName}</b>. Duplicate rows will be skipped.</p>}
      </div>
      <Games rows={proposal.rows} statuses={review.statuses} />
      <div className="sa-save">
        <b>{matchups(review.additions.length)} to add</b>
        <Button variant="primary" disabled={pending || !!review.conflicts.length || !review.additions.length}
          onClick={save}>{busy ? 'Saving…' : 'Save matchups'}</Button>
      </div>
    </Panel> : <>
      <Panel className="sa-import">
        <div className="sa-actions">
          <h2><Archive size={19} />{saved.length ? matchups(saved.length) + ' saved' : 'Bring in past matchups'}</h2>
          <input type="file" hidden aria-label="Matchup CSV" accept=".csv,text/csv" ref={csv} disabled={pending}
            onChange={e => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (file) void read([file]);
            }} />
          {demo && <Button variant="primary" disabled={pending} onClick={() => present('Fictional scores', parseHistoryCsv(example.join('\n')))}>Try sample</Button>}
          <Button variant={demo ? 'secondary' : 'primary'} disabled={pending} onClick={() => csv.current?.click()}>
            <FileSpreadsheet size={16} />{reading && !recaps ? 'Reading…' : 'Choose CSV'}</Button>
          <Button disabled={pending} onClick={() => { report(''); setRecaps(true); }}><Mail size={16} />Import Yahoo recaps</Button>
        </div>
        {problem && !recaps && <p role="alert" className="inline-error">{problem}</p>}
        <details open={!saved.length} className="sa-template">
          <summary>CSV template and example</summary>
          <p>Enter one matchup per row. Include the header and up to {MAX_HISTORY_ROWS} matchups per file. Choose a CSV to review before saving.</p>
          <code>{example.slice(0, 2).join('\n')}</code>
          <a href={template} download="league-matchups.csv"><Download size={16} />Download template</a>
        </details>
      </Panel>
      {!!saved.length && <>
        <SavedGames key={selectedYear} saved={saved} year={selectedYear} onYear={setYear} />
        <details className="panel sa-imports">
          <summary>Manage imports</summary>
          {[...batches].reverse().map(batch => <div key={batch.id}>
            <span><b>Import #{batch.id}</b> · {matchups(batch.rows.length)}<br />{years(batch.rows).join(', ')}</span>
            <Button disabled={pending} onClick={() => setUndo(batch)}><RotateCcw size={15} />Undo import</Button>
          </div>)}
        </details>
      </>}
    </>}
    {recaps && <Modal title="Import Yahoo recaps" onClose={cancelRecaps}>
      <form onChange={() => setEditing(true)} onSubmit={e => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        void read(data.getAll('recaps').filter(f => f instanceof File),
          { name: String(data.get('league')).trim(), year: Number(data.get('year')) });
      }}>
        <div className="modal-body ld-stack">
          <p>Choose up to 22 weekly Yahoo Fantasy email bodies saved as HTML from one season. Check the scores against any later corrections.</p>
          <label>Yahoo league name<input required maxLength={100} disabled={pending} autoComplete="off" name="league" placeholder="Exact name in the emails" /></label>
          <label>Season start year<input required disabled={pending} inputMode="numeric" type="number" min={1900} max={2100} name="year" /></label>
          <label>Recap files (.html)<input required disabled={pending} multiple name="recaps" type="file" accept=".html,.htm,text/html" /></label>
          {problem && <p role="alert" className="inline-error">{problem}</p>}
        </div>
        <div className="modal-actions">
          <Button disabled={pending} onClick={cancelRecaps}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={pending}>{reading ? 'Reading…' : 'Review recaps'}</Button>
        </div>
      </form>
    </Modal>}
    {undo && <Modal title={'Undo import #' + undo.id + '?'} onClose={() => { if (!pending) setUndo(undefined); }}>
      <div className="modal-body">
        <p>Remove {matchups(undo.rows.length)} from {years(undo.rows).join(', ')} in <b>{leagueName}</b>? Other imports and game results will stay in place.</p>
      </div>
      <div className="modal-actions">
        <Button disabled={pending} onClick={() => setUndo(undefined)}>Cancel</Button>
        <Button variant="danger" disabled={pending} onClick={remove}>{busy ? 'Removing…' : 'Undo import'}</Button>
      </div>
    </Modal>}
  </section>;
}
