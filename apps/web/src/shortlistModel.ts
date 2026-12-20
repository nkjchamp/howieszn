type Snapshot = { ids: readonly string[]; persisted: boolean };
type Host = {
  localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  addEventListener: (name: 'storage', listener: (event: StorageEvent) => void) => void;
  removeEventListener: (name: 'storage', listener: (event: StorageEvent) => void) => void;
};

export function shortlistKey(leagueId: string, viewerId: string) {
  return 'howieszn.ranks.v1.' + JSON.stringify([leagueId, viewerId]);
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length <= 128 && !!id.trim();
}

function readIds(raw: string | null): string[] {
  if (!raw || raw.length > 150_000) return [];
  try {
    const ids: unknown = JSON.parse(raw);
    return Array.isArray(ids) ? [...new Set(ids.filter(validId))] : [];
  } catch {
    return [];
  }
}

// Both the live room and practice subscribe to the same list in this tab.
// Other tabs use the browser's storage event. Only ordered player IDs persist.
export function createShortlist(key: string, host: Host) {
  const listeners = new Set<() => void>();
  let state: Snapshot = { ids: [], persisted: true };

  function publish(ids: readonly string[], persisted: boolean) {
    if (state.persisted === persisted && ids.length === state.ids.length && ids.every((id, i) => id === state.ids[i])) return;
    state = { ids, persisted };
    listeners.forEach(listener => listener());
  }

  function refresh() {
    if (!state.persisted) return;
    try {
      publish(readIds(host.localStorage.getItem(key)), true);
    } catch {
      publish(state.ids, false);
    }
  }

  function onStorage(event: StorageEvent) {
    if (event.key === key || event.key === null) refresh();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    if (listeners.size === 1) {
      host.addEventListener('storage', onStorage);
      refresh();
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) host.removeEventListener('storage', onStorage);
    };
  }

  function save(ids: string[]) {
    if (state.persisted) {
      try {
        if (ids.length) host.localStorage.setItem(key, JSON.stringify(ids));
        else host.localStorage.removeItem(key);
      } catch {
        publish(ids, false);
        return;
      }
    }
    publish(ids, state.persisted);
  }

  function toggle(id: string) {
    if (!validId(id)) return;
    // Apply the user's intended change to the latest list, even if a storage
    // event from another tab hasn't arrived yet.
    const removing = state.ids.includes(id);
    refresh();
    if (removing !== state.ids.includes(id)) return;
    save(removing ? state.ids.filter(value => value !== id) : [...state.ids, id]);
  }

  function move(id: string, direction: -1 | 1) {
    refresh();
    const index = state.ids.indexOf(id);
    const other = index + direction;
    if (index < 0 || other < 0 || other >= state.ids.length) return;
    const next = [...state.ids];
    [next[index], next[other]] = [next[other], next[index]];
    save(next);
  }

  refresh();
  return { getSnapshot: () => state, subscribe, toggle, move };
}
