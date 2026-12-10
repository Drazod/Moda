import { Prisma, PrismaClient, ClothesCondition, ListingStatus } from '@prisma/client';
import { expireUnpaidTrades } from './c2cEscrow.services';

const prisma = new PrismaClient();

export const c2cListingService = {
  /**
   * Get listing details
   */
  async getListing(listingId: string) {
    const listing = await prisma.c2CListing.findUnique({
      where: { id: listingId },
      include: {
        seller: {
          select: {
            id: true,
            name: true,
            createdAt: true,
            c2cReputation: true
          }
        },
        clothes: {
          select: {
            id: true,
            name: true
          }
        },
        size: {
          select: {
            id: true,
            label: true
          }
        },
        images: { orderBy: { order: 'asc' } }
      }
    });

    if (!listing) {
      throw new Error('Listing not found');
    }

    return listing;
  },

  /**
   * Search listings with filters
   */
  async searchListings(filters: {
    search?: string;
    sortBy?: string;
    typeId?: number;
    sizeId?: number;
    condition?: ClothesCondition;
    minPrice?: number;
    maxPrice?: number;
    sellerId?: number;
    status?: ListingStatus;
    page?: number;
    limit?: number;
  }) {
    const page = filters.page || 1;
    const limit = filters.limit || 20;
    const skip = (page - 1) * limit;

    await expireUnpaidTrades();
    const where: Prisma.C2CListingWhereInput = { pointsPrice: true };

    const search = filters.search?.trim();
    if (search) where.OR = [{ clothes: { name: { contains: search } } }, { description: { contains: search } }];
    const ordering: Record<string, Prisma.C2CListingOrderByWithRelationInput> = {
      newest: { createdAt: 'desc' },
      oldest: { createdAt: 'asc' },
      price_low: { price: 'asc' },
      price_high: { price: 'desc' }
    };
    const sort = Object.prototype.hasOwnProperty.call(ordering, filters.sortBy ?? '') ? ordering[filters.sortBy!] : ordering.newest;

    if (filters.typeId) {
      where.clothes = { categoryId: filters.typeId };
    }

    if (filters.sizeId) {
      where.sizeId = filters.sizeId;
    }

    if (filters.condition) {
      where.condition = filters.condition;
    }

    if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
      where.price = { gte: filters.minPrice, lte: filters.maxPrice };
    }

    if (filters.sellerId) {
      where.sellerId = filters.sellerId;
    }

    if (filters.status) {
      where.status = filters.status;
    } else {
      // Default: only show ACTIVE listings
      where.status = ListingStatus.ACTIVE;
    }

    const [listings, total] = await Promise.all([
      prisma.c2CListing.findMany({
        where,
        include: {
          seller: {
            select: {
              id: true,
              name: true,
              c2cReputation: true
            }
          },
          clothes: {
            select: {
              id: true,
              name: true
            }
          },
          size: {
            select: {
              id: true,
              label: true
            }
          },
          images: { orderBy: { order: 'asc' }, take: 1 }
        },
        orderBy: [sort, { id: 'asc' }],
        skip,
        take: limit
      }),
      prisma.c2CListing.count({ where })
    ]);

    return {
      listings,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    };
  },

  /**
   * Update listing status (seller only)
   */
  async updateListingStatus(
    listingId: string,
    sellerId: number,
    status: ListingStatus
  ) {
    if (status !== ListingStatus.CANCELLED && status !== ListingStatus.INACTIVE) {
      throw new Error('Only withdrawal of an active listing is supported.');
    }

    return prisma.$transaction(async (tx) => {
      const listing = await tx.c2CListing.findUnique({ where: { id: listingId } });
      if (!listing || listing.sellerId !== sellerId) {
        throw new Error('Only the seller can update this listing.');
      }
      if (listing.status === status) return listing;
      if (listing.status !== ListingStatus.ACTIVE) {
        throw new Error('Only an active listing can be withdrawn.');
      }
      if (listing.inventoryOriginId === null) {
        throw new Error('Cannot withdraw this legacy listing without verifying its inventory source.');
      }

      const changed = await tx.c2CListing.updateMany({
        where: { id: listingId, sellerId, status: ListingStatus.ACTIVE },
        data: { status }
      });
      if (changed.count !== 1) throw new Error('Listing is no longer active.');

      const restored = await tx.inventory.updateMany({
        where: { id: listing.inventoryOriginId, userId: sellerId, clothesId: listing.clothesId, sizeId: listing.sizeId ?? undefined },
        data: { quantity: { increment: 1 } }
      });
      if (restored.count !== 1) throw new Error('Could not restore the original inventory item.');

      return tx.c2CListing.findUniqueOrThrow({ where: { id: listingId } });
    });
  },

  /**
   * Get seller's listings
   */
  async getSellerListings(sellerId: number) {
    return prisma.c2CListing.findMany({
      where: { sellerId },
      include: {
        clothes: {
          select: {
            id: true,
            name: true
          }
        },
        size: {
          select: {
            id: true,
            label: true
          }
        },
        images: { orderBy: { order: 'asc' }, take: 1 }
      },
      orderBy: { createdAt: 'desc' }
    });
  }
};
