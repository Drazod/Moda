import { refundEligible, ACTIVE_REFUNDS } from '../services/refund.services';
import { deliveryView } from '../services/fulfillmentPolicy.services';
export const userTransactionHistory = async (req: Request, res: Response) => {
    if (!req.user) return res.status(401).json({ message: "User not authenticated" });

    const userId = req.user.id;
    try {
        const transactions = await prisma.transaction.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            include: {
                transactionDetails: {
                    include: {
                        clothes: true,
                        size: true,
                        shipping: true,
                        refunds: {
                            orderBy: { createdAt: 'desc' }
                        },
                        comments: {
                            where: {
                                userId: userId
                            },
                            orderBy: { createdAt: 'desc' }
                        }
                    }
                }
            },
        });

        const spent = await prisma.pointHistory.findMany({
            where: { userId, type: 'SPENT_PURCHASE', transactionId: { in: transactions.map(t => t.id) } },
            select: { transactionId: true, points: true },
        });
        const pointsByOrder = new Map<number, number>();
        for (const entry of spent) if (entry.transactionId !== null) {
            pointsByOrder.set(entry.transactionId, (pointsByOrder.get(entry.transactionId) || 0) + Math.max(0, -entry.points));
        }

        // Helper to format date and time
        function formatDateTime(date: Date) {
            const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            const d = new Date(date);
            const dayOfWeek = days[d.getDay()];
            const day = d.getDate();
            const month = months[d.getMonth()];
            let hour = d.getHours();
            const minute = d.getMinutes().toString().padStart(2, '0');
            const ampm = hour >= 12 ? 'pm' : 'am';
            hour = hour % 12;
            if (hour === 0) hour = 12;
            return {
                date: `${dayOfWeek}, ${day} ${month}`,
                time: `${hour}:${minute} ${ampm}`
            };
        }

        // Format price
        function formatPrice(amount: number) {
            return amount.toLocaleString('vi-VN') + ' VND';
        }

        const result = transactions.map((t) => {
            const { date, time } = formatDateTime(t.createdAt);
            
            // Map transaction details with refund and comment information
            const items = t.transactionDetails.map(td => {
                const pendingRefund = td.refunds.some(r=>ACTIVE_REFUNDS.includes(r.status)||r.status==='PENDING');
                const availableForRefund = pendingRefund ? 0 : td.quantity - td.refundedQuantity;
                const itemState = td.shipping?.State; // Get state from each transaction detail's shipping
                
                // Get refund status for this item
                let refundStatus = 'NONE';
                let latestRefund = null;
                if (td.refunds && td.refunds.length > 0) {
                    latestRefund = td.refunds[0]; // Most recent refund
                    refundStatus = latestRefund.status;
                }

                // Get comment status for this item
                let hasCommented = false;
                let canComment = false;
                let userComment = null;
                
                if (td.comments && td.comments.length > 0) {
                    hasCommented = true;
                    userComment = td.comments[0]; // Most recent comment by this user
                } else {
                    // Can comment if order is complete and user hasn't commented yet
                    canComment = itemState === 'COMPLETE';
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
                    canRefund: availableForRefund > 0 && refundEligible(t,td) && !t.transactionDetails.some(l=>l.refunds.some(r=>ACTIVE_REFUNDS.includes(r.status)) && td.shipping?.type==='PICKUP'),
                    refundCash: td.refundCash,
                    refundUsedPoints: td.refundUsedPoints,
                    refundVoucher: td.refundVoucher,
                    refundStatus: refundStatus,
                    latestRefundReason: latestRefund?.reason || null,
                    latestRefundAdminNote: latestRefund?.adminNote || null,
                    ...deliveryView(t, td.shipping),
                    ...(td.shipping?.type==='PICKUP' && pendingRefund && itemState==='AWAITING_PICKUP'?{state:'AWAITING_PICKUP',deliveryStatus:'Awaiting Pickup',allowedNextStates:[]}:{}),
                    deliveryType: td.shipping?.type || null,
                    deliveryAddress: td.shipping?.address || null,
                    hasCommented: hasCommented,
                    canComment: canComment,
                    userComment: userComment ? {
                        id: userComment.id,
                        content: userComment.content,
                        rating: userComment.rating,
                        createdAt: userComment.createdAt
                    } : null
                };
            });

            // Create summary detail string for backward compatibility
            let detail = 'No items';
            if (items.length > 0) {
                detail = items
                    .map(item => `${item.clothesName} (${item.size}) x${item.originalQuantity}`)
                    .join(', ');
            }

            return {
                orderId: `#${t.id}`,
                detail, // Keep for backward compatibility
                items, // New detailed item information with individual states
                date,
                time,
                price: formatPrice(t.amount),
                pointsUsed: pointsByOrder.get(t.id) || 0,
                method: t.method,
                paymentStatus: t.paymentStatus,
                paidAt: t.paidAt,
                pickupDeadline: t.pickupDeadline,
                cancellationSettlementPending: t.cancellationSettlementPending,
                couponCode: t.couponCode,
                subtotal: t.subtotal,
                voucherDiscount: t.voucherDiscount,
                canRefundAny: items.some(item => item.canRefund),
                canCommentAny: items.some(item => item.canComment),
                hasCommentedAny: items.some(item => item.hasCommented)
            };
        });

        res.status(200).json({ message: "User transaction history", transactions: result });
    } catch (error) {
        console.error('Error fetching transaction history:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
}
import { Request, Response } from 'express';
import { prisma } from '..';
import { uploadToFirebase, deleteImageFromFirebaseAndPrisma } from '../services/upload.services';
import { toPublicUser } from '../utils/publicUser';

export const userProfile = async (req: Request, res: Response) => {
    if (!req.user) return res.status(401).json({ message: "User not authenticated" });

    const userId = req.user.id;
    try {
        const user = await prisma.user.findUnique({
            where: {
                id: userId
            },
            include: {
                avatar: true,
                managedBranch: true
            }
        });
        res.status(200).json({message: "User Profile: ", user: toPublicUser(user)});
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
}

export const userUpdate = async (req: Request, res: Response) => {
    if (!req.user) return res.status(401).json({ message: "User not authenticated" });

    const userId = req.user.id;
    
    try {
        // Get current user to check if they have an existing avatar
        const currentUser = await prisma.user.findUnique({
            where: { id: userId }
        });

        if (!currentUser) {
            return res.status(404).json({ message: "User not found" });
        }

        let updateData: any = { ...req.body };

        // Handle avatar upload if file is provided
        const files = req.files as { avatar?: Express.Multer.File[] };
        if (files && files.avatar && files.avatar.length > 0) {
            const avatarFile = files.avatar[0];
            
            // Delete old avatar if it exists (check if avatarId property exists)
            if ('avatarId' in currentUser && currentUser.avatarId) {
                try {
                    // Get the avatar image record to get the name
                    const avatarImage = await prisma.image.findUnique({
                        where: { id: currentUser.avatarId as number }
                    });
                    if (avatarImage) {
                        await deleteImageFromFirebaseAndPrisma(avatarImage.name.toString());
                    }
                } catch (error) {
                    console.error('Error deleting old avatar:', error);
                    // Continue with upload even if deletion fails
                }
            }

            // Upload new avatar
            const avatarName = Date.now() + '_avatar_' + avatarFile.originalname;
            const avatarUrl = await uploadToFirebase({ ...avatarFile, originalname: avatarName });
            
            // Create new image record
            const avatarImage = await prisma.image.create({
                data: {
                    name: avatarName,
                    url: avatarUrl,
                },
            });

            // Update user data to include new avatar
            updateData.avatarId = avatarImage.id;
        }

        // Update user with new data
        const user = await prisma.user.update({
            where: {
                id: userId
            },
            data: updateData
        });

        res.status(200).json({message: "User updated successfully", user: user});
    } catch (error) {
        console.error('Error updating user:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
}

// Deduct points from user account (for payment completion)
export const deductPoints = async (req: Request, res: Response) => {
    if (!req.user) return res.status(401).json({ message: "User not authenticated" });

    const { pointsUsed, orderId } = req.body;

    if (!pointsUsed || pointsUsed <= 0) {
        return res.status(400).json({ message: "Invalid points amount" });
    }

    try {
        const userId = req.user.id;

        // Get current user points
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { points: true }
        });

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        if (user.points < pointsUsed) {
            return res.status(400).json({ message: "Insufficient points" });
        }

        // Deduct points from user account
        await prisma.user.update({
            where: { id: userId },
            data: {
                points: {
                    decrement: pointsUsed
                }
            }
        });

        // Create point history record
        await prisma.pointHistory.create({
            data: {
                userId: userId,
                points: -pointsUsed, // Negative for spending
                type: 'SPENT_PURCHASE',
                description: `Points used for payment - Order #${orderId || 'Unknown'}`,
                transactionId: orderId ? parseInt(orderId) : null
            }
        });

        res.status(200).json({
            message: "Points deducted successfully",
            pointsDeducted: pointsUsed
        });

    } catch (error) {
        console.error('Error deducting points:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
}