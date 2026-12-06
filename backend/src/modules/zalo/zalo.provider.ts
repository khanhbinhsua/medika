import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { loadActiveOaConfig, rawSendOa, type OaSendResult } from './zalo.settings.js';

export type { OaSendResult } from './zalo.settings.js';

/**
 * Gửi tin Zalo OA theo thứ tự ưu tiên:
 *  1) Cấu hình trong app (DB) nếu đã bật — qua trang cấu hình Zalo OA.
 *  2) Biến môi trường (ZALO_OA_PROVIDER=oa + ZALO_OA_ACCESS_TOKEN).
 *  3) Mock dev (chỉ log) — khi chưa cấu hình gì.
 */
export async function sendOaMessage(oaUserId: string, text: string): Promise<OaSendResult> {
  const cfg = await loadActiveOaConfig();
  if (cfg) return rawSendOa(cfg.sendEndpoint, cfg.accessToken, oaUserId, text);

  if (env.ZALO_OA_PROVIDER === 'oa' && env.ZALO_OA_ACCESS_TOKEN) {
    return rawSendOa(env.ZALO_OA_SEND_ENDPOINT, env.ZALO_OA_ACCESS_TOKEN, oaUserId, text);
  }

  logger.info({ to: oaUserId }, '[Zalo OA dev] đã "gửi" tin (mock — chưa bật cấu hình app, cũng chưa bật env)');
  return { ok: true, providerMessageId: `mock-oa-${Date.now()}` };
}
