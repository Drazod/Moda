import { Request, Response } from 'express';
import { c2cListingService } from '../services/c2cListing.services';
import { ClothesCondition, ListingStatus } from '@prisma/client';
import { uploadToFirebase } from '../services/upload.services';
import { checkInventory } from '../services/inventory.services';
import { prisma } from '..';

export const c2cListingController = {
  /**
   * POST /api/c2c/listings
   * Create a new C2C listing
   */
  async createListing(req: Request, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ message: 'Unauthorized' });
      }

      const {
        clothesId,
        sizeId,
        inventoryId,
        condition,
        description,
        price
      } = req.body;

      // Validation
      if (![clothesId, sizeId, ...(inventoryId == null ? [] : [inventoryId])]
        .every((id) => Number.isSafeInteger(Number(id)) && Number(id) > 0)) {
        return res.status(400).json({ message: 'Choose an owned item and its size.' });
      }

      if (!clothesId || !condition || !description || !price) {
        return res.status(400).json({
          message: 'Missing required fields: clothesId, condition, description, price'
        });
      }

      if (!Object.values(ClothesCondition).includes(condition)) {
        return res.status(400).json({
          message: `Invalid condition. Must be one of: ${Object.values(ClothesCondition).join(', ')}`
        });
      }

      if (!Number.isSafeInteger(Number(price)) || Number(price) <= 0) {
        return res.status(400).json({ message: 'Enter a positive whole number of Points' });
      }

      // Handle image uploads (upload.array puts files directly in req.files as array)
      const files = req.files as Express.Multer.File[];

      if (!files || !files.length) {
        return res.status(400).json({ message: 'At least one image is required' });
      }

      if (files.length > 5) {
        return res.status(400).json({ message: 'Maximum 5 images allowed' });
      }

      // Validate clothesId and sizeId first
      const clothes = await prisma.clothes.findUnique({
        where: { id: Number(clothesId) },
        include: { sizes: true }
      });

      if (!clothes) {
        return res.status(400).json({
          message: `Invalid clothesId: ${clothesId}. Only store clothing can be listed.`
        });
      }

      const maxPoints = Math.floor(clothes.price * 7 / 10);
      if (Number(price) > maxPoints || Number(price) > 99_999_999) {
        return res.status(400).json({ message: `Maximum resale price: ${Math.min(maxPoints, 99_999_999)} Points.` });
      }

      if (sizeId) {
        const validSize = clothes.sizes.find(s => s.id === Number(sizeId));
        if (!validSize) {
          return res.status(400).json({
            message: `Invalid sizeId: ${sizeId}. This size does not belong to clothing ${clothesId}.`
          });
        }

        // Check if user owns this item in their inventory
        const hasInventory = await checkInventory(userId, Number(clothesId), Number(sizeId), 1);
        if (!hasInventory) {
          return res.status(400).json({
            message: 'You do not own this item. You can only list clothes from your inventory.'
          });
        }
      } else {
        return res.status(400).json({
          message: 'Size is required for listing. You can only list clothes you own.'
        });
      }

      const uploadedImages = await Promise.all(
        files.map(async (file: Express.Multer.File, index: number) => {
          const imageName = Date.now() + "_" + file.originalname;
          const imageUrl = await uploadToFirebase({ ...file, originalname: imageName });
          return {
            url: imageUrl,
            order: index
          };
        })
      );

      const result = await prisma.$transaction(async (tx) => {
        const origin = await tx.inventory.findFirst({
          where: {
            userId, clothesId: Number(clothesId), sizeId: Number(sizeId),
            id: inventoryId == null ? undefined : Number(inventoryId),
            quantity: { gt: 0 }
          },
          orderBy: [{ acquiredAt: 'asc' }, { id: 'asc' }]
        });
        if (!origin) throw new Error('This item is no longer available in your inventory.');

        if (origin.source === 'STORE') {
          const transactionId = Number(origin.sourceReference);
          if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
            throw new Error('Cannot verify the original store order.');
          }

          const receivedLines = await tx.transactionDetail.findMany({
            where: {
              transactionId,
              transaction: { userId },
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
              status: { in: ['REQUESTED', 'AWAITING_APPROVAL', 'APPROVED'] }
            }
          });
          if (owned <= alreadyAllocated || pendingReturn) {
            throw new Error('Only received items without a pending return can be listed.');
          }
        } else {
          const completedTrade = await tx.c2CTrade.findFirst({
            where: {
              id: origin.sourceReference ?? '',
              buyerId: userId,
              status: 'COMPLETED',
              listing: { clothesId: origin.clothesId, sizeId: origin.sizeId }
            },
            select: { id: true }
          });
          if (!completedTrade) throw new Error('Cannot verify the completed trade for this item.');
        }

        const reserved = await tx.inventory.updateMany({
          where: { id: origin.id, quantity: { gt: 0 } },
          data: { quantity: { decrement: 1 } }
        });
        if (reserved.count !== 1) throw new Error('This item is no longer available in your inventory.');

        // Create listing directly with tx
        const listing = await tx.c2CListing.create({
          data: {
            sellerId: userId,
            inventoryOriginId: origin.id,
            pointsPrice: true,
            clothesId: Number(clothesId),
            sizeId: sizeId ? Number(sizeId) : undefined,
            condition,
            description,
            price: Number(price),
            status: ListingStatus.ACTIVE,
            images: {
              create: uploadedImages.map((img: { url: string; order: number }) => ({
                imageUrl: img.url,
                order: img.order
              }))
            }
          },
          include: {
            seller: { select: { id: true, email: true } },
            clothes: true,
            size: true,
            images: { orderBy: { order: 'asc' } }
          }
        });

        return listing;
      }, { isolationLevel: 'Serializable' });

      return res.status(201).json({
        message: 'Listing created successfully',
        data: result
      });
    } catch (error: any) {
      console.error('Create listing error:', error);
      return res.status(400).json({
        message: error.message || 'Failed to create listing'
      });
    }
  },

  /**
   * GET /api/c2c/listings/:listingId
   * Get listing details
   */
  async getListing(req: Request, res: Response) {
    try {
      const { listingId } = req.params;

      const listing = await c2cListingService.getListing(listingId);

      return res.json({
        message: 'Listing retrieved successfully',
        data: listing
      });
    } catch (error: any) {
      console.error('Get listing error:', error);
      return res.status(404).json({
        message: error.message || 'Listing not found'
      });
    }
  },

  /**
   * GET /api/c2c/listings
   * Search listings with filters
   */
  async searchListings(req: Request, res: Response) {
    try {
      const {
        search,
        sortBy,
        typeId,
        sizeId,
        condition,
        minPrice,
        maxPrice,
        sellerId,
        status,
        page,
        limit
      } = req.query;

      const result = await c2cListingService.searchListings({
        search: typeof search === 'string' ? search : undefined,
        sortBy: typeof sortBy === 'string' ? sortBy : undefined,
        typeId: typeId ? Number(typeId) : undefined,
        sizeId: sizeId ? Number(sizeId) : undefined,
        condition: condition as ClothesCondition,
        minPrice: minPrice ? Number(minPrice) : undefined,
        maxPrice: maxPrice ? Number(maxPrice) : undefined,
        sellerId: sellerId ? Number(sellerId) : undefined,
        status: status as ListingStatus,
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20
      });

      return res.json({
        message: 'Listings retrieved successfully',
        data: result.listings,
        pagination: result.pagination
      });
    } catch (error: any) {
      console.error('Search listings error:', error);
      return res.status(400).json({
        message: error.message || 'Failed to search listings'
      });
    }
  },

  /**
   * PATCH /api/c2c/listings/:listingId/status
   * Update listing status (seller only)
   */
  async updateStatus(req: Request, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ message: 'Unauthorized' });
      }

      const { listingId } = req.params;
      const { status } = req.body;

      if (!status || !Object.values(ListingStatus).includes(status)) {
        return res.status(400).json({
          message: `Invalid status. Must be one of: ${Object.values(ListingStatus).join(', ')}`
        });
      }

      const listing = await c2cListingService.updateListingStatus(
        listingId,
        userId,
        status
      );

      return res.json({
        message: 'Listing status updated successfully',
        data: listing
      });
    } catch (error: any) {
      console.error('Update listing status error:', error);
      return res.status(400).json({
        message: error.message || 'Failed to update listing status'
      });
    }
  },

  /**
   * GET /api/c2c/my-listings
   * Get current user's listings
   */
  async getMyListings(req: Request, res: Response) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ message: 'Unauthorized' });
      }

      const listings = await c2cListingService.getSellerListings(userId);

      return res.json({
        message: 'Your listings retrieved successfully',
        data: listings
      });
    } catch (error: any) {
      console.error('Get my listings error:', error);
      return res.status(400).json({
        message: error.message || 'Failed to retrieve listings'
      });
    }
  }
};
