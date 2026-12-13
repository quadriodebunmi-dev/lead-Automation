/**
 * Minimal robots.txt handling: the most specific matching user-agent group wins.
 * This is not a full RFC 9309 implementation, but it never permits a path that a
 * "User-agent: *" group disallows.
 */
export function parseRobots(text, userAgent = 'AILeadHunterBot') {
  const groups = [];
  let current = null;
  let expectingAgent = false;

  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const [rawKey, ...rest] = line.split(':');
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(':').trim();

    if (key === 'user-agent') {
      if (!current || !expectingAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      expectingAgent = true;
      continue;
    }

    if (key === 'disallow' || key === 'allow') {
      expectingAgent = false;
      if (!current) {
        current = { agents: ['*'], rules: [] };
        groups.push(current);
      }
      current.rules.push({ type: key, path: value });
      continue;
    }

    expectingAgent = false;
  }

  const ua = userAgent.toLowerCase();
  const specific = groups.filter((group) => group.agents.some((agent) => agent !== '*' && ua.includes(agent)));
  const wildcard = groups.filter((group) => group.agents.includes('*'));
  const selected = specific.length > 0 ? specific : wildcard;

  return {
    groups: selected,
    isAllowed(pathname) {
      const path = pathname || '/';
      let best = null;
      for (const rule of selected.flatMap((group) => group.rules)) {
        if (!rule.path) continue;
        const pattern = rule.path.replace(/\*/g, '');
        if (path.startsWith(pattern)) {
          if (!best || rule.path.length > best.path.length) best = rule;
        }
      }
      if (!best) return true;
      return best.type === 'allow';
    },
  };
}
