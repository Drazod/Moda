import { Request, Response } from 'express';
import { prisma } from '..';
import { cleanupReservations } from '../services/reservation.services';

const errorResponse = (res: Response, error: any) => res.status(error.status || (error.code === 'P2002' ? 409 : 400)).json({ message: error.status ? error.message : error.code === 'P2002' ? 'Voucher code already exists' : 'Could not update vouchers. Check the supplied values.' });
function values(body: any) {
  const { couponCode, description, discountType = 'PERCENT', audience = 'PUBLIC', isActive = true } = body;
  const discount = Number(body.discount), stock = Number(body.stock), expiryDate = new Date(body.expiryDate);
  if (typeof couponCode !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(couponCode) || typeof description !== 'string' || description.length > 1024 ||
      !['FIXED','PERCENT'].includes(discountType) || !['PUBLIC','ASSIGNED'].includes(audience) || !Number.isFinite(discount) || discount <= 0 ||
      (discountType === 'PERCENT' ? discount > 100 : !Number.isSafeInteger(discount)) || !Number.isSafeInteger(stock) || stock < 0 ||
      !Number.isFinite(expiryDate.getTime()) || typeof isActive !== 'boolean') throw Object.assign(new Error('Invalid voucher fields'), { status: 400 });
  return { couponCode: couponCode.trim(), description, discountType, audience, discount, stock, expiryDate, isActive };
}
export const createCoupon = async (req: Request, res: Response) => {
  try { const coupon = await prisma.coupon.create({ data: values(req.body) }); return res.status(201).json({ coupon }); }
  catch (error) { return errorResponse(res,error); }
};
export const updateCoupon = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const coupon = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM Coupon WHERE id = ${id} FOR UPDATE`;
      const existing = await tx.coupon.findUniqueOrThrow({ where: { id } });
      const data = values({ ...existing, ...req.body });
      if (data.couponCode !== existing.couponCode) throw Object.assign(new Error('Keep voucher codes immutable; create a new code instead.'), { status: 400 });
      const held = await tx.couponRedemption.count({ where: { couponId: id, status: 'RESERVED' } });
      if (data.stock < held) throw Object.assign(new Error('Stock cannot be lower than reserved uses'), { status: 409 });
      return tx.coupon.update({ where: { id }, data });
    }); return res.json({ coupon });
  } catch (error) { return errorResponse(res,error); }
};
// Legacy deletion (reference only):
// await prisma.coupon.delete({ where: { id: parseInt(id) } });
// Preserve grants, redemption history and in-flight quotes; delete means retire.
export const deleteCoupon = async (req: Request, res: Response) => {
  try { await prisma.coupon.update({ where: { id: Number(req.params.id) }, data: { isActive: false } }); return res.json({ message: 'Voucher deactivated; history preserved' }); }
  catch (error) { return errorResponse(res,error); }
};
export const getAllCouponsForAdmin = async (_req: Request, res: Response) => {
  try {
    const coupons = await prisma.coupon.findMany({ include: { assignments: { include: { user: { select: { id:true,name:true,email:true } } } }, redemptions: true }, orderBy: { id:'desc' } });
    return res.json({ coupons: coupons.map(c => ({ ...c, reservedUses: c.redemptions.filter(r => r.status === 'RESERVED').length,
      usedUses: c.redemptions.filter(r => r.status === 'USED').length })) });
  } catch (error) { return errorResponse(res,error); }
};
export const assignCoupon = async (req: Request, res: Response) => {
  try {
    const userId = Number(req.body.userId), couponId = Number(req.params.id);
    if (!Number.isSafeInteger(userId) || userId < 1) return res.status(400).json({ message: 'Select a user' });
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== 'USER') return res.status(400).json({ message: 'Select a user account' });
    const grant = await prisma.userCoupon.upsert({ where: { userId_couponId: { userId, couponId } }, create: { userId, couponId }, update: {} });
    return res.json({ grant, message: 'Voucher assigned (one use per user)' });
  } catch (error) { return errorResponse(res,error); }
};
export const couponRecipients = async (_req: Request,res: Response) => {
  return res.json({ users: await prisma.user.findMany({ where: { role: 'USER' }, select: { id:true,name:true,email:true }, orderBy: { id:'asc' } }) });
};
export const getAvailableCoupons = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: 'User not authenticated' });
  try {
    await cleanupReservations(prisma);
    const userId = req.user.id;
    const coupons = await prisma.coupon.findMany({ where: { OR: [{ audience:'PUBLIC' }, { assignments: { some: { userId } } }] },
      include: { redemptions: true }, orderBy: { id:'asc' } });
    const orders = await prisma.transaction.findMany({ where: { userId, couponCode: { not: null } }, select: { couponCode:true } });
    return res.json({ coupons: coupons.map(c => {
      const own = c.redemptions.find(r => r.userId === userId);
      const used = own?.status === 'USED' || (!own && orders.some(o => o.couponCode === c.couponCode));
      const reservedUses = c.redemptions.filter(r => r.status === 'RESERVED').length;
      const status = used ? 'USED' : own?.status === 'RESERVED' ? 'RESERVED' : !c.isActive ? 'INACTIVE' : c.expiryDate <= new Date() ? 'EXPIRED' : c.stock <= reservedUses ? 'UNAVAILABLE' : 'AVAILABLE';
      const { redemptions, ...publicFields } = c;
      return { ...publicFields, status, remainingUses: used || own?.status === 'RESERVED' ? 0 : 1,
        reservedUses: own?.status === 'RESERVED' ? 1 : 0, globalAvailableUses: Math.max(0,c.stock-reservedUses), conditions:'Applies to the entire cart. One use per user. Can be combined with points.' };
    }) });
  } catch (error) { return errorResponse(res,error); }
};
// No apply endpoint: selecting/confirming in the UI never consumes or reserves a use.

// Kept as an unmounted legacy symbol; no writer may bypass the checkout ledger.
export const applyCouponToCart = (_req: Request, res: Response) => res.status(410).json({ message: "Select a voucher in Your cart; checkout validates and records usage." });
