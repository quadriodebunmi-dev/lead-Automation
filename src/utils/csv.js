const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Escape a cell and neutralise spreadsheet formula injection.
 * A leading quote stops Excel/Sheets from evaluating user-controlled text.
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  if (/["\n\r,;]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows, columns) {
  const header = columns.map((column) => escapeCsvCell(column.label)).join(',');
  const lines = rows.map((row) =>
    columns.map((column) => escapeCsvCell(row[column.key])).join(','),
  );
  return [header, ...lines].join('\r\n');
}

export const LEAD_EXPORT_COLUMNS = [
  { key: 'id', label: 'Lead ID' },
  { key: 'businessName', label: 'Business name' },
  { key: 'website', label: 'Website' },
  { key: 'location', label: 'Location' },
  { key: 'industry', label: 'Industry' },
  { key: 'platform', label: 'Platform' },
  { key: 'opportunityScore', label: 'Opportunity score' },
  { key: 'status', label: 'Status' },
  { key: 'mainIssue', label: 'Main issue' },
  { key: 'emails', label: 'Public emails' },
  { key: 'phones', label: 'Public phones' },
  { key: 'recommendedServices', label: 'Recommended services' },
  { key: 'notes', label: 'Notes' },
  { key: 'createdAt', label: 'Created at' },
];
