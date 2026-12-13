import { createHash } from 'node:crypto';
import { SERVICES, SERVICE_LABELS } from '../../constants.js';
import { addCustomService, removeCustomService, setUserServices, getUser } from '../../modules/users/service.js';
import { inlineKeyboard, menuRow } from '../keyboards/index.js';
import { escapeHtml } from '../../utils/text.js';

const INPUT_WINDOW_MS = 5 * 60_000;
export const serviceInputKey = (userId) => `svcadd:${userId}`;

/** Short stable id, so an old button can never remove the wrong service. */
const idOf = (name) => createHash('sha1').update(name).digest('hex').slice(0, 10);

export function servicesView(user) {
  const custom = user.customServices ?? [];
  const chosen = [...user.services.map((service) => SERVICE_LABELS[service] ?? service), ...custom];
  return {
    text: [
      '🧰 <b>Services you offer</b>',
      'Tap a service to add or remove it. Tap 🗑 to delete one of your own.',
      '',
      chosen.length ? escapeHtml(chosen.join(', ')) : 'None selected yet.',
      ...(custom.length ? ['', '<i>Your own services appear in outreach drafts. The lead score uses the built-in ones.</i>'] : []),
    ].join('\n'),
    keyboard: inlineKeyboard([
      ...SERVICES.map((service) => [
        {
          text: `${user.services.includes(service) ? '✅' : '☐'} ${SERVICE_LABELS[service]}`,
          data: `svc:toggle:${service}`,
        },
      ]),
      ...custom.map((name) => [{ text: `🗑 ${name}`, data: `svc:del:${idOf(name)}` }]),
      [{ text: '➕ Add your own', data: 'svc:add' }],
      [{ text: '✔️ Done', data: 'svc:done' }],
      menuRow(),
    ]),
  };
}

const options = (view) => ({ parse_mode: 'HTML', reply_markup: view.keyboard });

export async function showServices(ctx) {
  const view = servicesView(await getUser(ctx.owner._id));
  await ctx.reply(view.text, options(view));
}

export function registerServiceCommands(bot, { sessionStore }) {
  bot.command('services', showServices);

  bot.callbackQuery(/^svc:/, async (ctx) => {
    const [, action, arg] = ctx.callbackQuery.data.split(':');
    const key = serviceInputKey(ctx.from.id);
    await sessionStore.delete(key);

    let user = ctx.owner;
    let notice;

    if (action === 'add') {
      // Only one "send me a value" prompt may be open at a time.
      await sessionStore.delete(`admin:${ctx.from.id}`);
      await sessionStore.set(key, { expiresAt: Date.now() + INPUT_WINDOW_MS });
      await ctx.answerCallbackQuery();
      await ctx.reply('➕ Send the name of your service (2 to 40 characters).', {
        reply_markup: inlineKeyboard([[{ text: 'Cancel', data: 'svc:open' }]]),
      });
      return;
    }
    if (action === 'done') {
      await ctx.editMessageText('✅ Services saved. Use /search to start a search.').catch(() => {});
      await ctx.answerCallbackQuery();
      return;
    }
    if (action === 'toggle' && SERVICES.includes(arg)) {
      const adding = !user.services.includes(arg);
      const next = adding ? [...user.services, arg] : user.services.filter((item) => item !== arg);
      user = await setUserServices(user._id, next);
      notice = `${SERVICE_LABELS[arg]} ${adding ? 'added' : 'removed'}`;
    }
    if (action === 'del') {
      const name = (user.customServices ?? []).find((item) => idOf(item) === arg);
      if (name) {
        user = await removeCustomService(user._id, name);
        notice = 'Service removed';
      }
    }

    const view = servicesView(user);
    await ctx.editMessageText(view.text, options(view)).catch(() => {});
    await ctx.answerCallbackQuery(notice ? { text: notice } : undefined);
  });

  bot.on('message:text', async (ctx, next) => {
    const key = serviceInputKey(ctx.from.id);
    const pending = await sessionStore.get(key);
    if (!pending) return next();

    const text = ctx.message.text;
    if (text.startsWith('/') || pending.expiresAt < Date.now()) {
      await sessionStore.delete(key);
      return next();
    }

    const result = await addCustomService(ctx.owner._id, text);
    if (result.error) {
      await ctx.reply(`⚠️ ${result.error}`);
      return;
    }
    await sessionStore.delete(key);
    const view = servicesView(result.user);
    await ctx.reply(view.text, options(view));
  });
}
