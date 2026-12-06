import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { loadActiveFbConfig, rawSendFb, type FbSendResult } from './inbox.settings.js';

export type { FbSendResult } from './inbox.settings.js';

/**
 * Gửi tin Facebook Messenger theo thứ tự ưu tiên:
 *  1) Cấu hình trong app (DB) nếu đã bật — qua trang cấu hình hộp thư.
 *  2) Biến môi trường (FB_PROVIDER=graph + FB_PAGE_TOKEN).
 *  3) Mock dev (chỉ log).
 */
export async function sendFbMessage(psid: string, text: string): Promise<FbSendResult> {
  const cfg = await loadActiveFbConfig();
  if (cfg) return rawSendFb(cfg.sendEndpoint, cfg.pageToken, psid, text);

  if (env.FB_PROVIDER === 'graph' && env.FB_PAGE_TOKEN) {
    return rawSendFb(env.FB_GRAPH_SEND_ENDPOINT, env.FB_PAGE_TOKEN, psid, text);
  }

  logger.info({ to: psid }, '[Facebook dev] đã "gửi" tin (mock — chưa bật cấu hình app, cũng chưa bật env)');
  return { ok: true, providerMessageId: `mock-fb-${Date.now()}` };
}
