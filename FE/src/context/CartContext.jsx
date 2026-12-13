import { createPortal } from 'react-dom';
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { useAuth } from "./AuthContext";
import axiosInstance from "../configs/axiosInstance";
import toast from "react-hot-toast";

const CartContext = createContext();

// ===== Helpers =====
// Chuẩn hoá map item từ API -> FE
const mapCartItems = (apiItems = []) =>
  apiItems.map((item) => ({
    id: item.ClothesId,
    cartId: item.cartId,
    cartItemId: item.id,
    name: item.Clothes?.name ?? "",
    price: item.Clothes?.price ?? 0,
    qty: item.quantity,
    image:
      item.imageUrl || // nếu sau này snapshot ảnh ở CartItem
      item?.Clothes?.mainImg?.url || // BE đã include mainImg
      "",
    sizeId: item.sizeId,
    label: item.Size?.label ?? "",
    selectedColor: item.selectedColor ?? null,
    selectedSize: item.Size?.label ?? item.selectedSize ?? null,
    // Fulfillment data
    fulfillmentMethod: item.fulfillmentMethod ?? null,
    sourceBranchId: item.sourceBranchId ?? null,
    sourceBranchName: item.sourceBranch?.name ?? null,
    pickupBranchId: item.pickupBranchId ?? null,
    pickupBranchCode: item.pickupBranch?.code ?? null,
    pickupBranchName: item.pickupBranch?.name ?? null,
    pickupBranchAddress: item.pickupBranch?.address ?? null,
    pickupBranchPhone: item.pickupBranch?.phone ?? null,
    allocationNote: item.allocationNote ?? null,
  }));

// Áp hạn mức local (nếu bạn lưu stock tạm ở localStorage)
const clampByLocal = (items) => {
  let cartSizeQuantities = {};
  try {
    cartSizeQuantities =
      JSON.parse(localStorage.getItem("cartSizeQuantities")) || {};
  } catch {}
  return items.map((it) => {
    const allowed = cartSizeQuantities?.[it.id]?.[it.sizeId];
    if (typeof allowed === "number" && it.qty > allowed) {
      return { ...it, qty: allowed };
    }
    return it;
  });
};

// Fetch giỏ canonical từ server
const fetchCanonical = async () => {
  const res = await axiosInstance.get("/cart/view");
  const apiItems = Array.isArray(res.data?.cartItems) ? res.data.cartItems : [];
  return clampByLocal(mapCartItems(apiItems));
};

// Reuse the same brown product notice for cart additions and delivery changes.
export function showCartNotice(toastPayload, message, container = null) {
  return toast.custom(
        (t) => { const notice = (
          <div
            className={`${
              t.visible ? "animate-enter" : "animate-leave"
            } flex items-center gap-3 px-4 py-3 rounded-lg shadow-xl border`}
            style={{
              background: "#434237", // nền đậm
              color: "#fff",
              borderColor: "#BFAF92", // viền be
              ...(container ? {position:"fixed",top:16,right:16,zIndex:999999,maxWidth:"min(420px,90vw)"} : {}),
            }}
            role="status"
            aria-live="polite"
          >
            {toastPayload.img ? (
              <img
                src={toastPayload.img}
                alt=""
                className="w-10 h-10 rounded object-cover ring-1 ring-white/10"
              />
            ) : (
              <div className="w-10 h-10 rounded bg-black/20 grid place-items-center text-sm">
                🛍
              </div>
            )}

            <div className="min-w-[160px]">
              <div className="font-semibold leading-tight">{toastPayload.name}</div>
              <div className="text-[12px] opacity-80 leading-tight">
                {message}
                {toastPayload.size ? ` • Size: ${toastPayload.size}` : ""}
                {toastPayload.color ? ` • ${toastPayload.color}` : ""}
              </div>
            </div>

            <button
              onClick={() => toast.dismiss(t.id)}
              className="ml-2 text-xs underline opacity-90 hover:opacity-100"
              title="Dismiss notification"
            >
              Dismiss
            </button>
          </div>
        ); return container ? createPortal(notice, container) : notice; },
        { duration: 2200, position: "top-right" }
      );
}

export function CartProvider({ children }) {
  const [items, setItems] = useState([]);
  const { user } = useAuth();

  // Dùng để chỉ tạo/fetch cart một lần mỗi user đăng nhập
  const cartInitializationRef = useRef(null);

  // Serialize writes and use server records (including cartItemId) as the source of truth.
  const mutationQueueRef = useRef(Promise.resolve());
  const activeUserIdRef = useRef(user?.id);
  activeUserIdRef.current = user?.id;

  // ============ RESET khi logout ============
  useEffect(() => {
    if (!user) {
      cartInitializationRef.current = null;
      setItems([]);
    }
  }, [user?.id]);

  // ============ Khi login: tạo cart nếu cần + fetch cart ============
  useEffect(() => {
    let cancelled = false;
    const syncOnLogin = async () => {
      if (user?.id) {
        if (cartInitializationRef.current?.userId !== user.id) {
          cartInitializationRef.current = {
            userId: user.id,
            promise: axiosInstance.post('/cart/create').then(() => fetchCanonical()),
          };
        }
        try {
          const canonical = await cartInitializationRef.current.promise;
          if (!cancelled && activeUserIdRef.current === user.id) setItems(canonical);
        } catch {
          if (activeUserIdRef.current === user.id) cartInitializationRef.current = null;
        }
      }
    };
    syncOnLogin();
    return () => { cancelled = true; };
  }, [user?.id]);

  const runCartMutation = useCallback((operation) => {
    const ownerId = activeUserIdRef.current;
    if (!ownerId) {
      toast.error('Please sign in before updating your cart.');
      return Promise.resolve(false);
    }
    const isCurrentUser = () => activeUserIdRef.current === ownerId;
    const perform = async () => {
      if (!isCurrentUser()) return false;
      try {
        if (await operation(isCurrentUser) === false) return false;
        const canonical = await fetchCanonical();
        if (isCurrentUser()) setItems(canonical);
        return isCurrentUser();
      } catch (error) {
        if (!isCurrentUser()) return false;
        console.error('Cart request failed:', error?.response?.status ?? 'network');
        showCartNotice({name:'Cart unchanged'}, error?.response?.data?.message || 'Could not update your cart. Please try again.');
        try {
          const canonical = await fetchCanonical();
          if (isCurrentUser()) setItems(canonical);
        } catch {}
        return false;
      }
    };
    const pending = mutationQueueRef.current.then(perform, perform);
    mutationQueueRef.current = pending.then(() => undefined, () => undefined);
    return pending;
  }, []);

  // ============ Public API cho UI ============
  const addToCart = useCallback((product, options = {}) => {
    if (!product?.id) {
      toast.custom(
        (t) => (
          <div
            className={`${
              t.visible ? "animate-enter" : "animate-leave"
            } flex items-center gap-3 bg-[#B91C1C] text-white px-4 py-3 rounded-lg shadow-lg`}
          >
            <div className="font-medium">Missing product ID. Could not add to cart.</div>
            <button
              onClick={() => toast.dismiss(t.id)}
              className="ml-2 text-xs underline"
            >
              Dismiss
            </button>
          </div>
        ),
        { duration: 2200 }
      );
      return Promise.resolve(false);
    }

    const quantity = options.qty ?? 1;
    if (!options.sizeId || !Number.isInteger(quantity) || quantity < 1) {
      toast.error('Please choose a valid size and quantity.');
      return Promise.resolve(false);
    }
    return runCartMutation(async (isCurrentUser) => {
      let toastPayload = {
        name: product.name,
        color: options.selectedColor ?? null,
        size: options.selectedSize ?? null,
        img:
          product?.imageUrl ||
          product?.mainImg?.url ||
          (Array.isArray(product?.images) ? product.images[0] : "") ||
          "",
      };

      // Extract fulfillment data from options
      const fulfillmentMethod = options.fulfillment?.method || 'ship';
      const sourceBranchId = options.fulfillment?.sourceBranchId || null;
      const pickupBranchId = options.fulfillment?.pickupBranchId || null;
      const allocationNote = options.fulfillment?.allocationNote || null;

      const current = await fetchCanonical();
      if (!isCurrentUser()) return false;
      if (current.some(it => it.fulfillmentMethod !== fulfillmentMethod)) {
        showCartNotice({ name: 'Separate order required' }, 'Ship to Home and Pickup cannot share a cart. Complete this order or remove its items first.');
        return false;
      }
      if (fulfillmentMethod === 'pickup' && current.some(it => it.pickupBranchId !== pickupBranchId)) {
        showCartNotice({ name: 'One pickup store per order' }, 'Please create a separate order for another store.');
        return false;
      }
      const existing = current.find((it) => it.id === product.id && it.sizeId === options.sizeId &&
        it.fulfillmentMethod === fulfillmentMethod && it.sourceBranchId === sourceBranchId &&
        it.pickupBranchId === pickupBranchId);
      const data = {
        quantity: (existing?.qty ?? 0) + quantity,
        fulfillmentMethod, sourceBranchId, pickupBranchId, allocationNote,
      };
      if (existing) {
        await axiosInstance.put('/cart/update', { ...data, cartItemId: existing.cartItemId });
      } else {
        await axiosInstance.post('/cart/add', { ...data, cakeId: product.id, sizeId: options.sizeId });
      }

      showCartNotice(toastPayload, "Added to cart");

    });
  }, [runCartMutation]);

  const updateDelivery = useCallback(async (item, delivery) => {
    const updated = await runCartMutation(() => axiosInstance.put('/cart/update', {
      cartItemId: item.cartItemId, quantity: item.qty,
      fulfillmentMethod: delivery.method,
      sourceBranchId: delivery.method === 'ship' ? delivery.sourceBranchId || null : null,
      pickupBranchId: delivery.method === 'pickup' ? delivery.pickupBranchId : null,
      allocationNote: delivery.allocationNote || null,
      needsTransfer: false, estimatedDate: null,
    }));
    if (updated) showCartNotice({ name: item.name, img: item.image, size: item.selectedSize || item.label }, "Delivery updated");
    return updated;
  }, [runCartMutation]);

  const removeFromCart = useCallback(async (id, color, size, cartItemId) => {
    if (!cartItemId) return false;
    const item = items.find(item => item.cartItemId === cartItemId);
    const removed = await runCartMutation(() => axiosInstance.delete('/cart/delete', { data: { cartItemId } }));
    if (removed) showCartNotice({ name: item?.name || 'Product', img: item?.image, size: item?.selectedSize || size }, "Removed from cart");
    return removed;
  }, [items, runCartMutation]);

  const updateQty = useCallback((cartItemId, qty) => {
    if (!cartItemId || !Number.isInteger(qty) || qty < 1) return Promise.resolve(false);
    return runCartMutation(() => axiosInstance.put('/cart/update', { cartItemId, quantity: qty }));
  }, [runCartMutation]);

  return (
    <CartContext.Provider value={{ items, addToCart, removeFromCart, updateQty, updateDelivery }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
