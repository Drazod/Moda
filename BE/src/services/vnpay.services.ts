import crypto from 'crypto';
import type { Prisma } from '@prisma/client';

export const vnpayDate = (date: Date) => new Date(date.getTime() + 7 * 3600000)
  .toISOString().replace(/[-:T.]/g, '').slice(0, 14);

export function canonical(params: Record<string, string>) {
  return Object.keys(params).sort().map(key => `${encodeURIComponent(key)}=${encodeURIComponent(params[key]).replace(/%20/g, '+')}`).join('&');
}
export const sign = (params: Record<string, string>, secret: string) =>
  crypto.createHmac('sha512', secret).update(canonical(params)).digest('hex');

export function verify(query: unknown, secret: string): Record<string, string> | null {
  if (!query || typeof query !== 'object') return null;
  const params: Record<string, string> = {};
  let signature = '';
  for (const [key, value] of Object.entries(query)) {
    if (!key.startsWith('vnp_')) continue;
    if (typeof value !== 'string') return null;
    if (key === 'vnp_SecureHash') signature = value;
    else if (key !== 'vnp_SecureHashType') params[key] = value;
  }
  if (!/^[a-f0-9]{128}$/i.test(signature)) return null;
  return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(params, secret), 'hex')) ? params : null;
}

export function config() {
  const tmnCode = process.env.VNPAY_TMN_CODE?.trim();
  const secret = process.env.VNPAY_HASH_SECRET?.trim();
  const paymentUrl = process.env.VNPAY_PAYMENT_URL?.trim();
  const returnUrl = process.env.VNPAY_RETURN_URL?.trim();
  const frontendUrl = process.env.VNPAY_FRONTEND_URL?.trim() || 'http://localhost:5173';
  if (!tmnCode || !secret || !paymentUrl || !returnUrl) throw new Error('VNPay configuration is incomplete');
  // This integration is intentionally sandbox-only; never silently send test cards to production.
  const gateway = new URL(paymentUrl);
  if (gateway.protocol !== 'https:' || gateway.hostname !== 'sandbox.vnpayment.vn' || gateway.pathname !== '/paymentv2/vpcpay.html') {
    throw new Error('VNPay sandbox URL is invalid');
  }
  for (const value of [returnUrl, frontendUrl]) {
    const url = new URL(value);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('Invalid callback URL');
    if (url.username || url.password) throw new Error('Invalid callback URL');
  }
  return { tmnCode, secret, paymentUrl, returnUrl, frontendUrl };
}

// Local testing and the published demo share one API/IPN. Return to the frontend
// that started checkout, but never redirect to an arbitrary client-supplied URL.
export function frontendForPayment(value: unknown, defaultUrl: string) {
  const allowed = [defaultUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'];
  return typeof value === 'string' && allowed.includes(value) ? value : defaultUrl;
}

export const cartInclude = {
  items: { include: { Clothes: true, Size: true }, orderBy: { id: 'asc' as const } },
} satisfies Prisma.CartInclude;
type Cart = Prisma.CartGetPayload<{ include: typeof cartInclude }>;
export const fingerprint = (cart: Cart) => crypto.createHash('sha256').update(JSON.stringify(cart.items.map(item => ({
  id: item.id, clothesId: item.ClothesId, sizeId: item.sizeId, quantity: item.quantity, price: item.Clothes.price,
  method: item.fulfillmentMethod, source: item.sourceBranchId, pickup: item.pickupBranchId,
})))).digest('hex');

export function fail(message: string, status = 400): never { throw Object.assign(new Error(message), { status }); }

export async function quote(tx: Prisma.TransactionClient, cart: Cart, address: string, couponCode: string, pointsUsed: number) {
  if (cart.state !== 'PENDING' || !cart.items.length) fail('Cart is empty or already submitted', 409);
  if (!Number.isSafeInteger(pointsUsed) || pointsUsed < 0 || address.length > 1024) fail('Invalid order details');
  let subtotal = 0;
  for (const item of cart.items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.Size.clothesId !== item.ClothesId || !['ship', 'pickup'].includes(item.fulfillmentMethod)) fail('Invalid cart item');
    if (item.fulfillmentMethod === 'ship' && !address) fail('A delivery address is required');
    if (item.fulfillmentMethod === 'pickup' && !item.pickupBranchId) fail('Select a pickup store');
    const available = await stocksFor(tx, item);
    if (available.reduce((sum, stock) => sum + stock.quantity, 0) < item.quantity || item.Size.quantity < item.quantity) fail('Not enough stock at the selected location', 409);
    subtotal += item.Clothes.price * item.quantity;
  }
  let discounted = subtotal;
  if (couponCode) {
    const coupon = await tx.coupon.findUnique({ where: { couponCode } });
    if (!coupon || !coupon.isActive || coupon.expiryDate <= new Date() || coupon.stock <= 0 || coupon.discount <= 0 || coupon.discount > 100) fail('Voucher is no longer available');
    const percentage = coupon.discount < 1 ? coupon.discount * 100 : coupon.discount;
    discounted = subtotal * (100 - percentage) / 100;
  }
  const user = await tx.user.findUnique({ where: { id: cart.userId }, select: { points: true } });
  if (!user || pointsUsed > user.points || pointsUsed > Math.floor(discounted * 0.5)) fail('Invalid points amount');
  const amount = Math.round(discounted - pointsUsed);
  if (!Number.isSafeInteger(amount) || amount < 5000 || amount > 1000000000) fail('VNPay amount is outside the supported range');
  return amount;
}

export async function stocksFor(tx: Prisma.TransactionClient, item: Cart['items'][number]) {
  const stocks = await tx.stock.findMany({ where: { sizeId: item.sizeId, quantity: { gt: 0 }, branch: {
    isActive: true, ...(item.fulfillmentMethod === 'pickup' ? { id: item.pickupBranchId!, code: { not: 'ONLINE-WH' } } : {}),
  } }, include: { branch: true }, orderBy: { branchId: 'asc' } });
  return stocks.sort((a, b) => {
    const rank = (stock: typeof a) => stock.branchId === item.sourceBranchId ? 0 : stock.branch.code === 'ONLINE-WH' ? 1 : 2;
    return rank(a) - rank(b);
  });
}
