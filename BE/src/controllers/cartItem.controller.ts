import { Request, Response } from "express";
import { prisma } from ".."; 
import { State } from "@prisma/client";
import { createCart } from "./cart.controller";

export const getCartItem = async (req: Request, res: Response) => {
  try {
    const cartItem = await prisma.cartItem.findMany({
      include: {
        Clothes: true,
        cart: true
      },
    });

    res.status(200).json({ cartItem });
  } catch (error) {
    console.error("Error getting cart item:", error);
    res.status(500).json({ message: "Internal server error" });
  }
}

export const getCartItemById = async (req: Request, res: Response) => {
    const { id } = req.params;
    
    try {
        const cartItem = await prisma.cartItem.findUnique({
        where: { id: parseInt(id) },
        include: {
            Clothes: true,
            cart: true
        },
        });
    
        if (!cartItem) {
        return res.status(404).json({ message: "Cart item not found" });
        }
    
        res.status(200).json({ cartItem });
    } catch (error) {
        console.error("Error getting cart item:", error);
        res.status(500).json({ message: "Internal server error" });
    }
}

// Legacy writers now use the canonical owner-checked reservation flow.
export { addCartItemToCart as createCartItem } from './cart.controller';
import { updateCartItemInCart, deleteCartItemFromCart } from './cart.controller';
export const updateCartItem = (req: Request, res: Response) => {
  req.body.cartItemId = Number(req.params.id); return updateCartItemInCart(req, res);
};
export const deleteCartItem = (req: Request, res: Response) => {
  req.body.cartItemId = Number(req.params.id); return deleteCartItemFromCart(req, res);
};
