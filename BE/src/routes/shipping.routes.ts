import { Router } from "express";
import { updateShippingState, confirmDeliveryReceived } from "../controllers/shipping.controller";
import authMiddleware from "../middlewares/authentication";
import authorize from "../middlewares/authorization";

const shippingRoute = Router();

shippingRoute.put("/:id/state", authMiddleware, authorize(["ADMIN", "HOST"]), updateShippingState);

shippingRoute.post("/:id/received", authMiddleware, confirmDeliveryReceived);

export default shippingRoute;
