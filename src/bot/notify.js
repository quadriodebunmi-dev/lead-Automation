import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

/** Send a message from workers, outside the grammy instance. */
export async function notifyTelegram({
  chatId,
  text,
  botToken = env.TELEGRAM_BOT_TOKEN,
  fetchImpl = fetch,
}) {
  if (!botToken || !chatId) return false;
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, 'Telegram notification failed');
      return false;
    }
    return true;
  } catch (error) {
    logger.warn({ err: error.message }, 'Telegram notification error');
    return false;
  }
}
