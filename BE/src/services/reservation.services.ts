import { assertCartFlow } from './fulfillmentPolicy.services';
import type { Prisma } from '@prisma/client';
type Tx = Prisma.TransactionClient;
const fail = (message: string, status = 409): never => { throw Object.assign(new Error(message), { status }); };

export async function lockCart(tx: Tx, cartId: number) {
  await tx.$queryRaw`SELECT id FROM Cart WHERE id = ${cartId} FOR UPDATE`;
}
export async function guardCartMutation(tx: Tx, cartId: number) {
  await lockCart(tx, cartId);
  const unresolved = await tx.vnpayPayment.count({ where: { cartId, status: { in: ['PENDING', 'PAID_REVIEW'] } } });
  if (unresolved) fail('This cart has a payment awaiting confirmation. Finish or cancel it before editing.');
}

export async function availableStocks(tx: Tx, item: any, excludeCart = true) {
  const stocks = await tx.stock.findMany({ where: { sizeId: item.sizeId, quantity: { gt: 0 }, branch: {
    isActive: true, ...(item.fulfillmentMethod === 'pickup' ? { id: item.pickupBranchId, code: { not: 'ONLINE-WH' } } : { code: 'ONLINE-WH' }),
  } }, include: { branch: true }, orderBy: { branchId: 'asc' } });
  const held = await tx.stockReservation.groupBy({ by: ['stockId'], where: { status: 'ACTIVE', stockId: { in: stocks.map(s => s.id) },
    ...(excludeCart ? { cartId: { not: item.cartId } } : { cartItemId: { not: item.id } }) }, _sum: { quantity: true } });
  return stocks.map(stock => ({ ...stock, quantity: Math.max(0, stock.quantity - (held.find(h => h.stockId === stock.id)?._sum.quantity || 0)) }))
    .sort((a, b) => {
      const rank = (s: typeof a) => s.branchId === item.sourceBranchId ? 0 : s.branch.code === 'ONLINE-WH' ? 1 : 2;
      return rank(a) - rank(b);
    });
}

export async function reserveCart(tx: Tx, cartId: number) {
  await lockCart(tx, cartId);
  let cart = await tx.cart.findUniqueOrThrow({ where: { id: cartId }, include: { items: { include: { Size: true }, orderBy: [{ sizeId: 'asc' }, { id: 'asc' }] } } });
  if (cart.state !== 'PENDING') fail('Cart already submitted');
  assertCartFlow(cart.items);
  // Serialize all allocation for a size, including multiple branch stocks.
  for (const sizeId of [...new Set(cart.items.map(i => i.sizeId))]) await tx.$queryRaw`SELECT id FROM Size WHERE id = ${sizeId} FOR UPDATE`;
  const expiresAt = cart.reservationExpiresAt && cart.reservationExpiresAt > new Date() ? cart.reservationExpiresAt : new Date(Date.now() + 24 * 3600000);
  await tx.cart.update({ where: { id: cartId }, data: { reservationExpiresAt: expiresAt } });
  await tx.stockReservation.updateMany({ where: { cartId, status: 'ACTIVE' }, data: { status: 'RELEASED' } });
  for (const item of cart.items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.Size.clothesId !== item.ClothesId || !['ship', 'pickup'].includes(item.fulfillmentMethod) || (item.fulfillmentMethod === 'pickup' && !item.pickupBranchId)) fail('Invalid cart item', 400);
    const globalHeld = await tx.stockReservation.aggregate({ where: { sizeId: item.sizeId, status: 'ACTIVE' }, _sum: { quantity: true } });
    if (item.quantity > item.Size.quantity - (globalHeld._sum.quantity || 0)) fail('This size is reserved or out of stock');
    let remaining = item.quantity;
    for (const stock of await availableStocks(tx, item, false)) {
      const quantity = Math.min(remaining, stock.quantity);
      if (quantity > 0) await tx.stockReservation.create({ data: { cartId, cartItemId: item.id, stockId: stock.id, sizeId: item.sizeId, quantity, expiresAt } });
      remaining -= quantity;
      if (!remaining) break;
    }
    if (remaining) fail(item.fulfillmentMethod === 'ship' ? 'Online warehouse has insufficient unreserved stock. Please choose Pickup or reduce quantity.' : 'Not enough unreserved stock at the selected store.');
  }
  return expiresAt;
}

export async function assertReservations(tx: Tx, cart: any) {
  const held = await tx.stockReservation.findMany({ where: { cartId: cart.id, status: 'ACTIVE' } });
  for (const item of cart.items) {
    if (held.filter(h => h.cartItemId === item.id).reduce((n,h) => n + h.quantity, 0) !== item.quantity) fail('Stock reservation is no longer valid');
  }
  return held;
}

export async function consumeReservations(tx: Tx, cartId: number) {
  const cart = await tx.cart.findUniqueOrThrow({ where: { id: cartId }, include: { items: true } });
  const held = await assertReservations(tx, cart);
  for (const sizeId of [...new Set(held.map(h => h.sizeId))].sort((a,b) => a-b)) await tx.$queryRaw`SELECT id FROM Size WHERE id = ${sizeId} FOR UPDATE`;
  for (const hold of held) {
    const allocation=await tx.stock.findUniqueOrThrow({where:{id:hold.stockId},include:{branch:true}});
    const item=cart.items.find(i=>i.id===hold.cartItemId);
    if(!item || (item.fulfillmentMethod==='ship' ? allocation.branch.code!=='ONLINE-WH' : allocation.branchId!==item.pickupBranchId)) fail('Stock allocation requires reconciliation');
    const stock = await tx.stock.updateMany({ where: { id: hold.stockId, quantity: { gte: hold.quantity } }, data: { quantity: { decrement: hold.quantity } } });
    const size = await tx.size.updateMany({ where: { id: hold.sizeId, quantity: { gte: hold.quantity } }, data: { quantity: { decrement: hold.quantity } } });
    if (stock.count !== 1 || size.count !== 1) fail('Reserved stock changed; reconciliation required');
  }
  await tx.stockReservation.updateMany({ where: { cartId, status: 'ACTIVE' }, data: { status: 'CONSUMED' } });
  return held;
}

// Never infer non-payment from a clock. Unknown gateway payments keep holds until
// a signed failure/IPN or a verified query result. Safe carts can be released offline.
export async function cleanupReservations(prisma: any) {
  const carts = await prisma.cart.findMany({ where: { state: 'PENDING', reservationExpiresAt: { lte: new Date() } }, select: { id: true }, take: 100 });
  for (const cart of carts) await prisma.$transaction(async (tx: Tx) => {
    await lockCart(tx, cart.id);
    const current = await tx.cart.findUnique({ where: { id: cart.id } });
    // The cart may have been renewed while maintenance waited for its row lock.
    if (!current || current.state !== 'PENDING' || !current.reservationExpiresAt || current.reservationExpiresAt > new Date()) return;
    if (await tx.vnpayPayment.count({ where: { cartId: cart.id, status: { in: ['PENDING','PAID_REVIEW'] } } })) return;
    await tx.stockReservation.updateMany({ where: { cartId: cart.id, status: 'ACTIVE' }, data: { status: 'RELEASED' } });
  }, { isolationLevel: 'Serializable' });
}
