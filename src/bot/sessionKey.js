/** One conversation per chat, always keyed by the numeric Telegram user id. */
export function sessionKey(ctx) {
  return `${ctx.from.id}:${ctx.chat?.id ?? 'private'}`;
}
