import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './commission.controller.js';

export const commissionRouter: Router = Router();
commissionRouter.use(authenticate);

commissionRouter.get('/staff', authorize('commission:read'), asyncHandler(controller.staff));
commissionRouter.get('/rates', authorize('commission:read'), asyncHandler(controller.rates));
commissionRouter.put('/rates', authorize('commission:manage'), asyncHandler(controller.setRates));
commissionRouter.get('/entries', authorize('commission:read'), asyncHandler(controller.entries));
commissionRouter.post('/entries/:id/mark-paid', authorize('commission:manage'), asyncHandler(controller.markPaid));
commissionRouter.get('/report', authorize('commission:read'), asyncHandler(controller.report));
commissionRouter.get('/staff-kpi', authorize('commission:read'), asyncHandler(controller.staffKpi));
commissionRouter.get('/report.csv', authorize('commission:read'), asyncHandler(controller.exportReport));

// Nhóm C #2 — người giới thiệu
commissionRouter.get('/settings', authorize('commission:read'), asyncHandler(controller.getSettings));
commissionRouter.put('/settings', authorize('commission:manage'), asyncHandler(controller.setSettings));
commissionRouter.get('/referrers', authorize('commission:read'), asyncHandler(controller.listReferrers));
commissionRouter.post('/referrers', authorize('commission:manage'), asyncHandler(controller.createReferrer));
commissionRouter.patch('/referrers/:id', authorize('commission:manage'), asyncHandler(controller.updateReferrer));
commissionRouter.get('/patients/:patientId/referral', authorize('commission:read'), asyncHandler(controller.getReferral));
commissionRouter.put('/patients/:patientId/referral', authorize('commission:manage'), asyncHandler(controller.setReferral));
commissionRouter.delete('/patients/:patientId/referral', authorize('commission:manage'), asyncHandler(controller.clearReferral));
