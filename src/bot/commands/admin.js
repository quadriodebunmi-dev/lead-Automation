import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { EDITABLE_SETTINGS, SETTING_GROUPS, maskSecret } from '../../modules/settings/definitions.js';
import { loadSettings, saveSetting, resetSetting, isOverridden } from '../../modules/settings/service.js';
import { saveUser } from '../../modules/settings/access.js';
import { usersView, inputView, handleUserAction } from './adminUsers.js';
import { inlineKeyboard, menuRow } from '../keyboards/index.js';
import { escapeHtml } from '../../utils/text.js';

const INPUT_WINDOW_MS = 5 * 60_000;
const pendingKey = (ctx) => `admin:${ctx.from.id}`;

export function isAdmin(ctx) {
  return env.adminTelegramUserIds.includes(ctx.from?.id);
}

function display(key) {
  const def = EDITABLE_SETTINGS[key];
  if (def.type === 'secret') return maskSecret(env[key]);
  if (def.type === 'bool') return env[key] ? 'On' : 'Off';
  return String(env[key]);
}

function panelView() {
  const lines = ['⚙️ <b>Admin panel</b>', 'Choose a section. Changes apply without a restart.'];
  if (env.APP_SECRET.length < 32 || env.APP_SECRET.startsWith('dev-only')) {
    lines.push('', '⚠️ Set a random APP_SECRET (32+ characters) in .env to protect saved keys.');
  }
  return {
    text: lines.join('\n'),
    keyboard: inlineKeyboard([
      [{ text: '👥 Allowed users', data: 'adm:users' }],
      ...Object.entries(SETTING_GROUPS).map(([group, title]) => [{ text: title, data: `adm:group:${group}` }]),
      menuRow(),
    ]),
  };
}

function groupView(group) {
  const keys = Object.keys(EDITABLE_SETTINGS).filter((key) => EDITABLE_SETTINGS[key].group === group);
  return {
    text: [
      `<b>${SETTING_GROUPS[group]}</b>`,
      '',
      ...keys.map(
        (key) =>
          `${EDITABLE_SETTINGS[key].label}: <code>${escapeHtml(display(key))}</code>${isOverridden(key) ? ' ✏️' : ''}`,
      ),
      '',
      '<i>✏️ = changed from Telegram. Tap an item to edit it.</i>',
    ].join('\n'),
    keyboard: inlineKeyboard([
      ...keys.map((key) => [{ text: EDITABLE_SETTINGS[key].label, data: `adm:item:${key}` }]),
      [{ text: '‹ Back', data: 'adm:home' }],
    ]),
  };
}

function itemView(key) {
  const def = EDITABLE_SETTINGS[key];
  const actions =
    def.type === 'bool'
      ? [{ text: env[key] ? 'Turn off' : 'Turn on', data: `adm:toggle:${key}` }]
      : [{ text: '✏️ Change', data: `adm:edit:${key}` }];
  if (isOverridden(key)) actions.push({ text: '↩️ Use .env value', data: `adm:reset:${key}` });
  return {
    text: [
      `<b>${def.label}</b>`,
      `Current: <code>${escapeHtml(display(key))}</code>`,
      `Source: ${isOverridden(key) ? 'set from Telegram' : '.env file'}`,
    ].join('\n'),
    keyboard: inlineKeyboard([actions, [{ text: '‹ Back', data: `adm:group:${def.group}` }]]),
  };
}

const options = (view) => ({ parse_mode: 'HTML', reply_markup: view.keyboard });

async function guard(ctx) {
  const allowed = isAdmin(ctx) && ctx.chat?.type === 'private';
  if (allowed) return true;
  const text = 'Only an admin can do this, in a private chat with the bot.';
  if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text, show_alert: true });
  else await ctx.reply(text);
  return false;
}

export async function openAdminPanel(ctx) {
  if (!(await guard(ctx))) return;
  await loadSettings();
  const view = panelView();
  await ctx.reply(view.text, options(view));
}

/** Must be registered before the search flow, which also reads plain text. */
export function registerAdminCommands(bot, { sessionStore }) {
  bot.command('admin', openAdminPanel);

  bot.callbackQuery(/^adm:/, async (ctx) => {
    if (!(await guard(ctx))) return;
    const [, action, arg] = ctx.callbackQuery.data.split(':');
    await sessionStore.delete(pendingKey(ctx));
    await sessionStore.delete(`svcadd:${ctx.from.id}`);
    await loadSettings();

    let view = panelView();
    let notice;
    if (action === 'users') view = await usersView();
    else if (action?.startsWith('u')) {
      const result = await handleUserAction(action, arg, ctx.from.id);
      ({ view, notice } = result);
      if (result.pending) {
        await sessionStore.set(pendingKey(ctx), { ...result.pending, expiresAt: Date.now() + INPUT_WINDOW_MS });
      }
    } else if (action === 'group' && Object.hasOwn(SETTING_GROUPS, arg)) view = groupView(arg);
    else if (Object.hasOwn(EDITABLE_SETTINGS, arg ?? '')) {
      const def = EDITABLE_SETTINGS[arg];
      if (action === 'edit') {
        await sessionStore.set(pendingKey(ctx), { key: arg, expiresAt: Date.now() + INPUT_WINDOW_MS });
        view = {
          text: [
            `✏️ <b>${def.label}</b>`,
            'Send the new value as your next message (within 5 minutes).',
            def.type === 'int' ? `Allowed: ${def.min} to ${def.max}.` : '',
            def.type === 'secret' ? 'I will delete your message after reading it.' : '',
          ].filter(Boolean).join('\n'),
          keyboard: inlineKeyboard([[{ text: 'Cancel', data: `adm:item:${arg}` }]]),
        };
      } else {
        if (action === 'toggle' && def.type === 'bool') {
          await saveSetting(arg, String(!env[arg]), { updatedBy: ctx.from.id });
          notice = 'Saved';
        }
        if (action === 'reset') {
          await resetSetting(arg);
          notice = 'Restored .env value';
        }
        view = itemView(arg);
      }
    }

    await ctx.editMessageText(view.text, options(view)).catch(() => {});
    await ctx.answerCallbackQuery(notice ? { text: notice } : undefined);
  });

  bot.on('message:text', async (ctx, next) => {
    if (!isAdmin(ctx) || ctx.chat.type !== 'private') return next();
    const pending = await sessionStore.get(pendingKey(ctx));
    if (!pending) return next();

    const text = ctx.message.text;
    if (text.startsWith('/') || pending.expiresAt < Date.now()) {
      await sessionStore.delete(pendingKey(ctx));
      return next();
    }

    if (pending.kind === 'user') {
      const saved = await saveUser(text, { replaceId: pending.replaceId, updatedBy: ctx.from.id });
      if (saved.error) {
        await ctx.reply(`⚠️ ${saved.error}`, options(inputView(pending.replaceId)));
        return;
      }
      await sessionStore.delete(pendingKey(ctx));
      logger.info({ telegramUserId: ctx.from.id, allowedUserId: saved.id }, 'Allowed users changed');
      const list = await usersView();
      await ctx.reply(`✅ Saved.\n\n${list.text}`, options(list));
      return;
    }

    const { key } = pending;
    if (EDITABLE_SETTINGS[key].type === 'secret') {
      // Remove the key from the chat history before doing anything else.
      await ctx.deleteMessage().catch(() => ctx.reply('⚠️ I could not delete your message. Please delete it yourself.'));
    }

    const result = await saveSetting(key, text, { updatedBy: ctx.from.id });
    if (result.error) {
      await ctx.reply(`⚠️ ${result.error} Try again, or send /admin to stop.`);
      return;
    }
    await sessionStore.delete(pendingKey(ctx));
    logger.info({ setting: key, telegramUserId: ctx.from.id }, 'Setting changed from Telegram');
    const view = itemView(key);
    await ctx.reply(`✅ Saved.\n\n${view.text}`, options(view));
  });
}
