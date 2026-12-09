import type { Request, Response } from 'express';
import { z } from 'zod';
import * as service from './booking.service.js';
import type { Actor, RequestMeta } from '../patient/patient.service.js';
import { slotsQuerySchema, createBookingSchema, confirmBookingSchema, rejectBookingSchema, convaiBookingSchema } from './booking.schemas.js';
import { db } from '../../db/index.js';
import { env } from '../../config/env.js';
import { NotFoundError, UnauthorizedError } from '../../middleware/errors.js';

const idParam = z.object({ id: z.string().uuid('Mã yêu cầu không hợp lệ') });

function actor(req: Request): Actor {
  return { id: req.user!.sub, email: req.user!.email };
}
function meta(req: Request): RequestMeta {
  return { requestId: req.requestId, ipAddress: req.ip };
}
function noStore(res: Response) {
  res.setHeader('Cache-Control', 'no-store');
}

// ── Public (không đăng nhập) ──
export async function publicBranches(_req: Request, res: Response) {
  res.json(await service.listPublicBranches());
}

export async function publicSlots(req: Request, res: Response) {
  const { branchId, date } = slotsQuerySchema.parse(req.query);
  noStore(res);
  res.json(await service.availableSlots(branchId, date));
}

export async function publicCreate(req: Request, res: Response) {
  const input = createBookingSchema.parse(req.body);
  noStore(res);
  const r = await service.createBookingRequest(input);
  res.status(201).json({ id: r.id, status: 'pending' });
}

// ── Trợ lý ảo ElevenLabs (tool/webhook, bảo vệ bằng Bearer secret) ──
// Fail-closed: chưa đặt CONVAI_WEBHOOK_SECRET → từ chối (không mở endpoint ghi
// công khai). Secret phải trùng header Authorization: Bearer <secret> cấu hình
// trong tool bên ElevenLabs.
export async function convaiCreate(req: Request, res: Response) {
  const secret = env.CONVAI_WEBHOOK_SECRET;
  const auth = req.header('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!secret || token !== secret) throw new UnauthorizedError('Webhook không hợp lệ');

  const input = convaiBookingSchema.parse(req.body);
  noStore(res);
  const r = await service.createConvaiBooking(input);
  res.status(201).json({
    ok: true,
    id: r.id,
    message: 'Đã ghi nhận yêu cầu đặt lịch. Nhân viên sẽ gọi lại để xác nhận.',
  });
}

// ── Nhân sự (booking:manage) ──
export async function pending(_req: Request, res: Response) {
  noStore(res);
  res.json(await service.listPending());
}

export async function matches(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const booking = await db.selectFrom('booking_requests').select('phone').where('id', '=', id).executeTakeFirst();
  if (!booking) throw new NotFoundError('Yêu cầu đặt lịch');
  noStore(res);
  res.json(await service.matchPatientsByPhone(booking.phone, actor(req), meta(req)));
}

export async function confirm(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const input = confirmBookingSchema.parse(req.body);
  noStore(res);
  res.json(await service.confirmBooking(id, input, actor(req), meta(req)));
}

export async function reject(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  const { reason } = rejectBookingSchema.parse(req.body);
  await service.rejectBooking(id, reason, actor(req), meta(req));
  res.status(204).end();
}
