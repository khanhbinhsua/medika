import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './inventory.controller.js';

export const inventoryRouter: Router = Router();
inventoryRouter.use(authenticate);

// Báo cáo đặt trước /items/:id để không bị nuốt route.
inventoryRouter.get('/report', authorize('inventory:read'), asyncHandler(controller.report));
inventoryRouter.get('/report.csv', authorize('inventory:read'), asyncHandler(controller.exportReport));

inventoryRouter.get('/items', authorize('inventory:read'), asyncHandler(controller.list));
inventoryRouter.post('/items', authorize('inventory:manage'), asyncHandler(controller.create));
inventoryRouter.get('/items/:id', authorize('inventory:read'), asyncHandler(controller.get));
inventoryRouter.patch('/items/:id', authorize('inventory:manage'), asyncHandler(controller.update));
inventoryRouter.post('/items/:id/receive', authorize('inventory:manage'), asyncHandler(controller.receive));
inventoryRouter.post('/items/:id/issue', authorize('inventory:manage'), asyncHandler(controller.issue));
inventoryRouter.post('/items/:id/adjust', authorize('inventory:manage'), asyncHandler(controller.adjust));
