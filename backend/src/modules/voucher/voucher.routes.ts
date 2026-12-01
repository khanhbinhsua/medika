import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './voucher.controller.js';

export const voucherRouter: Router = Router();
voucherRouter.use(authenticate);

voucherRouter.get('/', authorize('voucher:read'), asyncHandler(controller.list));
voucherRouter.post('/', authorize('voucher:manage'), asyncHandler(controller.create));
voucherRouter.patch('/:id', authorize('voucher:manage'), asyncHandler(controller.update));
