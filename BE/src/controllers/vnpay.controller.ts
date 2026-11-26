import { snapshotRefunds } from '../services/refund.services';
import { Request, Response } from 'express';
import { prisma } from '..';
import { randomUUID } from 'crypto';
import { reserveCoupon, consumeCoupon, releaseCoupon } from '../services/coupon.services';
import { lockCart, reserveCart, consumeReservations } from '../services/reservation.services';
import { addPointsFromPaymentTx, spendPointsTx } from './points.controller';
import { canonical, cartInclude, config, fail, fingerprint, frontendForPayment, quote, sign, stocksFor, verify, vnpayDate } from '../services/vnpay.services';

export const createPayment = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: 'User not authenticated' });
  try {
    const cfg = config();
    const cartId = Number(req.body.orderId);
    const pointsUsed = req.body.pointsUsed ?? 0;
    const address = typeof req.body.address === 'string' ? req.body.address.trim() : '';
    const couponCode = typeof req.body.couponCode === 'string' ? req.body.couponCode.trim() : '';
    if (!Number.isSafeInteger(cartId) || cartId <= 0) fail('Invalid cart');
    if (req.body.bankCode && (typeof req.body.bankCode !== 'string' || !/^[A-Z0-9]{2,20}$/.test(req.body.bankCode))) fail('Invalid bank code');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 15 * 60000);
    const attempt = await prisma.$transaction(async tx => {
      await lockCart(tx, cartId);
      const cart = await tx.cart.findUnique({ where: { id: cartId }, include: cartInclude });
      if (!cart || cart.userId !== req.user!.id) fail('Cart not found', 404);
      const previous = await tx.vnpayPayment.findMany({ where: { cartId, userId: req.user!.id,
        status: { in: ['PENDING', 'PAID_REVIEW'] } } });
      if (previous.some(payment => payment.status === 'PAID_REVIEW' ||
        (payment.returnReceipt as Record<string, string> | null)?.vnp_ResponseCode === '00')) {
        fail('A previous payment for this cart needs confirmation. Do not pay again; check Transaction History or contact support.', 409);
      }
      for (const cancelled of previous.filter(payment => payment.status === 'PENDING' && (payment.returnReceipt as Record<string, string> | null)?.vnp_ResponseCode === '24')) {
        await tx.vnpayPayment.update({ where: { txnRef: cancelled.txnRef }, data: { status:'FAILED', responseCode:'24' } });
        await releaseCoupon(tx, cancelled.txnRef);
      }
      if (previous.some(payment => payment.status === 'PENDING' && (payment.returnReceipt as Record<string, string> | null)?.vnp_ResponseCode !== '24')) fail('A payment is already in progress for this cart. Please finish or cancel it first.', 409);
      const holdUntil = await reserveCart(tx, cartId);
      if (holdUntil < expiresAt) fail('Cart hold expires soon. Wait for it to expire and retry.', 409);
      const amount = await quote(tx, cart, address, couponCode, pointsUsed);
      const txnRef = randomUUID().replace(/-/g, '');
      if (couponCode) {
        const subtotal = cart.items.reduce((sum, item) => sum + item.Clothes.price * item.quantity, 0);
        // reserveCoupon validates and stores an immutable monetary quote.
        await reserveCoupon(tx, cart.userId, couponCode, subtotal, txnRef, expiresAt);
      }
      // Ignore the client amount; persist the server-calculated quote before redirecting.
      return tx.vnpayPayment.create({ data: {
        createdAt: now, reservationVersion: 1, txnRef, cartId, userId: req.user!.id,
        amount, pointsUsed, couponCode, address, expiresAt, cartFingerprint: fingerprint(cart),
        itemsSnapshot: cart.items.map(item => ({ clothesId: item.ClothesId, sizeId: item.sizeId,
          quantity: item.quantity, price: item.Clothes.price, method: item.fulfillmentMethod,
          sourceBranchId: item.sourceBranchId, pickupBranchId: item.pickupBranchId })),
      } });
    }, { isolationLevel: 'Serializable', timeout: 15000 });
    const bankCode = req.body.bankCode;
    if (bankCode && (typeof bankCode !== 'string' || !/^[A-Z0-9]{2,20}$/.test(bankCode))) fail('Invalid bank code');
    // Previous backend Return URL retained in config for already-issued payments.
    // New payments return directly to FE, avoiding the ngrok HTML interstitial.
    const frontend = frontendForPayment(req.headers?.origin, cfg.frontendUrl);
    const returnUrl = new URL('/payment-return', frontend);
    const params: Record<string, string> = {
      vnp_Version: '2.1.0', vnp_Command: 'pay', vnp_TmnCode: cfg.tmnCode,
      vnp_Amount: String(attempt.amount * 100), vnp_CurrCode: 'VND',
      vnp_TxnRef: attempt.txnRef, vnp_OrderInfo: `Payment for MODA cart ${cartId}`,
      vnp_OrderType: 'fashion', vnp_Locale: req.body.language === 'en' ? 'en' : 'vn',
      vnp_ReturnUrl: returnUrl.toString(), vnp_CreateDate: vnpayDate(now), vnp_ExpireDate: vnpayDate(expiresAt),
      vnp_IpAddr: req.socket.remoteAddress?.replace(/^::ffff:/, '') === '::1' ? '127.0.0.1' : req.socket.remoteAddress?.replace(/^::ffff:/, '') || '127.0.0.1',
      ...(bankCode ? { vnp_BankCode: bankCode } : {}),
    };
    const paymentUrl = `${cfg.paymentUrl}?${canonical(params)}&vnp_SecureHash=${sign(params, cfg.secret)}`;
    return res.json({ paymentUrl, txnRef: attempt.txnRef, amount: attempt.amount });
  } catch (error: any) {
    if (error.code === 'P2034') return res.status(409).json({ message:'Availability changed. Please retry checkout.' });
    return res.status(error.status || 503).json({ message: error.status ? error.message : 'VNPay is not ready. Please try again later.' });
  }
};

// Called only after cryptographic validation of a gateway receipt. Row lock + cart claim
// make repeated/concurrent notifications atomic across stock, points, inventory and orders.
export async function settle(params: Record<string, string>, source = 'IPN') {
  const attempt = await prisma.vnpayPayment.findUnique({ where: { txnRef: params.vnp_TxnRef || '' } });
  if (!attempt) return { RspCode: '01', Message: 'Order not found' };
  if (!/^\d+$/.test(params.vnp_Amount || '') || BigInt(params.vnp_Amount) !== BigInt(attempt.amount) * BigInt(100)) return { RspCode: '04', Message: 'Invalid amount' };
  const paid = params.vnp_ResponseCode === '00' && params.vnp_TransactionStatus === '00';
  const review = params.vnp_ResponseCode === '07';
  if (!/^\d{2}$/.test(params.vnp_ResponseCode || '') || !/^\d{2}$/.test(params.vnp_TransactionStatus || '')) return { RspCode: '99', Message: 'Invalid result' };
  try {
    return await prisma.$transaction(async tx => {
      await lockCart(tx, attempt.cartId);
      await tx.$queryRaw`SELECT txnRef FROM VnpayPayment WHERE txnRef = ${attempt.txnRef} FOR UPDATE`;
      const current = await tx.vnpayPayment.findUniqueOrThrow({ where: { txnRef: attempt.txnRef } });
      if (['SUCCEEDED', 'PAID_REVIEW'].includes(current.status)) return { RspCode: '02', Message: 'Order already confirmed' };
      const receipt = { gatewayTransactionNo: params.vnp_TransactionNo || null, responseCode: params.vnp_ResponseCode,
        confirmationSource: source, lastCheckedAt: new Date() };
      if (!paid) {
        if (!review) await releaseCoupon(tx, current.txnRef);
        await tx.vnpayPayment.update({ where: { txnRef: current.txnRef }, data: { ...receipt,
          status: review ? 'PAID_REVIEW' : 'FAILED', reviewReason: review ? 'Gateway flagged transaction for review' : null } });
        return { RspCode: '00', Message: 'Confirm Success' };
      }
      const cart = await tx.cart.findUnique({ where: { id: current.cartId }, include: cartInclude });
      if (!cart || cart.userId !== current.userId || fingerprint(cart) !== current.cartFingerprint) fail('Cart changed after payment was initiated', 409);
      const amount = await quote(tx, cart, current.address, current.couponCode, current.pointsUsed, current.txnRef);
      if (amount !== current.amount) fail('Order amount changed', 409);
      if (!await tx.stockReservation.count({ where: { cartId: cart.id, status:'ACTIVE' } })) await reserveCart(tx, cart.id);
      const claim = await tx.cart.updateMany({ where: { id: cart.id, userId: current.userId, state: 'PENDING' }, data: { state: 'ORDERED' } });
      if (claim.count !== 1) fail('Cart was already submitted', 409);
      const subtotal = cart.items.reduce((sum, item) => sum + item.Clothes.price * item.quantity, 0);
      const voucherDiscount = subtotal - current.pointsUsed - amount;
      const paidAt = new Date();
      const pickup = cart.items.every(item => item.fulfillmentMethod === 'pickup');
      const order = await tx.transaction.create({ data: { userId: current.userId, fulfillmentPolicyVersion:1,
        paymentStatus:'PAID', paidAt, pickupDeadline:pickup?new Date(paidAt.getTime()+72*3600000):null, amount, subtotal, voucherDiscount,
        pointsUsed: current.pointsUsed, method: 'vnpay', couponCode: current.couponCode || null } });
      if (current.couponCode) await consumeCoupon(tx, current.userId, current.couponCode, order.id, subtotal, current.txnRef);
      // Legacy settlement selected stocksFor(tx, item) again and decremented Stock/Size
      // in the item loop. Consume the original allocations once instead; delivery
      // lines below must use those same held locations.
      const reservations = await consumeReservations(tx, cart.id);
      await spendPointsTx(tx, { userId: current.userId, transactionId: order.id, pointsToUse: current.pointsUsed });
      for (const item of cart.items) {
        let remaining = item.quantity;
        for (const hold of reservations.filter(h => h.cartItemId === item.id)) {
          const stock = await tx.stock.findUniqueOrThrow({ where: { id: hold.stockId }, include: { branch: true } });
          const quantity = hold.quantity;
          await tx.transactionDetail.create({ data: { transactionId: order.id, clothesId: item.ClothesId,
            sizeId: item.sizeId, quantity, price: item.Clothes.price,
            shipping: { create: { userId: current.userId, address: item.fulfillmentMethod === 'pickup' ? stock.branch.address : current.address,
              branchId: stock.branchId, type: item.fulfillmentMethod === 'pickup' ? 'PICKUP' : 'SHIP', State: item.fulfillmentMethod === 'pickup' ? 'AWAITING_PICKUP' : 'ORDERED' } } } });
          remaining -= quantity;
        }
        if (remaining) fail('Not enough stock after payment', 409);
        // Legacy settlement granted ownership here with tx.inventory.upsert and
        // update: { quantity: { increment: item.quantity } }. That now runs in
        // updateShippingState on confirmed handover; Paid alone is not delivery.
      }
      await snapshotRefunds(tx, order.id);
      await addPointsFromPaymentTx(tx, { userId: current.userId, transactionId: order.id, amountPaid: amount });
      await tx.notice.create({ data: { title: 'Your order has been placed', subtitle: `Order #${order.id}`,
        content: `Your VNPay sandbox payment was confirmed. Order #${order.id}.`, pages: ['profile'], state: true, userId: current.userId } });
      await tx.vnpayPayment.update({ where: { txnRef: current.txnRef }, data: { ...receipt, status: 'SUCCEEDED', transactionId: order.id, reviewReason: null } });
      return { RspCode: '00', Message: 'Confirm Success' };
    }, { isolationLevel: 'Serializable', timeout: 20000, maxWait: 5000 });
  } catch (error: any) {
    // Preserve a confirmed payment even if fulfillment cannot complete. Never ask the customer to pay again.
    if (error.status) {
      await prisma.vnpayPayment.updateMany({ where: { txnRef: attempt.txnRef, status: { notIn: ['SUCCEEDED', 'PAID_REVIEW'] } }, data: {
        status: 'PAID_REVIEW', reviewReason: error.message.slice(0, 255), responseCode: params.vnp_ResponseCode,
        gatewayTransactionNo: params.vnp_TransactionNo || null, confirmationSource: source, lastCheckedAt: new Date(),
      } });
      return { RspCode: '00', Message: 'Payment recorded for review' };
    }
    // Log only a reference and error category; never the signed callback, address or credentials.
    console.error('VNPay settlement failed', { txnRef: attempt.txnRef,
      code: typeof error.code === 'string' ? error.code : 'UNEXPECTED' });
    return { RspCode: '99', Message: 'Please retry notification' };
  }
}

export const handleIpn = async (req: Request, res: Response) => {
  try {
    const cfg = config();
    const params = verify(req.query, cfg.secret);
    if (!params || params.vnp_TmnCode !== cfg.tmnCode) return res.json({ RspCode: '97', Message: 'Invalid signature' });
    return res.json(await settle(params));
  } catch { return res.json({ RspCode: '99', Message: 'Please retry notification' }); }
};

export const handleReturn = async (req: Request, res: Response) => {
  try {
    const cfg = config();
    const ajax = req.method === 'POST';
    const query = ajax ? req.body : req.query;
    const frontend = frontendForPayment(req.query.moda_frontend, cfg.frontendUrl);
    const invalid = (code: string) => ajax ? res.status(400).json({ message: code }) : res.redirect(`${frontend}/payment-failed?errorCode=${code}`);
    const params = verify(query, cfg.secret);
    if (!params || params.vnp_TmnCode !== cfg.tmnCode) return invalid('InvalidSignature');
    const attempt = await prisma.vnpayPayment.findUnique({ where: { txnRef: params.vnp_TxnRef || '' } });
    if (!attempt || params.vnp_Amount !== String(attempt.amount * 100)) return invalid('InvalidAmount');
    // Return is display-only, never a replacement for IPN. Store the signed receipt for later reconciliation.
    await prisma.vnpayPayment.update({ where: { txnRef: attempt.txnRef }, data: { returnReceipt: params } });
    let cancelled = false;
    if (params.vnp_ResponseCode === '24') await prisma.$transaction(async tx => {
      await lockCart(tx, attempt.cartId);
      const current = await tx.vnpayPayment.findUniqueOrThrow({ where: { txnRef: attempt.txnRef } });
      if (['SUCCEEDED','PAID_REVIEW'].includes(current.status)) return;
      await tx.vnpayPayment.update({ where: { txnRef: attempt.txnRef }, data: { status: 'FAILED', responseCode:'24' } });
      await releaseCoupon(tx, attempt.txnRef);
      cancelled = true;
    });
    if (ajax) return res.json({ txnRef: attempt.txnRef, cancelled });
    return res.redirect(`${frontend}/${cancelled ? 'cart?payment=cancelled&' : 'payment-success?'}txnRef=${encodeURIComponent(attempt.txnRef)}`);
  } catch { return res.status(503).send('Payment confirmation is temporarily unavailable. Please check Transaction History later.'); }
};

export const paymentStatus = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: 'Unauthorized' });
  const txnRef = String(req.params.txnRef);
  const attempt = await prisma.vnpayPayment.findUnique({ where: { txnRef } });
  if (!attempt || attempt.userId !== req.user.id) return res.status(404).json({ message: 'Payment not found' });
  return res.json({ txnRef, status: attempt.status, amount: attempt.amount, orderId: attempt.transactionId,
    responseCode: attempt.responseCode, expiresAt: attempt.expiresAt });
};

export const manualRefund = async (req: Request, res: Response) => {
  // Legacy gateway refund source is retained below; do not expose money-moving calls without a refund ledger.
  return res.status(req.user?.role === 'ADMIN' ? 501 : 403).json({ message: 'Gateway refunds are not enabled for this demo' });
};

// #region Previous VNPay implementation (inactive; retained for restoration reference)
// Historical flow only: trusted the client amount and settled orders from the browser Return.
// The active flow persists a server quote and settles verified IPN receipts exactly once.
// Old refunds and Railway/Vercel URLs remain below as reference, not instructions to re-enable.
// Do not restore this block without ownership, receipt, stock and refund-ledger checks.
// import { Request, Response } from 'express';
// import { prisma } from "..";
// import querystring from 'querystring';
// import crypto from 'crypto';
// import { createOrderNoticeForUser } from './notice.controller';
// import { addPointsFromPayment } from './points.controller';
// import { addToInventory } from '../services/inventory.services';
// import axios from 'axios';
//
// const VNPayConfig = {
//   tmnCode: process.env.VNPAY_TMN_CODE, // Legacy literal omitted; use environment configuration.
//   hashSecret: process.env.VNPAY_HASH_SECRET, // Never retain signing secrets, even in comments.
//   vnpUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html', // Sandbox URL
//   apiUrl: 'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction', // Refund API URL
//   returnUrl: 'https://moda-production.up.railway.app/vnpay/payment-return', // Update with your return URL
// };
//
// // Generate payment URL
// export const createPayment = async (req: Request, res: Response) => {
//   const { orderId, amount, orderType, language, bankCode, address, couponCode, pointsUsed } = req.body;
//   const userId = req.user?.id;
//   if (!userId) {
//     return res.status(401).json({ message: "User not authenticated" });
//   }
//
//   const ipAddr = "127.0.0.1";
//
//   // 🔒 RACE CONDITION PREVENTION: Check stock availability BEFORE creating payment
//   try {
//     const cartItems = await prisma.cartItem.findMany({
//       where: { cartId: orderId },
//       include: {
//         sourceBranch: true,
//         pickupBranch: true,
//         Size: {
//           include: {
//             stocks: true // Get stock across all branches for this size
//           }
//         }
//       }
//     });
//
//     if (cartItems.length === 0) {
//       return res.status(400).json({ message: "Cart is empty" });
//     }
//
//     // Pre-validate stock availability across all branches
//     for (const item of cartItems) {
//       // Get total available stock across all branches for this size
//       const totalAvailable = item.Size?.stocks?.reduce((sum, stock) => sum + stock.quantity, 0) || 0;
//
//       if (totalAvailable < item.quantity) {
//         return res.status(400).json({
//           message: `Insufficient stock for item. Total available: ${totalAvailable}, Requested: ${item.quantity}`,
//           clothesId: item.ClothesId,
//           sizeId: item.sizeId
//         });
//       }
//     }
//   } catch (err) {
//     console.error('Error validating stock:', err);
//     return res.status(500).json({ message: "Error validating stock availability" });
//   }
//
//   await prisma.cart.update({
//     where: { id: orderId },
//     data: {
//       address: address,
//       couponCode: couponCode
//     }
//   });
//   const date = new Date();
//   const createDate = date.toISOString().replace(/[-:T.]/g, '').slice(0, 14);
//   const locale = language || 'vn';  // Fallback to 'vn' if not provided
//   const currCode = 'VND';
//
//   // Generate unique txnRef: YYYYMMDD + HHMMSSms + orderId to avoid duplicate transaction errors
//   const datePrefix = date.toISOString().slice(0, 10).replace(/-/g, ''); // YYYYMMDD
//   const timeStamp = date.toISOString().slice(11, 23).replace(/[-:T.]/g, ''); // HHMMSSms
//   const txnRef = `${datePrefix}${timeStamp}${orderId}`;
//
//   const vnpParams: Record<string, string | number> = {
//     vnp_Version: '2.1.0',
//     vnp_Command: 'pay',
//     vnp_TmnCode: VNPayConfig.tmnCode,
//     vnp_Locale: locale,
//     vnp_CurrCode: currCode,
//     vnp_TxnRef: txnRef,
//     vnp_OrderInfo:  `Payment for Order #${orderId}${pointsUsed ? ` - Points: ${pointsUsed}` : ''}`,
//     vnp_OrderType: orderType || 'other',
//     vnp_Amount: amount * 100,  // Convert to smallest currency unit (e.g., VND)
//     vnp_ReturnUrl: VNPayConfig.returnUrl,
//     vnp_IpAddr: ipAddr || '',
//     vnp_CreateDate: createDate,
//   };
//
//   if (bankCode) {
//     vnpParams['vnp_BankCode'] = bankCode;
//   }
//   // Sort parameters
//   const sortedParams = Object.keys(vnpParams)
//     .sort() // Sort the keys in lexicographical order
//     .reduce((result, key) => {
//         result[key] = encodeURIComponent(vnpParams[key]).replace(/%20/g, "+");
//         return result;
//     }, {} as Record<string, string | number>);
//
//
//   const qs = require('qs');
//   const signData = qs.stringify(sortedParams, { encode: false });
//   const hmac = crypto.createHmac("sha512", VNPayConfig.hashSecret);
//   const secureHash = hmac.update(new Buffer(signData, 'utf-8')).digest("hex");
//   sortedParams['vnp_SecureHash'] = secureHash;
//   const paymentUrl = VNPayConfig.vnpUrl + '?' + qs.stringify(sortedParams, { encode: false });
//   console.log(paymentUrl);
//   res.status(200).json({ paymentUrl });
// };
//
// // Handle return URL response
// export const handleReturn = async (req: Request, res: Response) => {
//     console.log(req.query);
//     const vnp_Params = { ...req.query } as Record<string, string | number>;
//     const secureHash = vnp_Params['vnp_SecureHash'];
//     delete vnp_Params['vnp_SecureHash'];
//     delete vnp_Params['vnp_SecureHashType'];
//     // Sort the parameters
//     const sortedParams = Object.keys(vnp_Params)
//     .sort() // Sort the keys in lexicographical order
//     .reduce((result, key) => {
//         result[key] = encodeURIComponent(vnp_Params[key]).replace(/%20/g, "+");
//         return result;
//     }, {} as Record<string, string | number>);
//
//     // Create a signature using the sorted parameters
//     const signData = querystring.stringify(sortedParams, '&', '=', {
//       encodeURIComponent: (str: string) => str, // Avoid additional encoding
//     });
//     const hmac = crypto.createHmac('sha512', VNPayConfig.hashSecret);
//     const signed = hmac.update(Buffer.from(signData, 'utf-8')).digest('hex');
//
//     if (secureHash === signed){
//       const responseCode = vnp_Params['vnp_ResponseCode'];
//       if (responseCode === '00') {
//         // Payment successful, create Transaction and Shipping
//         // You may need to adjust how you get userId, address, couponCode, etc.
//         const txnRef = String(vnp_Params['vnp_TxnRef']); // Format: YYYYMMDDHHMMSSms + orderId
//         // Extract orderId from the end of txnRef (after date+time: 8+9=17 chars)
//         const orderId = Number(txnRef.slice(17)); // Extract orderId after date+time prefix
//         const amount = Number(vnp_Params['vnp_Amount']) / 100; // Convert back to normal unit
//
//         // Extract pointsUsed from orderInfo
//         const orderInfo = vnp_Params['vnp_OrderInfo'] as string;
//         let pointsUsed = 0;
//         const pointsMatch = orderInfo.match(/Points: (\d+)/);
//         if (pointsMatch) {
//           pointsUsed = parseInt(pointsMatch[1], 10);
//         }
//         // You may want to get userId and address from session, db, or FE
//         // For demo, try to get from query (not secure for production)
//         // Fetch userId, address, and couponCode from the cart using the cart id
//         let userId: number | undefined = undefined;
//         let address: string | undefined = undefined;
//         let couponCode: string | undefined = undefined;
//         try {
//           const cart = await prisma.cart.findUnique({
//             where: { id: orderId },
//             include: { user: true },
//           });
//           if (cart) {
//             userId = cart.userId;
//             address = cart.address || (cart.user && cart.user.address) || "";
//             couponCode = cart.couponCode || undefined;
//           }
//         } catch (err) {
//           console.error('Error fetching cart/user for address/coupon:', err);
//         }
//         if (!userId) {
//           return res.redirect('https://moda-six.vercel.app/payment-failed?message=NoUser');
//         }
//         let transaction;
//         try {
//           // Transaction with race condition protection
//           const result = await prisma.$transaction(async (tx) => {
//             // 1. Get cart items with stock information across all branches
//             const cartItems = await tx.cartItem.findMany({
//               where: { cartId: orderId },
//               include: {
//                 sourceBranch: true,
//                 pickupBranch: true,
//                 Size: {
//                   include: {
//                     stocks: {
//                       include: {
//                         branch: true
//                       },
//                       where: {
//                         quantity: { gt: 0 } // Only branches with stock
//                       },
//                       orderBy: {
//                         quantity: 'desc' // Prefer branches with more stock
//                       }
//                     }
//                   }
//                 }
//               }
//             });
//
//             if (cartItems.length === 0) {
//               throw new Error('No items in cart');
//             }
//
//             // 2. Check and decrement stock across available branches
//             for (const item of cartItems) {
//               const availableStocks = item.Size?.stocks || [];
//               const totalAvailable = availableStocks.reduce((sum, stock) => sum + stock.quantity, 0);
//
//               if (totalAvailable < item.quantity) {
//                 throw new Error(`Insufficient stock for item ${item.ClothesId}. Total available: ${totalAvailable}, Requested: ${item.quantity}`);
//               }
//
//               // Allocate from branches based on availability
//               let remaining = item.quantity;
//
//               for (const stock of availableStocks) {
//                 if (remaining <= 0) break;
//
//                 const toDecrement = Math.min(stock.quantity, remaining);
//
//                 // Atomic decrement with condition check
//                 const updatedStock = await tx.stock.updateMany({
//                   where: {
//                     branchId: stock.branchId,
//                     sizeId: item.sizeId,
//                     quantity: { gte: toDecrement }
//                   },
//                   data: {
//                     quantity: { decrement: toDecrement }
//                   }
//                 });
//
//                 if (updatedStock.count === 0) {
//                   throw new Error(`Stock depleted during checkout for item ${item.ClothesId} at branch ${stock.branch.code}`);
//                 }
//
//                 remaining -= toDecrement;
//               }
//
//               if (remaining > 0) {
//                 throw new Error(`Could not allocate all stock for item ${item.ClothesId}. Remaining: ${remaining}`);
//               }
//             }
//
//             // 3. Create transaction record
//             const newTransaction = await tx.transaction.create({
//               data: {
//                 amount,
//                 method: 'vnpay',
//                 userId,
//                 couponCode: couponCode || undefined,
//               },
//             });
//
//             // 4. Create transaction details with shipping for each item
//             for (const item of cartItems) {
//               const transactionDetail = await tx.transactionDetail.create({
//                 data: {
//                   transactionId: newTransaction.id,
//                   clothesId: item.ClothesId,
//                   sizeId: item.sizeId,
//                   quantity: item.quantity,
//                   price: item.totalprice,
//                 },
//               });
//
//               // Add to user's inventory
//               await addToInventory(
//                 userId,
//                 item.ClothesId,
//                 item.sizeId,
//                 item.quantity,
//                 'STORE',
//                 newTransaction.id.toString()
//               );
//
//               // Create shipping record for this transaction detail
//               const shippingBranchId = item.fulfillmentMethod === 'pickup'
//                 ? item.pickupBranchId
//                 : item.sourceBranchId;
//               const shippingType = item.fulfillmentMethod === 'pickup' ? 'PICKUP' : 'SHIP';
//
//               if (address) {
//                 await tx.shipping.create({
//                   data: {
//                     address,
//                     userId,
//                     transactionDetailId: transactionDetail.id,
//                     branchId: shippingBranchId || null,
//                     type: shippingType,
//                     State: 'ORDERED',
//                   },
//                 });
//               }
//             }
//
//             // 6. Update cart state to ORDERED
//             await tx.cart.update({
//               where: { id: orderId },
//               data: { state: 'ORDERED' },
//             });
//
//             return { transaction: newTransaction, cartItems };
//           }, {
//             isolationLevel: 'Serializable', // Highest isolation level to prevent race conditions
//             maxWait: 5000, // Maximum time to wait for transaction to start
//             timeout: 10000, // Maximum time transaction can run
//           });
//
//           transaction = result.transaction;
//         } catch (err: any) {
//           console.error('Error creating transaction/shipping or updating sizes:', err);
//
//           // Check if it's a stock-related error - USER ALREADY PAID, NEED REFUND!
//           if (err.message && (err.message.includes('Insufficient stock') || err.message.includes('Stock depleted'))) {
//             // Attempt automatic refund
//             try {
//               const vnpTransactionNo = vnp_Params['vnp_TransactionNo'] as string;
//               const vnpTransactionDate = vnp_Params['vnp_PayDate'] as string;
//
//               await processRefund({
//                 orderId,
//                 amount,
//                 txnRef: orderId.toString(),
//                 transactionNo: vnpTransactionNo,
//                 transactionDate: vnpTransactionDate,
//                 reason: `Stock depleted: ${err.message}`,
//                 createdBy: 'System-AutoRefund'
//               });
//
//               console.log(`✅ Automatic refund initiated for order ${orderId} due to stock depletion`);
//               return res.redirect(`https://moda-six.vercel.app/payment-failed?message=StockDepleted&refund=processing&details=${encodeURIComponent(err.message)}`);
//             } catch (refundErr) {
//               console.error('❌ Automatic refund failed:', refundErr);
//               return res.redirect(`https://moda-six.vercel.app/payment-failed?message=StockDepleted&refund=failed&details=${encodeURIComponent(err.message)}`);
//             }
//           }
//
//           // Generic database error
//           return res.redirect('https://moda-six.vercel.app/payment-failed?message=DBError');
//         }
//         // Payment successful, redirect to success page
//         if (couponCode) {
//           await prisma.coupon.update({
//             where: { couponCode },
//             data: { stock: { decrement: 1 } },
//           });
//         }
//         // Create notice for user when payment is successful
//         if (userId && orderId) {
//           await createOrderNoticeForUser({ userId, orderId });
//         }
//
//         // Add points to user from payment (100,000 VND = 100 points)
//         if (userId && transaction) {
//           await addPointsFromPayment(userId, transaction.id, amount);
//         }
//
//         return res.redirect(`https://moda-six.vercel.app/payment-success?orderId=${orderId}&pointsUsed=${pointsUsed}`);
//       } else {
//         // Payment failed, redirect to failure page
//         return res.redirect(`https://moda-six.vercel.app/payment-failed?orderId=${vnp_Params['vnp_TxnRef']}&errorCode=${responseCode}`);
//       }
//     } else {
//       // Invalid signature, redirect to an error page
//       return res.redirect('https://moda-six.vercel.app/payment-failed?message=InvalidSignature');
//     }
// };
//
// // VNPay Refund Function
// interface RefundParams {
//   orderId: number;
//   amount: number;
//   txnRef: string;
//   transactionNo?: string;
//   transactionDate: string;
//   reason: string;
//   createdBy: string;
// }
//
// const processRefund = async (params: RefundParams) => {
//   const { orderId, amount, txnRef, transactionNo, transactionDate, reason, createdBy } = params;
//
//   const requestId = `${Date.now()}`; // Unique request ID (no duplicates in same day)
//   const createDate = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
//   const ipAddr = '127.0.0.1'; // Server IP address
//
//   // Build refund data according to VNPay specification
//   const refundData = {
//     vnp_RequestId: requestId,
//     vnp_Version: '2.1.0',
//     vnp_Command: 'refund',
//     vnp_TmnCode: VNPayConfig.tmnCode,
//     vnp_TransactionType: '02', // 02 = Full refund, 03 = Partial refund
//     vnp_TxnRef: txnRef,
//     vnp_Amount: (amount * 100).toString(), // Convert to smallest unit
//     vnp_OrderInfo: reason,
//     vnp_TransactionNo: transactionNo || '',
//     vnp_TransactionDate: transactionDate,
//     vnp_CreateBy: createdBy,
//     vnp_CreateDate: createDate,
//     vnp_IpAddr: ipAddr
//   };
//
//   // Generate secure hash according to VNPay specification
//   // data = vnp_RequestId + "|" + vnp_Version + "|" + vnp_Command + "|" + vnp_TmnCode + "|" +
//   //        vnp_TransactionType + "|" + vnp_TxnRef + "|" + vnp_Amount + "|" + vnp_TransactionNo + "|" +
//   //        vnp_TransactionDate + "|" + vnp_CreateBy + "|" + vnp_CreateDate + "|" + vnp_IpAddr + "|" + vnp_OrderInfo
//   const data = `${refundData.vnp_RequestId}|${refundData.vnp_Version}|${refundData.vnp_Command}|${refundData.vnp_TmnCode}|${refundData.vnp_TransactionType}|${refundData.vnp_TxnRef}|${refundData.vnp_Amount}|${refundData.vnp_TransactionNo}|${refundData.vnp_TransactionDate}|${refundData.vnp_CreateBy}|${refundData.vnp_CreateDate}|${refundData.vnp_IpAddr}|${refundData.vnp_OrderInfo}`;
//
//   const hmac = crypto.createHmac('sha512', VNPayConfig.hashSecret);
//   const secureHash = hmac.update(Buffer.from(data, 'utf-8')).digest('hex');
//
//   const refundPayload = {
//     ...refundData,
//     vnp_SecureHash: secureHash
//   };
//
//   console.log('🔄 Sending refund request to VNPay:', {
//     orderId,
//     amount,
//     requestId,
//     txnRef
//   });
//
//   try {
//     const response = await axios.post(VNPayConfig.apiUrl, refundPayload, {
//       headers: {
//         'Content-Type': 'application/json'
//       }
//     });
//
//     console.log('✅ VNPay refund response:', response.data);
//
//     // TODO: Log refund in database for tracking (create VNPayRefund model)
//     // For now, just return the response
//
//     return response.data;
//   } catch (error: any) {
//     console.error('❌ VNPay refund request failed:', error.response?.data || error.message);
//     throw new Error(`Refund failed: ${error.response?.data?.vnp_Message || error.message}`);
//   }
// };
//
// // Manual refund endpoint (for admin use)
// export const manualRefund = async (req: Request, res: Response) => {
//   try {
//     const { orderId, txnRef, transactionNo, transactionDate, reason } = req.body;
//     const userId = req.user?.id;
//
//     if (!userId) {
//       return res.status(401).json({ message: "Unauthorized" });
//     }
//
//     // Get transaction details
//     const cart = await prisma.cart.findUnique({
//       where: { id: orderId },
//       include: {
//         items: true
//       }
//     });
//
//     if (!cart) {
//       return res.status(404).json({ message: "Order not found" });
//     }
//
//     // Calculate total amount from cart items
//     const amount = cart.items.reduce((sum, item) => sum + item.totalprice, 0);
//
//     const result = await processRefund({
//       orderId,
//       amount,
//       txnRef: txnRef || orderId.toString(),
//       transactionNo,
//       transactionDate,
//       reason: reason || 'Manual refund by admin',
//       createdBy: `User-${userId}`
//     });
//
//     return res.status(200).json({
//       message: 'Refund processed successfully',
//       data: result
//     });
//   } catch (error: any) {
//     console.error('Manual refund error:', error);
//     return res.status(500).json({
//       message: 'Refund failed',
//       error: error.message
//     });
//   }
// };
//
// // Remove old incomplete refund function
// // const requestRefund = async (orderId: number, amount: number, txnRef: string) => {
// //   ...
// // }
// #endregion
