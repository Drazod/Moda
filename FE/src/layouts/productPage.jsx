import { catalogVariant, catalogRepresentatives, colourLabel, isDiscoverable, isOfferedColour, productDescription, productMaterials, recordRecentlyViewed } from "../utils/catalogVariants";
import "./productColourTransition.css";
import React, { useState, useEffect, useMemo, useRef } from "react";
import Header from "../components/header";
import Footer from "../components/footer";
import { useLocation, useNavigate } from "react-router-dom";
import axiosInstance from "../configs/axiosInstance";
import { useCart, showCartNotice } from "../context/CartContext";
import FulfillmentOptions from "../components/FulfillmentOptions";
import ShareProductButton from "../components/product/ShareProductButton";

const SIZE_GUIDES = [
  { title: "Men", rows: [["S", "160–168", "50–58", "86–90"], ["M", "166–174", "58–66", "90–96"], ["L", "172–180", "66–75", "96–102"], ["XL", "178–186", "75–85", "102–110"], ["2XL", "182–190", "85–95", "110–118"]] },
  { title: "Women", rows: [["S", "150–157", "40–47", "78–82"], ["M", "155–162", "47–54", "82–88"], ["L", "160–167", "54–62", "88–94"], ["XL", "165–172", "62–70", "94–102"], ["2XL", "168–176", "70–80", "102–110"]] },
];
const SIZE_ORDER = ["S", "M", "L", "XL", "2XL"];
const sizeRank = value => SIZE_ORDER.includes(value) ? SIZE_ORDER.indexOf(value) : SIZE_ORDER.length;

const ProductDetail = () => {
  // ============================================================================
  // HOOKS & STATE
  // ============================================================================
  const location = useLocation();
  const navigate = useNavigate();
  const searchParams = new URLSearchParams(location.search);
  const productId = searchParams.get("id");
  const { addToCart, items } = useCart();

  // Product State
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  const slideDirection = useRef(1);

  // Selection State
  const [selectedColor, setSelectedColor] = useState("");
  const [selectedSize, setSelectedSize] = useState("");
  const [qty, setQty] = useState(1);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);

  // UI State
  const sizeChartRef = useRef(null);
  const [activeTab, setActiveTab] = useState("description");
  const [showFulfillment, setShowFulfillment] = useState(false);
  const [fulfillmentData, setFulfillmentData] = useState(null);

  // Comments & Rating State
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [ratingStats, setRatingStats] = useState({ averageRating: 0, totalReviews: 0 });

  // Related Products State
  const [catalog, setCatalog] = useState([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [statsMap, setStatsMap] = useState({});

  // Carousel Refs
  const sliderRef = useRef(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  // ============================================================================
  // COMPUTED VALUES
  // ============================================================================
  const imageUrls = [
    product?.mainImg?.url,
    ...(product?.extraImgs ? product.extraImgs.map((i) => i.url) : []),
  ].filter(Boolean);

  let sizes = [];
  if (Array.isArray(product?.sizes)) {
    if (typeof product.sizes[0] === "string") sizes = product.sizes;
    else if (typeof product.sizes[0] === "object" && product.sizes[0].label) {
      sizes = product.sizes.map((s) => s.label);
    }
  }
  sizes = [...sizes].sort((a, b) => sizeRank(a) - sizeRank(b));
  const colors = product?.colors || [];
  const variant = catalogVariant(product);
  const siblings = variant ? catalog.filter(item => catalogVariant(item)?.family === variant.family && isOfferedColour(item)) : [];
  const activeSiblingIndex = siblings.findIndex(item => String(item.id) === String(product?.id));
  const variantFamily = variant?.family;
  const relatedProducts = useMemo(() => catalogRepresentatives(catalog.filter(item =>
    String(item.id) !== productId &&
    (!variantFamily || catalogVariant(item)?.family !== variantFamily) &&
    isDiscoverable(item)
  )), [catalog, productId, variantFamily]);

  const changingProduct = Boolean(product && String(product.id) !== productId);
  const maxAllowed = getMaxQtyAllowed();
  const isOutOfStock = maxAllowed <= 0;

  // ============================================================================
  // EFFECTS
  // ============================================================================

  useEffect(() => {
    if (!productId) {
      setError("No product id provided");
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setShowFulfillment(false);
    setFulfillmentData(null);
    axiosInstance
      .get(`/clothes/${productId}`, { signal: controller.signal })
      .then(async (res) => {
        const imageUrl = res.data.mainImg?.url;
        if (imageUrl && catalogVariant(res.data)) {
          const preview = new Image();
          preview.src = imageUrl;
          await preview.decode().catch(() => {});
        }
        if (controller.signal.aborted) return;
        setQty(1);
        setSelectedSize("");
        setCurrentImageIndex(0);
        setProduct(res.data);
        recordRecentlyViewed(res.data);

        // Sync size stock to localStorage for CartContext
        if (Array.isArray(res.data.sizes)) {
          let cartSizeQuantities = {};
          try {
            cartSizeQuantities =
              JSON.parse(localStorage.getItem("cartSizeQuantities") || "{}") || {};
          } catch {
            cartSizeQuantities = {};
          }
          if (res.data.id) {
            cartSizeQuantities[res.data.id] = {};
            res.data.sizes.forEach((s) => {
              if (s.id) {
                // Calculate total from branches if available
                const totalQty = s.branches && Array.isArray(s.branches)
                  ? s.branches.reduce((sum, branch) => sum + (branch.quantity || 0), 0)
                  : (typeof s.totalQuantity === "number" ? s.totalQuantity : 0);
                cartSizeQuantities[res.data.id][s.id] = totalQty;
              }
            });
            localStorage.setItem("cartSizeQuantities", JSON.stringify(cartSizeQuantities));
          }
        }

        // Set defaults
        setSelectedColor(catalogVariant(res.data)?.colour ?? res.data.colors?.[0] ?? "");
        if (res.data.sizes?.length) {
          const first = [...res.data.sizes].sort((a, b) =>
            sizeRank(typeof a === "object" ? a.label : a) -
            sizeRank(typeof b === "object" ? b.label : b)
          )[0];
          setSelectedSize(typeof first === "object" ? first.label : first);
        }
        setError(null);
      })
      .catch(() => { if (!controller.signal.aborted) setError("Failed to load product"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [productId, retry]);

  useEffect(() => {
    if (!productId) return;

    const controller = new AbortController();
    const fetchComments = async () => {
      setCommentsLoading(true);
      setComments([]);
      setRatingStats({ averageRating: 0, totalReviews: 0 });
      try {
        const response = await axiosInstance.get(`/comments/product/${productId}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.data?.comments) {
          setComments(response.data.comments);
          setRatingStats(response.data.ratingStats || { averageRating: 0, totalReviews: 0 });
        } else {
          setComments([]);
          setRatingStats({ averageRating: 0, totalReviews: 0 });
        }
      } catch {
        if (controller.signal.aborted) return;
        setComments([]);
        setRatingStats({ averageRating: 0, totalReviews: 0 });
      } finally {
        if (!controller.signal.aborted) setCommentsLoading(false);
      }
    };

    fetchComments();
    return () => controller.abort();
  }, [productId]);

  useEffect(() => {
    const controller = new AbortController();
    setRelatedLoading(true);
    axiosInstance.get("/clothes/list", { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted && Array.isArray(data)) setCatalog(data); })
      .catch(() => { if (!controller.signal.aborted) setCatalog([]); })
      .finally(() => { if (!controller.signal.aborted) setRelatedLoading(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!relatedProducts?.length) return;
    const top = relatedProducts.slice(0, 12);
    Promise.allSettled(
      top.map((p) =>
        axiosInstance.get(`/comments/product/${p.id}`).then((res) => ({
          id: p.id,
          avg: res.data?.ratingStats?.averageRating || 0,
          total:
            (Array.isArray(res.data?.comments) && res.data.comments.length) ||
            res.data?.ratingStats?.totalReviews ||
            0,
        }))
      )
    ).then((results) => {
      const map = {};
      results.forEach((r) => {
        if (r.status === "fulfilled") map[r.value.id] = { avg: r.value.avg, total: r.value.total };
      });
      setStatsMap(map);
    });
  }, [relatedProducts]);

  useEffect(() => {
    const el = sliderRef.current;
    if (!el) return;
    updateArrows();
    const onScroll = () => updateArrows();
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", updateArrows);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", updateArrows);
    };
  }, [relatedProducts.length]);

  // ============================================================================
  // UTILITY FUNCTIONS
  // ============================================================================
  function formatVND(v) {
    return (Number(v) || 0).toLocaleString("vi-VN", { maximumFractionDigits: 0 }) + " VND";
  }

  // ============================================================================
  // STOCK & QUANTITY HELPERS
  // ============================================================================
  function getSelectedSizeId() {
    if (
      Array.isArray(product?.sizes) &&
      typeof product.sizes[0] === "object" &&
      product.sizes[0].label
    ) {
      const found = product.sizes.find((s) => s.label === selectedSize);
      return found?.id;
    }
    return undefined;
  }

  function getSizeStock() {
    if (
      Array.isArray(product?.sizes) &&
      typeof product.sizes[0] === "object" &&
      product.sizes[0].label
    ) {
      const found = product.sizes.find((s) => s.label === selectedSize);
      if (found?.branches && Array.isArray(found.branches)) {
        return found.branches.reduce((sum, branch) => sum + (branch.quantity || 0), 0);
      }
      if (typeof found?.totalQuantity === "number") return found.totalQuantity;
    }
    return 0;
  }

  function getQtyInCartSameSize() {
    const sizeId = getSelectedSizeId();
    return items
      .filter((it) => it.id === product?.id && it.sizeId === sizeId)
      .reduce((sum, it) => sum + (it.qty || 0), 0);
  }

  function getMaxQtyAllowed() {
    const stock = getSizeStock();
    const inCart = getQtyInCartSameSize();
    return Math.max(0, stock - inCart);
  }

  // ============================================================================
  // CAROUSEL HELPERS
  // ============================================================================
  function updateArrows() {
    const el = sliderRef.current;
    if (!el) return;
    const EPS = 2;
    setCanLeft(el.scrollLeft > EPS);
    setCanRight(el.scrollLeft < el.scrollWidth - el.clientWidth - EPS);
  }

  function scrollByAmount(dir = 1) {
    const el = sliderRef.current;
    if (!el) return;
    const first = el.querySelector("a");
    if (first) {
      const cs = getComputedStyle(el);
      const gapStr = cs.gap || cs.columnGap || cs.rowGap || "0";
      const gap = parseFloat(gapStr) || 0;
      const cardW = first.getBoundingClientRect().width + gap;
      el.scrollBy({ left: dir * cardW, behavior: "smooth" });
    } else {
      el.scrollBy({ left: dir * Math.round(el.clientWidth * 0.9), behavior: "smooth" });
    }
    setTimeout(updateArrows, 300);
  }

  // ============================================================================
  // EVENT HANDLERS
  // ============================================================================
  const incQty = () => setQty((q) => Math.min(q + 1, Math.max(1, maxAllowed)));
  const decQty = () => setQty((q) => Math.max(1, q - 1));
  const onQtyInput = (e) => {
    const v = parseInt(e.target.value, 10);
    const safe = Number.isNaN(v) ? 1 : Math.max(1, Math.min(v, Math.max(1, maxAllowed)));
    setQty(safe);
  };

  const selectVariant = (id, direction) => {
    if (String(id) === productId) {
      if (error) setRetry(value => value + 1);
      return;
    }
    const index = siblings.findIndex(item => String(item.id) === productId);
    const nextIndex = siblings.findIndex(item => item.id === id);
    slideDirection.current = direction ?? (nextIndex < index ? -1 : 1);
    const params = new URLSearchParams(location.search);
    params.set("id", String(id));
    navigate({ pathname: location.pathname, search: params.toString() });
  };

  const moveGallery = direction => {
    if (siblings.length > 1) {
      const index = siblings.findIndex(item => String(item.id) === productId);
      const next = index < 0 ? (direction > 0 ? 0 : siblings.length - 1) : (index + direction + siblings.length) % siblings.length;
      selectVariant(siblings[next].id, direction);
    } else if (imageUrls.length > 1) {
      setCurrentImageIndex(index => (index + direction + imageUrls.length) % imageUrls.length);
    }
  };

  // ============================================================================
  // RENDER
  // ============================================================================

  if (!product && loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <span className="text-xl">Loading product...</span>
      </div>
    );
  }
  if (!product && error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <span className="text-xl text-red-500">{error}</span>
      </div>
    );
  }
  if (!product) return null;
  const onlineQuantity = product.sizes?.find(size => size.label === selectedSize)?.branches?.find(branch=>branch.branchCode==='ONLINE-WH' && branch.isActive)?.quantity || 0;
  const canShip = onlineQuantity >= qty;

  return (
    <div className="relative-container noise-overlay min-h-screen flex flex-col">
      <Header />

      <div className="pt-40 text-gray-800 font-sans">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-5 px-4 sm:px-12 mx-auto">
          {/* LEFT – Images */}
          <div className="min-w-0">
            <div className={`relative w-full flex items-center justify-center overflow-hidden ${variant ? "aspect-[3/4] max-h-[72vh]" : ""}`}>
              {activeSiblingIndex >= 0 && (
                <div className="product-colour-backdrop" aria-hidden="true">
                  {siblings.map((item, index) => {
                    const distance = (index - activeSiblingIndex + siblings.length) % siblings.length;
                    const offset = distance > siblings.length / 2 ? distance - siblings.length : distance;
                    const image = item.mainImg?.url;
                    if (!image) return null;
                    return (
                      <img key={item.id} src={image} alt="" decoding="async"
                        className="product-colour-backdrop-image"
                        style={{
                          "--colour-depth-offset": `${offset * 35}%`,
                          "--colour-depth-opacity": offset === 0 ? 0 : 0.27 / Math.abs(offset),
                          zIndex: siblings.length - Math.abs(offset),
                        }}
                      />
                    );
                  })}
                </div>
              )}
              <img
                key={`${product.id}:${currentImageIndex}`}
                style={{ "--colour-slide-offset": `${slideDirection.current * 14}%` }}
                src={imageUrls[currentImageIndex]}
                alt={product.name}
                className={`w-[80%] max-h-[72vh] object-contain ${variant ? "relative z-[8] h-full product-colour-slide" : "h-auto"}`}
              />

              {/* Chevron buttons */}
              <button
                onClick={() => moveGallery(-1)}
                disabled={siblings.length < 2 && imageUrls.length < 2}
                aria-label={siblings.length > 1 ? "Previous colour" : "Previous image"}
                className="absolute left-4 top-1/2 -translate-y-1/2 z-10
                           h-10 w-10 flex items-center justify-center rounded-full
                           text-[#353535] hover:text-black transition disabled:hidden"
              >
                <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>

              <button
                onClick={() => moveGallery(1)}
                disabled={siblings.length < 2 && imageUrls.length < 2}
                aria-label={siblings.length > 1 ? "Next colour" : "Next image"}
                className="absolute right-4 top-1/2 -translate-y-1/2 z-10
                           h-10 w-10 flex items-center justify-center rounded-full
                           text-[#353535] hover:text-black transition disabled:hidden"
              >
                <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>

            <div className="flex ml-16 space-x-4 mt-4">
              {product.extraImgs?.map((img, idx) => (
                <img
                  key={idx}
                  src={img.url}
                  alt={`Thumbnail ${idx + 1}`}
                  className="h-[150px] w-auto cursor-pointer border border-gray-300 hover:border-black"
                  onClick={() => setCurrentImageIndex(idx + 1)}
                />
              ))}
            </div>
          </div>

          {/* RIGHT – Details */}
          <div className="font-Jsans text-[#353535] text-[18.4px] [&_.text-sm]:text-[16.1px] [&_.text-xs]:text-[13.8px] [&_.text-lg]:text-[20.7px] [&_.text-xl]:text-[23px]">
            <nav className="text-gray-500 text-sm mb-4">
              <a href="/" className="hover:underline">Home</a> /{" "}
              <a href="/store" className="hover:underline">Store</a> /{" "}
              <span className="text-black">{product.name}</span>
            </nav>

            <h1 className="text-4xl text-black font-bold">{product.name}</h1>
            <p className="text-[41.4px] leading-tight text-black mt-4">{formatVND(product.price)}</p>

            {/* Tabs */}
            <div className="flex mt-4 border-b border-gray-300">
              <button
                className={`flex-1 py-2 text-center ${
                  activeTab === "description"
                    ? "border-b-2 border-black text-black font-semibold"
                    : "text-gray-500"
                }`}
                onClick={() => setActiveTab("description")}
              >
                Product Description
              </button>
              <button
                className={`flex-1 py-2 text-center ${
                  activeTab === "materials"
                    ? "border-b-2 border-black text-black font-semibold"
                    : "text-gray-500"
                }`}
                onClick={() => setActiveTab("materials")}
              >
                Materials
              </button>
            </div>

            {activeTab === "description" && (
              <p className="mt-4">{productDescription(product)}</p>
            )}
            {activeTab === "materials" && (
              <p className="mt-4">
                {productMaterials(product)}
              </p>
            )}

            {/* Colors */}
            {!variant && colors.length > 0 && (
              <div className="mt-4">
                <p className="text-black font-semibold">
                  Product color: <span>{selectedColor}</span>
                </p>
                <p className="mt-2 font-light">Select a color</p>
                <div className="flex space-x-10 mt-2">
                  {colors.map((color, i) => (
                    <div
                      key={i}
                      onClick={() => setSelectedColor(color)}
                      className={`w-12 h-12 rounded-full border-2 cursor-pointer ${
                        selectedColor === color ? "border-black" : "border-gray-300 bg-[#F5F5F5]/50 text-black"
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>
            )}

            {variant && (
              <fieldset className="mt-4">
                <legend className="text-black font-semibold">Product Colour</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(siblings.length ? siblings : [product]).map(item => {
                    const label = colourLabel(catalogVariant(item).colour);
                    const selected = String(item.id) === String(product.id);
                    return (
                      <button key={item.id} type="button" aria-pressed={selected}
                        onClick={() => selectVariant(item.id)}
                        className={`rounded border px-4 py-2 ${selected ? "border-[#434237] bg-[#434237] text-white" : "border-gray-300 bg-[#F5F5F5]/50 text-black"}`}>
                        {label}
                      </button>
                    );
                  })}
                </div>
                {changingProduct && error && <p role="alert" className="mt-2 text-sm text-[#434237]">
                  Could not load this colour. Select it again to retry.
                </p>}
              </fieldset>
            )}

            {/* Sizes */}
            {sizes.length > 0 && (
              <div className="mt-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-black font-semibold">Product size</p>
                  <button type="button" onClick={() => sizeChartRef.current?.showModal()}
                    className="text-sm text-[#434237] underline underline-offset-4 hover:text-black focus-visible:outline focus-visible:outline-2 rounded px-2 py-1">
                    Size guide
                  </button>
                </div>
                <div className="flex flex-wrap gap-4 mt-2">
                  {sizes.map((size) => (
                    <button
                      key={size}
                      onClick={() => {
                        setSelectedSize(size);
                        setQty(1);
                      }}
                      aria-pressed={selectedSize === size}
                      className={`w-12 h-12 border font-Jsans leading-none text-center rounded cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${size === "2XL" ? "text-lg" : "text-xl"} ${
                        selectedSize === size
                          ? "border-[#434237] font-bold bg-[#434237] text-white ring-2 ring-[#BFAF92] ring-offset-2"
                          : "border-gray-300 bg-[#F5F5F5]/50 text-black"
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quantity stepper */}
            <div className="mt-5">
              <p className="text-black font-semibold mb-2">Quantity</p>
              <div className="inline-flex items-center rounded-full border border-black/20 bg-[#efe5d6] px-2">
                <button
                  onClick={decQty}
                  className="grid h-10 w-10 place-items-center rounded-full hover:bg-black/10"
                  aria-label="Decrease quantity"
                  disabled={qty <= 1}
                >
                  –
                </button>
                <input
                  value={qty}
                  onChange={onQtyInput}
                  className="w-12 text-center bg-transparent outline-none"
                />
                <button
                  onClick={incQty}
                  className="grid h-10 w-10 place-items-center rounded-full hover:bg-black/10"
                  aria-label="Increase quantity"
                  disabled={qty >= Math.max(1, maxAllowed)}
                  title={
                    qty >= Math.max(1, maxAllowed)
                      ? `Only ${maxAllowed} available in this size`
                      : undefined
                  }
                >
                  +
                </button>
              </div>
              {Number.isFinite(maxAllowed) && (
                <div className="mt-1 text-sm text-gray-600">
                  {maxAllowed} available in this size
                </div>
              )}
            </div>

            {/* Show Fulfillment Options button (if inventory allows) */}
            {!isOutOfStock && !showFulfillment && (
              <div className="mt-6 flex gap-2">
                <button
                  className="w-full min-h-14 py-3 px-5 rounded-lg border border-[#434237] font-medium transition text-white bg-[#434237] shadow-md hover:bg-[#353535] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                  disabled={changingProduct}
                  onClick={() => setShowFulfillment(true)}
                >
                  Pick up at Store
                </button>
              </div>
            )}

            {/* Fulfillment Options Panel */}
            {showFulfillment && !changingProduct && !isOutOfStock && (
              <div className=" mx-auto max-w-5xl ">
                <FulfillmentOptions
                  initialMethod="pickup"
                  product={product}
                  selectedSize={selectedSize}
                  requestedQty={qty}
                  onSelect={async (fulfillmentChoice) => {
                    setFulfillmentData(fulfillmentChoice);
                    const sizeId = getSelectedSizeId();
                    const safeQty = Math.max(1, Math.min(fulfillmentChoice.totalQty ?? qty, maxAllowed));
                    
                    // Convert fulfillment data to API format
                    let fulfillmentPayload = { method: fulfillmentChoice.method };
                    
                    if (fulfillmentChoice.method === 'ship') {
                      // For shipping, use the first source (primary source)
                      const primarySource = fulfillmentChoice.allocation?.items?.[0];
                      if (primarySource) {
                        fulfillmentPayload.sourceBranchId = primarySource.branchId || null;
                        fulfillmentPayload.allocationNote = fulfillmentChoice.allocation.items
                          .map(item => `${item.quantity} from ${item.location}`)
                          .join(', ');
                      }
                    } else if (fulfillmentChoice.method === 'pickup') {
                      // For pickup, use pickupBranchId instead of sourceBranchId
                      fulfillmentPayload.pickupBranchId = fulfillmentChoice.store?.branchId || null;
                      fulfillmentPayload.allocationNote = fulfillmentChoice.option?.label || 'Pickup at store';
                    }
                    
                    // Add to cart with fulfillment metadata
                    const added = await addToCart(product, {
                      selectedColor,
                      selectedSize,
                      sizeId,
                      qty: safeQty,
                      fulfillment: fulfillmentPayload
                    });
                    if (!added) return;

                    // Reset fulfillment UI
                    setShowFulfillment(false);
                    setFulfillmentData(null);
                  }}
                />
                <button
                  className="mt-4 text-[#434237] hover:underline"
                  onClick={() => {
                    setShowFulfillment(false);
                    setFulfillmentData(null);
                  }}
                >
                  ← Back to product
                </button>
              </div>
            )}

            {/* Quick Add to cart (if user doesn't want fulfillment options) */}
            {!isOutOfStock && !showFulfillment && (
              <button
                className="mt-3 min-h-14 py-3 px-5 w-full rounded-lg border border-[#434237] font-medium transition text-[#434237] bg-transparent hover:bg-[#efe5d6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                disabled={changingProduct}
                onClick={async () => {
                  const sizeId = getSelectedSizeId();
                  const safeQty = Math.max(1, Math.min(qty, maxAllowed));
                  if (safeQty <= 0) return;
                  if (!canShip) { showCartNotice({ name: 'Online warehouse' }, 'Online warehouse has insufficient stock. Please choose Pick up at Store.'); return; }
                  // Default: ship from warehouse
                  const added = await addToCart(product, {
                    selectedColor, 
                    selectedSize, 
                    sizeId, 
                    qty: safeQty,
                    fulfillment: { method: 'ship' }
                  });
                  if (!added) return;
                }}
              >
                Ship to Home
              </button>
            )}
            {!isOutOfStock && !showFulfillment && !canShip && <p className="mt-2 text-sm text-[#8a4935]">Online warehouse has insufficient stock. Choose Pick up at Store to check local availability.</p>}

            {!isOutOfStock && !showFulfillment && (
              <div className="mt-4 flex items-center gap-2 text-sm text-[#434237]">
                {!changingProduct && <ShareProductButton product={product} />}<span>Share with friends</span>
              </div>
            )}

            {/* Out of stock button */}
            {isOutOfStock && (
              <div className="mt-6 flex gap-2">
                <button
                  className=" flex-1 py-3 px-6 w-full rounded-lg transition text-white bg-gray-400"
                  disabled={true}
                  title="Out of stock for this size"
                >
                  Out of stock
                </button>
                {product && <ShareProductButton product={product} />}
              </div>
            )}
          </div>
        </div>



        {/* Details blocks */}
        {!showFulfillment && product.details && (
          <div
            className="border-t border-[#434237] mt-20 mx-8"
            style={{ borderTopWidth: "0.5px" }}
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-48 mt-20 px-20 mx-auto">
              {Object.keys(product.details).map((key) => (
                <div key={key} className="text-left">
                  <h3 className="font-Jsans font-extralight text-base">
                    {key.toUpperCase()}
                  </h3>
                  <h3 className="mt-2 font-Jsans text-xl text-[#434237]">
                    {product.details[key].title}
                  </h3>
                  <p className="mt-2 font-Jsans font-light text-base text-[#353535]">
                    {product.details[key].description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Reviews (before suggestions) */}
        {!showFulfillment && (
          <section className="mt-20 px-8 mx-auto">
          <div className="flex items-center text-lg">
            <span className="text-4xl font-kaisei text-[#434237] tracking-wide">
              {Number(ratingStats.averageRating || 0).toFixed(1)}
            </span>
            <div className="text-[#434237] mx-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <span
                  key={star}
                  className={`text-3xl ${
                    star <= Math.round(ratingStats.averageRating || 0)
                      ? "text-yellow-500"
                      : "text-gray-300"
                  }`}
                >
                  ★
                </span>
              ))}
            </div>
            <span className="pt-2 text-2xl font-Jsans font-light text-[#353535]">
              | {ratingStats.totalReviews} reviews
            </span>
          </div>

          {commentsLoading ? (
            <div className="ml-16 py-20 text-center">
              <p className="text-[#353535]">Loading reviews...</p>
            </div>
          ) : comments.length > 0 ? (
            comments.map((comment) => (
              <div
                key={comment.id}
                className="ml-16 py-20 border-b border-[#434237] font-Jsans text-xl"
              >
                <div className="grid grid-cols-1 lg:grid-cols-[150px_1fr] gap-4 items-justify-start">
                  <div>
                    <p className="text-2xl text-[#353535]">{comment.user.name}</p>
                    <p className="text-sm font-light text-[#353535]">
                      {comment.isVerifiedPurchase ? "Verified Buyer" : "Customer"}
                    </p>
                    {comment.transactionDetail?.size && (
                      <p className="text-xs text-gray-500">
                        Size: {comment.transactionDetail.size.label}
                      </p>
                    )}
                    {comment.heightCm != null && <p className="text-xs text-gray-600">Height: {comment.heightCm} cm</p>}
                    {comment.weightKg != null && <p className="text-xs text-gray-600">Weight: {comment.weightKg} kg</p>}
                  </div>
                  <div className="lg:ml-32">
                    <div className="flex items-center mb-2">
                      <span className="text-[#434237] text-base">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <span
                            key={star}
                            className={`text-xl ${
                              star <= comment.rating ? "text-yellow-500" : "text-gray-300"
                            }`}
                          >
                            ★
                          </span>
                        ))}
                      </span>
                      <span className="text-[#434237] text-lg lg:ml-2 ml-1">
                        {new Date(comment.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-[#353535] font-light max-w-[90%]">{comment.content}</p>
                    {comment.photo?.startsWith("data:image/jpeg;base64,") && (
                      <img src={comment.photo} alt="Customer review photo" loading="lazy"
                        className="mt-3 max-h-64 max-w-full rounded-lg object-contain" />
                    )}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="ml-16 py-20 text-center">
              <p className="text-[#353535]">
                No reviews yet. Be the first to review this product!
              </p>
            </div>
          )}
          </section>
        )}

        {/* Suggestions carousel — bottom (đÃ SỬA) */}
        {!showFulfillment && (!relatedLoading && relatedProducts.length === 0) ? null : (
          <section className="mt-20 px-8 relative">
            <div className="flex items-end justify-between mb-6">
              <h2 className="text-2xl font-Jsans text-[#353535]">You may also like</h2>
              {!relatedLoading && relatedProducts.length > 0 && (
                <a href="/store" className="text-sm text-gray-600 hover:underline">
                  View more
                </a>
              )}
            </div>

            {relatedLoading ? (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="animate-pulse">
                    <div className="w-full h-56 bg-gray-200 rounded" />
                    <div className="h-4 bg-gray-200 rounded mt-3 w-3/4" />
                    <div className="h-4 bg-gray-200 rounded mt-2 w-1/2" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="relative">
                {/* side fade overlays (match #f5edde background) */}
                <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-[rgba(245,237,222,1)] to-[rgba(245,237,222,0)]" />
                <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[rgba(245,237,222,1)] to-[rgba(245,237,222,0)]" />

                {/* Chevron arrows */}
                <button
                  onClick={() => canLeft && scrollByAmount(-1)}
                  aria-label="Scroll left"
                  aria-disabled={!canLeft}
                  className={`hidden md:flex absolute -left-2 top-1/2 -translate-y-1/2 z-10
                              h-10 w-10 items-center justify-center rounded-full
                              text-[#353535] hover:text-black transition disabled:hidden
                              ${canLeft ? "opacity-100" : "opacity-40 pointer-events-none"}`}
                >
                  <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>

                <button
                  onClick={() => canRight && scrollByAmount(1)}
                  aria-label="Scroll right"
                  aria-disabled={!canRight}
                  className={`hidden md:flex absolute -right-2 top-1/2 -translate-y-1/2 z-10
                              h-10 w-10 items-center justify-center rounded-full
                              text-[#353535] hover:text-black transition disabled:hidden
                              ${canRight ? "opacity-100" : "opacity-40 pointer-events-none"}`}
                >
                  <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>

                {/* Slider */}
                <div
                  ref={sliderRef}
                  className="flex gap-5 overflow-x-auto scrollbar-hide scroll-smooth pr-2"
                  style={{ scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch" }}
                >
                  {relatedProducts.map((p) => {
                    const img =
                      p?.mainImg?.url ||
                      (Array.isArray(p?.extraImgs) && p.extraImgs[0]?.url) ||
                      "";
                    const sizesText =
                      Array.isArray(p?.sizes) && p.sizes.length > 0
                        ? [...(typeof p.sizes[0] === "object" ? p.sizes.map((s) => s.label) : p.sizes)].sort((a, b) => sizeRank(a) - sizeRank(b)).join(", ")
                        : "Free size";
                    const colors = Array.isArray(p?.colors) ? p.colors.slice(0, 6) : [];
                    const stats = statsMap[p.id] || { avg: 0, total: 0 };

                    return (
                      <a
                        key={p.id}
                        href={`/product?id=${p.id}`}
                        className="
                          min-w-[80%] sm:min-w-[48%] md:min-w-[33.3333%] lg:min-w-[25%]
                          max-w-[360px] group block rounded-lg overflow-hidden hover:shadow-md transition-shadow
                          bg-transparent border-none
                        "
                        style={{ scrollSnapAlign: 'start' }}
                      >
                        {/* Ảnh nhỏ đồng đều */}
                        <div className="w-full aspect-[3/4] overflow-hidden bg-[#f0e7d8]">
                          {img ? (
                            <img
                              src={img}
                              alt={p.name}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              loading="lazy"
                            />
                          ) : (
                            <div className="w-full h-full grid place-items-center text-gray-400">
                              No image
                            </div>
                          )}
                        </div>
                        <div className="p-3">
                          {/* swatch + size + tim */}
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-1">
                              {colors.map((c, i) => (
                                <span
                                  key={i}
                                  className="inline-block h-3.5 w-3.5 rounded-full border border-black/10"
                                  style={{ backgroundColor: c }}
                                  title={c}
                                />
                              ))}
                              {Array.isArray(p?.colors) && p.colors.length > 6 && (
                                <span className="text-[11px] text-gray-600 ml-1">+{p.colors.length - 6}</span>
                              )}
                            </div>
                            <div className="text-[11px] text-gray-600">{sizesText}</div>
                            <button
                              type="button"
                              onClick={(e) => e.preventDefault()}
                              className="ml-2 text-gray-500 hover:text-[#353535]"
                              aria-label="Favorite"
                              title="Add to favorites"
                            >
                              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6">
                                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/>
                              </svg>
                            </button>
                          </div>

                          <h3 className="text-base font-medium text-[#353535] line-clamp-2">
                            {p.name}
                          </h3>
                          <p className="mt-1 text-sm text-black">{formatVND(p.price)}</p>

                          <div className="mt-1 flex items-center gap-1 text-[13px] text-[#353535]">
                            <span className="text-[15px] leading-none">
                              {"★★★★★".slice(0, Math.round(stats.avg)) + "☆☆☆☆☆".slice(Math.round(stats.avg))}
                            </span>
                            <span className="ml-1">{(stats.avg || 0).toFixed(1)}</span>
                            <span className="text-gray-500">({stats.total})</span>
                          </div>
                        </div>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      <dialog ref={sizeChartRef} aria-labelledby="size-chart-title"
        onKeyDown={event => {
          if (event.key === "Escape") { event.preventDefault(); event.currentTarget.close(); }
        }}
        onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        className="m-auto w-[60vw] h-[60vh] max-w-none max-h-none p-0 rounded-2xl bg-[#f7f3ec] text-[#434237] shadow-2xl backdrop:bg-black/50 max-sm:w-[94vw] max-sm:h-[76vh]">
        <div className="h-full flex flex-col p-4 sm:p-6">
          <div className="flex items-center justify-between gap-4 mb-2">
            <h2 id="size-chart-title" className="font-Jsans text-xl">Size guide</h2>
            <button type="button" autoFocus onClick={() => sizeChartRef.current?.close()}
              aria-label="Close size guide" className="rounded-full w-10 h-10 border border-[#434237]/30 hover:bg-[#efe5d6] text-xl shrink-0">×</button>
          </div>
          <div className="font-Jsans flex-1 min-h-0 flex flex-col gap-3 overflow-auto">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 flex-1 min-h-0 max-md:shrink-0">
              {SIZE_GUIDES.map(guide => (
                <section key={guide.title} className="flex flex-col min-h-0 max-md:min-h-[260px]">
                  <h3 className="text-lg font-semibold mb-2">{guide.title}</h3>
                  <table className="w-full h-full table-fixed text-center text-sm lg:text-base border-collapse">
                    <caption className="sr-only">{guide.title} reference body measurements</caption>
                    <thead className="bg-[#434237] text-white"><tr>
                      {["Size", "Height", "Weight", "Chest"].map((label, i) => <th key={label} scope="col" className="px-1 py-2 font-medium">{label}{i > 0 && <span className="block text-xs opacity-80">{i === 2 ? "kg" : "cm"}</span>}</th>)}
                    </tr></thead>
                    <tbody>{guide.rows.map((row, index) => <tr key={row[0]} className={index % 2 === 0 ? "bg-[#efe5d6]" : "bg-[#f7f3ec]"}>
                      {row.map((value, i) => i === 0 ? <th key={i} scope="row" className="px-1 py-2 font-semibold">{value}</th> : <td key={i} className="px-1 py-2">{value}</td>)}
                    </tr>)}</tbody>
                  </table>
                </section>
              ))}
            </div>
            <p className="text-xs text-[#434237]/75 shrink-0">Reference measurements for the demo. Measure chest around the fullest part; confirm actual product measurements for fit.</p>
          </div>
        </div>
      </dialog>
      <Footer />
    </div>
  );
};

export default ProductDetail;
