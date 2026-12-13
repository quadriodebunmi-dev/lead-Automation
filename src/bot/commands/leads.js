import { LEAD_STATUSES, SERVICES, PLATFORMS } from '../../constants.js';
import { listLeads, getLead, topLeads, updateLeadStatus } from '../../modules/leads/service.js';
import { latestAuditFor } from '../../modules/audits/service.js';
import { generateDraft } from '../../modules/outreach/service.js';
import { enqueueAudit, enqueueExport } from '../../queues/index.js';
import { aiProviderFromEnv } from '../../providers/index.js';
import {
  leadsPageMessage,
  leadDetailMessage,
  formatScore,
  leadMainIssue,
} from '../formatters/index.js';
import { leadActionsKeyboard, paginationKeyboard, statusKeyboard, openLeadRow, inlineKeyboard, menuRow } from '../keyboards/index.js';
import { escapeHtml, splitMessage, truncate } from '../../utils/text.js';

export function parseLeadFilters(args = '') {
  const filters = {};
  for (const token of String(args).split(/\s+/).filter(Boolean)) {
    const [key, ...rest] = token.split(':');
    const value = rest.join(':');
    if (!value) continue;
    if (key === 'status' && LEAD_STATUSES.includes(value)) filters.status = value;
    if (key === 'platform' && value !== 'any' && PLATFORMS.includes(value)) filters.platform = value;
    if (key === 'country') filters.country = value;
    if (key === 'niche') filters.niche = value;
    if (key === 'score' && !Number.isNaN(Number(value))) filters.minScore = Number(value);
    if (key === 'service' && SERVICES.includes(value)) filters.service = value;
  }
  return filters;
}

function filtersKey(ctx) {
  return `leadfilters:${ctx.from.id}`;
}

async function sendLeadPage(ctx, { page = 1, filters = {} } = {}) {
  const result = await listLeads(ctx.owner._id, { filters, page });
  const totalPages = Math.ceil(result.total / result.pageSize) || 1;
  const text = leadsPageMessage({ ...result, totalPages });
  const keyboard = paginationKeyboard({
    page: result.page,
    hasNext: result.hasNext,
    hasPrev: result.hasPrev,
    items: result.items,
  });
  const options = { parse_mode: 'HTML' };
  if (keyboard) options.reply_markup = keyboard;
  return ctx.reply(text, options);
}

async function sendLeadDetail(ctx, lead) {
  const audit = await latestAuditFor(ctx.owner._id, lead._id);
  const parts = splitMessage(leadDetailMessage(lead, { latestAudit: audit }));
  for (const [index, part] of parts.entries()) {
    await ctx.reply(part, {
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(index === parts.length - 1
        ? { reply_markup: leadActionsKeyboard(String(lead._id), { saved: lead.status === 'saved' }) }
        : {}),
    });
  }
}

export async function showLeads(ctx, sessionStore, filters = {}) {
  await sessionStore.set(filtersKey(ctx), filters);
  await sendLeadPage(ctx, { page: 1, filters });
}

export function showSaved(ctx, sessionStore) {
  return showLeads(ctx, sessionStore, { savedOnly: true });
}

export async function showTopLeads(ctx) {
  const leads = await topLeads(ctx.owner._id, 5, 0);
  if (!leads.length) {
    await ctx.reply('No leads yet. Start with /search.');
    return;
  }
  const lines = leads.map(
    (lead, index) =>
      `<b>${index + 1}. ${escapeHtml(truncate(lead.businessName, 60))}</b> — ${escapeHtml(formatScore(lead.opportunityScore))}\n${escapeHtml(leadMainIssue(lead))}\n<code>/lead ${escapeHtml(String(lead._id))}</code>`,
  );
  await ctx.reply(`🏆 <b>Top leads</b>\n\n${lines.join('\n\n')}`, {
    parse_mode: 'HTML',
    reply_markup: inlineKeyboard([openLeadRow(leads), menuRow()]),
  });
}

export async function queueExport(ctx, filters = {}) {
  try {
    const job = await enqueueExport({
      ownerId: ctx.owner._id,
      filters,
      chatId: ctx.chat.id,
      requestId: String(ctx.update.update_id),
    });
    await ctx.reply(`Export queued (job ${escapeHtml(String(job.id))}). The CSV file will arrive as a document.`, {
      parse_mode: 'HTML',
    });
  } catch (error) {
    await ctx.reply(`Could not queue the export: ${escapeHtml(error.message)}`, { parse_mode: 'HTML' });
  }
}

export function registerLeadCommands(bot, { sessionStore }) {
  bot.command('leads', (ctx) => showLeads(ctx, sessionStore, parseLeadFilters(ctx.match ?? '')));
  bot.command('saved', (ctx) => showSaved(ctx, sessionStore));
  bot.command('topleads', showTopLeads);

  bot.command('lead', async (ctx) => {
    const id = ctx.match?.trim();
    if (!id) {
      await ctx.reply('Usage: /lead LEAD_ID');
      return;
    }
    const lead = await getLead(ctx.owner._id, id).catch(() => null);
    if (!lead) {
      await ctx.reply('Lead not found.');
      return;
    }
    await sendLeadDetail(ctx, lead);
  });

  bot.command('audit', async (ctx) => {
    const id = ctx.match?.trim();
    const lead = await getLead(ctx.owner._id, id ?? '').catch(() => null);
    if (!lead) {
      await ctx.reply('Lead not found. Use /lead LEAD_ID to check the id.');
      return;
    }
    try {
      await enqueueAudit({ leadId: lead._id, chatId: ctx.chat.id, ownerId: ctx.owner._id });
      await ctx.reply('Audit queued. I will send the findings when it is done.');
    } catch (error) {
      await ctx.reply(`Could not queue the audit: ${escapeHtml(error.message)}`, { parse_mode: 'HTML' });
    }
  });

  bot.command('outreach', async (ctx) => {
    const id = ctx.match?.trim();
    const lead = await getLead(ctx.owner._id, id ?? '').catch(() => null);
    if (!lead) {
      await ctx.reply('Lead not found. Use /lead LEAD_ID to check the id.');
      return;
    }
    try {
      const draft = await generateDraft({
        owner: ctx.owner._id,
        leadId: lead._id,
        channel: 'email',
        aiProvider: aiProviderFromEnv(),
        user: ctx.owner,
      });
      await sendDraft(ctx, draft);
    } catch (error) {
      await ctx.reply(escapeHtml(error.message), { parse_mode: 'HTML' });
    }
  });

  bot.command('export', (ctx) => queueExport(ctx, parseLeadFilters(ctx.match ?? '')));

  bot.callbackQuery(/^leads:page:/, async (ctx) => {
    const page = Number(ctx.callbackQuery.data.split(':')[2]) || 1;
    const filters = (await sessionStore.get(filtersKey(ctx))) ?? {};
    const result = await listLeads(ctx.owner._id, { filters, page });
    const totalPages = Math.ceil(result.total / result.pageSize) || 1;
    const keyboard = paginationKeyboard({
      page: result.page,
      hasNext: result.hasNext,
      hasPrev: result.hasPrev,
      items: result.items,
    });
    await ctx.editMessageText(leadsPageMessage({ ...result, totalPages }), {
      parse_mode: 'HTML',
      ...(keyboard ? { reply_markup: keyboard } : {}),
    }).catch(() => {});
    await ctx.answerCallbackQuery();
  });

  bot.callbackQuery(/^lead:/, async (ctx) => {
    const parts = ctx.callbackQuery.data.split(':');
    const action = parts[1];
    const leadId = parts[parts.length - 1];
    const extra = parts.length > 3 ? parts[2] : null;
    const lead = await getLead(ctx.owner._id, leadId).catch(() => null);
    if (!lead) {
      await ctx.answerCallbackQuery({ text: 'Lead not found', show_alert: true });
      return;
    }

    if (action === 'open') {
      await ctx.answerCallbackQuery();
      await sendLeadDetail(ctx, lead);
      return;
    }

    if (action === 'save' || action === 'unsave') {
      await updateLeadStatus({
        owner: ctx.owner._id,
        leadId,
        status: action === 'save' ? 'saved' : 'analyzed',
      });
      await ctx.answerCallbackQuery({ text: action === 'save' ? 'Lead saved' : 'Lead unsaved' });
      return;
    }

    if (action === 'audit') {
      try {
        await enqueueAudit({ leadId, chatId: ctx.chat.id, ownerId: ctx.owner._id });
        await ctx.answerCallbackQuery({ text: 'Audit queued' });
      } catch (error) {
        await ctx.answerCallbackQuery({ text: error.message, show_alert: true });
      }
      return;
    }

    if (action === 'status') {
      await ctx.reply(`Choose a new status for ${escapeHtml(lead.businessName)}:`, {
        parse_mode: 'HTML',
        reply_markup: statusKeyboard(leadId),
      });
      await ctx.answerCallbackQuery();
      return;
    }

    if (action === 'sstatus') {
      const status = extra;
      if (!LEAD_STATUSES.includes(status)) {
        await ctx.answerCallbackQuery({ text: 'Unknown status', show_alert: true });
        return;
      }
      const updated = await updateLeadStatus({ owner: ctx.owner._id, leadId, status });
      await ctx.editMessageText(`Status for <b>${escapeHtml(updated.businessName)}</b> is now ${escapeHtml(status)}.`, {
        parse_mode: 'HTML',
      }).catch(() => {});
      await ctx.answerCallbackQuery({ text: 'Status updated' });
      return;
    }

    if (action === 'draft') {
      const channel = extra;
      try {
        const draft = await generateDraft({
          owner: ctx.owner._id,
          leadId,
          channel,
          aiProvider: aiProviderFromEnv(),
          user: ctx.owner,
        });
        await sendDraft(ctx, draft);
        await ctx.answerCallbackQuery({ text: 'Draft ready' });
      } catch (error) {
        await ctx.answerCallbackQuery({ text: 'Draft failed', show_alert: true });
        await ctx.reply(escapeHtml(error.message), { parse_mode: 'HTML' });
      }
      return;
    }

    await ctx.answerCallbackQuery();
  });

  bot.callbackQuery(/^draft:again:/, async (ctx) => {
    const [, , draftId] = ctx.callbackQuery.data.split(':');
    const { OutreachDraft } = await import('../../models/index.js');
    const previous = await OutreachDraft.findOne({ _id: draftId, owner: ctx.owner._id }).lean();
    if (!previous) {
      await ctx.answerCallbackQuery({ text: 'Draft not found', show_alert: true });
      return;
    }
    const lead = await getLead(ctx.owner._id, previous.lead);
    const draft = await generateDraft({
      owner: ctx.owner._id,
      leadId: lead._id,
      channel: previous.channel,
      aiProvider: aiProviderFromEnv(),
      user: ctx.owner,
    });
    await sendDraft(ctx, draft);
    await ctx.answerCallbackQuery({ text: 'New draft ready' });
  });
}

async function sendDraft(ctx, draft) {
  const lines = [
    `<b>Outreach draft (${escapeHtml(draft.channel)})</b>`,
    draft.subject ? `<b>Subject:</b> ${escapeHtml(draft.subject)}` : '',
    '',
    escapeHtml(draft.message),
    '',
    `<i>Why these findings: ${escapeHtml((draft.referencedIssueIds ?? []).join(', '))}</i>`,
    'Review and edit before you send. This bot does not send messages.',
  ].filter(Boolean);

  for (const part of splitMessage(lines.join('\n'))) {
    await ctx.reply(part, { parse_mode: 'HTML', disable_web_page_preview: true });
  }
  await ctx.reply('Options:', {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Draft again', callback_data: `draft:again:${draft._id}` },
          { text: 'Run audit', callback_data: `lead:audit:${draft.lead}` },
        ],
      ],
    },
  });
}

export { sendDraft, filtersKey };
