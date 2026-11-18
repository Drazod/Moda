
import express from 'express';
import { createPayment, handleReturn, handleIpn, paymentStatus, manualRefund } from '../controllers/vnpay.controller';
import authMiddleware from '../middlewares/authentication';

const router = express.Router();

router.post('/create-payment', authMiddleware, createPayment);
router.get('/payment-return', handleReturn); // Legacy redirect for already-issued payments
router.post('/payment-return', handleReturn); // Validate signed browser Return; never settle here
router.get('/ipn', handleIpn);
router.get('/status/:txnRef', authMiddleware, paymentStatus);
router.post('/refund', authMiddleware, manualRefund); // Manual refund endpoint for admin

export default router;
