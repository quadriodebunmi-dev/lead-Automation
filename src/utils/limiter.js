/**
 * Limit concurrent work per key (for example, one website domain).
 * Queued tasks run in order when a slot frees up.
 */
export function createKeyedLimiter(limit = 2) {
  const state = new Map();

  function entryFor(key) {
    let entry = state.get(key);
    if (!entry) {
      entry = { active: 0, queue: [] };
      state.set(key, entry);
    }
    return entry;
  }

  function next(key) {
    const entry = state.get(key);
    if (!entry) return;
    if (entry.active >= limit || entry.queue.length === 0) {
      if (entry.active === 0 && entry.queue.length === 0) state.delete(key);
      return;
    }
    const task = entry.queue.shift();
    entry.active += 1;
    Promise.resolve()
      .then(task.fn)
      .then(task.resolve, task.reject)
      .finally(() => {
        entry.active -= 1;
        next(key);
      });
  }

  return {
    run(key, fn) {
      const entry = entryFor(String(key));
      return new Promise((resolve, reject) => {
        entry.queue.push({ fn, resolve, reject });
        next(String(key));
      });
    },
    active(key) {
      return state.get(String(key))?.active ?? 0;
    },
    size() {
      return state.size;
    },
  };
}
