import { db } from '../../db/index.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { SaveSettingsInput, CreateFaqInput, UpdateFaqInput } from './chatbot.schemas.js';

export interface ChatbotSettingsDto {
  enabled: boolean; replyUnmatched: boolean; fallbackMessage: string | null;
  aiEnabled: boolean; aiSystemPrompt: string | null; aiConfigured: boolean; updatedAt: string | null;
}
export interface FaqDto { id: string; label: string; keywords: string; answer: string; active: boolean; sort: number }

/** Bỏ dấu tiếng Việt + thường hoá, để khớp từ khoá rộng hơn ("đặt lịch" khớp "dat lich"). */
function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').trim();
}

export async function getSettings(): Promise<ChatbotSettingsDto> {
  const aiConfigured = !!env.ANTHROPIC_API_KEY;
  const r = await db.selectFrom('chatbot_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  if (!r) return { enabled: false, replyUnmatched: false, fallbackMessage: null, aiEnabled: false, aiSystemPrompt: null, aiConfigured, updatedAt: null };
  return {
    enabled: r.enabled, replyUnmatched: r.reply_unmatched, fallbackMessage: r.fallback_message,
    aiEnabled: r.ai_enabled, aiSystemPrompt: r.ai_system_prompt, aiConfigured,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function saveSettings(input: SaveSettingsInput, actor: Actor, meta: RequestMeta): Promise<ChatbotSettingsDto> {
  await db.transaction().execute(async (trx) => {
    await trx.updateTable('chatbot_settings').set({
      enabled: input.enabled,
      reply_unmatched: input.replyUnmatched,
      ...(input.fallbackMessage !== undefined ? { fallback_message: input.fallbackMessage } : {}),
      ...(input.aiEnabled !== undefined ? { ai_enabled: input.aiEnabled } : {}),
      ...(input.aiSystemPrompt !== undefined ? { ai_system_prompt: input.aiSystemPrompt } : {}),
      updated_by: actor.id, updated_at: new Date(),
    }).where('id', '=', 'default').execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'CHATBOT_SETTINGS_SAVE', entityType: 'chatbot_settings',
      reason: input.enabled ? 'bật' : 'tắt', ipAddress: meta.ipAddress,
    });
  });
  invalidate();
  return getSettings();
}

export async function listFaqs(): Promise<FaqDto[]> {
  const rows = await db.selectFrom('chatbot_faqs').selectAll().orderBy('sort').orderBy('created_at').execute();
  return rows.map((r) => ({ id: r.id, label: r.label, keywords: r.keywords, answer: r.answer, active: r.active, sort: r.sort }));
}

export async function createFaq(input: CreateFaqInput, actor: Actor, meta: RequestMeta): Promise<FaqDto[]> {
  await db.transaction().execute(async (trx) => {
    await trx.insertInto('chatbot_faqs').values({
      label: input.label, keywords: input.keywords, answer: input.answer,
      ...(input.active !== undefined ? { active: input.active } : {}),
      ...(input.sort !== undefined ? { sort: input.sort } : {}),
      created_by: actor.id,
    }).execute();
    await writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'CHATBOT_FAQ_CREATE', entityType: 'chatbot_faq', reason: input.label, ipAddress: meta.ipAddress,
    });
  });
  invalidate();
  return listFaqs();
}

export async function updateFaq(id: string, input: UpdateFaqInput, actor: Actor, meta: RequestMeta): Promise<FaqDto[]> {
  const patch: Record<string, unknown> = {};
  if (input.label !== undefined) patch.label = input.label;
  if (input.keywords !== undefined) patch.keywords = input.keywords;
  if (input.answer !== undefined) patch.answer = input.answer;
  if (input.active !== undefined) patch.active = input.active;
  if (input.sort !== undefined) patch.sort = input.sort;
  const r = await db.updateTable('chatbot_faqs').set(patch).where('id', '=', id).returning('id').executeTakeFirst();
  if (!r) throw new NotFoundError('Câu hỏi');
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'CHATBOT_FAQ_UPDATE', entityType: 'chatbot_faq', entityId: id, ipAddress: meta.ipAddress,
    }),
  );
  invalidate();
  return listFaqs();
}

export async function deleteFaq(id: string, actor: Actor, meta: RequestMeta): Promise<void> {
  const r = await db.deleteFrom('chatbot_faqs').where('id', '=', id).executeTakeFirst();
  if (!r.numDeletedRows) throw new NotFoundError('Câu hỏi');
  await db.transaction().execute((trx) =>
    writeAuditLog(trx, {
      requestId: meta.requestId, actorId: actor.id, actorEmail: actor.email,
      action: 'CHATBOT_FAQ_DELETE', entityType: 'chatbot_faq', entityId: id, ipAddress: meta.ipAddress,
    }),
  );
  invalidate();
}

// ── Trả lời tự động (dùng bởi hộp thư khi có tin đến) ──
interface ActiveBot {
  enabled: boolean; replyUnmatched: boolean; fallback: string | null; aiEnabled: boolean;
  systemPrompt: string | null;
  faqs: { keywords: string[]; answer: string }[];
}
let cache: ActiveBot | undefined;
let cacheAt = 0;
const CACHE_MS = 15_000;
function invalidate() { cache = undefined; }

async function loadActive(): Promise<ActiveBot> {
  const now = Date.now();
  if (cache !== undefined && now - cacheAt < CACHE_MS) return cache;
  const [s, faqs] = await Promise.all([getSettings(), listFaqs()]);
  cacheAt = now;
  cache = {
    enabled: s.enabled, replyUnmatched: s.replyUnmatched, fallback: s.fallbackMessage, aiEnabled: s.aiEnabled,
    systemPrompt: s.aiSystemPrompt,
    faqs: faqs.filter((f) => f.active).map((f) => ({
      keywords: f.keywords.split(',').map((k) => normalize(k)).filter(Boolean),
      answer: f.answer,
    })),
  };
  return cache;
}

const DEFAULT_AI_SYSTEM =
  'Bạn là trợ lý lễ tân của một cơ sở thẩm mỹ / phòng khám tại Việt Nam, trả lời khách qua tin nhắn. ' +
  'Trả lời NGẮN GỌN, thân thiện, bằng tiếng Việt. Chỉ dùng thông tin tham khảo được cung cấp; nếu không chắc ' +
  'hoặc khách hỏi về giá cụ thể, đặt lịch, tình trạng sức khoẻ hay tư vấn y khoa, hãy nói sẽ có nhân viên liên hệ ' +
  'hỗ trợ thay vì bịa. KHÔNG đưa chẩn đoán hay lời khuyên y tế. KHÔNG yêu cầu khách cung cấp thông tin nhạy cảm.';

/**
 * Nối AI thật qua Claude API (Messages). Chỉ chạy khi có ANTHROPIC_API_KEY ở env. Gửi đi CHỈ nội
 * dung tin khách + kiến thức FAQ (không gửi hồ sơ/PHI). Lỗi/refusal → trả null (rơi về câu mặc định).
 */
async function aiAnswer(text: string, bot: ActiveBot): Promise<string | null> {
  if (!env.ANTHROPIC_API_KEY) return null;
  const knowledge = bot.faqs.map((f) => `- ${f.answer}`).join('\n');
  const system = (bot.systemPrompt?.trim() || DEFAULT_AI_SYSTEM)
    + (knowledge ? `\n\nThông tin tham khảo của cơ sở:\n${knowledge}` : '');
  try {
    const res = await fetch(env.ANTHROPIC_API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: env.ANTHROPIC_MODEL,
        max_tokens: 512,
        output_config: { effort: 'low' },
        system,
        messages: [{ role: 'user', content: text }],
      }),
    });
    if (!res.ok) {
      logger.warn({ status: res.status }, 'Chatbot AI: gọi Claude API thất bại');
      return null;
    }
    const data = (await res.json()) as { stop_reason?: string; content?: { type: string; text?: string }[] };
    if (data.stop_reason === 'refusal') return null;
    const out = (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
    return out || null;
  } catch (e) {
    logger.warn({ err: e }, 'Chatbot AI: lỗi gọi Claude API');
    return null;
  }
}

export type ReplySource = 'faq' | 'ai' | 'fallback' | 'none';
export interface PreviewResult { reply: string | null; source: ReplySource }

async function computeReply(text: string, bot: ActiveBot): Promise<PreviewResult> {
  if (!text.trim()) return { reply: null, source: 'none' };
  const t = normalize(text);
  for (const f of bot.faqs) {
    if (f.keywords.some((k) => t.includes(k))) return { reply: f.answer, source: 'faq' };
  }
  if (bot.aiEnabled) {
    const ai = await aiAnswer(text, bot);
    if (ai) return { reply: ai, source: 'ai' };
  }
  if (bot.replyUnmatched && bot.fallback?.trim()) return { reply: bot.fallback, source: 'fallback' };
  return { reply: null, source: 'none' };
}

/**
 * Tìm câu trả lời tự động cho một tin đến. Khớp từ khoá (đã bỏ dấu) theo thứ tự sort; không khớp
 * thì thử AI (nếu bật) rồi tới câu mặc định (nếu bật). Trả null nghĩa là KHÔNG tự trả lời.
 */
export async function resolveAutoReply(text: string): Promise<string | null> {
  const bot = await loadActive();
  if (!bot.enabled) return null;
  return (await computeReply(text, bot)).reply;
}

/** Thử bot (cho admin kiểm tra) — chạy cả khi chưa bật trả lời tự động; cho biết nguồn câu trả lời. */
export async function previewReply(text: string): Promise<PreviewResult> {
  const bot = await loadActive();
  return computeReply(text, bot);
}
