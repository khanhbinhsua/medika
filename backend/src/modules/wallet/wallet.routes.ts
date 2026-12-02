import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './wallet.controller.js';

export const walletRouter: Router = Router();
walletRouter.use(authenticate);

walletRouter.get('/patients/:patientId', authorize('wallet:read'), asyncHandler(controller.getAccount));
walletRouter.post('/patients/:patientId/topup', authorize('wallet:manage'), asyncHandler(controller.topup));
walletRouter.post('/patients/:patientId/transfer', authorize('wallet:manage'), asyncHandler(controller.transfer));
walletRouter.post('/patients/:patientId/lock', authorize('wallet:manage'), asyncHandler(controller.lock));
