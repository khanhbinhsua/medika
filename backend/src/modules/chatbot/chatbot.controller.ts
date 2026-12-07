import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './chatbot.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { saveSettingsSchema, createFaqSchema, updateFaqSchema, testReplySchema } from './chatbot.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã câu hỏi không hợp lệ') });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function getSettings(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.getSettings());
}
export async function saveSettings(req: Request, res: Response) {
  const input = saveSettingsSchema.parse(req.body);
  noStore(res);
  res.json(await service.saveSettings(input, actor(req), meta(req)));
}
export async function testReply(req: Request, res: Response) {
  const { text } = testReplySchema.parse(req.body);
  noStore(res);
  res.json(await service.previewReply(text));
}

/** Công khai: khách trên trang đặt lịch hỏi bot. Không đăng nhập, không trả về gì nhạy cảm. */
export async function publicAsk(req: Request, res: Response) {
  const { text } = testReplySchema.parse(req.body);
  noStore(res);
  const { reply, source } = await service.previewReply(text);
  res.json({ reply, source });
}
export async function listFaqs(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listFaqs());
}
export async function createFaq(req: Request, res: Response) {
  const input = createFaqSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.createFaq(input, actor(req), meta(req)));
}
export async function updateFaq(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = updateFaqSchema.parse(req.body);
  noStore(res);
  res.json(await service.updateFaq(id, input, actor(req), meta(req)));
}
export async function deleteFaq(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  await service.deleteFaq(id, actor(req), meta(req));
  res.status(204).end();
}
