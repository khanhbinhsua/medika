import { db } from '../../db/index.js';
import { writeAuditLog } from '../../audit/audit-logger.js';
import { NotFoundError } from '../../middleware/errors.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import type { SaveSettingsInput, CreateFaqInput, UpdateFaqInput } from './chatbot.schemas.js';

export interface ChatbotSettingsDto {
  enabled: boolean; replyUnmatched: boolean; fallbackMessage: string | null; aiEnabled: boolean; updatedAt: string | null;
}
export interface FaqDto { id: string; label: string; keywords: string; answer: string; active: boolean; sort: number }

/** Bỏ dấu tiếng Việt + thường hoá, để khớp từ khoá rộng hơn ("đặt lịch" khớp "dat lich"). */
function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').trim();
}

export async function getSettings(): Promise<ChatbotSettingsDto> {
  const r = await db.selectFrom('chatbot_settings').selectAll().where('id', '=', 'default').executeTakeFirst();
  if (!r) return { enabled: false, replyUnmatched: false, fallbackMessage: null, aiEnabled: false, updatedAt: null };
  return {
    enabled: r.enabled, replyUnmatched: r.reply_unmatched, fallbackMessage: r.fallback_message,
    aiEnabled: r.ai_enabled, updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function saveSettings(input: SaveSettingsInput, actor: Actor, meta: RequestMeta): Promise<ChatbotSettingsDto> {
  await db.transaction().execute(async (trx) => {
    await trx.updateTable('chatbot_settings').set({
      enabled: input.enabled,
      reply_unmatched: input.replyUnmatched,
      ...(input.fallbackMessage !== undefined ? { fallback_message: input.fallbackMessage } : {}),
      ...(input.aiEnabled !== undefined ? { ai_enabled: input.aiEnabled } : {}),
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
    faqs: faqs.filter((f) => f.active).map((f) => ({
      keywords: f.keywords.split(',').map((k) => normalize(k)).filter(Boolean),
      answer: f.answer,
    })),
  };
  return cache;
}

/** Seam cắm AI sau — hiện trả null (chưa có connector LLM). */
async function aiAnswer(_text: string): Promise<string | null> {
  return null;
}

/**
 * Tìm câu trả lời tự động cho một tin đến. Khớp từ khoá (đã bỏ dấu) theo thứ tự sort; không khớp
 * thì thử AI (nếu bật) rồi tới câu mặc định (nếu bật). Trả null nghĩa là KHÔNG tự trả lời.
 */
export async function resolveAutoReply(text: string): Promise<string | null> {
  if (!text.trim()) return null;
  const bot = await loadActive();
  if (!bot.enabled) return null;
  const t = normalize(text);
  for (const f of bot.faqs) {
    if (f.keywords.some((k) => t.includes(k))) return f.answer;
  }
  if (bot.aiEnabled) {
    const ai = await aiAnswer(text);
    if (ai) return ai;
  }
  if (bot.replyUnmatched && bot.fallback?.trim()) return bot.fallback;
  return null;
}
