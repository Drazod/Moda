import { deliveryView, formatOrderCode } from '../services/fulfillmentPolicy.services';
import { Request, Response } from "express";
import { prisma } from "..";

export const getOrderListForAdmin = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ message: "User not authenticated" });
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

    // Get all transactions with user and shipping info through transactionDetails
    const transactions = await prisma.transaction.findMany({
      include: {
        user: true,
        transactionDetails: {
          include: {
            shipping: { include: { branch: { select: { name:true } } } },
            clothes: true,
            size: true,
            refunds: {
              orderBy: { createdAt: 'desc' }
            }
          }
        }
      },
      orderBy: { createdAt: "desc" },
    });

    // Keep the machine-readable timestamp intact; format display time explicitly in GMT+7.
    function formatDateTime(date: Date) {
      return { time: new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Ho_Chi_Minh', hour: 'numeric', minute: '2-digit'
      }).format(date) };
    }

    // Format price
    function formatPrice(amount: number) {
      return amount.toLocaleString('vi-VN') + ' VND';
    }

    // Filter and format for admin table
    const result = transactions
      .map((t) => {
        const { time } = formatDateTime(t.createdAt);
        
        // Map transaction details with shipping state and refund information
        const items = t.transactionDetails.map(td => {
          const availableForRefund = td.quantity - td.refundedQuantity;
          const itemState = td.shipping?.State;
          
          // Get refund status for this item
          let refundStatus = 'NONE';
          let latestRefund = null;
          if (td.refunds && td.refunds.length > 0) {
            latestRefund = td.refunds[0];
            refundStatus = latestRefund.status;
          }

          return {
            transactionDetailId: td.id,
            clothesId: td.clothesId,
            clothesName: td.clothes?.name || 'Unknown Item',
            size: td.size?.label || 'N/A',
            unitPrice: formatPrice(td.price),
            originalQuantity: td.quantity,
            refundedQuantity: td.refundedQuantity,
            availableForRefund: availableForRefund,
            refundStatus: refundStatus,
            latestRefundReason: latestRefund?.reason || null,
            latestRefundAdminNote: latestRefund?.adminNote || null,
            ...deliveryView(t, td.shipping),
            deliveryType: td.shipping?.type,
            shippingAddress: td.shipping?.address || 'N/A',
            branchName: td.shipping?.branch?.name || null,
            branchId: td.shipping?.branchId || null,
            activityAt: td.shipping?.updatedAt || t.updatedAt
          };
        });

        // Filter items for branch manager - only items related to their branch
        const filteredItems = managedBranchId 
          ? items.filter(item => item.branchId === managedBranchId)
          : items;

        // Skip this transaction if branch manager has no items from their branch
        if (filteredItems.length === 0) {
          return null;
        }

        // Create summary detail string
        let detail = 'No items';
        if (filteredItems.length > 0) {
          detail = filteredItems
            .map(item => `${item.clothesName} (${item.size}) x${item.originalQuantity}`)
            .join(', ');
        }

        return {
          orderId: formatOrderCode(t.id),
          customerName: t.user?.name || "Unknown",
          customerEmail: t.user?.email || "N/A",
          detail,
          items: filteredItems,
          date: t.createdAt.toISOString(),
          time,
          price: formatPrice(t.amount),
          paymentStatus: t.paymentStatus,
          pickupDeadline:t.pickupDeadline,
          method: t.method
        };
      })
      .filter(order => order !== null); // Remove null entries

    res.status(200).json({ orders: result });
  } catch (error) {
    res.status(500).json({ message: "Error fetching orders", error });
  }
};
