import { createPortal } from "react-dom";
import React, { useMemo, useState, useEffect, useRef } from "react";
import { useCart, showCartNotice } from "../context/CartContext";
import OrderDialog from "../components/user/orderDialog";
import VoucherPanel from "../components/cart/voucherPanel";
import { useAuth } from "../context/AuthContext";
import axiosInstance from "../configs/axiosInstance";
import { NavLink } from "react-router-dom";
import vnpay from "../assets/cart/vnpay.svg";
import momo from "../assets/cart/momo.png";
import { displayStore, displayVoucherCode } from "../utils/deliveryStatus";
import FulfillmentOptions from "../components/FulfillmentOptions";
import { IoStorefront, IoHome, IoTrash } from 'react-icons/io5';
import toast from 'react-hot-toast';

const bg = "#E6DAC4";
const fieldBg = "#CDC2AF";
const railBg = "#BFAF92";
const darkBtn = "#434237";

const formatVND = (v) =>
  (Number(v) || 0).toLocaleString("vi-VN", { maximumFractionDigits: 0 }) + " VND";

export default function CartModal({ open, onClose }) {
  // ============================================================================
  // HOOKS & STATE
  // ============================================================================
  const { items, removeFromCart, updateQty } = useCart();
  const { user } = useAuth();

  const [form, setForm] = useState({
    name: "",
    address: "",
    phone: "",
    message: "",
    payment: "",
  });
  const [pointsToUse, setPointsToUse] = useState(0);
  const [showVouchers, setShowVouchers] = useState(false);
  const [selectedVoucher, setSelectedVoucher] = useState("");
  const [voucherDiscount, setVoucherDiscount] = useState(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("");
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [editingFulfillment, setEditingFulfillment] = useState(null); // cartItemId being edited
  const [cartId, setCartId] = useState(undefined);
  const cancelledForm = useRef(null);
  const [cancelled, setCancelled] = useState(() => new URLSearchParams(window.location.search).get('payment') === 'cancelled');
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get('payment') !== 'cancelled') return;
    try {
      const saved = JSON.parse(sessionStorage.getItem('modaPaymentReturn') || 'null');
      if (saved?.txnRef === query.get('txnRef')) {
        // The cart loads asynchronously; retain the requested points until its totals are known.
        sessionStorage.setItem('modaCancelledPoints', String(saved.pointsToUse || 0));
        cancelledForm.current = saved;
        setForm(current => ({ ...current, address: saved.address || current.address, message: saved.message || '' }));
        sessionStorage.removeItem('modaPaymentReturn');
      }
    } catch { /* A missing browser snapshot does not affect the server cart. */ }
    const url = new URL(window.location.href);
    ['payment', 'txnRef', 'openCart'].forEach(key => url.searchParams.delete(key));
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
  }, []);

  // ============================================================================
  // COMPUTED VALUES
  // ============================================================================
  const availablePoints = user?.points || 0;
  const pickupOnly = items.length > 0 && items.every(item => item.fulfillmentMethod === 'pickup');
  const totalQty = items.reduce((sum, it) => sum + (it.qty ?? 0), 0);

  const subtotal = useMemo(
    () => items.reduce((s, it) => s + (it.price ?? 0) * (it.qty ?? 0), 0),
    [items]
  );

  // Legacy preview treated every numeric discount as a percentage:
  // if (voucherDiscount < 1) return Math.max(subtotal * (1 - voucherDiscount), 0);
  // return Math.max((subtotal * (100 - voucherDiscount)) / 100, 0);
  // Use the explicit type now; checkout still validates the final amount on the server.
  const voucherAmount = useMemo(() => {
    if (!voucherDiscount) return 0;
    const amount = voucherDiscount.discountType === 'FIXED' ? voucherDiscount.discount : Math.round(subtotal * voucherDiscount.discount / 100);
    return Math.min(subtotal, amount);
  }, [subtotal, voucherDiscount]);
  const totalAfterVoucher = Math.max(0, subtotal - voucherAmount);

  const maxPointsAllowed = Math.floor(totalAfterVoucher * 0.5);
  const maxUsablePoints = Math.min(availablePoints, maxPointsAllowed, Math.floor(totalAfterVoucher));
  const pointsUsed = Math.min(pointsToUse, maxUsablePoints);
  const total = Math.max(totalAfterVoucher - pointsUsed, 0);

  // ============================================================================
  // EFFECTS
  // ============================================================================
  useEffect(() => {
    if ((open || open === undefined) && user) {
      setForm((f) => ({
        ...f,
        name: user.name || "",
        address: cancelledForm.current?.address || user.address || "",
        message: cancelledForm.current?.message || f.message,
        phone: user.phone || "",
      }));
    }
  }, [open, user]);

  useEffect(() => {
    if (open === false) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  // Fetch cart ID when modal opens or items change
  useEffect(() => {
    if ((open || open === undefined) && items.length > 0) {
      // First try to get cartId from items
      const itemCartId = items[0]?.cartId;
      if (itemCartId) {
        setCartId(itemCartId);
      } else if (user) {
        // If no cartId in items, fetch user's cart
        axiosInstance.get('/cart')
          .then(res => {
            const userCart = res.data?.data || res.data;
            if (userCart?.cartId) {
              setCartId(userCart.cartId);
            }
          })
          .catch(err => {
            console.error('Failed to fetch cart:', err);
          });
      }
    }
  }, [open, items, user]);

  useEffect(() => {
    const saved = sessionStorage.getItem('modaCancelledPoints');
    if (saved !== null && items.length > 0) {
      setPointsToUse(Math.min(Math.max(0, Number(saved) || 0), maxUsablePoints));
      sessionStorage.removeItem('modaCancelledPoints');
    } else setPointsToUse((p) => Math.min(Math.max(0, p), maxUsablePoints));
  }, [maxUsablePoints]);

  // ============================================================================
  // QUANTITY HELPERS
  // ============================================================================
  const getMinQty = (item) => item?.minQty ?? 1;

  const getMaxQty = (item) => {
    if (item?.sizeId && item?.sizeStock) return item.sizeStock;
    return item?.maxQty;
  };

  const getAllowedQtyForSize = (item) => {
    try {
      const cartSizeQuantities = JSON.parse(localStorage.getItem("cartSizeQuantities") || "{}");
      return cartSizeQuantities[item.id]?.[item.sizeId];
    } catch {
      return undefined;
    }
  };

  const getTotalQtyForSize = (item) => {
    return items
      .filter((it) => it.id === item.id && it.sizeId === item.sizeId)
      .reduce((sum, it) => sum + it.qty, 0);
  };

  const canIncrement = (item) => {
    const maxQty = getMaxQty(item);
    const allowedQty = getAllowedQtyForSize(item);
    const totalQtyForSize = getTotalQtyForSize(item);

    if (typeof allowedQty === "number" && totalQtyForSize >= allowedQty) return false;
    if (typeof maxQty === "number" && item.qty >= maxQty) return false;
    return true;
  };

  // ============================================================================
  // CART ACTIONS
  // ============================================================================
  const inc = (cartItemId) => {
    const item = items.find((it) => it.cartItemId === cartItemId);
    if (!item) return;

    const allowedQty = getAllowedQtyForSize(item);
    const totalQtyForSize = getTotalQtyForSize(item);
    const maxQty = getMaxQty(item);

    if (typeof allowedQty === "number" && totalQtyForSize >= allowedQty) {
      alert(`You cannot add more than ${allowedQty} for this size.`);
      return;
    }
    if (typeof maxQty === "number" && item.qty >= maxQty) {
      alert(`Only ${maxQty} left in stock for this size.`);
      return;
    }

    updateQty(cartItemId, item.qty + 1);
  };

  const dec = (cartItemId) => {
    const item = items.find((it) => it.cartItemId === cartItemId);
    if (!item) return;
    if (item.qty > getMinQty(item)) {
      updateQty(cartItemId, item.qty - 1);
    }
  };

  const removeItem = (id, color, size, cartItemId) => {
    removeFromCart(id, color, size, cartItemId);
  };

  // ============================================================================
  // FORM & PAYMENT HANDLERS
  // ============================================================================
  const handleForm = (e) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  };

  const handleCheckout = () => {
    if (!items.length || totalQty < 1 || !cartId) {
      alert("No cart ID found. Please add items to cart.");
      return;
    }
    setShowPaymentModal(true);
  };

  const handlePaymentSubmit = async () => {
    if (!["COD", "VNPAY"].includes(selectedPaymentMethod)) {
      alert("Please select a payment method.");
      return;
    }

    if (submittingPayment || totalQty < 1 || !cartId) return;
    setSubmittingPayment(true);
    try {
      if (selectedPaymentMethod === "COD") {
        const response = await axiosInstance.put(`/cart/placeOrder/${cartId}`, {
          address: form.address, couponCode: selectedVoucher, pointsUsed,
        });
        toast.success(`Order #${response.data.order.id} received. Payment is due on receipt.`);
        window.location.assign("/transactions");
        return;
      }
      const endpoint = selectedPaymentMethod === "MOMO" 
        ? "/momo/create-payment" 
        : "/vnpay/create-payment";

      const res = await axiosInstance.post(endpoint, {
        orderId: cartId,
        amount: total,
        orderType: "other",
        language: "vn",
        address: form.address,
        couponCode: selectedVoucher,
        pointsUsed: pointsUsed,
      });
      
      sessionStorage.setItem('modaPaymentReturn', JSON.stringify({
        txnRef: res.data.txnRef, path: window.location.pathname + window.location.search,
        pointsToUse, address: form.address, message: form.message,
      }));
      const paymentUrl = res.data.paymentUrl || res.data.payUrl;
      window.location.href = paymentUrl;
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not submit payment. Please try again.");
    } finally {
      setSubmittingPayment(false);
    }
  };

  // ============================================================================
  // RENDER
  // ============================================================================
  if (!open && open !== undefined) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] font-Jsans">
      {cancelled && <OrderDialog title="Payment cancelled" small onClose={() => setCancelled(false)}>
        <p>Your payment was cancelled. Your items are still in your cart.</p>
        <button onClick={() => setCancelled(false)} className="mt-5 w-full rounded-full bg-[#434237] text-white py-3">Back to cart</button>
      </OrderDialog>}
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        className="absolute left-1/2 top-1/2 w-[min(1000px,96vw)] max-h-[calc(100dvh-32px)] dashboard-scroll overscroll-contain -translate-x-1/2 -translate-y-1/2 shadow-2xl ring-1 ring-black/10"
        style={{ background: bg }}
      >
        {/* header */}
        <div className="flex items-center justify-between px-6 pt-6">
          <h3 className="text-2xl font-medium tracking-[0.02em] text-[#353535]">
            Your cart <span className="opacity-40">({totalQty})</span>
          </h3>
          {onClose ? (
            <button
              onClick={onClose}
              className="grid h-8 w-8 place-items-center rounded-full bg-black/15 text-[#3a3936] hover:bg-black/25"
              aria-label="Close"
            >
              ✕
            </button>
          ) : (
            <a
              href="/home"
              className="grid h-8 w-8 place-items-center rounded-full bg-black/15 text-[#3a3936] hover:bg-black/25"
              aria-label="Go to Home"
            >
              ✕
            </a>
          )}
        </div>

        {/* body */}
        <div className="grid grid-cols-1 gap-6 px-6 pb-6 pt-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          {/* LEFT – items list */}
          <div className="space-y-4 min-w-0 pr-4 [scrollbar-gutter:stable] font-medium text-base dashboard-scroll" style={{ maxHeight: "400px" }}>
            {items.map((it) => {
              const pickup = it.fulfillmentMethod === 'pickup' ? displayStore({
                code: it.pickupBranchCode, name: it.pickupBranchName,
                address: it.pickupBranchAddress, phone: it.pickupBranchPhone,
              }) : null;
              const key = (it.cartItemId ?? it.id) + "-" + (it.sizeId ?? "");
              const imgSrc = it.image || it.imageUrl || it?.Clothes?.mainImg?.url || "/placeholder.png";
              const sizeLabel = it.selectedSize || it.label || it?.Size?.label || "";

              return (
                <div key={key} data-cart-item-id={it.cartItemId} className="pb-4 border-b border-[#434237]/30 last:border-b-0">
                  <div className="grid grid-cols-[80px_minmax(0,1fr)_auto] items-center gap-2">
                    <img src={imgSrc} alt={it.name || "Product"} className="h-20 w-20 rounded object-contain" />
                    <div className="min-w-0 w-[115%] max-w-[calc(100%+60px)]">
                      <p className="text-[18.4px] leading-snug break-words">{it.name}</p>
                      {sizeLabel && <div className="text-[13.8px] text-gray-600">Size: {sizeLabel}</div>}
                      {it.selectedColor && <div className="text-xs text-gray-500">Color: {it.selectedColor}</div>}
                    </div>

                    <button
                      onClick={() => removeItem(it.id, it.selectedColor, it.selectedSize, it.cartItemId)}
                      className="ml-auto h-9 w-9 grid place-items-center rounded-full text-[#b91c1c] hover:bg-red-100"
                      aria-label="Remove"
                      title="Remove"
                    >
                      <IoTrash className="h-[18.4px] w-[18.4px]" style={{ strokeWidth: 2.5 }} />
                    </button>

                    {/* price & qty line */}
                    <div className="col-start-2">
                      <p className="text-[20.24px] font-bold">{formatVND(it.price)}</p>
                    </div>
                    <div className="col-start-3 flex items-center justify-end">
                      <div className="flex items-center rounded-full border border-black/20 bg-[#efe5d6] px-2">
                        <button
                          onClick={() => dec(it.cartItemId)}
                          className="grid h-9 w-9 place-items-center rounded-full hover:bg-black/10"
                          aria-label="Decrease"
                          disabled={it.qty <= getMinQty(it)}
                          style={it.qty <= getMinQty(it) ? { opacity: 0.5, cursor: "not-allowed" } : {}}
                        >
                          –
                        </button>
                        <div className="w-9 text-center">{it.qty}</div>
                        <button
                          onClick={() => inc(it.cartItemId)}
                          className="grid h-9 w-9 place-items-center rounded-full hover:bg-black/10"
                          aria-label="Increase"
                          disabled={!canIncrement(it)}
                          style={!canIncrement(it) ? { opacity: 0.5, cursor: "not-allowed" } : {}}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Divider */}


                  {/* Fulfillment & Offers */}
                  <div className="mt-3 flex flex-col items-start gap-3 text-xs font-medium">
                    {/* Fulfillment Info */}
                    <div className="flex items-start gap-3 min-w-0 max-w-full">
                      <span className="text-base font-medium">Delivery:</span>
                      <button
                        onClick={() => setEditingFulfillment(it.cartItemId)}
                        className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-md border border-black/20 bg-[#CDC2AF] px-3 py-2 text-left hover:bg-white/70"
                      >
                        {pickup ? (
                          <>
                            <IoStorefront className="text-sm shrink-0" />
                            <span className="min-w-0 break-words">{['Pickup', pickup.name, pickup.address, pickup.phone].filter(Boolean).join(' · ')}</span>
                          </>
                        ) : (
                          <>
                            <IoHome className="text-sm" />
                            Ship: Online warehouse
                          </>
                        )}
                        <span className="ml-1 text-xs opacity-50">✎</span>
                      </button>
                    </div>
                  </div>
                </div>
                
              );
            })}

            {/* payment / offers row */}
  
          </div>

          {/* RIGHT – form */}
          <div className="min-w-0 space-y-4 text-base font-medium">
            <div className="space-y-1">
              <label className="">Name</label>
              <input
                name="name"
                value={form.name}
                onChange={handleForm}
                className="h-12 w-full rounded-xl px-4 outline-none shadow-inner ring-1 ring-black/15"
                style={{ background: fieldBg }}
                placeholder=""
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div className="space-y-1">
                <label className="">Address</label>
                <input
                  name="address"
                  value={form.address}
                  onChange={handleForm}
                  className="h-12 w-full rounded-xl px-4 outline-none shadow-inner ring-1 ring-black/15"
                  style={{ background: fieldBg }}
                />
              </div>
              <div className="space-y-1">
                <label className="">Phone number</label>
                <input
                  name="phone"
                  value={form.phone}
                  onChange={handleForm}
                  className="h-12 w-full rounded-xl px-4 outline-none ring-1 shadow-inner ring-black/15"
                  style={{ background: fieldBg }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="">Message</label>
              <textarea
                name="message"
                value={form.message}
                onChange={handleForm}
                rows={4}
                className="h-[120px] min-h-[120px] max-h-[120px] resize-none w-full rounded-xl p-4 outline-none ring-1 shadow-inner ring-black/15"
                style={{ background: fieldBg }}
              />
            </div>
            <section aria-label="Voucher" className="rounded-xl border border-black/20 bg-[#CDC2AF] p-4 transition-colors hover:bg-[#efe5d6] focus-within:bg-[#efe5d6]">
              <div className="flex justify-end"><button type="button" onClick={() => setShowVouchers(true)} className="underline underline-offset-4">VOUCHER →</button></div>
              {selectedVoucher && <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-[#286041] break-words min-w-0">Applied · {displayVoucherCode(selectedVoucher)}</p>
                <button type="button" aria-label="Remove voucher" className="shrink-0 rounded-full p-2 text-[#a32929] hover:bg-red-100" onClick={() => {setSelectedVoucher('');setVoucherDiscount(null);showCartNotice({ name: displayVoucherCode(selectedVoucher) }, 'Voucher removed');}}><IoTrash size={20}/></button>
              </div>}
            </section>
          </div>
        </div>

            {/* Footer Rail - Price Summary & Payment */}
            <div className="relative mx-5 mb-5 pt-4 overflow-hidden" style={{ background: railBg }}>
              {/* Default View - Price Summary */}
              <div className={`transition-transform duration-500 ease-in-out ${showPaymentModal ? 'hidden' : 'block'}`}>
                <div className="mx-1 p-4">
                    <div className="mb-2 pb-2 border-b border-[#434237]/35 flex items-center justify-between gap-3 text-[19.5px] text-[#202019]">
                        <span className="font-medium">Subtotal</span>
                        <span className="font-semibold">{formatVND(subtotal)}</span>
                    </div>

                    {true && (
                    <div className="mb-2 pb-2 border-b border-[#434237]/35 flex items-center justify-between gap-3 text-[19.5px] text-[#202019]">
                        <span className="font-medium">Voucher</span>
                        <span className="font-bold italic">− {formatVND(voucherAmount)}</span>
                    </div>
                    )}

                    <section aria-label="Available points" className="mb-3 pb-3 border-b border-[#434237]/35">
                    <div className="mb-2 flex items-center justify-between gap-3 text-[19.5px] text-[#202019]">
                        <span className="font-medium">Available Points</span>
                        <span className="font-semibold">{availablePoints}</span>
                    </div>

                    <div className="mb-2 flex items-center justify-between gap-3 text-[19.5px] text-[#202019]">
                        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4 gap-y-1">
                          <span className="font-medium whitespace-nowrap">Use Points</span>
                          <span className="text-[13.2px] leading-snug text-[#59564d]" id="cart-points-limit">
                            Max: {maxUsablePoints.toLocaleString("en-US")} points ({formatVND(maxUsablePoints)}). Limited by your balance and 50% of the price.
                          </span>
                        </div>
                        <input
                            type="number"
                            min={0}
                            max={maxUsablePoints}
                            value={pointsToUse === 0 ? "" : pointsToUse}
                            aria-label="Use Points"
                            aria-describedby="cart-points-limit"
                            placeholder="0"
                            onChange={(e) => {
                            let val = parseInt(e.target.value, 10);
                            if (isNaN(val) || val < 0) val = 0;
                            if (val > maxUsablePoints) {
                              showCartNotice({ name: 'Points limit exceeded' }, `You can use up to ${maxUsablePoints.toLocaleString('en-US')} points (${formatVND(maxUsablePoints)}).`);
                              val = maxUsablePoints;
                            }
                            setPointsToUse(val);
                            }}
                            className="w-32 shrink-0 px-4 py-2 rounded-full border border-[#7c7059] text-right text-[#343b30] focus:ring-2 focus:ring-[#54766b] outline-none"
                            style={{ background: fieldBg }}
                        />
                    </div>

                    {true && (
                    <div className="mb-2 flex items-center justify-between gap-3 text-[19.5px] text-[#202019]">
                        <span className="font-medium">Points Discounts</span>
                        <span className="font-bold italic">− {formatVND(pointsUsed)}</span>
                    </div>
                    )}
                    </section>
                    <div className="mb-3 mt-3 min-h-[70px] px-4 py-4 rounded-lg bg-[#434237] flex items-center justify-between gap-3 text-[19.5px] text-white">
                        <span className="font-medium">Total payable</span>
                        <span className="font-bold text-[25.35px]">{formatVND(total)}</span>
                    </div>
                    <div className="flex gap-4">
                        <NavLink to="/store" className="text-center flex-1 rounded-full border border-black/30 bg-[#CDC2AF] py-[14.4px] text-[18px] font-medium text-[#2f2f2f] hover:bg-black/10">
                            Continue Shopping
                        </NavLink>
                        <button
                            disabled={totalQty < 1 || submittingPayment}
                            className="flex-1 rounded-full py-[14.4px] text-[18px] font-semibold text-white hover:opacity-95 disabled:bg-[#b8b3a7] disabled:text-[#55534d] disabled:cursor-not-allowed disabled:opacity-60"
                            style={totalQty > 0 ? { background: darkBtn } : undefined}
                            onClick={handleCheckout}
                        >
                            Check Out
                        </button>
                    </div>
                    <p className="mt-3 text-center text-[11px] text-black/60">
                    By selecting "Check Out" you are agreeing to our{" "}
                        <a href="#" className="underline">
                            Terms & Conditions
                        </a>
                    </p>
                </div>
              </div>
              {/* Payment Methods View - Slides in from right */}
              <div aria-hidden={!showPaymentModal} inert={showPaymentModal ? undefined : ""} className={`w-full ${showPaymentModal ? 'block' : 'hidden'}`}>
                <div className="mx-1 p-4 space-y-2">
                  <p className="text-2xl font-semibold text-[#2f2f2f] mb-2">Select Payment Method</p>
                    
                  <button disabled={pickupOnly} title={pickupOnly ? "Pickup requires VNPay; COD is unavailable." : undefined} onClick={() => setSelectedPaymentMethod("COD")}
                    className={`w-full min-h-20 p-4 rounded-lg border-2 text-left transition hover:bg-[#f5f1e8] disabled:cursor-not-allowed disabled:opacity-60 ${selectedPaymentMethod === "COD" ? "border-[#434237] bg-[#efe5d6]" : "border-gray-300 hover:border-[#434237]"}`}>
                    <div className="font-semibold text-[#2f2f2f] text-lg">Pay on receipt (COD)</div>
                    <div className="text-sm text-gray-600">{pickupOnly ? "Pickup requires VNPay" : "Place your order now; pay when you receive it."}</div>
                  </button>
                  {/* VNPay Payment Option */}
                  <button
                    onClick={() => setSelectedPaymentMethod("VNPAY")}
                    className={`w-full min-h-20 p-4 rounded-lg border-2 transition hover:bg-white flex items-center gap-3 ${
                      selectedPaymentMethod === "VNPAY"
                        ? "border-blue-500 bg-blue-50"
                        : "border-gray-300 hover:border-blue-300"
                    }`}
                  >
                    <img src={vnpay} alt="VNPay" className="w-12 h-12 object-contain" />
                    <div className="text-left">
                      <div className="font-semibold text-[#2f2f2f] text-lg">VNPay</div>
                      <div className="text-sm text-gray-600">Pay with VNPay gateway</div>
                    </div>
                  </button>

                  {/* Reserved payment option. MoMo integration remains in the backend. */}
                  <button
                    type="button"
                    disabled
                    className="w-full min-h-20 p-4 rounded-lg border-2 border-[#BFAF92] bg-[#CDC2AF]/40 flex items-center gap-3 cursor-not-allowed opacity-60"
                  >
                    <img src={momo} alt="" className="w-12 h-12 object-contain" />
                    <div className="text-left">
                      <div className="font-semibold text-[#2f2f2f] text-lg">MoMo</div>
                      <div className="text-sm text-gray-600">On Fixing Process</div>
                    </div>
                  </button>

                  {/* Action Buttons */}
                  <div className="flex gap-3 pb-4">
                    <button
                      onClick={() => {
                        setShowPaymentModal(false);
                        setSelectedPaymentMethod("");
                      }}
                      className="flex-1 rounded-full border border-black/30 bg-[#CDC2AF] py-[14.4px] text-[18px] font-medium text-[#2f2f2f] hover:bg-black/10"
                    >
                      Back
                    </button>
                    <button
                      onClick={handlePaymentSubmit}
                      disabled={totalQty < 1 || !["COD", "VNPAY"].includes(selectedPaymentMethod) || submittingPayment}
                      className="flex-1 rounded-full py-[14.4px] text-[18px] font-semibold text-white hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed"
                      style={totalQty > 0 ? { background: darkBtn } : undefined}
                    >
                      {submittingPayment ? "Submitting…" : selectedPaymentMethod === "COD" ? "Place order" : "Continue"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

      {showVouchers && (
        <VoucherPanel
          onClose={() => setShowVouchers(false)}
          selectedCode={selectedVoucher}
          onApply={(voucher) => {
            if (voucher?.couponCode !== selectedVoucher) {
              if (voucher) showCartNotice({ name: displayVoucherCode(voucher.couponCode) }, 'Voucher applied');
              else if (selectedVoucher) showCartNotice({ name: displayVoucherCode(selectedVoucher) }, 'Voucher removed');
            }
            setSelectedVoucher(voucher?.couponCode || '');
            setVoucherDiscount(voucher);
            setShowVouchers(false);
          }}
        />
      )}

      {editingFulfillment && <FulfillmentEditor 
        cartItemId={editingFulfillment}
        items={items}
        onClose={() => setEditingFulfillment(null)}
      />}
    </div>, document.body
  );
}

// ============================================================================
// FULFILLMENT EDITOR COMPONENT
// ============================================================================
function FulfillmentEditor({ cartItemId, items, onClose }) {
  const { updateDelivery } = useCart();
  const [saving, setSaving] = useState(false);
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);

  const item = items.find(it => it.cartItemId === cartItemId);

  useEffect(() => {
    if (!item?.id) return;

    axiosInstance.get(`/clothes/${item.id}`)
      .then(res => {
        setProduct(res.data);
        setLoading(false);
      })
      .catch(() => {
        toast.error('Failed to load product data');
        onClose();
      });
  }, [item?.id]);

  if (!item) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[110]">
      <div className="bg-[#E6DAC4] rounded-lg p-6 max-w-4xl w-full max-h-[90vh] dashboard-scroll relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-2xl text-gray-500 hover:text-gray-800"
        >
          ✕
        </button>
        
        <h3 className="text-xl font-bold mb-4">
          Delivery options: {item.name}
        </h3>

        {loading ? (
          <div className="text-center py-8">Loading...</div>
        ) : product ? (
          <div className={saving ? "pointer-events-none opacity-60" : ""} aria-busy={saving}><FulfillmentOptions
            product={product}
            selectedSize={item.selectedSize || item.label}
            requestedQty={item.qty}
            onSelect={async (fulfillmentChoice) => {
              if (saving) return;
              setSaving(true);
              const fulfillmentPayload = { method: fulfillmentChoice.method };
              
              if (fulfillmentChoice.method === 'ship') {
                const primarySource = fulfillmentChoice.allocation?.items?.[0];
                if (primarySource) {
                  fulfillmentPayload.sourceBranchId = primarySource.branchId || null;
                  fulfillmentPayload.allocationNote = fulfillmentChoice.allocation.items
                    .map(i => `${i.quantity} from ${i.location}`)
                    .join(', ');
                }
              } else if (fulfillmentChoice.method === 'pickup') {
                fulfillmentPayload.pickupBranchId = fulfillmentChoice.store?.branchId || null;
                fulfillmentPayload.allocationNote = fulfillmentChoice.option?.label || 'Pickup at store';
              }

              try {
                const updated = await updateDelivery(item, fulfillmentPayload);
                if (updated) onClose();
              } finally { setSaving(false); }
            }}
          /></div>
        ) : (
          <div className="text-center text-red-500 py-8">Failed to load product</div>
        )}
      </div>
    </div>
  );
}
