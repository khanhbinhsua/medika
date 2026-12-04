import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export interface OaSendResult { ok: boolean; providerMessageId?: string; error?: string }

export interface OaProvider {
  send(oaUserId: string, text: string): Promise<OaSendResult>;
}

/** Dev: chỉ log, KHÔNG gọi Zalo thật. */
class MockOaProvider implements OaProvider {
  async send(oaUserId: string, _text: string): Promise<OaSendResult> {
    logger.info({ to: oaUserId }, '[Zalo OA dev] đã "gửi" tin (chỉ log, không gọi API thật)');
    return { ok: true, providerMessageId: `mock-oa-${Date.now()}` };
  }
}

/** Zalo OA Customer Service message API (text tự do trong cửa sổ hỗ trợ). */
class ZaloOaProvider implements OaProvider {
  async send(oaUserId: string, text: string): Promise<OaSendResult> {
    try {
      const res = await fetch(env.ZALO_OA_SEND_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', access_token: env.ZALO_OA_ACCESS_TOKEN ?? '' },
        body: JSON.stringify({ recipient: { user_id: oaUserId }, message: { text } }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: number; message?: string; data?: { message_id?: string } };
      if (body.error && body.error !== 0) return { ok: false, error: `zalo_oa_error_${body.error}` };
      return { ok: true, ...(body.data?.message_id ? { providerMessageId: body.data.message_id } : {}) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'send_failed' };
    }
  }
}

let provider: OaProvider | null = null;
export function getOaProvider(): OaProvider {
  if (!provider) provider = env.ZALO_OA_PROVIDER === 'oa' ? new ZaloOaProvider() : new MockOaProvider();
  return provider;
}
