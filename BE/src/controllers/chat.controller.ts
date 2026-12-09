import { uploadToFirebase } from '../services/upload.services';
import { Request, Response } from 'express';
import { prisma } from '..';
import { io } from '../index';
import { stringToBinary, binaryToString } from '../utils/binary';
import { setCache, getCache, delCachePattern, delCache } from '../config/redis';

/**
 * Get or create conversation with a friend
 * POST /chat/conversation
 */
export const getOrCreateConversation = async (req: Request, res: Response) => {
  const { friendId } = req.body;
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  if (!friendId) return res.status(400).json({ message: "friendId is required" });
  
  const userId = req.user.id;
  
  try {
    // Verify they are friends
    const friendship = await prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId: userId, addresseeId: friendId, status: 'ACCEPTED' },
          { requesterId: friendId, addresseeId: userId, status: 'ACCEPTED' }
        ]
      }
    });
    
    if (!friendship) {
      return res.status(403).json({ message: "You must be friends to start a conversation" });
    }
    
    // Order user IDs consistently (smaller first)
    const [user1Id, user2Id] = userId < friendId ? [userId, friendId] : [friendId, userId];
    
    // Find or create conversation
    let conversation = await prisma.conversation.findFirst({
      where: { user1Id, user2Id },
      include: {
        user1: {
          select: { 
            id: true, 
            name: true, 
            email: true, 
            avatar: { 
              select: { id: true, name: true, url: true } 
            } 
          }
        },
        user2: {
          select: { 
            id: true, 
            name: true, 
            email: true, 
            avatar: { 
              select: { id: true, name: true, url: true } 
            } 
          }
        },
        messages: {
          take: 50,
          orderBy: { createdAt: 'desc' },
          include: {
            sender: {
              select: { 
                id: true, 
                name: true, 
                avatar: { 
                  select: { id: true, name: true, url: true } 
                } 
              }
            },
            product: {
              select: {
                id: true,
                name: true,
                price: true,
                mainImg: {
                  select: { id: true, name: true, url: true }
                }
              }
            }
          }
        }
      }
    });
    
    if (!conversation) {
      conversation = await prisma.conversation.create({
        data: { user1Id, user2Id },
        include: {
          user1: {
            select: { 
              id: true, 
              name: true, 
              email: true, 
              avatar: { 
                select: { id: true, name: true, url: true } 
              } 
            }
          },
          user2: {
            select: { 
              id: true, 
              name: true, 
              email: true, 
              avatar: { 
                select: { id: true, name: true, url: true } 
              } 
            }
          },
          messages: {
            take: 50,
            orderBy: { createdAt: 'desc' },
            include: {
              sender: {
                select: { 
                  id: true, 
                  name: true, 
                  avatar: { 
                    select: { id: true, name: true, url: true } 
                  } 
                }
              },
              product: {
                select: {
                  id: true,
                  name: true,
                  price: true,
                  mainImg: {
                    select: { id: true, name: true, url: true }
                  }
                }
              }
            }
          }
        }
      });
    }
    
    // Decode binary content in messages (keep encrypted as-is)
    const decodedConversation = {
      ...conversation,
      messages: conversation.messages.map(msg => ({
        ...msg,
        content: msg.content ? (msg.isEncrypted ? msg.content : binaryToString(msg.content)) : null,
        isEncrypted: msg.isEncrypted
      }))
    };
    
    res.status(200).json({ conversation: decodedConversation });
  } catch (error) {
    console.error("Error getting/creating conversation:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Get all conversations for current user
 * GET /chat/conversations
 */
export const getConversations = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  try {
    const conversations = await prisma.conversation.findMany({
      where: {
        OR: [
          { user1Id: req.user.id },
          { user2Id: req.user.id }
        ]
      },
      include: {
        user1: {
          select: { 
            id: true, 
            name: true, 
            email: true, 
            avatar: { 
              select: { id: true, name: true, url: true } 
            } 
          }
        },
        user2: {
          select: { 
            id: true, 
            name: true, 
            email: true, 
            avatar: { 
              select: { id: true, name: true, url: true } 
            } 
          }
        },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: {
            sender: {
              select: { id: true, name: true }
            }
          }
        }
      },
      orderBy: { updatedAt: 'desc' }
    });
    
    // Add unread count and format response
    const conversationsWithDetails = await Promise.all(
      conversations.map(async (conv) => {
        const unreadCount = await prisma.message.count({
          where: {
            conversationId: conv.id,
            senderId: { not: req.user!.id },
            isRead: false
          }
        });
        
        const otherUser = conv.user1Id === req.user!.id ? conv.user2 : conv.user1;
        
        // Decode binary content in last message (keep encrypted as-is)
        const lastMessage = conv.messages[0] ? {
          ...conv.messages[0],
          content: conv.messages[0].content ? (conv.messages[0].isEncrypted ? conv.messages[0].content : binaryToString(conv.messages[0].content)) : null,
          isEncrypted: conv.messages[0].isEncrypted
        } : null;
        
        return {
          id: conv.id,
          otherUser,
          lastMessage,
          unreadCount,
          updatedAt: conv.updatedAt
        };
      })
    );
    
    res.status(200).json({ conversations: conversationsWithDetails });
  } catch (error) {
    console.error("Error getting conversations:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Send a message
 * POST /chat/message
 */
export const sendMessage = async (req: Request, res: Response) => {
  const { 
    conversationId, 
    content, 
    encryptedContent,
    iv,
    encryptedAESKey,
    aesKey,
    messageType = 'TEXT', 
    productId, 
    imageUrl, 
    isEncrypted = false 
  } = req.body;
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  if (!conversationId) return res.status(400).json({ message: "conversationId is required" });
  
  // Validate message content based on type and encryption
  if(messageType==='TEXT' && (isEncrypted!==true || typeof aesKey!=='string' || !aesKey.startsWith('rsa:') || !encryptedAESKey || !iv || !encryptedContent)) return res.status(400).json({message:'Encrypted text with keys wrapped for both participants is required'});
  if (messageType === 'TEXT' && !content && !encryptedContent) {
    return res.status(400).json({ message: "content or encryptedContent is required for text messages" });
  }
  if (messageType === 'PRODUCT' && !productId) {
    return res.status(400).json({ message: "productId is required for product messages" });
  }
  if (messageType === 'IMAGE' && !imageUrl) {
    return res.status(400).json({ message: "imageUrl is required for image messages" });
  }
  
  try {
    // Verify user is part of conversation
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId }
    });
    
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found" });
    }
    
    if (conversation.user1Id !== req.user.id && conversation.user2Id !== req.user.id) {
      return res.status(403).json({ message: "Not authorized" });
    }
    
    // Create message
    const message = await prisma.message.create({
      data: {
        conversationId,
        senderId: req.user.id,
        // If encrypted, store encryption data; otherwise encode plain text to binary
        content: isEncrypted ? null : (content ? stringToBinary(content) : null),
        encryptedContent: isEncrypted ? encryptedContent : null,
        iv: isEncrypted ? iv : null,
        encryptedAESKey: isEncrypted ? encryptedAESKey : null,
        aesKey: isEncrypted ? aesKey : null,
        messageType,
        productId: productId || null,
        imageUrl: imageUrl || null,
        isEncrypted
      },
      include: {
        sender: {
          select: { id: true, name: true, avatar: true }
        },
        product: {
          select: {
            id: true,
            name: true,
            price: true,
            description: true,
            mainImg: true
          }
        }
      }
    });
    
    // Update conversation timestamp
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() }
    });
    
    // Emit socket event to both users in the conversation
    const receiverId = conversation.user1Id === req.user.id ? conversation.user2Id : conversation.user1Id;
    
    // Prepare message for transmission (keep encrypted content as-is, decode plain text)
    const messageData = {
      ...message,
      content: message.content ? (message.isEncrypted ? message.content : binaryToString(message.content)) : null,
      isEncrypted: message.isEncrypted
    };
    
    // Emit to receiver
    io.to(String(receiverId)).emit('new-message', {
      conversationId,
      message: messageData
    });
    
    // Emit to sender (for their other devices/tabs)
    io.to(String(req.user.id)).emit('new-message', {
      conversationId,
      message: messageData
    });
    
    res.status(201).json({ message: "Message sent", data: messageData });
  } catch (error) {
    console.error("Error sending message:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Get messages in a conversation
 * GET /chat/messages/:conversationId
 */
export const getMessages = async (req: Request, res: Response) => {
  const { conversationId } = req.params;
  const { limit = 50, before } = req.query;
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  try {
    // Verify user is part of conversation
    const conversation = await prisma.conversation.findUnique({
      where: { id: parseInt(conversationId) }
    });
    
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found" });
    }
    
    if (conversation.user1Id !== req.user.id && conversation.user2Id !== req.user.id) {
      return res.status(403).json({ message: "Not authorized" });
    }
    
    // Get messages
    const messages = await prisma.message.findMany({
      where: {
        conversationId: parseInt(conversationId),
        ...(before && { createdAt: { lt: new Date(String(before)) } })
      },
      take: parseInt(String(limit)),
      orderBy: { createdAt: 'desc' },
      include: {
        sender: {
          select: { 
            id: true, 
            name: true, 
            avatar: { 
              select: { id: true, name: true, url: true } 
            } 
          }
        },
        product: {
          select: {
            id: true,
            name: true,
            price: true,
            description: true,
            mainImg: {
              select: { id: true, name: true, url: true }
            }
          }
        }
      }
    });
    
    // Return messages with encryption fields intact for frontend decryption
    const processedMessages = messages.map(msg => ({
      ...msg,
      // Only decode binary content for plain text messages
      content: msg.isEncrypted ? null : (msg.content ? binaryToString(msg.content) : null),
      // Keep all encryption fields for E2E encrypted messages
      encryptedContent: msg.encryptedContent || undefined,
      iv: msg.iv || undefined,
      encryptedAESKey: msg.encryptedAESKey || undefined,
      aesKey: msg.aesKey || undefined,
      isEncrypted: msg.isEncrypted
    }));
    
    res.status(200).json({ messages: processedMessages.reverse() });
  } catch (error) {
    console.error("Error getting messages:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Mark messages as read
 * PUT /chat/messages/read/:conversationId
 */
export const markMessagesAsRead = async (req: Request, res: Response) => {
  const { conversationId } = req.params;
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  try {
    // Verify user is part of conversation
    const conversation = await prisma.conversation.findUnique({
      where: { id: parseInt(conversationId) }
    });
    
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found" });
    }
    
    if (conversation.user1Id !== req.user.id && conversation.user2Id !== req.user.id) {
      return res.status(403).json({ message: "Not authorized" });
    }
    
    // Mark all messages from the other user as read
    await prisma.message.updateMany({
      where: {
        conversationId: parseInt(conversationId),
        senderId: { not: req.user.id },
        isRead: false
      },
      data: { isRead: true }
    });
    
    // Emit socket event to the other user (sender) so they know their messages were read
    const otherUserId = conversation.user1Id === req.user.id ? conversation.user2Id : conversation.user1Id;
    io.to(String(otherUserId)).emit('messages-read', {
      conversationId: parseInt(conversationId),
      readByUserId: req.user.id
    });
    
    res.status(200).json({ message: "Messages marked as read" });
  } catch (error) {
    console.error("Error marking messages as read:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Share product with friend
 * POST /chat/share-product
 */
export const shareProduct = async (req: Request, res: Response) => {
  const { conversationId, productId, message: customMessage } = req.body;
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  if (!Number.isSafeInteger(conversationId) || conversationId <= 0 || !Number.isSafeInteger(productId) || productId <= 0) {
    return res.status(400).json({ message: "conversationId and productId are required" });
  }
  
  const note = typeof customMessage === 'string' ? customMessage.trim() : '';
  if (note.length > 500) return res.status(400).json({ message: "Product note is limited to 500 characters" });

  try {
    // Verify product exists
    const product = await prisma.clothes.findUnique({
      where: { id: productId },
      select: { id: true, name: true }
    });
    
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }
    
    // Verify user is part of conversation
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId }
    });
    
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found" });
    }
    
    if (conversation.user1Id !== req.user.id && conversation.user2Id !== req.user.id) {
      return res.status(403).json({ message: "Not authorized" });
    }
    
    const include = {
        sender: {
          select: { 
            id: true, 
            name: true, 
            avatar: { 
              select: { id: true, name: true, url: true } 
            } 
          }
        },
        product: {
          select: {
            id: true,
            name: true,
            price: true,
            description: true,
            mainImg: {
              select: { id: true, name: true, url: true }
            }
          }
        }
      };
    // Legacy shares stored the note on the card; new shares save both records atomically before emitting events.
    const [card, noteMessage] = await prisma.$transaction(async tx => {
      const shared = { conversationId, senderId: req.user!.id, messageType: 'PRODUCT' as const, isEncrypted: false };
      const card = await tx.message.create({
        data: { ...shared, productId },
        include,
      });
      const noteMessage = note ? await tx.message.create({
        data: { ...shared, content: stringToBinary(note) },
        include,
      }) : null;
      await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
      return [card, noteMessage] as const;
    });

    const receiverId = conversation.user1Id === req.user.id ? conversation.user2Id : conversation.user1Id;
    const messages = (noteMessage ? [card, noteMessage] : [card]).map(message => ({
      ...message,
      content: message.content ? binaryToString(message.content) : null,
    }));
    for (const message of messages) {
      io.to(String(receiverId)).to(String(req.user.id)).emit('new-message', { conversationId, message });
    }
    const [messageData] = messages;

    res.status(201).json({ message: "Product shared", data: messageData, messages });
  } catch (error) {
    console.error("Error sharing product:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Get another user's public key for E2E encryption
 * POST /chat/public-key
 * Body: { otherUserId: number }
 */
export const getUserPublicKey = async (req: Request, res: Response) => {
  const otherUserId = parseInt(req.params.otherUserId, 10);
  
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  if (!otherUserId) {
    return res.status(400).json({ message: "otherUserId is required" });
  }
  
  try {
    // Verify they are friends first (security)
    const friendship = await prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId: req.user.id, addresseeId: otherUserId, status: 'ACCEPTED' },
          { requesterId: otherUserId, addresseeId: req.user.id, status: 'ACCEPTED' }
        ]
      }
    });
    
    if (!friendship) {
      return res.status(403).json({ 
        message: "Can only get public keys of friends" 
      });
    }
    
    // Check cache first
    const cacheKey = `user:${otherUserId}:publicKey`;
    const cached = await getCache(cacheKey);
    
    if (cached) {
      return res.status(200).json(cached);
    }
    
    // Get from database
    const user = await prisma.user.findUnique({
      where: { id: otherUserId },
      select: { 
        id: true, 
        name: true,
        publicKey: true,
        publicKeyUpdatedAt: true
      }
    });
    
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    
    if (!user.publicKey) {
      return res.status(404).json({ 
        message: "User has not set up encryption keys yet",
        requiresSetup: true
      });
    }
    
    const response = {
      userId: user.id,
      name: user.name,
      publicKey: user.publicKey,
      lastUpdated: user.publicKeyUpdatedAt
    };
    
    // Cache for 1 hour
    await setCache(cacheKey, response, 3600);
    
    res.status(200).json(response);
  } catch (error) {
    console.error("Error getting public key:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Set/Update user's own public key and encrypted private key backup
 * POST /chat/setup-encryption
 * Body: { publicKey: string, encryptedPrivateKey: string, privateKeyIV: string, deviceId: string }
 */
export const setupEncryption = async (req: Request,res: Response) => {
  if(!req.user) return res.status(401).json({message:'User not authenticated'});
  const {publicKey,encryptedPrivateKey,privateKeyIV,masterKeyWrappedByPin,pinWrapIV,recoveryCodeWraps,deviceId}=req.body;
  if([publicKey,encryptedPrivateKey,privateKeyIV,masterKeyWrappedByPin,pinWrapIV].some(v=>typeof v!=='string'||!v.length)||!Array.isArray(recoveryCodeWraps)||recoveryCodeWraps.length!==10||recoveryCodeWraps.some(w=>!w||typeof w.code!=='string'||typeof w.wrappedMasterKey!=='string'||typeof w.wrapIV!=='string'||!w.wrappedMasterKey||!w.wrapIV)||new Set(recoveryCodeWraps.map(w=>w.code)).size!==10) return res.status(400).json({message:'Complete key backup and ten unique recovery wraps are required'});
  try {
    const {hashRecoveryCode}=await import('../utils/crypto');
    await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM User WHERE id = ${req.user!.id} FOR UPDATE`;
      const user=await tx.user.findUniqueOrThrow({where:{id:req.user!.id}});
      if(user.publicKey && user.publicKey!==publicKey) throw Object.assign(new Error('Existing keys must be unlocked or recovered before replacement'),{status:409});
      const devices=Array.isArray(user.publicKeyDevices)?user.publicKeyDevices as any[]:[];
      const name=typeof deviceId==='string'?deviceId.slice(0,255):'Unknown device';
      await tx.user.update({where:{id:user.id},data:{publicKey,encryptedPrivateKey,privateKeyIV,masterKeyWrappedByPin,pinWrapIV,publicKeyDevices:devices.some(d=>d?.name===name)?devices:[...devices,{name,userAgent:req.headers['user-agent']||'Unknown',addedAt:new Date().toISOString(),lastUsedAt:new Date().toISOString()}],publicKeyUpdatedAt:new Date()}});
      await tx.recoveryCodeWrap.deleteMany({where:{userId:user.id}});
      await tx.recoveryCodeWrap.createMany({data:recoveryCodeWraps.map(w=>({userId:user.id,codeHash:hashRecoveryCode(w.code),wrappedMasterKey:w.wrappedMasterKey,wrapIV:w.wrapIV}))});
    });
    await delCache(`user:${req.user.id}:publicKey`);
    return res.json({message:'Encryption keys updated successfully',recoveryCodesStored:10});
  }catch(error:any){return res.status(error.status||500).json({message:error.status?error.message:'Could not save the Chat key backup'});}
};

/**
 * Get user's encrypted private key backup from server
 * GET /chat/encrypted-keys
 */
export const getEncryptedKeys = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        encryptedPrivateKey: true,
        privateKeyIV: true,
        publicKey: true,
        masterKeyWrappedByPin: true,
        pinWrapIV: true,
        publicKeyDevices: true,
        publicKeyUpdatedAt: true
      }
    });
    
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    
    if (!user.encryptedPrivateKey || !user.privateKeyIV) {
      return res.status(404).json({ 
        message: "No encrypted keys found on server",
        requiresSetup: true
      });
    }

    // Get unused recovery code wraps
    const recoveryWraps = await prisma.recoveryCodeWrap.findMany({
      where: {
        userId: req.user.id,
        isUsed: false
      },
      select: {
        codeHash: true,
        wrappedMasterKey: true,
        wrapIV: true
      }
    });
    
    res.status(200).json({
      encryptedPrivateKey: user.encryptedPrivateKey,
      privateKeyIV: user.privateKeyIV,
      publicKey: user.publicKey,
      masterKeyWrappedByPin: user.masterKeyWrappedByPin,
      pinWrapIV: user.pinWrapIV,
      recoveryCodeWraps: recoveryWraps, // Frontend will match by trying each code
      devices: user.publicKeyDevices || [],
      lastUpdated: user.publicKeyUpdatedAt
    });
  } catch (error) {
    console.error("Error getting encrypted keys:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * Use a recovery code to mark it as used
 * POST /chat/use-recovery-code
 * Body: { recoveryCode: string }
 */
export const useRecoveryCode = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  const { recoveryCode } = req.body;
  
  if (!recoveryCode) {
    return res.status(400).json({ message: "Recovery code is required" });
  }
  
  try {
    const { hashRecoveryCode } = await import('../utils/crypto');
    const codeHash = hashRecoveryCode(recoveryCode);
    
    // Find and mark recovery code as used
    const result = await prisma.recoveryCodeWrap.updateMany({
      where: {
        userId: req.user.id,
        codeHash: codeHash,
        isUsed: false
      },
      data: {
        isUsed: true,
        usedAt: new Date()
      }
    });
    
    if (result.count === 0) {
      return res.status(404).json({ 
        message: "Recovery code not found or already used" 
      });
    }
    
    res.status(200).json({
      message: "Recovery code marked as used successfully",
      usedAt: new Date()
    });
  } catch (error) {
    console.error("Error using recovery code:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};


export const uploadChatImage = async(req:Request,res:Response) => {
  if(!req.user) return res.status(401).json({message:'User not authenticated'});
  const file=req.file;
  if(!file || file.size>5*1024*1024) return res.status(400).json({message:'Choose an image up to 5 MB'});
  const b=file.buffer;
  const valid=(file.mimetype==='image/png'&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))||(file.mimetype==='image/jpeg'&&b[0]===255&&b[1]===216)||(file.mimetype==='image/gif'&&b.subarray(0,4).toString()==='GIF8')||(file.mimetype==='image/webp'&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP');
  if(!valid) return res.status(400).json({message:'Supported images: PNG, JPEG, GIF or WebP'});
  try {const ext=file.mimetype.split('/')[1];const imageUrl=await uploadToFirebase({...file,originalname:`chat-${req.user.id}-${Date.now()}.${ext}`},true);return res.status(201).json({imageUrl});}
  catch{return res.status(503).json({message:'Image upload is unavailable. Please retry.'});}
};
