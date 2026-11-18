import { Request, Response } from "express";
import { prisma } from ".."; 
import { State } from "@prisma/client";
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

export const updateCart = async (req: Request, res: Response) => {
  const { id } = req.params;
  const { userId } = req.body;

  try {
    const cart = await prisma.cart.update({
      where: { id: parseInt(id) },
      data: { userId },
    });

    res.status(200).json({ cart });
  } catch (error) {
    console.error("Error updating cart:", error);
    res.status(500).json({ message: "Internal server error" });
  }
}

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
      const cart = await tx.cart.findUnique({ where: { id: cartId }, include: { items: { include: CART_ITEM_INCLUDE, orderBy: { sizeId: 'asc' } } } });
      if (!cart || cart.userId !== userId) fail(404, 'Cart not found');
      if (cart!.state !== State.PENDING) fail(409, 'This cart has already been submitted');
      if (!cart!.items.length) fail(400, 'Cannot place order with empty cart');
      if (cart!.items.some(item => item.fulfillmentMethod === 'ship') && !address) fail(400, 'A delivery address is required');
      // Claim the cart inside the same transaction; retries cannot create a second order.
      const claim = await tx.cart.updateMany({ where: { id: cartId, userId, state: State.PENDING }, data: { state: State.ORDERED } });
      if (claim.count !== 1) fail(409, 'This cart has already been submitted');
      let subtotal = 0;
      for (const item of cart!.items) {
        if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.Size.clothesId !== item.ClothesId ||
          !['ship', 'pickup'].includes(item.fulfillmentMethod)) fail(400, 'Invalid cart item');
        subtotal += item.Clothes.price * item.quantity;
      }
      let discounted = subtotal;
      if (couponCode) {
        const coupon = await tx.coupon.findUnique({ where: { couponCode } });
        if (!coupon || !coupon.isActive || coupon.expiryDate <= new Date() || coupon.stock <= 0 ||
          coupon.discount <= 0 || coupon.discount > 100) fail(400, 'Voucher is no longer available');
        const percentage = coupon!.discount < 1 ? coupon!.discount * 100 : coupon!.discount;
        discounted = subtotal * (100 - percentage) / 100;
        const used = await tx.coupon.updateMany({ where: { id: coupon!.id, stock: { gt: 0 }, isActive: true }, data: { stock: { decrement: 1 } } });
        if (used.count !== 1) fail(409, 'Voucher is no longer available');
      }
      const owner = await tx.user.findUnique({ where: { id: userId }, select: { points: true } });
      if (!owner || pointsUsed > owner.points || pointsUsed > calcMaxRedeemablePoints(discounted)) fail(400, 'Invalid points amount');
      const transaction = await tx.transaction.create({ data: {
        userId, amount: Math.round(discounted - pointsUsed), method: 'COD', couponCode: couponCode || null,
      } });
      if (pointsUsed > 0) await spendPointsTx(tx, { userId, transactionId: transaction.id, pointsToUse: pointsUsed });
      for (const item of cart!.items) {
        const pickup = item.fulfillmentMethod === 'pickup';
        if (pickup && !item.pickupBranchId) fail(400, 'Select a pickup store');
        const stocks = await tx.stock.findMany({ where: { sizeId: item.sizeId, quantity: { gt: 0 },
          branch: { isActive: true, ...(pickup ? { id: item.pickupBranchId!, code: { not: 'ONLINE-WH' } } : {}) },
        }, include: { branch: true }, orderBy: { branchId: 'asc' } });
        stocks.sort((a, b) => {
          const rank = (stock: typeof a) => stock.branchId === item.sourceBranchId ? 0 : stock.branch.code === 'ONLINE-WH' ? 1 : 2;
          return rank(a) - rank(b);
        });
        if (stocks.reduce((sum, stock) => sum + stock.quantity, 0) < item.quantity) fail(409, 'Not enough stock at the selected location');
        const reserved = await tx.size.updateMany({ where: { id: item.sizeId, quantity: { gte: item.quantity } }, data: { quantity: { decrement: item.quantity } } });
        if (reserved.count !== 1) fail(409, 'This size is no longer available');
        let remaining = item.quantity;
        for (const stock of stocks) {
          if (!remaining) break;
          const quantity = Math.min(stock.quantity, remaining);
          const changed = await tx.stock.updateMany({ where: { id: stock.id, quantity: { gte: quantity } }, data: { quantity: { decrement: quantity } } });
          if (changed.count !== 1) fail(409, 'Stock changed; please try again');
          await tx.transactionDetail.create({ data: {
            transactionId: transaction.id, clothesId: item.ClothesId, sizeId: item.sizeId,
            quantity, price: item.Clothes.price,
            shipping: { create: { userId, address: pickup ? stock.branch.address : address,
              branchId: stock.branchId, type: pickup ? 'PICKUP' : 'SHIP', State: State.ORDERED } },
          } });
          remaining -= quantity;
        }
      }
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
    await prisma.cartItem.deleteMany({
      where: { cartId: cart.id },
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


export const addCartItemToCart = async (req: Request, res: Response) => {
  const { 
    cartItemId, 
    cakeId, 
    quantity = 1, 
    sizeId,
    fulfillmentMethod = 'ship',
    sourceBranchId,
    pickupBranchId,
    needsTransfer = false,
    estimatedDate,
    allocationNote
  } = req.body;
  
  // Validation
  if (!cakeId) return res.status(400).json({ message: "cakeId is required" });
  if (!sizeId) return res.status(400).json({ message: "sizeId is required" });
  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  if (fulfillmentMethod === 'pickup' && !pickupBranchId) {
    return res.status(400).json({ message: "pickupBranchId is required for pickup fulfillment" });
  }

  const userId = req.user.id;

  try {
    // Verify product exists
    const clothes = await prisma.clothes.findUnique({ where: { id: cakeId } });
    if (!clothes) return res.status(404).json({ message: "Clothes not found" });

    // Verify branches exist if provided
    if (sourceBranchId) {
      const branch = await prisma.branch.findUnique({ where: { id: sourceBranchId } });
      if (!branch) return res.status(404).json({ message: "Source branch not found" });
    }
    if (pickupBranchId) {
      const branch = await prisma.branch.findUnique({ where: { id: pickupBranchId } });
      if (!branch) return res.status(404).json({ message: "Pickup branch not found" });
    }

    // Find or create user's pending cart
    let cart = await prisma.cart.findFirst({ 
      where: { userId, state: State.PENDING } 
    });
    if (!cart) {
      cart = await prisma.cart.create({ data: { userId } });
    }

    // Prepare fulfillment data
    const fulfillmentData = {
      fulfillmentMethod,
      sourceBranchId: sourceBranchId || null,
      pickupBranchId: pickupBranchId || null,
      needsTransfer,
      estimatedDate: estimatedDate ? new Date(estimatedDate) : null,
      allocationNote: allocationNote || null,
    };

    const itemData = {
      quantity, 
      totalprice: clothes.price * quantity,
      ...fulfillmentData
    };

    // Update existing cart item
    if (cartItemId) {
      const cartItem = await prisma.cartItem.findUnique({ where: { id: cartItemId } });
      if (!cartItem || cartItem.cartId !== cart.id) {
        return res.status(404).json({ message: "Cart item not found or does not belong to your cart" });
      }
      
      const updatedItem = await prisma.cartItem.update({
        where: { id: cartItemId },
        data: itemData,
        include: CART_ITEM_INCLUDE,
      });
      
      return res.status(200).json({ message: "Cart item updated", data: updatedItem });
    }

    // Check for existing cart item with same details
    const existingCartItems = await prisma.cartItem.findMany({
      where: { 
        cartId: cart.id, 
        ClothesId: cakeId, 
        sizeId,
      },
    });
    
    // Find exact match (same fulfillment details)
    const existingItem = existingCartItems.find(item => {
      const i = item as any;
      return (
        i.fulfillmentMethod === fulfillmentMethod &&
        i.sourceBranchId === (sourceBranchId || null) &&
        i.pickupBranchId === (pickupBranchId || null)
      );
    });
    
    if (existingItem) {
      // Increment existing item
      const updatedItem = await prisma.cartItem.update({
        where: { id: existingItem.id },
        data: {
          quantity: existingItem.quantity + 1,
          totalprice: clothes.price * (existingItem.quantity + 1),
          ...fulfillmentData
        },
        include: CART_ITEM_INCLUDE,
      });
      
      return res.status(200).json({ message: "Cart item quantity updated", data: updatedItem });
    }
    
    // Create new cart item
    const newItem = await prisma.cartItem.create({
      data: { 
        cartId: cart.id, 
        ClothesId: cakeId, 
        sizeId,
        ...itemData
      },
      include: CART_ITEM_INCLUDE,
    });
    
    return res.status(201).json({ message: "Item added to cart", data: newItem });
    
  } catch (error) {
    console.error("Error adding to cart:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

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

export const updateCartItemInCart = async (req: Request, res: Response) => {
  const { 
    cartItemId, 
    quantity,
    fulfillmentMethod,
    sourceBranchId,
    pickupBranchId,
    needsTransfer,
    estimatedDate,
    allocationNote
  } = req.body;

  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  if (!cartItemId) return res.status(400).json({ message: "cartItemId is required" });

  const userId = req.user.id;

  try {
    // Find user's pending cart
    const cart = await prisma.cart.findFirst({ 
      where: { userId, state: "PENDING" },
      include: { items: true } 
    });

    if (!cart) return res.status(404).json({ message: "Cart not found" });

    // Verify cart item exists and belongs to user's cart
    const cartItem = await prisma.cartItem.findFirst({
      where: { id: cartItemId, cartId: cart.id },
      include: { Clothes: true },
    });

    if (!cartItem) return res.status(404).json({ message: "Cart item not found" });

    // Prepare update data
    const updateData: any = {};
    
    if (quantity !== undefined) {
      updateData.quantity = quantity;
      updateData.totalprice = cartItem.Clothes.price * quantity;
    }
    
    if (fulfillmentMethod !== undefined) updateData.fulfillmentMethod = fulfillmentMethod;
    if (sourceBranchId !== undefined) updateData.sourceBranchId = sourceBranchId || null;
    if (pickupBranchId !== undefined) updateData.pickupBranchId = pickupBranchId || null;
    if (needsTransfer !== undefined) updateData.needsTransfer = needsTransfer;
    if (estimatedDate !== undefined) updateData.estimatedDate = estimatedDate ? new Date(estimatedDate) : null;
    if (allocationNote !== undefined) updateData.allocationNote = allocationNote || null;

    // Update cart item
    const updatedCartItem = await prisma.cartItem.update({
      where: { id: cartItemId },
      data: updateData,
      include: CART_ITEM_INCLUDE,
    });

    res.status(200).json({ message: "Cart item updated", cartItem: updatedCartItem });
  } catch (error) {
    console.error("Error updating cart item:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

export const deleteCartItemFromCart = async (req: Request, res: Response) => {
  const { cartItemId } = req.body;
  if (!cartItemId) return res.status(400).json({ message: "cartItemId is required" });

  if (!req.user) return res.status(401).json({ message: "User not authenticated" });
  const userId = req.user.id;

  try {
    // Find the user's current "PENDING" cart
    const cart = await prisma.cart.findFirst({ 
      where: { userId, state: "PENDING" },
      include: { items: true },
    });

    if (!cart) return res.status(404).json({ message: "Cart not found" });

    // Delete the CartItem by its id directly
    const cartItem = await prisma.cartItem.findUnique({ where: { id: cartItemId } });
    if (!cartItem || cartItem.cartId !== cart.id) return res.status(404).json({ message: "Cart item not found" });
    await prisma.cartItem.delete({ where: { id: cartItemId } });
    res.status(200).json({ message: "Cart item deleted successfully" });
  } catch (error) {
    console.error("Error deleting cart item:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};
