import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './integration.controller.js';

export const integrationRouter: Router = Router();
integrationRouter.use(authenticate);

integrationRouter.get('/', authorize('integration:read'), asyncHandler(controller.list));
integrationRouter.get('/sync-log', authorize('integration:read'), asyncHandler(controller.syncLog));
integrationRouter.put('/:system', authorize('integration:manage'), asyncHandler(controller.save));
integrationRouter.post('/:system/test', authorize('integration:manage'), asyncHandler(controller.test));
