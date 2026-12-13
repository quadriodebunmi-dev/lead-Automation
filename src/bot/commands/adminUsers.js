import { env } from '../../config/env.js';
import { User } from '../../models/index.js';
import { isAccessOverridden, isAdminId, removeUser, resetAccess } from '../../modules/settings/access.js';
import { inlineKeyboard } from '../keyboards/index.js';
import { escapeHtml, truncate } from '../../utils/text.js';

/** Display names of listed users who have already used the bot. */
async function namesFor(ids) {
  try {
    const users = await User.find({ telegramUserId: { $in: ids } }).lean();
    return new Map(users.map((user) => [user.telegramUserId, truncate(user.displayName || user.telegramUsername, 30)]));
  } catch {
    return new Map();
  }
}

const label = (id, names) => (names.get(id) ? `${names.get(id)} (${id})` : String(id));
const back = [{ text: '‹ Back', data: 'adm:users' }];

export async function usersView() {
  const ids = env.allowedTelegramUserIds.filter((id) => !isAdminId(id));
  const names = await namesFor(ids);
  return {
    text: [
      '👥 <b>Allowed users</b>',
      'They can use the bot but cannot open the admin panel.',
      '',
      ids.length ? `${ids.length} user(s). Tap one to edit or remove it.` : 'No users yet.',
      `Source: ${isAccessOverridden() ? 'managed from Telegram' : '.env file'}`,
    ].join('\n'),
    keyboard: inlineKeyboard([
      ...ids.map((id) => [{ text: `👤 ${label(id, names)}`, data: `adm:user:${id}` }]),
      [{ text: '➕ Add user', data: 'adm:uadd' }],
      ...(isAccessOverridden() ? [[{ text: '↩️ Use .env list', data: 'adm:ureset' }]] : []),
      [{ text: '‹ Back', data: 'adm:home' }],
    ]),
  };
}

async function userView(id) {
  const names = await namesFor([id]);
  return {
    text: `👤 <b>${escapeHtml(label(id, names))}</b>\nAccess: allowed user`,
    keyboard: inlineKeyboard([
      [
        { text: '✏️ Edit id', data: `adm:uedit:${id}` },
        { text: '🗑 Remove', data: `adm:udel:${id}` },
      ],
      back,
    ]),
  };
}

export function inputView(replaceId = null) {
  return {
    text: [
      replaceId === null ? '➕ <b>Add user</b>' : `✏️ <b>Replace ${replaceId}</b>`,
      'Send the numeric Telegram user id as your next message (within 5 minutes).',
      'The person can get it from @userinfobot.',
    ].join('\n'),
    keyboard: inlineKeyboard([[{ text: 'Cancel', data: 'adm:users' }]]),
  };
}

/** Handles the user-management buttons. Returns { view, notice, pending }. */
export async function handleUserAction(action, arg, adminId) {
  const id = Number(arg);
  const listed = env.allowedTelegramUserIds.includes(id);

  if (action === 'uadd') return { view: inputView(), pending: { kind: 'user', replaceId: null } };
  if (action === 'ureset') {
    return {
      view: {
        text: '↩️ Go back to the list in .env? Users you removed here may get access again.',
        keyboard: inlineKeyboard([[{ text: 'Yes, reset', data: 'adm:uresetok' }], back]),
      },
    };
  }
  if (action === 'uresetok') {
    await resetAccess();
    return { view: await usersView(), notice: 'Restored .env list' };
  }
  if (!listed) return { view: await usersView() };

  if (action === 'user') return { view: await userView(id) };
  if (action === 'uedit') return { view: inputView(id), pending: { kind: 'user', replaceId: id } };
  if (action === 'udel') {
    return {
      view: {
        text: `🗑 Remove user <code>${id}</code>? They will lose access immediately.`,
        keyboard: inlineKeyboard([[{ text: 'Yes, remove', data: `adm:udelok:${id}` }], back]),
      },
    };
  }
  if (action === 'udelok') {
    await removeUser(id, { updatedBy: adminId });
    return { view: await usersView(), notice: 'User removed' };
  }
  return { view: await usersView() };
}
