import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './zalo.controller.js';

// Webhook công khai (Zalo OA gọi vào) — KHÔNG qua authenticate.
export const zaloWebhookRouter: Router = Router();
zaloWebhookRouter.post('/', asyncHandler(controller.webhook));

export const zaloRouter: Router = Router();
zaloRouter.use(authenticate);
zaloRouter.get('/settings', authorize('zalo:read'), asyncHandler(controller.getSettings));
zaloRouter.put('/settings', authorize('zalo:manage'), asyncHandler(controller.saveSettings));
zaloRouter.post('/settings/test', authorize('zalo:manage'), asyncHandler(controller.testSettings));
zaloRouter.get('/conversations', authorize('zalo:read'), asyncHandler(controller.list));
zaloRouter.get('/conversations/:id', authorize('zalo:read'), asyncHandler(controller.get));
zaloRouter.post('/conversations/:id/reply', authorize('zalo:manage'), asyncHandler(controller.reply));
zaloRouter.post('/conversations/:id/read', authorize('zalo:manage'), asyncHandler(controller.markRead));
zaloRouter.put('/conversations/:id/link', authorize('zalo:manage'), asyncHandler(controller.link));
zaloRouter.post('/simulate-inbound', authorize('zalo:manage'), asyncHandler(controller.simulateInbound));
