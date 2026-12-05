import { prisma } from './index';

import { Server } from "socket.io";
import { Server as HttpServer } from "http";
import jwt from 'jsonwebtoken';
import { CORS_ORIGINS, JWT_SECRET } from './configs';

let io: Server;

// Helper: get userId from handshake query (or token if you want to add JWT auth)
function getUserIdFromSocket(socket: any): string | undefined {
  // Example: client connects with ws://.../?userId=123
  // Previous unauthenticated room selection: socket.handshake.query.userId.
  return socket.data.userId;
}

export function initSocket(server: HttpServer) {
  io = new Server(server, {
    // Previous unrestricted setting: cors: { origin: "*" }.
    cors: { origin: CORS_ORIGINS },
  });
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string' || !JWT_SECRET) throw new Error('Unauthorized');
      const payload = jwt.verify(token, JWT_SECRET);
      if (typeof payload === 'string' || !Number.isSafeInteger(payload.id) || payload.id <= 0) {
        throw new Error('Unauthorized');
      }
      const user=await prisma.user.findUnique({where:{id:payload.id},select:{isVerified:true}});
      if(!user?.isVerified) throw new Error('Unauthorized');
      socket.data.userId = String(payload.id);
      next();
    } catch { next(new Error('Unauthorized')); }
  });
  io.on("connection", (socket) => {
    const userId = getUserIdFromSocket(socket);
    if (userId) {
      socket.join(userId); // Join a room named after the userId
      console.log(`Socket ${socket.id} joined room for user ${userId}`);
    } else {
      console.log("Socket connected without userId:", socket.id);
    }
    
    // Handle typing indicator
    socket.on('typing', async (data: { conversationId: number; receiverId: number; isTyping: boolean }) => {
      if(!Number.isSafeInteger(data.conversationId)||!Number.isSafeInteger(data.receiverId)) return;
      const conversation=await prisma.conversation.findUnique({where:{id:data.conversationId}}).catch(()=>null);
      if(!conversation || !((conversation.user1Id===Number(userId)&&conversation.user2Id===data.receiverId)||(conversation.user2Id===Number(userId)&&conversation.user1Id===data.receiverId))) return;
      io.to(String(data.receiverId)).emit('user-typing', {
        conversationId: data.conversationId,
        userId: userId,
        isTyping: data.isTyping
      });
    });
    
    // Handle disconnection
    socket.on('disconnect', () => {
      console.log(`Socket ${socket.id} disconnected`);
    });
  });
  return io;
}

export function getIO() {
  if (!io) throw new Error("Socket.io not initialized");
  return io;
}
