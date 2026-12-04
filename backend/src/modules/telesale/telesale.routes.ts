import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './telesale.controller.js';

export const telesaleRouter: Router = Router();
telesaleRouter.use(authenticate);

telesaleRouter.get('/staff', authorize('telesale:read'), asyncHandler(controller.staff));
telesaleRouter.get('/campaigns', authorize('telesale:read'), asyncHandler(controller.listCampaigns));
telesaleRouter.post('/campaigns', authorize('telesale:manage'), asyncHandler(controller.createCampaign));
telesaleRouter.patch('/campaigns/:id', authorize('telesale:manage'), asyncHandler(controller.setCampaignStatus));

telesaleRouter.get('/tasks', authorize('telesale:read'), asyncHandler(controller.listTasks));
telesaleRouter.post('/tasks', authorize('telesale:manage'), asyncHandler(controller.addTask));
telesaleRouter.get('/tasks/:id', authorize('telesale:read'), asyncHandler(controller.getTask));
telesaleRouter.patch('/tasks/:id', authorize('telesale:manage'), asyncHandler(controller.updateTask));
telesaleRouter.post('/tasks/:id/calls', authorize('telesale:manage'), asyncHandler(controller.logCall));
