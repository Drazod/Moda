import { Request, Response } from 'express';
import { prisma } from '..';
import { getIO } from '../socket';

function notifyFriendship(userId: number, message: string) {
  try {
    getIO().to(String(userId)).emit('friendship-changed', message);
  } catch (error) {
    console.warn('Friendship saved, but realtime notification failed', error);
  }
}

/**
 * Send a friend request
 * POST /friendship/request
 */
export const sendFriendRequest = async (req: Request, res: Response) => {
  const { addresseeId } = req.body;
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  if (!Number.isSafeInteger(addresseeId) || addresseeId <= 0) return res.status(400).json({ message: "addresseeId is required" });
  
  const requesterId = req.user.id;
  
  if (requesterId === addresseeId) {
    return res.status(400).json({ message: "Cannot send friend request to yourself" });
  }
  
  try {
    // Check if addressee exists
    const addressee = await prisma.user.findUnique({ where: { id: addresseeId } });
    if (!addressee?.isVerified) {
      return res.status(404).json({ message: "User not found" });
    }
    
    const friendship = await prisma.$transaction(async tx => {
      // Check if friendship already exists (either direction)
      const existingFriendship = await tx.friendship.findFirst({
        where: {
          OR: [
            { requesterId, addresseeId },
            { requesterId: addresseeId, addresseeId: requesterId }
          ]
        }
      });

      if (existingFriendship) {
        const messages = {
          ACCEPTED: "Already friends",
          PENDING: "Friend request already sent",
          BLOCKED: "Cannot send friend request",
        };
        const message = messages[existingFriendship.status as keyof typeof messages];
        if (message) return { message };
      }

      // Create friend request
      return tx.friendship.create({
        data: {
          requesterId,
          addresseeId,
          status: 'PENDING'
        },
        include: {
          requester: {
            select: { id: true, name: true, email: true, avatar: true }
          },
          addressee: {
            select: { id: true, name: true, email: true, avatar: true }
          }
        }
      });

    }, { isolationLevel: 'Serializable' });
    if ("message" in friendship) return res.status(400).json({ message: friendship.message });
    notifyFriendship(addresseeId, "You received a friend request");

    res.status(201).json({ message: "Friend request sent", friendship });
  } catch (error) {
    if (['P2034', 'P2002'].includes((error as {code?: string})?.code ?? '')) {
      return res.status(409).json({ message: "Relationship changed. Please try again." });
    }
    console.error("Error sending friend request:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Accept friend request
 * PUT /friendship/accept/:id
 */
export const acceptFriendRequest = async (req: Request, res: Response) => {
  const { id } = req.params;
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  try {
    const friendship = await prisma.friendship.findUnique({
      where: { id: parseInt(id) }
    });
    
    if (!friendship) {
      return res.status(404).json({ message: "Friend request not found" });
    }
    
    if (friendship.addresseeId !== req.user.id) {
      return res.status(403).json({ message: "Not authorized to accept this request" });
    }
    
    if (friendship.status !== 'PENDING') {
      return res.status(400).json({ message: "Friend request is not pending" });
    }
    
    const updatedFriendship = await prisma.friendship.update({
      where: { id: friendship.id, status: 'PENDING', addresseeId: req.user.id },
      data: { status: 'ACCEPTED' },
      include: {
        requester: {
          select: { id: true, name: true, email: true, avatar: true }
        },
        addressee: {
          select: { id: true, name: true, email: true, avatar: true }
        }
      }
    });
    
    notifyFriendship(friendship.requesterId, "Your friend request was accepted");
    res.status(200).json({ message: "Friend request accepted", friendship: updatedFriendship });
  } catch (error) {
    if ((error as {code?: string})?.code === 'P2025') {
      return res.status(409).json({ message: "Friend request is no longer pending" });
    }
    console.error("Error accepting friend request:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Reject/decline friend request
 * DELETE /friendship/reject/:id
 */
async function deletePendingRequest(req: Request, res: Response, cancel: boolean) {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return res.status(400).json({ message: "Invalid request ID" });
  }
  try {
    const participant = cancel ? { requesterId: req.user.id } : { addresseeId: req.user.id };
    const friendship = await prisma.friendship.findFirst({ where: { id, ...participant, status: 'PENDING' } });
    if (!friendship) return res.status(404).json({ message: "No matching pending friend request" });
    // Legacy deletion checked only the ID; recheck owner and pending state to avoid deleting an accepted friendship.
    const result = await prisma.friendship.deleteMany({ where: { id, ...participant, status: 'PENDING' } });
    if (!result.count) return res.status(409).json({ message: "Friend request is no longer pending" });

    notifyFriendship(
      cancel ? friendship.addresseeId : friendship.requesterId,
      cancel ? "A friend request was withdrawn" : "Your friend request was declined"
    );
    return res.json({ message: cancel ? "Friend request withdrawn" : "Friend request rejected" });
  } catch (error) {
    console.error("Error deleting pending friend request:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
}

export const rejectFriendRequest = (req: Request, res: Response) => deletePendingRequest(req, res, false);
export const cancelFriendRequest = (req: Request, res: Response) => deletePendingRequest(req, res, true);

/**
 * Get pending friend requests
 * GET /friendship/requests
 */
export const getPendingRequests = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  try {
    const requests = await prisma.friendship.findMany({
      where: {
        addresseeId: req.user.id,
        status: 'PENDING'
      },
      include: {
        requester: {
          select: { id: true, name: true, email: true, avatar: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    
    res.status(200).json({ requests });
  } catch (error) {
    console.error("Error getting pending requests:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Get list of friends
 * GET /friendship/friends
 */
export const getFriends = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  try {
    const friendships = await prisma.friendship.findMany({
      where: {
        OR: [
          { requesterId: req.user.id, status: 'ACCEPTED' },
          { addresseeId: req.user.id, status: 'ACCEPTED' }
        ]
      },
      include: {
        requester: {
          select: { id: true, name: true, email: true, avatar: true }
        },
        addressee: {
          select: { id: true, name: true, email: true, avatar: true }
        }
      }
    });
    
    // Map to return the friend (not the current user)
    const friends = friendships.map(friendship => {
      const friend = friendship.requesterId === req.user!.id 
        ? friendship.addressee 
        : friendship.requester;
      return {
        friendshipId: friendship.id,
        ...friend,
        friendsSince: friendship.updatedAt
      };
    });
    
    res.status(200).json({ friends });
  } catch (error) {
    console.error("Error getting friends:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Remove friend
 * DELETE /friendship/remove/:friendshipId
 */
export const removeFriend = async (req: Request, res: Response) => {
  const { friendshipId } = req.params;
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  try {
    const friendship = await prisma.friendship.findUnique({
      where: { id: parseInt(friendshipId) }
    });
    
    if (!friendship) {
      return res.status(404).json({ message: "Friendship not found" });
    }
    
    if (friendship.requesterId !== req.user.id && friendship.addresseeId !== req.user.id) {
      return res.status(403).json({ message: "Not authorized" });
    }
    
    const removed = await prisma.friendship.deleteMany({
      where: { id: friendship.id, status: 'ACCEPTED' }
    });
    if (!removed.count) return res.status(409).json({ message: "Friendship is no longer active" });
    notifyFriendship(friendship.requesterId === req.user.id ? friendship.addresseeId : friendship.requesterId,
      "Friendship removed");
    
    res.status(200).json({ message: "Friend removed" });
  } catch (error) {
    console.error("Error removing friend:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Search users (to add as friends)
 * GET /friendship/search?query=name
 */
export const searchUsers = async (req: Request, res: Response) => {
  const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  if (!query || query.length > 254) return res.status(400).json({ message: "query is required" });
  
  try {
    const users = await prisma.user.findMany({
      where: {
        AND: [
          { id: { not: req.user.id } }, // Exclude current user
          { isVerified: true },
          {
            OR: [
              { AND: query.split(/\s+/).map(part => ({ name: { contains: part } })) },
              { email: { contains: query } }
            ]
          }
        ]
      },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true
      },
      take: 20
    });
    
    // Check friendship status for each user
    const userIds = users.map(u => u.id);
    const friendships = await prisma.friendship.findMany({
      where: {
        OR: [
          { requesterId: req.user.id, addresseeId: { in: userIds } },
          { requesterId: { in: userIds }, addresseeId: req.user.id }
        ]
      }
    });
    
    const usersWithStatus = users.map(user => {
      const friendship = friendships.find(f => 
        (f.requesterId === req.user!.id && f.addresseeId === user.id) ||
        (f.addresseeId === req.user!.id && f.requesterId === user.id)
      );
      
      return {
        ...user,
        friendshipStatus: friendship?.status || null,
        friendshipId: friendship?.id || null,
        requestDirection: friendship?.status === 'PENDING'
          ? (friendship.requesterId === req.user!.id ? 'outgoing' : 'incoming')
          : null
      };
    });
    
    res.status(200).json({ users: usersWithStatus });
  } catch (error) {
    console.error("Error searching users:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};
