import { snapshotRefunds } from '../services/refund.services';
import { assertCartFlow } from '../services/fulfillmentPolicy.services';
import { Request, Response } from "express";
import { prisma } from ".."; 
import { State } from "@prisma/client";
import { validateCoupon, consumeCoupon } from "../services/coupon.services";
import { guardCartMutation, reserveCart, consumeReservations, cleanupReservations } from "../services/reservation.services";
import { spendPointsTx, calcMaxRedeemablePoints } from "./points.controller";
const CART_ITEM_INCLUDE = {
  Clothes: { include: { mainImg: true } },
  Size: true,
  sourceBranch: {
    select: {
      id: true,
      code: true,
      name: true,
      address: true,
      phone: true,
    }
  },
  pickupBranch: {
    select: {
      id: true,
      code: true,
      name: true,
      address: true,
      phone: true,
    }
  }
} as const;
export const getCart = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });

  try {
    await cleanupReservations(prisma);
    let carts;

    if (req.user.role === "ADMIN") {
      // Admin can see all carts
      carts = await prisma.cart.findMany({
        include: {
          items: {
            include: CART_ITEM_INCLUDE,
          },
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            }
          }
        },
      });
    } else {
      // Regular users only see their own PENDING cart
      carts = await prisma.cart.findMany({
        where: { userId: req.user.id, state: "PENDING" },
        include: {
          items: {
            include: CART_ITEM_INCLUDE,
          },
        },
      });
    }

    res.status(200).json({ carts });
  } catch (error) {
    console.error("Error getting carts:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};


export const getCartById = async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    const cart = await prisma.cart.findUnique({
      where: { id: parseInt(id) },
      include: {
          items: {
            include: CART_ITEM_INCLUDE,
          },
        },
    });

    if (!cart) {
      return res.status(404).json({ message: "Cart not found" });
    }

    res.status(200).json({ cart });
  } catch (error) {
    console.error("Error getting cart:", error);
    res.status(500).json({ message: "Internal server error" });
  }
}

export const createCart = async (req: Request, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ message: "User not authenticated" });
  }
  try {
    // Check if user already has a PENDING cart
    const existingCart = await prisma.cart.findFirst({
      where: { userId: req.user.id, state: "PENDING" },
    });
    if (existingCart) {
      return res.status(200).json({ cart: existingCart, message: "Cart already exists for user" });
    }
    const cart = await prisma.cart.create({
      data: {
        userId: req.user.id,
      },
    });
    res.status(201).json({ cart });
  } catch (error) {
    console.error("Error creating cart:", error);
    res.status(500).json({ message: "Internal server error" });
  }
}

// Cart ownership is immutable; changing it would transfer another user's holds.
export const updateCart = (_req: Request, res: Response) => res.status(410).json({ message: 'Cart ownership cannot be changed' });

// COD: record the order and reserve stock without claiming payment or delivery completion.
export const placeOrder = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: 'User not authenticated' });
  const cartId = Number(req.params.id);
  const address = typeof req.body.address === 'string' ? req.body.address.trim() : '';
  const couponCode = typeof req.body.couponCode === 'string' ? req.body.couponCode.trim() : '';
  const pointsUsed = req.body.pointsUsed ?? 0;
  if (!Number.isSafeInteger(cartId) || cartId <= 0 || !Number.isSafeInteger(pointsUsed) || pointsUsed < 0 || address.length > 1024) {
    return res.status(400).json({ message: 'Invalid order details' });
  }
  const userId = req.user.id;
  const fail = (status: number, message: string): never => { throw Object.assign(new Error(message), { status }); };
  try {
    const order = await prisma.$transaction(async tx => {
      await guardCartMutation(tx, cartId);
      const cart = await tx.cart.findUnique({ where: { id: cartId }, include: { items: { include: CART_ITEM_INCLUDE, orderBy: { sizeId: 'asc' } } } });
      if (!cart || cart.userId !== userId) fail(404, 'Cart not found');
      if (cart!.state !== State.PENDING) fail(409, 'This cart has already been submitted');
      if (!cart!.items.length) fail(400, 'Cannot place order with empty cart');
      assertCartFlow(cart!.items, 'COD');
      if (cart!.items.some(item => item.fulfillmentMethod === 'ship') && !address) fail(400, 'A delivery address is required');
      let subtotal = 0;
      for (const item of cart!.items) {
        if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.Size.clothesId !== item.ClothesId ||
          !['ship', 'pickup'].includes(item.fulfillmentMethod)) fail(400, 'Invalid cart item');
        subtotal += item.Clothes.price * item.quantity;
      }
      let discounted = subtotal;
      if (couponCode) {
        const result = await validateCoupon(tx, userId, couponCode, subtotal);
        discounted = subtotal - result.discountAmount;
      }
      const owner = await tx.user.findUnique({ where: { id: userId }, select: { points: true } });
      if (!owner || pointsUsed > owner.points || pointsUsed > calcMaxRedeemablePoints(discounted)) fail(400, 'Invalid points amount');
      await reserveCart(tx, cartId);
      // Claim the cart inside the same transaction; retries cannot create a second order.
      const claim = await tx.cart.updateMany({ where: { id: cartId, userId, state: State.PENDING }, data: { state: State.ORDERED } });
      if (claim.count !== 1) fail(409, 'This cart has already been submitted');
      const transaction = await tx.transaction.create({ data: {
        userId, fulfillmentPolicyVersion: 1, paymentStatus: 'PAYMENT_DUE', subtotal, voucherDiscount: subtotal - discounted, pointsUsed, amount: Math.round(discounted - pointsUsed), method: 'COD', couponCode: couponCode || null,
      } });
      if (pointsUsed > 0) await spendPointsTx(tx, { userId, transactionId: transaction.id, pointsToUse: pointsUsed });
      if (couponCode) await consumeCoupon(tx, userId, couponCode, transaction.id, subtotal);
      const reservations = await consumeReservations(tx, cartId);
      for (const item of cart!.items) {
        const pickup = item.fulfillmentMethod === 'pickup';
        if (pickup && !item.pickupBranchId) fail(400, 'Select a pickup store');
        let remaining = item.quantity;
        for (const hold of reservations.filter(h => h.cartItemId === item.id)) {
          const stock = await tx.stock.findUniqueOrThrow({ where: { id: hold.stockId }, include: { branch: true } });
          const quantity = hold.quantity;
          await tx.transactionDetail.create({ data: {
            transactionId: transaction.id, clothesId: item.ClothesId, sizeId: item.sizeId,
            quantity, price: item.Clothes.price,
            shipping: { create: { userId, address: pickup ? stock.branch.address : address,
              branchId: stock.branchId, type: pickup ? 'PICKUP' : 'SHIP', State: State.ORDERED } },
          } });
          remaining -= quantity;
        }
      }
      await snapshotRefunds(tx, transaction.id);
      await tx.notice.create({ data: { title: 'Your order has been placed', subtitle: `Order #${transaction.id}`,
        content: 'Your COD order was confirmed. Payment is due on receipt.',
        pages: ['profile'], state: true, userId } });
      // COD is unpaid: do not award points or mark items as owned/received here.
      return { id: transaction.id, amount: transaction.amount, method: 'COD', state: State.ORDERED };
    }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
    return res.status(201).json({ message: 'Order received. Payment is due on receipt.', order });
  } catch (error: any) {
    if (error.code === 'P2034') return res.status(409).json({ message: 'Stock changed; please try again' });
    return res.status(error.status || 500).json({ message: error.status ? error.message : 'Could not place order' });
  }
};

export const deleteCart = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  
  const userId = req.user.id;

  try {
    // Find the user's current "PENDING" cart
    const cart = await prisma.cart.findFirst({
      where: { userId, state: "PENDING" },
      include: { items: true },
    });

    if (!cart) return res.status(404).json({ message: "Cart not found" });

    // Delete all cart items
    await prisma.$transaction(async tx => {
      await guardCartMutation(tx, cart.id);
      await tx.stockReservation.updateMany({ where: { cartId: cart.id, status: 'ACTIVE' }, data: { status: 'RELEASED' } });
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    });

    // Optionally, update cart state to "EMPTY" or delete the cart if desired
    // await prisma.cart.update({
    //   where: { id: cart.id },
    //   data: { state: "EMPTY" }
    // });

    // If you want to delete the cart entirely
    // await prisma.cart.delete({
    //   where: { id: cart.id },
    // });

    res.status(200).json({ message: "Cart deleted successfully" });
  } catch (error) {
    console.error("Error deleting cart:", error);
    res.status(500).json({ message: "Internal server error" });
  }
}


// Legacy handlers wrote cartItem.create/update/delete directly. Keep all writers
// in this transaction so owner checks, payment locks and stock holds stay together.
async function mutateItem(req: Request, res: Response, mode: 'add' | 'update' | 'delete') {
  if (!req.user) return res.status(401).json({ message: 'User not authenticated' });
  try {
    await cleanupReservations(prisma);
    const result = await prisma.$transaction(async tx => {
      let cart = await tx.cart.findFirst({ where: { userId: req.user!.id, state: 'PENDING' } });
      if (!cart && mode === 'add') cart = await tx.cart.create({ data: { userId: req.user!.id } });
      if (!cart) throw Object.assign(new Error('Cart not found'), { status: 404 });
      await guardCartMutation(tx, cart.id);
      const body = req.body;
      const id = Number(body.cartItemId);
      let item = id ? await tx.cartItem.findFirst({ where: { id, cartId: cart.id } }) : null;
      if ((mode !== 'add' || id) && !item) throw Object.assign(new Error('Cart item not found'), { status: 404 });
      if (mode === 'delete') {
        await tx.cartItem.delete({ where: { id: item!.id } });
        await tx.stockReservation.updateMany({ where: { cartItemId: item!.id, status: 'ACTIVE' }, data: { status: 'RELEASED' } });
        return null;
      }
      const clothesId = item?.ClothesId || Number(body.cakeId);
      const sizeId = item?.sizeId || Number(body.sizeId);
      const clothes = await tx.clothes.findUnique({ where: { id: clothesId } });
      if (!clothes || !Number.isSafeInteger(sizeId)) throw Object.assign(new Error('Invalid product or size'), { status: 400 });
      const method = body.fulfillmentMethod ?? item?.fulfillmentMethod ?? 'ship';
      const warehouse = method === 'ship' ? await tx.branch.findFirst({where:{code:'ONLINE-WH',isActive:true}}) : null;
      if (method === 'ship' && !warehouse) throw Object.assign(new Error('Online warehouse is unavailable. Please choose Pickup.'), {status:409});
      const source = method === 'ship' ? warehouse!.id : null;
      const pickup = body.pickupBranchId !== undefined ? body.pickupBranchId || null : item?.pickupBranchId || null;
      const otherItems = await tx.cartItem.findMany({where:{cartId:cart.id,...(item?{id:{not:item.id}}:{})}});
      assertCartFlow([...otherItems,{fulfillmentMethod:method,pickupBranchId:method==='pickup'?pickup:null}]);
      if (!item && mode === 'add') item = await tx.cartItem.findFirst({ where: { cartId: cart.id, ClothesId: clothesId, sizeId, fulfillmentMethod: method, sourceBranchId: source, pickupBranchId: pickup } });
      const quantity = mode === 'add' && !id ? (item?.quantity || 0) + (body.quantity ?? 1) : body.quantity ?? item?.quantity;
      if (!Number.isSafeInteger(quantity) || quantity <= 0) throw Object.assign(new Error('Invalid quantity'), { status: 400 });
      const data = { quantity, totalprice: clothes.price * quantity, fulfillmentMethod: method,
        sourceBranchId: source, pickupBranchId: method === 'pickup' ? pickup : null, needsTransfer: false,
        allocationNote: body.allocationNote ?? item?.allocationNote ?? null,
        estimatedDate: body.estimatedDate ? new Date(body.estimatedDate) : item?.estimatedDate ?? null };
      const changed = item ? await tx.cartItem.update({ where: { id: item.id }, data, include: CART_ITEM_INCLUDE })
        : await tx.cartItem.create({ data: { cartId: cart.id, ClothesId: clothesId, sizeId, ...data }, include: CART_ITEM_INCLUDE });
      await reserveCart(tx, cart.id);
      return changed;
    }, { isolationLevel: 'Serializable', timeout: 15000 });
    return res.status(mode === 'add' ? 201 : 200).json({ message: 'Cart updated', data: result, cartItem: result });
  } catch (error: any) {
    return res.status(error.code === 'P2034' ? 409 : error.status || 400).json({ message: error.code === 'P2034' ? 'Stock changed. Please retry.' : error.message || 'Could not update cart' });
  }
}
export const addCartItemToCart = (req: Request, res: Response) => mutateItem(req, res, 'add');

export const viewCartItemInCart = async (req: Request, res: Response) => {
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });

  const userId = req.user.id;

  try {
    // Find user's pending cart
    const cart = await prisma.cart.findFirst({ 
      where: { userId, state: State.PENDING } 
    });
    
    if (!cart) {
      return res.status(404).json({ message: "Cart not found" });
    }
    
    const cartItems = await prisma.cartItem.findMany({
      where: { cartId: cart.id },
      include: CART_ITEM_INCLUDE
    });
    
    return res.status(200).json({ cartItems });
  } catch (error) {
    console.error("Error getting cart items:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

export const updateCartItemInCart = (req: Request, res: Response) => mutateItem(req, res, 'update');
export const deleteCartItemFromCart = (req: Request, res: Response) => mutateItem(req, res, 'delete');
