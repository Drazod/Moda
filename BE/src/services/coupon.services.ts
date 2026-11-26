import type { Prisma, Coupon } from '@prisma/client';
type Tx = Prisma.TransactionClient;
const fail = (message: string, status = 400): never => { throw Object.assign(new Error(message), { status }); };

export function discountFor(subtotal: number, coupon: Pick<Coupon, 'discountType' | 'discount'>) {
  if (!Number.isSafeInteger(subtotal) || subtotal < 0) fail('Invalid subtotal');
  if (!Number.isFinite(coupon.discount) || coupon.discount <= 0) fail('Invalid voucher value');
  if (coupon.discountType === 'PERCENT') {
    if (coupon.discount > 100) fail('Invalid voucher percentage');
    return Math.min(subtotal, Math.round(subtotal * coupon.discount / 100));
  }
  if (coupon.discountType !== 'FIXED' || !Number.isSafeInteger(coupon.discount)) fail('Invalid voucher type or amount');
  return Math.min(subtotal, coupon.discount);
}

export async function validateCoupon(tx: Tx, userId: number, code: string, subtotal: number, ignoreTransactionId?: number) {
  const coupon = await tx.coupon.findUnique({ where: { couponCode: code } });
  if (!coupon) fail('Voucher not found');
  // Serialize stock, grant/use and competing payments for this code.
  await tx.$queryRaw`SELECT id FROM Coupon WHERE id = ${coupon!.id} FOR UPDATE`;
  const current = await tx.coupon.findUniqueOrThrow({ where: { id: coupon!.id } });
  if (!current.isActive || current.expiryDate <= new Date() || current.stock <= 0) fail('Voucher is no longer available');
  if (current.audience === 'ASSIGNED' && !await tx.userCoupon.findUnique({ where: { userId_couponId: { userId, couponId: current.id } } })) fail('This voucher is not assigned to you', 403);
  const previous = await tx.couponRedemption.findUnique({ where: { userId_couponId: { userId, couponId: current.id } } });
  const legacy = await tx.transaction.findFirst({ where: { userId, couponCode: code, ...(ignoreTransactionId ? { id: { not: ignoreTransactionId } } : {}) } });
  if (previous?.status === 'USED' || (!previous && legacy)) fail('You have already used this voucher');
  if (previous?.status === 'RESERVED') fail('Voucher is held by an existing payment', 409);
  const held = await tx.couponRedemption.count({ where: { couponId: current.id, status: 'RESERVED' } });
  if (held >= current.stock) fail('All remaining voucher uses are currently reserved', 409);
  return { coupon: current, discountAmount: discountFor(subtotal, current) };
}

export async function reserveCoupon(tx: Tx, userId: number, code: string, subtotal: number, paymentRef: string, expiresAt: Date) {
  const result = await validateCoupon(tx, userId, code, subtotal);
  const data = { status: 'RESERVED', paymentRef, transactionId: null, subtotal, discountAmount: result.discountAmount,
    expiresAt: new Date(Math.min(expiresAt.getTime(), result.coupon.expiryDate.getTime())) };
  await tx.couponRedemption.upsert({ where: { userId_couponId: { userId, couponId: result.coupon.id } },
    create: { userId, couponId: result.coupon.id, ...data }, update: data });
  return result.discountAmount;
}

export async function heldDiscount(tx: Tx, userId: number, paymentRef: string, subtotal: number) {
  const held = await tx.couponRedemption.findUnique({ where: { paymentRef } });
  // Expiry is not proof of non-payment. A signed success may consume its still-held quote.
  if (!held || held.userId !== userId || held.status !== 'RESERVED' || held.subtotal !== subtotal) fail('Voucher reservation requires reconciliation', 409);
  return held!.discountAmount;
}

export async function consumeCoupon(tx: Tx, userId: number, code: string, transactionId: number, subtotal: number, paymentRef?: string) {
  let couponId: number;
  let discountAmount: number;
  if (paymentRef) {
    discountAmount = await heldDiscount(tx, userId, paymentRef, subtotal);
    const held = await tx.couponRedemption.findUniqueOrThrow({ where: { paymentRef } });
    couponId = held.couponId;
  } else {
    const result = await validateCoupon(tx, userId, code, subtotal, transactionId);
    couponId = result.coupon.id; discountAmount = result.discountAmount;
  }
  const changed = await tx.coupon.updateMany({ where: { id: couponId, stock: { gt: 0 } }, data: { stock: { decrement: 1 } } });
  if (changed.count !== 1) fail('Voucher stock requires reconciliation', 409);
  const data = { status: 'USED', transactionId, paymentRef: paymentRef || null, subtotal, discountAmount, expiresAt: new Date() };
  await tx.couponRedemption.upsert({ where: { userId_couponId: { userId, couponId } }, create: { userId, couponId, ...data }, update: data });
  return discountAmount;
}

export async function releaseCoupon(tx: Tx, paymentRef: string) {
  await tx.couponRedemption.updateMany({ where: { paymentRef, status: 'RESERVED' }, data: { status: 'RELEASED' } });
}
