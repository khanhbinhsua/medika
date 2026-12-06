import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authenticate.js';
import { asyncHandler } from '../../middleware/async-handler.js';
import * as controller from './accounting.controller.js';

export const accountingRouter: Router = Router();

accountingRouter.use(authenticate);

// Nhà cung cấp
accountingRouter.get('/suppliers', authorize('accounting:read'), asyncHandler(controller.listSuppliers));
accountingRouter.post('/suppliers', authorize('accounting:manage'), asyncHandler(controller.createSupplier));
accountingRouter.patch('/suppliers/:id', authorize('accounting:manage'), asyncHandler(controller.updateSupplier));

// Công nợ NCC
accountingRouter.get('/invoices', authorize('accounting:read'), asyncHandler(controller.listInvoices));
accountingRouter.post('/invoices', authorize('accounting:manage'), asyncHandler(controller.createInvoice));
accountingRouter.post('/invoices/:id/pay', authorize('accounting:manage'), asyncHandler(controller.payInvoice));

// Sổ quỹ tiền mặt
accountingRouter.get('/cash', authorize('accounting:read'), asyncHandler(controller.cashBook));
accountingRouter.post('/cash', authorize('accounting:manage'), asyncHandler(controller.createCashEntry));

// Chốt sổ
accountingRouter.get('/periods', authorize('accounting:read'), asyncHandler(controller.closedPeriods));
accountingRouter.post('/periods/close', authorize('accounting:manage'), asyncHandler(controller.closePeriod));
accountingRouter.post('/periods/reopen', authorize('accounting:manage'), asyncHandler(controller.reopenPeriod));
