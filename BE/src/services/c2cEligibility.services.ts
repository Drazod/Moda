import { Inventory, Prisma } from '@prisma/client';

export async function listingBlockReason(tx: Prisma.TransactionClient, origin: Inventory) {
  if (origin.source === 'STORE') {
    const transactionId = Number(origin.sourceReference);
    if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
      return 'Original store order could not be verified.';
    }

    const receivedLines = await tx.transactionDetail.findMany({
      where: {
        transactionId,
        transaction: { userId: origin.userId },
        clothesId: origin.clothesId,
        sizeId: origin.sizeId,
        shipping: {
          State: 'COMPLETE',
          OR: [{ type: 'PICKUP' }, { type: 'SHIP', receiptConfirmedAt: { not: null } }]
        }
      },
      select: { quantity: true, refundedQuantity: true }
    });
    const owned = receivedLines.reduce((sum, line) => sum + line.quantity - line.refundedQuantity, 0);
    const alreadyAllocated = await tx.c2CListing.count({
      where: { inventoryOriginId: origin.id, status: { in: ['ACTIVE', 'RESERVED', 'SOLD'] } }
    });
    const pendingReturn = await tx.refund.count({
      where: {
        transactionDetail: { transactionId, clothesId: origin.clothesId, sizeId: origin.sizeId },
        status: { in: ['REQUESTED', 'AWAITING_APPROVAL', 'PENDING', 'APPROVED'] }
      }
    });
    if (pendingReturn) return 'A return is still pending for this item.';
    // Legacy stock without a confirmed handover is not proof that the seller received this item.
    if (!receivedLines.length) return 'Confirm receipt of the Shop order (or complete store pickup) before listing.';
    if (owned <= alreadyAllocated) return 'No units remain after refunds and existing listings.';
  } else {
    const completedTrade = await tx.c2CTrade.findFirst({
      where: {
        id: origin.sourceReference ?? '',
        buyerId: origin.userId,
        status: 'COMPLETED',
        listing: { clothesId: origin.clothesId, sizeId: origin.sizeId }
      },
      select: { id: true }
    });
    if (!completedTrade) return 'The original Marketplace trade is not verified as completed.';
  }

  return null;
}
