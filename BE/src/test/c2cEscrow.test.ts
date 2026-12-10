import { advanceEscrow } from '../services/c2cEscrow.services';
import { addToInventory } from '../services/inventory.services';

const mockTx = {
  c2CTrade: { findUnique: jest.fn(), updateMany: jest.fn() },
  c2CListing: { update: jest.fn() },
  user: { findUnique: jest.fn(), updateMany: jest.fn(), update: jest.fn(), findMany: jest.fn() },
  pointHistory: { create: jest.fn() },
  notice: { createMany: jest.fn(), create: jest.fn() },
  c2CTradeMessage: { create: jest.fn() }
};

jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn(() => ({
    $transaction: (work: (tx: typeof mockTx) => unknown) => work(mockTx)
  }))
}));
jest.mock('../services/inventory.services', () => ({ addToInventory: jest.fn() }));

const trade = {
  buyerId: 1, sellerId: 2, agreedPrice: 40, paymentAmount: 40, paidAt: new Date(),
  reservationExpiresAt: new Date(Date.now() + 100_000),
  listing: { id: 'listing', sizeId: 3, clothesId: 4 },
  listingId: 'listing'
};

beforeEach(() => {
  mockTx.c2CTrade.findUnique.mockResolvedValue(trade);
  mockTx.c2CTrade.updateMany.mockResolvedValue({ count: 1 });
  mockTx.user.updateMany.mockResolvedValue({ count: 1 });
  mockTx.user.findUnique.mockResolvedValue({ role: 'ADMIN' });
});

test('buyer payment holds Points without crediting the seller', async () => {
  await advanceEscrow('trade', 'pay', 1);
  expect(mockTx.user.updateMany).toHaveBeenCalledWith({
    where: { id: 1, points: { gte: 40 } }, data: { points: { decrement: 40 } }
  });
  expect(mockTx.user.update).not.toHaveBeenCalled();
  expect(mockTx.pointHistory.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ userId: 1, type: 'C2C_HOLD', points: -40 })
  });
});

test('a seller cannot pay or release their own escrow', async () => {
  await expect(advanceEscrow('trade', 'pay', 2)).rejects.toThrow('role');
  await expect(advanceEscrow('trade', 'release', 2)).rejects.toThrow('outside');
  expect(mockTx.c2CTrade.updateMany).not.toHaveBeenCalled();
});

test('admin release checks Received and credits the seller and buyer inventory', async () => {
  await advanceEscrow('trade', 'release', 3);
  expect(mockTx.c2CTrade.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ status: 'DELIVERED' }),
    data: expect.objectContaining({ status: 'COMPLETED' })
  }));
  expect(mockTx.user.update).toHaveBeenCalledWith({
    where: { id: 2 }, data: { points: { increment: 40 } }
  });
  expect(addToInventory).toHaveBeenCalledWith(1, 4, 3, 1, 'C2C_PURCHASE', 'trade', mockTx);
});

test('an unavailable release step does not credit again', async () => {
  mockTx.c2CTrade.updateMany.mockResolvedValue({ count: 0 });
  await expect(advanceEscrow('trade', 'release', 3)).rejects.toThrow('no longer available');
  expect(mockTx.user.update).not.toHaveBeenCalled();
});

test('expiry restores the listing without moving Points', async () => {
  await advanceEscrow('trade', 'expire');
  expect(mockTx.c2CTrade.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ status: 'PAYMENT_PENDING', reservationExpiresAt: { lte: expect.any(Date) } })
  }));
  expect(mockTx.c2CListing.update).toHaveBeenCalledWith({
    where: { id: 'listing', status: 'RESERVED' }, data: { status: 'ACTIVE' }
  });
  expect(mockTx.pointHistory.create).not.toHaveBeenCalled();
});

test('buyer can submit a penalty instead of confirming receipt without moving Points', async () => {
  mockTx.user.findMany.mockResolvedValue([{ id: 3 }]);
  await advanceEscrow('trade', 'dispute', 1, 'Wrong item');
  expect(mockTx.c2CTrade.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ status: 'SHIPPING' }),
    data: expect.objectContaining({ status: 'DISPUTED', disputeReason: 'Wrong item' })
  }));
  expect(mockTx.notice.createMany).toHaveBeenCalled();
  expect(mockTx.user.update).not.toHaveBeenCalled();
});

test('accept refunds the buyer and does not return a shipped item to available stock', async () => {
  await advanceEscrow('trade', 'accept', 3);
  expect(mockTx.c2CListing.update).toHaveBeenCalledWith({
    where: { id: 'listing', status: 'RESERVED' }, data: { status: 'CANCELLED' }
  });
  expect(mockTx.user.update).toHaveBeenCalledWith({
    where: { id: 1 }, data: { points: { increment: 40 } }
  });
  expect(mockTx.pointHistory.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ userId: 1, points: 40, type: 'C2C_REFUND' })
  });
  expect(addToInventory).not.toHaveBeenCalled();
});

test('reject completes the disputed trade and credits the seller', async () => {
  await advanceEscrow('trade', 'reject', 3);
  expect(mockTx.c2CTrade.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ status: 'DISPUTED' }),
    data: expect.objectContaining({ status: 'COMPLETED' })
  }));
  expect(mockTx.user.update).toHaveBeenCalledWith({
    where: { id: 2 }, data: { points: { increment: 40 } }
  });
});
