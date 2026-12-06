import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './zalo.service.js';
import * as settings from './zalo.settings.js';
import { logger } from '../../config/logger.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { replySchema, linkSchema, simulateSchema, saveOaSettingsSchema, testOaSchema } from './zalo.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã hội thoại không hợp lệ') });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function list(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listConversations());
}
export async function get(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.getConversation(id));
}
export async function reply(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { text } = replySchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.reply(id, text, actor(req), meta(req)));
}
export async function markRead(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  await service.markRead(id);
  res.status(204).end();
}
export async function link(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { patientId } = linkSchema.parse(req.body);
  noStore(res);
  res.json(await service.linkPatient(id, patientId, actor(req), meta(req)));
}

/** Mô phỏng một tin nhắn đến (tiện test ở dev khi chưa nối Zalo OA thật). */
export async function simulateInbound(req: Request, res: Response) {
  const input = simulateSchema.parse(req.body);
  const convId = await service.receiveInbound(input.oaUserId, input.displayName ?? null, input.text);
  noStore(res);
  res.status(201).json(await service.getConversation(convId));
}

/** Cấu hình Zalo OA (không trả token). */
export async function getSettings(_req: Request, res: Response) {
  noStore(res);
  res.json(await settings.getOaSettings());
}
export async function saveSettings(req: Request, res: Response) {
  const input = saveOaSettingsSchema.parse(req.body);
  noStore(res);
  res.json(await settings.saveOaSettings(input, actor(req), meta(req)));
}
export async function testSettings(req: Request, res: Response) {
  const { oaUserId, text } = testOaSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await settings.testSend(oaUserId, text, actor(req), meta(req)));
}

/** Webhook công khai nhận tin từ Zalo OA. Bảo vệ bằng secret cấu hình trong app (fallback env). */
export async function webhook(req: Request, res: Response) {
  const secret = await settings.getActiveWebhookSecret();
  if (secret) {
    const provided = req.header('x-zalo-oa-secret') ?? (typeof req.query.secret === 'string' ? req.query.secret : '');
    if (provided !== secret) { res.status(401).json({ error: 'unauthorized' }); return; }
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  // Chấp nhận cả payload Zalo OA chuẩn lẫn dạng rút gọn {oaUserId,text,displayName}.
  const sender = (body.sender ?? {}) as { id?: string };
  const message = (body.message ?? {}) as { text?: string };
  const oaUserId = (body.oaUserId as string) ?? sender.id;
  const text = (body.text as string) ?? message.text;
  const displayName = (body.displayName as string) ?? null;
  if (!oaUserId || !text) {
    // Zalo gửi nhiều loại event (follow, read...) — bỏ qua loại không phải text để không lỗi.
    res.status(200).json({ ok: true, ignored: true });
    return;
  }
  try {
    await service.receiveInbound(String(oaUserId), displayName, String(text));
  } catch (e) {
    logger.error({ err: e }, 'Zalo OA webhook: lưu tin vào thất bại');
  }
  res.status(200).json({ ok: true });
}
