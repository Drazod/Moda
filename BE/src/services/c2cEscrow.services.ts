import { PrismaClient } from '@prisma/client';
import { addToInventory } from './inventory.services';

const prisma = new PrismaClient();

const transitions = {
  pay: ['PAYMENT_PENDING', 'PAYMENT_CONFIRMED', 'Buyer paid. Points are held until Admin releases them.'],
  ship: ['PAYMENT_CONFIRMED', 'SHIPPING', 'Seller marked the item as shipped.'],
  receive: ['SHIPPING', 'DELIVERED', 'Buyer confirmed receipt. Admin can now release the held Points.'],
  dispute: ['SHIPPING', 'DISPUTED', 'Buyer received the item and submitted a Penalty Request.'],
  accept: ['DISPUTED', 'CANCELLED', 'Admin accepted the Penalty Request. Points were returned to the buyer.'],
  reject: ['DISPUTED', 'COMPLETED', 'Admin rejected the Penalty Request. Points were released to the seller.'],
  release: ['DELIVERED', 'COMPLETED', 'Admin released the Points to the seller. Trade completed.'],
  cancel: ['PAYMENT_PENDING', 'CANCELLED', 'Reservation cancelled. The item is available again.'],
  expire: ['PAYMENT_PENDING', 'CANCELLED', 'The unpaid reservation expired after 24 hours.']
} as const;

export type EscrowAction = keyof typeof transitions;

export async function advanceEscrow(tradeId: string, action: EscrowAction, actorId?: number, reason?: string) {
  return prisma.$transaction(async (tx) => {
    const trade = await tx.c2CTrade.findUnique({ where: { id: tradeId }, include: { listing: true } });
    if (!trade?.reservationExpiresAt) throw new Error('Points trade not found.');
    const actor = actorId ?? trade.buyerId;
    if (((action === 'pay' || action === 'receive' || action === 'dispute') && actor !== trade.buyerId) ||
        (action === 'ship' && actor !== trade.sellerId) ||
        (action === 'cancel' && actor !== trade.buyerId && actor !== trade.sellerId)) {
      throw new Error('This action is not available to your role.');
    }
    if (action === 'release' || action === 'accept' || action === 'reject') {
      const admin = await tx.user.findUnique({ where: { id: actor }, select: { role: true } });
      if (!admin || !['ADMIN', 'HOST'].includes(admin.role) || actor === trade.buyerId || actor === trade.sellerId) {
        throw new Error('Only an Admin outside this trade can settle Points.');
      }
    }

    if (action === 'dispute' && (!reason?.trim() || reason.trim().length > 1000)) {
      throw new Error('Enter a reason of 1–1000 characters.');
    }
    const [previous, next, message] = transitions[action];
    const now = new Date();
    const deadline = action === 'expire' ? { lte: now }
      : action === 'pay' || action === 'cancel' ? { gt: now } : undefined;
    const amount = Number(trade.agreedPrice);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Invalid Points amount.');
    const changed = await tx.c2CTrade.updateMany({
      where: { id: tradeId, status: previous, reservationExpiresAt: deadline },
      data: {
        status: next,
        ...(action === 'pay' ? { paidAt: now, paymentConfirmedAt: now, paymentAmount: amount } : {}),
        ...(action === 'ship' ? { shippedAt: now } : {}),
        ...(action === 'receive' || action === 'dispute' ? { deliveredAt: now } : {}),
        ...(action === 'dispute' ? { disputedAt: now, disputeReason: reason?.trim() } : {}),
        ...(action === 'accept' || action === 'reject' ? { disputeResolvedAt: now, resolutionNote: message } : {}),
        ...(next === 'COMPLETED' ? { completedAt: now } : {}),
        ...(next === 'CANCELLED' ? { cancelledAt: now, cancelReason: message } : {})
      }
    });
    if (!changed.count) {
      if (action === 'expire') return;
      throw new Error('This step is no longer available. Refresh Trade Progress.');
    }

    if (action === 'pay') {
      const debited = await tx.user.updateMany({
        where: { id: trade.buyerId, points: { gte: amount } },
        data: { points: { decrement: amount } }
      });
      if (!debited.count) throw new Error('Not enough Loyalty Points.');
      await tx.pointHistory.create({
        data: { userId: trade.buyerId, points: -amount, type: 'C2C_HOLD', description: `Points held for trade ${tradeId}` }
      });
    }

    if (action === 'receive' || action === 'dispute') {
      const admins = await tx.user.findMany({
        where: { role: { in: ['ADMIN', 'HOST'] }, id: { notIn: [trade.buyerId, trade.sellerId] } },
        select: { id: true }
      });
      if (admins.length) await tx.notice.createMany({
        data: admins.map(({ id }) => ({
          userId: id, title: action === 'dispute' ? 'Penalty Request pending' : 'Escrow ready to release', subtitle: 'Marketplace',
          content: `Trade ${tradeId}: ${amount} held Points await review in Escrow Manage.`,
          pages: ['profile'], state: true
        }))
      });
    }

    if ((next === 'COMPLETED' || action === 'accept') &&
        (Number(trade.paymentAmount) !== amount || !trade.paidAt)) {
      throw new Error('Held Points could not be verified.');
    }
    if (next === 'COMPLETED') {
      const { clothesId, sizeId, id } = trade.listing;
      if (sizeId === null) throw new Error('Item size could not be verified.');
      await tx.c2CListing.update({ where: { id, status: 'RESERVED' }, data: { status: 'SOLD' } });
      await tx.user.update({ where: { id: trade.sellerId }, data: { points: { increment: amount } } });
      await tx.pointHistory.create({
        data: { userId: trade.sellerId, points: amount, type: 'C2C_RELEASE', description: `Points released for trade ${tradeId} by Admin ${actor}` }
      });
      await addToInventory(trade.buyerId, clothesId, sizeId, 1, 'C2C_PURCHASE', tradeId, tx);
    } else if (action === 'accept') {
      // The item has shipped; a Points refund does not prove it is back with the seller.
      await tx.c2CListing.update({ where: { id: trade.listingId, status: 'RESERVED' }, data: { status: 'CANCELLED' } });
      await tx.user.update({ where: { id: trade.buyerId }, data: { points: { increment: amount } } });
      await tx.pointHistory.create({
        data: { userId: trade.buyerId, points: amount, type: 'C2C_REFUND', description: `Points returned for trade ${tradeId} by Admin ${actor}` }
      });
    } else if (next === 'CANCELLED') {
      await tx.c2CListing.update({ where: { id: trade.listingId, status: 'RESERVED' }, data: { status: 'ACTIVE' } });
    }

    const notice = action === 'pay'
      ? { userId: trade.buyerId, title: 'Marketplace Points held', content: `${amount} Points held. The seller has not been paid yet.` }
      : action === 'accept'
        ? { userId: trade.buyerId, title: 'Marketplace Points returned', content: `${amount} Points returned after Admin accepted the Penalty Request.` }
        : next === 'COMPLETED'
          ? { userId: trade.sellerId, title: 'Marketplace Points released', content: `${amount} Points released to you. Trade completed.` }
          : null;
    if (notice) await tx.notice.create({
      data: { ...notice, subtitle: `Trade ${tradeId}`, pages: ['profile'], state: true }
    });

    await tx.c2CTradeMessage.create({
      data: { tradeId, senderId: actor, type: 'SYSTEM', content: message }
    });
  });
}

export async function expireUnpaidTrades() {
  const expired = await prisma.c2CTrade.findMany({
    where: { status: 'PAYMENT_PENDING', reservationExpiresAt: { lte: new Date() } },
    select: { id: true },
    take: 100
  });
  for (const { id } of expired) {
    try {
      await advanceEscrow(id, 'expire');
    } catch (error) {
      console.error('Could not expire Points reservation', id, error);
    }
  }
}

export const listEscrowTrades = () => prisma.c2CTrade.findMany({
  where: { reservationExpiresAt: { not: null } },
  select: {
    id: true, status: true, disputeReason: true, disputeResolvedAt: true, agreedPrice: true, reservationExpiresAt: true,
    buyer: { select: { id: true, name: true } },
    seller: { select: { id: true, name: true } },
    listing: { select: { clothes: { select: { name: true } } } }
  },
  orderBy: { updatedAt: 'desc' }
});
