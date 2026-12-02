import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './loyalty.controller.js';

export const loyaltyRouter: Router = Router();
loyaltyRouter.use(authenticate);

loyaltyRouter.get('/patients/:patientId', authorize('loyalty:read'), asyncHandler(controller.getAccount));
loyaltyRouter.post('/patients/:patientId/adjust', authorize('loyalty:manage'), asyncHandler(controller.adjust));
