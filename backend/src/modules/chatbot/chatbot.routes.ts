import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './chatbot.controller.js';

export const chatbotRouter: Router = Router();
chatbotRouter.use(authenticate);

chatbotRouter.get('/settings', authorize('chatbot:read'), asyncHandler(controller.getSettings));
chatbotRouter.put('/settings', authorize('chatbot:manage'), asyncHandler(controller.saveSettings));
chatbotRouter.post('/test', authorize('chatbot:manage'), asyncHandler(controller.testReply));
chatbotRouter.get('/faqs', authorize('chatbot:read'), asyncHandler(controller.listFaqs));
chatbotRouter.post('/faqs', authorize('chatbot:manage'), asyncHandler(controller.createFaq));
chatbotRouter.patch('/faqs/:id', authorize('chatbot:manage'), asyncHandler(controller.updateFaq));
chatbotRouter.delete('/faqs/:id', authorize('chatbot:manage'), asyncHandler(controller.deleteFaq));
