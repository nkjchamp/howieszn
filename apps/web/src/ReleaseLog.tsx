import { useEffect, useState } from 'react';
import changelog from '../../../docs/product/CHANGELOG.md?raw';
import { changeCheck, checkedMarkdown, checkKey, readChecks } from './releaseChecks';
import './release-log.css';

type Destination = '/' | '/setup/scoring' | '/setup/order' | '/setup' | '/practice' | '/updates';
type Props = { storageKey: string; onGo: (path: Destination) => void };

// Include only the reviewed screenshots. Vite emits file URLs, so the browser
// doesn't fetch a screenshot until the corresponding gallery opens.
const assets = import.meta.glob<string>([
  '../../../docs/validation/group-invites/{host,join,filled,full}.png',
  '../../../docs/validation/lineup-swaps/{teams,swaps}.png',
  '../../../docs/validation/nfl-leagues/{create,invitations,scores,stats}.png',
  '../../../docs/validation/scoring-reset/{custom,inherited}.png',
  '../../../docs/validation/league-practice/{seats,picks}.png',
  '../../../docs/validation/draft-order/{seats,managers}.png',
  '../../../docs/validation/commissioner-setup/{setup,review}.png',
  '../../../docs/validation/practice-draft/{setup,board}.png',
  '../../../docs/validation/hosted-preview/mobile-sign-in.png',
  '../../../docs/validation/timed-draft/{confirmation,manager-access}.png',
  '../../../docs/validation/draft-hierarchy/{mobile,board}.png',
], { eager: true, import: 'default', query: '?url' });

const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const screenUrl = (path: string) => assets[path.replace('../validation/', '../../../docs/validation/')];

// The release log uses a small Markdown subset. Render text through React,
// with local destinations and screenshot paths allowlisted separately.
const releases = changelog.split(/^## /m).slice(1).flatMap(entry => {
  const [heading, description, example = '', note = '', ...links] = entry.trim().split(/\r?\n\r?\n/);
  const [version, title] = heading.split(' · ');
  const [day, sequence] = version.split('.');
  if (!title || !description || !example || !note || !sequence || !Number.isFinite(Date.parse(day))) return [];
  const screenshots: { url: string; caption: string }[] = [];
  let action: { path: Destination; label: string } | undefined;
  for (const [, label, href] of links.join('\n').matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    if (href.startsWith('../validation/')) {
      const url = screenUrl(href);
      if (url) screenshots.push({ url, caption: label });
    } else {
      const path = href.replace('https://howieszn-preview.onrender.com', '');
      if (path === '/setup/scoring' || path === '/setup/order' || path === '/setup' || path === '/practice' || path === '/') action = { path, label };
    }
  }
  return {
    version, title, day, sequence, description, action, screenshots,
    example: example.replace(/^\*\*Try it\*\* /, ''),
    note: note.replace(/^\*\*Good to know\*\* /, ''),
  };
});

const versions = releases.map(release => release.version);

function download(tested: ReadonlySet<string>) {
  // Keep screenshot links usable outside the repository in a signed-in browser.
  const markdown = checkedMarkdown(changelog, tested).replace(/\((\.\.\/validation\/[^)]+)\)/g, (_, path) =>
    '(' + new URL(screenUrl(path) ?? '/updates', window.location.href).href + ')');
  const file = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = file;
  link.download = 'Howieszn-release-log-' + (releases[0]?.version ?? 'web') + '.md';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(file), 60_000);
}

function Screenshots({ images }: { images: typeof releases[number]['screenshots'] }) {
  const [visible, setVisible] = useState(false);
  return <details className="release-images" onToggle={event => setVisible(event.currentTarget.open)}>
    <summary>{images.length === 1 ? 'View screenshot' : 'View screenshots'}</summary>
    {visible && images.map(({ url, caption }) => <figure key={url}>
      <a href={url} target="_blank" rel="noreferrer" aria-label={'Open ' + caption + ' in a new tab'}>
        <img src={url} alt={caption} loading="lazy" decoding="async" />
      </a>
      <figcaption>{caption}</figcaption>
    </figure>)}
  </details>;
}

export function ReleaseLog(props: Props) {
  return <ReleasePage key={props.storageKey} {...props} />;
}

function ReleasePage({ storageKey, onGo }: Props) {
  const [checks, setChecks] = useState(() => readChecks(storageKey, versions));
  useEffect(() => {
    if (checks.temporary) return;
    function sync(event: StorageEvent) {
      if (event.key === null || versions.some(version => event.key === checkKey(storageKey, version))) {
        setChecks(readChecks(storageKey, versions));
      }
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [storageKey, checks.temporary]);
  useEffect(() => {
    const prior = document.title;
    document.title = 'Release log · Howieszn';
    return () => { document.title = prior; };
  }, []);
  return <main className="release-log">
    <header>
      <div className="wordmark"><b aria-hidden="true">h</b>howieszn</div>
      <button className="button quiet" onClick={() => onGo('/')}><span aria-hidden="true">←</span> Back to league</button>
    </header>
    <div className="release-heading">
      <div>
        <div className="eyebrow">Web preview</div>
        <h1>Release log</h1>
      </div>
      <button className="button" onClick={() => download(checks.tested)}>
        <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 2v11m-4-4 4 4 4-4M3 14v3h14v-3" />
        </svg>
        Download log
      </button>
    </div>
    <div className="release-progress">
      <div role="status">
        <strong>{checks.tested.size} of {versions.length} tested</strong>
        <span>{checks.temporary ? 'Storage unavailable. Changes last until you leave this page.' : 'Your checks stay in this browser.'}</span>
      </div>
      <progress value={checks.tested.size} max={versions.length} aria-label="Releases tested" />
    </div>
    {releases.map(({ version, title, day, sequence, description, example, note, action, screenshots }, i) =>
      <details className="release-entry" key={version} open={i === 0}>
        <summary>
          <span className="release-meta">
            {i === 0 && <strong>Latest</strong>}
            <time dateTime={day}>{date.format(new Date(day))}</time>
            <span className="release-number"><span>Update </span>{sequence}</span>
            <span className="release-state">
              {checks.tested.has(version) ? 'Tested' : 'To test'}
            </span>
          </span>
          <span className="release-title">{title}</span>
        </summary>
        <div className="release-body">
          <p>{description}</p>
          <div className="release-trial">
            <p><b>Try it</b> {example}</p>
            <label className="release-check">
              <input type="checkbox" checked={checks.tested.has(version)}
                onChange={event => setChecks(changeCheck(storageKey, checks, version, event.currentTarget.checked))} />
              Mark as tested<span className="sr-only"> · {title}</span>
            </label>
          </div>
          <p><b>Good to know</b> {note}</p>
          {action && <button className="button primary" onClick={() => onGo(action.path)}>
            {action.label} <span aria-hidden="true">→</span>
          </button>}
          {screenshots.length > 0 && <Screenshots images={screenshots} />}
        </div>
      </details>)}
    <p className="release-footnote">Screenshots show example leagues. The demo uses sample games. New NFL leagues use the current season.</p>
  </main>;
}
