import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './care-automation.controller.js';

// CSKH tự động — tái dùng quyền marketing (cùng mảng CSKH/marketing).
export const careAutomationRouter: Router = Router();

careAutomationRouter.use(authenticate);

careAutomationRouter.get('/rules', authorize('marketing:read'), asyncHandler(controller.listRules));
careAutomationRouter.post('/rules', authorize('marketing:manage'), asyncHandler(controller.createRule));
careAutomationRouter.patch('/rules/:id', authorize('marketing:manage'), asyncHandler(controller.updateRule));
careAutomationRouter.delete('/rules/:id', authorize('marketing:manage'), asyncHandler(controller.deleteRule));
careAutomationRouter.get('/rules/:id/activity', authorize('marketing:read'), asyncHandler(controller.ruleActivity));
careAutomationRouter.post('/run', authorize('marketing:manage'), asyncHandler(controller.run));
