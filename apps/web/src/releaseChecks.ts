export interface ReleaseChecks {
  tested: ReadonlySet<string>;
  temporary: boolean;
}

type BrowserStore = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const browserStore: BrowserStore = () => window.localStorage;

// Each release has its own flag. Two tabs can mark different versions
// without one tab overwriting the other's work.
export function checkKey(scope: string, version: string) {
  return 'howieszn.checks.v1.' + scope + '.' + version;
}

export function readChecks(scope: string, versions: string[], storage = browserStore): ReleaseChecks {
  try {
    const store = storage();
    const tested = versions.filter(version => store.getItem(checkKey(scope, version)) === '1');
    return { tested: new Set(tested), temporary: false };
  } catch {
    return { tested: new Set(), temporary: true };
  }
}

export function changeCheck(scope: string, checks: ReleaseChecks, version: string, checked: boolean, storage = browserStore): ReleaseChecks {
  const tested = new Set(checks.tested);
  if (checked) tested.add(version);
  else tested.delete(version);
  if (checks.temporary) return { tested, temporary: true };

  try {
    const key = checkKey(scope, version);
    if (checked) storage().setItem(key, '1');
    else storage().removeItem(key);
    return { tested, temporary: false };
  } catch {
    return { tested, temporary: true };
  }
}

export function checkedMarkdown(markdown: string, tested: ReadonlySet<string>) {
  return markdown.replace(/^## (\d{4}-\d{2}-\d{2}\.\d+) · .+$/gm, (heading, version) =>
    heading + '\n\n- ' + (tested.has(version) ? '[x] Tested' : '[ ] To test'));
}
