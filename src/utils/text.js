const HTML_ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, (char) => HTML_ENTITIES[char]);
}

export function truncate(value, max = 200) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/**
 * Split a message into parts no longer than `limit` characters,
 * preferring newline boundaries so HTML tags stay balanced per part.
 */
export function splitMessage(text, limit = 3900) {
  const value = String(text ?? '');
  if (value.length <= limit) return [value];

  const parts = [];
  let remaining = value;
  while (remaining.length > limit) {
    let cut = remaining.lastIndexOf('\n', limit);
    if (cut < Math.floor(limit * 0.5)) cut = limit;
    parts.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).replace(/^\n/, '');
  }
  if (remaining.length > 0) parts.push(remaining);
  return parts;
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}\b/g;

export function findEmails(text) {
  const matches = String(text ?? '').match(EMAIL_RE) ?? [];
  return [...new Set(matches.map((email) => email.toLowerCase()))];
}

export function normalizeWhitespace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}
