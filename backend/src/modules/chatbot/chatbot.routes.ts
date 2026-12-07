import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './chatbot.controller.js';

// Public — hỏi bot từ trang công khai (không đăng nhập). Giới hạn chặt theo IP
// để tránh lạm dụng và chi phí gọi AI. Mount trước router nhân sự trong app.ts.
export const chatbotPublicRouter: Router = Router();
const askLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Bạn hỏi hơi nhanh, chờ một chút nhé.' } },
});
chatbotPublicRouter.post('/ask', askLimiter, asyncHandler(controller.publicAsk));

export const chatbotRouter: Router = Router();
chatbotRouter.use(authenticate);

chatbotRouter.get('/settings', authorize('chatbot:read'), asyncHandler(controller.getSettings));
chatbotRouter.put('/settings', authorize('chatbot:manage'), asyncHandler(controller.saveSettings));
chatbotRouter.post('/test', authorize('chatbot:manage'), asyncHandler(controller.testReply));
chatbotRouter.get('/faqs', authorize('chatbot:read'), asyncHandler(controller.listFaqs));
chatbotRouter.post('/faqs', authorize('chatbot:manage'), asyncHandler(controller.createFaq));
chatbotRouter.patch('/faqs/:id', authorize('chatbot:manage'), asyncHandler(controller.updateFaq));
chatbotRouter.delete('/faqs/:id', authorize('chatbot:manage'), asyncHandler(controller.deleteFaq));
