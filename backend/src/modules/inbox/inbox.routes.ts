import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './inbox.controller.js';

// Webhook công khai (Facebook / tổng đài gọi vào) — KHÔNG qua authenticate.
export const inboxWebhookRouter: Router = Router();
inboxWebhookRouter.get('/facebook', asyncHandler(controller.facebookVerify));
inboxWebhookRouter.post('/facebook', asyncHandler(controller.facebookWebhook));
inboxWebhookRouter.post('/call', asyncHandler(controller.callWebhook));

export const inboxRouter: Router = Router();
inboxRouter.use(authenticate);
inboxRouter.get('/settings', authorize('inbox:read'), asyncHandler(controller.getSettings));
inboxRouter.put('/settings', authorize('inbox:manage'), asyncHandler(controller.saveSettings));
inboxRouter.post('/settings/test', authorize('inbox:manage'), asyncHandler(controller.testFb));
inboxRouter.get('/threads', authorize('inbox:read'), asyncHandler(controller.list));
inboxRouter.get('/threads/:id', authorize('inbox:read'), asyncHandler(controller.get));
inboxRouter.post('/threads/:id/reply', authorize('inbox:manage'), asyncHandler(controller.reply));
inboxRouter.post('/threads/:id/note', authorize('inbox:manage'), asyncHandler(controller.note));
inboxRouter.post('/threads/:id/read', authorize('inbox:manage'), asyncHandler(controller.markRead));
inboxRouter.put('/threads/:id/link', authorize('inbox:manage'), asyncHandler(controller.link));
inboxRouter.post('/calls', authorize('inbox:manage'), asyncHandler(controller.logCall));
inboxRouter.post('/simulate-inbound', authorize('inbox:manage'), asyncHandler(controller.simulateInbound));
