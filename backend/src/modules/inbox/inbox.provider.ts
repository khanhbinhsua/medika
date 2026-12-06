import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export interface FbSendResult { ok: boolean; providerMessageId?: string; error?: string }

export interface FbProvider {
  send(psid: string, text: string): Promise<FbSendResult>;
}

/** Dev: chỉ log, KHÔNG gọi Facebook thật. */
class MockFbProvider implements FbProvider {
  async send(psid: string, _text: string): Promise<FbSendResult> {
    logger.info({ to: psid }, '[Facebook dev] đã "gửi" tin (chỉ log, không gọi Graph API)');
    return { ok: true, providerMessageId: `mock-fb-${Date.now()}` };
  }
}

/** Facebook Messenger Send API. Access token gửi trong body (không để lộ trên URL). */
class GraphFbProvider implements FbProvider {
  async send(psid: string, text: string): Promise<FbSendResult> {
    try {
      const res = await fetch(env.FB_GRAPH_SEND_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: { id: psid },
          messaging_type: 'RESPONSE',
          message: { text },
          access_token: env.FB_PAGE_TOKEN ?? '',
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string }; message_id?: string };
      if (body.error) return { ok: false, error: body.error.message ?? 'fb_error' };
      return { ok: true, ...(body.message_id ? { providerMessageId: body.message_id } : {}) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'send_failed' };
    }
  }
}

let provider: FbProvider | null = null;
export function getFbProvider(): FbProvider {
  if (!provider) provider = env.FB_PROVIDER === 'graph' ? new GraphFbProvider() : new MockFbProvider();
  return provider;
}
