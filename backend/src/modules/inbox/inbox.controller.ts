import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './inbox.service.js';
import * as settings from './inbox.settings.js';
import { logger } from '../../config/logger.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { listThreadsSchema, replySchema, noteSchema, linkSchema, logCallSchema, simulateFbSchema, saveInboxSettingsSchema, testFbSchema } from './inbox.schemas.js';

const idParam = z.object({ id: z.string().uuid('Mã hội thoại không hợp lệ') });
function actor(req: Request): Actor { return { id: req.user!.sub, email: req.user!.email }; }
function meta(req: Request): RequestMeta { return { requestId: req.requestId, ipAddress: req.ip }; }
function noStore(res: Response) { res.setHeader('Cache-Control', 'no-store'); }

export async function list(req: Request, res: Response) {
  const { channel } = listThreadsSchema.parse(req.query);
  noStore(res);
  res.json(await service.listThreads(channel));
}
export async function get(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  noStore(res);
  res.json(await service.getThread(id));
}
export async function reply(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { text } = replySchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.replyFacebook(id, text, actor(req), meta(req)));
}
export async function note(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { text } = noteSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await service.addNote(id, text, actor(req), meta(req)));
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

/** Nhân viên tự ghi nhận một cuộc gọi (khi tổng đài chưa nối webhook). */
export async function logCall(req: Request, res: Response) {
  const input = logCallSchema.parse(req.body);
  const id = await service.logCall(input, actor(req), meta(req));
  noStore(res);
  res.status(201).json(await service.getThread(id));
}

/** Mô phỏng một tin Facebook đến (tiện test ở dev khi chưa nối Graph API). */
export async function simulateInbound(req: Request, res: Response) {
  const input = simulateFbSchema.parse(req.body);
  const id = await service.receiveFacebookInbound(input.psid, input.displayName ?? null, input.text);
  noStore(res);
  res.status(201).json(await service.getThread(id));
}

// ── Cấu hình Facebook / tổng đài ────────────────────────────────────────
export async function getSettings(_req: Request, res: Response) {
  noStore(res);
  res.json(await settings.getInboxSettings());
}
export async function saveSettings(req: Request, res: Response) {
  const input = saveInboxSettingsSchema.parse(req.body);
  noStore(res);
  res.json(await settings.saveInboxSettings(input, actor(req), meta(req)));
}
export async function testFb(req: Request, res: Response) {
  const { psid, text } = testFbSchema.parse(req.body);
  noStore(res);
  res.status(201).json(await settings.testSendFb(psid, text, actor(req), meta(req)));
}

// ── Webhook công khai ──────────────────────────────────────────────────

/** Facebook xác minh webhook (GET): echo hub.challenge nếu verify_token khớp (cấu hình app → env). */
export async function facebookVerify(req: Request, res: Response) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const verify = await settings.getFbVerifyToken();
  if (mode === 'subscribe' && token && verify && token === verify) {
    res.status(200).send(String(challenge ?? ''));
    return;
  }
  res.status(403).json({ error: 'verify_failed' });
}

/** Facebook gửi tin vào (POST). Bảo vệ tuỳ chọn bằng secret cấu hình app (fallback env). */
export async function facebookWebhook(req: Request, res: Response) {
  const secret = await settings.getFbWebhookSecret();
  if (secret) {
    const provided = req.header('x-fb-secret') ?? (typeof req.query.secret === 'string' ? req.query.secret : '');
    if (provided !== secret) { res.status(401).json({ error: 'unauthorized' }); return; }
  }
  const body = (req.body ?? {}) as {
    psid?: string; text?: string; displayName?: string;
    entry?: Array<{ messaging?: Array<{ sender?: { id?: string }; message?: { text?: string; mid?: string } }> }>;
  };
  try {
    // Dạng rút gọn {psid,text}
    if (body.psid && body.text) {
      await service.receiveFacebookInbound(String(body.psid), body.displayName ?? null, String(body.text));
    }
    // Payload Messenger chuẩn: entry[].messaging[]
    for (const entry of body.entry ?? []) {
      for (const m of entry.messaging ?? []) {
        const psid = m.sender?.id;
        const text = m.message?.text;
        if (psid && text) await service.receiveFacebookInbound(String(psid), null, String(text), m.message?.mid);
      }
    }
  } catch (e) {
    logger.error({ err: e }, 'Facebook webhook: lưu tin vào thất bại');
  }
  res.status(200).json({ ok: true });
}

/** Tổng đài gửi sự kiện cuộc gọi (POST). Bảo vệ tuỳ chọn bằng secret cấu hình app (fallback env). */
export async function callWebhook(req: Request, res: Response) {
  const secret = await settings.getCallWebhookSecret();
  if (secret) {
    const provided = req.header('x-call-secret') ?? (typeof req.query.secret === 'string' ? req.query.secret : '');
    if (provided !== secret) { res.status(401).json({ error: 'unauthorized' }); return; }
  }
  const parsed = logCallSchema.safeParse(req.body);
  if (!parsed.success) { res.status(200).json({ ok: true, ignored: true }); return; }
  try {
    await service.logCall(parsed.data, null, meta(req));
  } catch (e) {
    logger.error({ err: e }, 'Call webhook: lưu cuộc gọi thất bại');
  }
  res.status(200).json({ ok: true });
}
