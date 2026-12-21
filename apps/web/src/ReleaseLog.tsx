import { useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Download, Images } from 'lucide-react';
import { BackHeader } from './BackHeader';
import { Button } from './controls';
import changelog from '../../../docs/product/CHANGELOG.md?raw';
import { changeCheck, checkedMarkdown, checkKey, readChecks } from './releaseChecks';
import './release-log.css';

type Destination = '/' | '/setup/timing' | '/draft' | '/teams' | '/matchups/scores' | '/setup/rosters' | '/setup/scoring' | '/setup/order' | '/setup' | '/practice' | '/matchups' | '/updates';
type Props = { storageKey: string; onGo: (path: Destination) => void };

// Include only the reviewed screenshots. Vite emits file URLs, so the browser
// doesn't fetch a screenshot until the corresponding gallery opens.
const assets = import.meta.glob<string>([
  '../../../docs/validation/draft-ready/{waiting,ready,desk,guest,queue,home,review,first}.png',
  '../../../docs/validation/commissioner-tools/{home,tools,field,fresh,editor,selected,custom,reset-season,redraft}.png',
  '../../../docs/validation/rehearsal/{create,join,lobby,forward,swap,lineups,half,stats,settle,bracket,champion}.png',
  '../../../docs/validation/draft-intel/{sorted,research,comparison,live-compare,live-ranks,after-pick,confirm-bye}.png',
  '../../../docs/validation/league-fppg/{review,saved-wr,saved-rules,wr-math,desktop-math,practice-restored}.png',
  '../../../docs/validation/draft-sorting/{sorted,details,info,queue,desktop-draft,picks}.png',
  '../../../docs/validation/manager-rounds/{shared-rosters,shared-order,pool-order,pool-seats,shared-board,pool-board}.png',
  '../../../docs/validation/share-scores/{head-to-head,breakdown,paths,round-scores,round-message,champion-phone}.png',
  '../../../docs/validation/game-day/{timing,invite,checkin,alerts,undo,history,home,choose,scores,standings}.png',
  '../../../docs/validation/bench/{spots,custom,confirm,after-pick,bench,pool,shared,practice}.png',
  '../../../docs/validation/bracket-zoom/{preview,zoom,matchup,desktop,names-zoom,champion-final-four}.png',
  '../../../docs/validation/playoff-bracket/{preview,first,next,desktop,champion-desktop}.png',
  '../../../docs/validation/draft-pool/{mode,practice,pick,teams-pool,split-desk,swap}.png',
  '../../../docs/validation/web-design/{league,league-desktop,settings,join,draft-desktop,pick-mobile,score}.png',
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
  const actions: { path: Destination; label: string }[] = [];
  for (const [, label, href] of links.join('\n').matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    if (href.startsWith('../validation/')) {
      const url = screenUrl(href);
      if (url) screenshots.push({ url, caption: label });
    } else {
      const path = href.replace('https://howieszn-preview.onrender.com', '');
      if (path === '/setup/timing' || path === '/draft' || path === '/teams' || path === '/matchups/scores' || path === '/setup/rosters' || path === '/setup/scoring' || path === '/setup/order' || path === '/setup' || path === '/practice' || path === '/matchups' || path === '/') actions.push({ path, label });
    }
  }
  return {
    version, title, day, sequence, description, actions, screenshots,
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
    <summary>
      <Images size={16} aria-hidden="true" />
      {images.length === 1 ? 'View screenshot' : 'View screenshots'}
      <ChevronDown className="release-chevron" size={17} aria-hidden="true" />
    </summary>
    {visible && <div className="release-gallery">{images.map(({ url, caption }) => <figure key={url}>
      <a href={url} target="_blank" rel="noreferrer" aria-label={'Open ' + caption + ' in a new tab'}>
        <img src={url} alt={caption} loading="lazy" decoding="async" />
      </a>
      <figcaption>{caption}</figcaption>
    </figure>)}</div>}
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
    <BackHeader onBack={() => onGo('/')} />
    <div className="release-content">
      <div className="release-heading">
        <div>
          <div className="eyebrow">Web preview</div>
          <h1>Release log</h1>
        </div>
        <Button onClick={() => download(checks.tested)}>
          <Download size={16} aria-hidden="true" />Download log
        </Button>
      </div>
      <div className="release-progress">
        <div role="status">
          <strong>{checks.tested.size} of {versions.length} tested</strong>
          <span>{checks.temporary ? 'Storage unavailable. Changes last until you leave this page.' : 'Your checks stay in this browser.'}</span>
        </div>
        <progress className="hz-progress" value={checks.tested.size} max={versions.length} aria-label="Releases tested" />
      </div>
      {releases.map(({ version, title, day, sequence, description, example, note, actions, screenshots }, i) =>
        <details className="release-entry" key={version} open={i === 0}>
          <summary>
            <span className="release-meta">
              {i === 0 && <strong>Latest</strong>}
              <time dateTime={day}>{date.format(new Date(day))}</time>
              <span className="release-number"><span>Update </span>{sequence}</span>
              <span className="release-state">
                {checks.tested.has(version) && <Check size={15} aria-hidden="true" />}
                {checks.tested.has(version) ? 'Tested' : 'To test'}
              </span>
            </span>
            <span className="release-title">{title}</span>
            <ChevronDown className="release-chevron" size={20} aria-hidden="true" />
          </summary>
          <div className="release-body">
            <p>{description}</p>
            <div className="release-trial">
              <p><b>Try it</b> {example}</p>
              <label className="release-check">
                <input className="hz-checkbox" type="checkbox" checked={checks.tested.has(version)}
                  onChange={event => setChecks(changeCheck(storageKey, checks, version, event.currentTarget.checked))} />
                Mark as tested<span className="sr-only"> · {title}</span>
              </label>
            </div>
            <p><b>Good to know</b> {note}</p>
            {actions.length > 0 && <div className="release-links">{actions.map(({ path, label }, index) =>
              <Button key={path} variant={index === 0 ? 'primary' : 'secondary'} onClick={() => onGo(path)}>
                {label} <ArrowRight size={16} aria-hidden="true" />
              </Button>)}</div>}
            {screenshots.length > 0 && <Screenshots images={screenshots} />}
          </div>
        </details>)}
      <p className="release-footnote">Screenshots show example leagues. The demo uses sample games. New NFL leagues use the current season.</p>
    </div>
  </main>;
}
