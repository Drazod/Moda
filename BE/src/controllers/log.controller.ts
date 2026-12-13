import { Request, Response } from "express";
import { prisma } from "..";
import { formatOrderCode } from '../services/fulfillmentPolicy.services';

// GET all logs
export const getLogs = async (req: Request, res: Response) => {
  try {
    const viewer = req.user!;
    const branch = viewer.role === 'HOST' ? null : await prisma.branch.findUnique({
      where: { managerId: viewer.id }, select: { id: true },
    });
    const shopScope = viewer.role === 'HOST' ? {} : {
      transactionDetails: { some: { shipping: { branchId: branch?.id ?? -1 } } },
    };
    const [logs, orders, refunds, trades] = await Promise.all([
      prisma.log.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.transaction.findMany({ where: shopScope, orderBy: { createdAt: 'desc' }, take: 50,
        select: { id: true, createdAt: true, user: { select: { name: true } } } }),
      prisma.refund.findMany({
        where: viewer.role === 'HOST' ? {} : { transactionDetail: { shipping: { branchId: branch?.id ?? -1 } } },
        orderBy: { requestedAt: 'desc' }, take: 50,
        select: { id: true, requestedAt: true, user: { select: { name: true } } },
      }),
      prisma.c2CTrade.findMany({ orderBy: { createdAt: 'desc' }, take: 50,
        select: { id: true, createdAt: true, buyer: { select: { name: true } } } }),
    ]);
    res.json([
      ...logs.map(row => ({ ...row, id: `log-${row.id}`, source: 'Admin log' })),
      ...orders.map(row => ({ id: `order-${row.id}`, userName: row.user.name, createdAt: row.createdAt,
        action: `Placed order ${formatOrderCode(row.id)}`, source: 'Shop order' })),
      ...refunds.map(row => ({ id: `refund-${row.id}`, userName: row.user.name, createdAt: row.requestedAt,
        action: `Requested refund #${row.id}`, source: 'Refund' })),
      ...trades.map(row => ({ id: `trade-${row.id}`, userName: row.buyer.name, createdAt: row.createdAt,
        action: `Started trade #${row.id}`, source: 'Marketplace' })),
    ].sort((a,b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0,100));
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch logs" });
  }
};
