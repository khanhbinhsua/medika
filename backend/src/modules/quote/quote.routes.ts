import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './quote.controller.js';

export const quoteRouter: Router = Router();
quoteRouter.use(authenticate);

quoteRouter.get('/', authorize('quote:read'), asyncHandler(controller.listQuotes));
quoteRouter.post('/', authorize('quote:manage'), asyncHandler(controller.createQuote));
quoteRouter.get('/:id', authorize('quote:read'), asyncHandler(controller.getQuote));
quoteRouter.patch('/:id', authorize('quote:manage'), asyncHandler(controller.updateQuote));
quoteRouter.delete('/:id', authorize('quote:manage'), asyncHandler(controller.deleteQuote));
quoteRouter.post('/:id/lines', authorize('quote:manage'), asyncHandler(controller.addLine));
quoteRouter.delete('/:id/lines/:lineId', authorize('quote:manage'), asyncHandler(controller.removeLine));
quoteRouter.put('/:id/status', authorize('quote:manage'), asyncHandler(controller.setStatus));
quoteRouter.post('/:id/convert', authorize('quote:manage'), asyncHandler(controller.convert));

quoteRouter.get('/patients/:patientId', authorize('quote:read'), asyncHandler(controller.patientQuotes));
