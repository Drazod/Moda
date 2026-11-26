import { Request, Response } from 'express';
import { prisma } from '..';
import { requestRefundTx, processRefundTx } from '../services/refund.services';
const errorResponse=(res:Response,error:any)=>res.status(error.code==='P2034'?409:error.status||500).json({message:error.status?error.message:error.code==='P2034'?'Data changed. Refresh and retry.':'Refund could not be processed'});
// Legacy calculation (reference only):
// const unitPrice = transactionDetail.price / transactionDetail.quantity;
// New orders store a unit price; refund snapshots allocate voucher and spent Points.
export const requestRefund=async(req:Request,res:Response)=>{
 if(!req.user)return res.status(401).json({message:'User not authenticated'});
 try{return res.status(201).json(await prisma.$transaction(tx=>requestRefundTx(tx,req.user!.id,req.body),{isolationLevel:'Serializable',timeout:20000}));}catch(error){return errorResponse(res,error);}
};
// Get user's refund history
export const getRefundHistory = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ message: 'User not authenticated' });
    }

    const refunds = await prisma.refund.findMany({
      where: { userId: req.user.id },
      include: {
        transactionDetail: {
          include: {
            clothes: true,
            size: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const formattedRefunds = refunds.map(refund => ({
      id: refund.id,
      item: `${refund.transactionDetail.clothes.name} (Size: ${refund.transactionDetail.size.label})`,
      quantity: refund.quantity,
      usedPointsReturned: refund.usedPointsReturned,
      earnedPointsReversed: refund.earnedPointsReversed,
      groupKey: refund.groupKey,
      approvedAt: refund.approvedAt,
      completedAt: refund.completedAt,
      refundAmount: refund.refundAmount,
      pointsReturned: refund.pointsReturned,
      reason: refund.reason,
      status: refund.status,
      adminNote: refund.adminNote,
      requestedAt: refund.requestedAt,
      createdAt: refund.createdAt,
      updatedAt: refund.updatedAt
    }));

    res.status(200).json({ refunds: formattedRefunds });
  } catch (error) {
    console.error('Get refund history error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

// Admin: Get all refund requests
export const getAllRefundRequests = async (req: Request, res: Response) => {
  try {
    if (!req.user || req.user.role !== 'ADMIN' && req.user.role !== 'HOST') {
      return res.status(403).json({ message: 'Admin access required' });
    }

    const userId = req.user.id;
    const userRole = req.user.role;

    // If not HOST, check if user is a branch manager
    let managedBranchId: number | null = null;
    if (userRole !== 'HOST') {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { managedBranch: true }
      });

      if (!user?.managedBranch) {
        return res.status(403).json({ message: "Access denied. You are not a branch manager." });
      }

      managedBranchId = user.managedBranch.id;
    }

    const { status } = req.query;
    const whereClause: any = {};
    
    if (status && ['PENDING','REQUESTED','AWAITING_APPROVAL','APPROVED','REJECTED','COMPLETED'].includes(status as string)) {
      whereClause.status = status;
    }

    const refunds = await prisma.refund.findMany({
      where: whereClause,
      include: {
        user: {
          select: { id: true, name: true, email: true }
        },
        transactionDetail: {
          include: {
            clothes: true,
            size: true,
            transaction: true,
            shipping: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Filter refunds for branch manager - only show refunds for items from their branch
    const filteredRefunds = managedBranchId
      ? refunds.filter(refund => refund.transactionDetail.shipping?.branchId === managedBranchId)
      : refunds;

    res.status(200).json({ refunds: filteredRefunds });
  } catch (error) {
    console.error('Get all refund requests error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

// Legacy approval immediately incremented refundedQuantity and user.points.
// Approval now records a decision only; COMPLETED settles stock and Points
// atomically through processRefundTx, with retries protected by the order lock.
export const processRefundRequest=async(req:Request,res:Response)=>{
 if(!req.user||!['ADMIN','HOST'].includes(req.user.role))return res.status(403).json({message:'Admin access required'});
 const id=Number(req.params.refundId);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'Invalid refund'});
 try{return res.json(await prisma.$transaction(tx=>processRefundTx(tx,req.user!,id,req.body),{isolationLevel:'Serializable',timeout:20000}));}catch(error){return errorResponse(res,error);}
};
