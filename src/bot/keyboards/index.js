/** Build a grammy InlineKeyboard from rows of { text, data } or { text, url }. */
export function inlineKeyboard(rows = []) {
  return {
    inline_keyboard: rows.map((row) =>
      row.map((button) => ({
        text: button.text,
        ...(button.data !== undefined ? { callback_data: button.data } : {}),
        ...(button.url ? { url: button.url } : {}),
      })),
    ),
  };
}

export const menuRow = () => [{ text: '🏠 Main menu', data: 'menu:home' }];

export function mainMenuKeyboard({ admin = false } = {}) {
  const item = (text, name) => ({ text, data: `menu:${name}` });
  return inlineKeyboard([
    [item('🔎 New search', 'search')],
    [item('📋 Leads', 'leads'), item('🏆 Top leads', 'top')],
    [item('⭐ Saved', 'saved'), item('🗂 Jobs', 'jobs')],
    [item('🧰 Services', 'services'), item('🎛 Settings', 'settings')],
    [item('📤 Export CSV', 'export'), item('📡 Status', 'status')],
    [item('❓ Help', 'help'), ...(admin ? [item('⚙️ Admin', 'admin')] : [])],
  ]);
}

export function jobKeyboard(jobId, { active = true } = {}) {
  return inlineKeyboard([
    [
      { text: '🔄 Progress', data: `job:view:${jobId}` },
      ...(active ? [{ text: '⏹ Stop', data: `job:stop:${jobId}` }] : []),
    ],
    menuRow(),
  ]);
}

export function leadActionsKeyboard(leadId, { saved = false } = {}) {
  return inlineKeyboard([
    [
      { text: saved ? '✖️ Unsave' : '⭐ Save', data: `lead:${saved ? 'unsave' : 'save'}:${leadId}` },
      { text: '🔍 Audit', data: `lead:audit:${leadId}` },
    ],
    [
      { text: '✉️ Draft email', data: `lead:draft:email:${leadId}` },
      { text: '🏷 Status', data: `lead:status:${leadId}` },
    ],
    menuRow(),
  ]);
}

/** One "open" button per listed lead; opening shows the profile with every action. */
export function openLeadRow(leads = []) {
  return leads.map((lead, index) => ({ text: `Open ${index + 1}`, data: `lead:open:${lead._id}` }));
}

export function paginationKeyboard({ page, hasNext, hasPrev, prefix = 'leads', items = [] }) {
  const row = [];
  if (hasPrev) row.push({ text: '‹ Previous', data: `${prefix}:page:${page - 1}` });
  if (hasNext) row.push({ text: 'Next ›', data: `${prefix}:page:${page + 1}` });
  const rows = [openLeadRow(items), row].filter((buttons) => buttons.length);
  return rows.length ? inlineKeyboard(rows) : undefined;
}

export function statusKeyboard(leadId) {
  const statuses = ['qualified', 'contacted', 'replied', 'interested', 'converted', 'not_interested'];
  const rows = [];
  for (let i = 0; i < statuses.length; i += 3) {
    rows.push(statuses.slice(i, i + 3).map((status) => ({ text: status, data: `lead:sstatus:${status}:${leadId}` })));
  }
  return inlineKeyboard(rows);
}
