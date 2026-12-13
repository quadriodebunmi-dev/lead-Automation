import { openSearch } from './search.js';
import { showLeads, showSaved, showTopLeads, queueExport } from './leads.js';
import { showJobs } from './jobs.js';
import { showServices } from './services.js';
import { showSettings, showStatus, showHelp } from './account.js';
import { openAdminPanel, isAdmin } from './admin.js';
import { mainMenuKeyboard } from '../keyboards/index.js';

const MENU_TEXT = '🏠 <b>Main menu</b>\nWhat would you like to do?';

export function menuOptions(ctx) {
  return { parse_mode: 'HTML', reply_markup: mainMenuKeyboard({ admin: isAdmin(ctx) }) };
}

export function registerMenuCommands(bot, { sessionStore }) {
  const actions = {
    search: (ctx) => openSearch(ctx, sessionStore),
    leads: (ctx) => showLeads(ctx, sessionStore),
    top: showTopLeads,
    saved: (ctx) => showSaved(ctx, sessionStore),
    jobs: showJobs,
    export: (ctx) => queueExport(ctx),
    services: showServices,
    settings: showSettings,
    status: showStatus,
    help: showHelp,
    admin: openAdminPanel,
    home: (ctx) => ctx.reply(MENU_TEXT, menuOptions(ctx)),
  };

  bot.command('menu', actions.home);

  bot.callbackQuery(/^menu:/, async (ctx) => {
    const name = ctx.callbackQuery.data.split(':')[1];
    await ctx.answerCallbackQuery().catch(() => {});
    if (Object.hasOwn(actions, name)) await actions[name](ctx);
  });
}
