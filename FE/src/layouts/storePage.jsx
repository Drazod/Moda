import { catalogRepresentatives, catalogVariant, isDiscoverable, shopProductName, sortByColourCoverage, readRecentlyViewed } from "../utils/catalogVariants";
import React, { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import Header from "../components/header";
import Footer from "../components/footer";
import middle from "../assets/store/middle.png";
import smalleft from "../assets/store/smalleft.png";
import bigleft from "../assets/store/bigleft.png";
import left from "../assets/store/left.png";
import right from "../assets/store/right.png";
import bigright from "../assets/store/bigright.png";
import smallright from "../assets/store/smallright.png";
import down from "../assets/store/down.png";
import alt from "../assets/store/alt.png";
import axiosInstance from '../configs/axiosInstance';
import { HiOutlineSparkles,HiSparkles } from "react-icons/hi2";
import VirtualTryOn from '../components/VirtualTryOn';

const sortOptions = [
  ["best", "Best sellers"], ["price-up", "Price: low to high"],
  ["price-down", "Price: high to low"], ["oldest", "Oldest"], ["newest", "Newest"],
];
const priceRanges = [[0, 200000], [201000, 300000], [301000, 400000], [401000, 500000]];
const sizes = ["S", "M", "L", "XL", "2XL"];

function ShopMenu({ label, options, selected, onSelect, openMenu, setOpenMenu, multiple = false }) {
  const open = openMenu === label;

  return (
    <div className="relative" onBlur={event => {
      if (open && !event.currentTarget.contains(event.relatedTarget)) setOpenMenu(null);
    }} onKeyDown={event => {
      if (open && event.key === "Escape") {
        event.stopPropagation();
        event.currentTarget.querySelector("button").focus();
        setOpenMenu(null);
      }
    }}>
      <button type="button" aria-expanded={open} aria-controls={`shop-${label}-options`}
        onClick={() => setOpenMenu(open ? null : label)}
        className={`flex min-h-10 min-w-[6rem] items-center justify-between gap-3 rounded-full border px-4 font-semibold ${selected.some(value => value !== "" && value !== -1)
          ? "border-[#434237] bg-[#434237] text-white"
          : "border-[#BFAF92] text-[#434237] hover:bg-[#fffaf1]"}`}>
        {label}{selected.some(value => value !== "" && value !== -1) ? ` (${selected.length})` : ""}<span aria-hidden="true">⌄</span>
      </button>
      <fieldset id={`shop-${label}-options`} hidden={!open}
        className="absolute left-0 z-20 top-full w-max min-w-full max-w-[70vw] space-y-1 rounded-xl border border-[#BFAF92] bg-[#fffaf1] p-2 text-[#434237] shadow-lg">
        <legend className="sr-only">{label}</legend>
        {options.map(([value, title]) => {
          const checked = selected.includes(value);
          return (
            <label key={value} onMouseDown={event => {
              // Keep focus inside the dropdown until label text activates its input.
              if (event.target === event.currentTarget) event.preventDefault();
            }} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-4 py-2.5 ${checked
              ? "bg-[#E6DAC4] font-semibold" : "hover:bg-[#FAF5EA]"}`}>
              <input type={multiple ? "checkbox" : "radio"} name={`shop-${label}`}
                checked={checked} onChange={() => onSelect(value)} className="accent-[#434237]" />
              {title}
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}

// The first eight default Shop cards use verified colour variants, not replacement assets.
const shopCoverColours = {
  "08129_00": "pink",
  "14531_00": "green",
  "03493_00": "white",
  "11412_00": "blue",
  "03527_00": "orange",
  "02304_00": "purple",
  "11050_00": "brown",
  "05898_00": "black",
};

const FashionTemplate = () => {
  // ============================================================================
  // HOOKS & STATE
  // ============================================================================
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { key: navigationKey } = useLocation();
  const urlQuery = searchParams.get("q");

  // UI State
  const [showVirtualTryOn, setShowVirtualTryOn] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);

  // Filter State
  const [openMenu, setOpenMenu] = useState(null);
  const [sort, setSort] = useState("");
  const [priceIndex, setPriceIndex] = useState(-1);
  const priceRange = priceRanges[priceIndex];
  const [selectedCategory, setSelectedCategory] = useState("NEW");
  const [selectedSizes, setSelectedSizes] = useState([]);
  const [showOnlyAvailable, setShowOnlyAvailable] = useState(false);

  // Search State
  const [searchTerm, setSearchTerm] = useState(urlQuery ?? "");
  const [isAiSearchMode, setIsAiSearchMode] = useState(false);
  const [aiProducts, setAiProducts] = useState([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState(false);
  const query = searchTerm.trim();
  const invalidAiQuery = isAiSearchMode && Boolean(query) &&
    (!/^[a-z\d\p{P}\s]+$/iu.test(query) || !/[a-z]/i.test(query));
  const useAiResults = isAiSearchMode && Boolean(query) && !invalidAiQuery;

  // Data State
  const [products, setProducts] = useState([]);
  const recentSlider = useRef(null);
  const [recentHistory, setRecentHistory] = useState(readRecentlyViewed);
  useEffect(() => {
    const refreshRecent = () => setRecentHistory(readRecentlyViewed());
    window.addEventListener('pageshow', refreshRecent);
    window.addEventListener('storage', refreshRecent);
    return () => {
      window.removeEventListener('pageshow', refreshRecent);
      window.removeEventListener('storage', refreshRecent);
    };
  }, []);
  const recentProducts = recentHistory.map(({ id }) => products.find(product =>
    product.id === id && isDiscoverable(product)
  )).filter(Boolean);
  const scrollRecent = direction => {
    const slider = recentSlider.current;
    slider?.scrollBy({ left: direction * slider.clientWidth, behavior: 'smooth' });
  };
  const [categories, setCategories] = useState(["NEW"]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // ============================================================================
  // EFFECTS
  // ============================================================================
  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const res = await axiosInstance.get('/category/list');
        const fetchedCategories = res.data.map(cat => cat.name);
        setCategories(["NEW", ...fetchedCategories]);
      } catch (err) {
        console.error("Failed to fetch categories:", err);
      }
    };
    fetchCategories();
  }, []);

  useEffect(() => {
    const fetchProducts = async () => {
      setLoading(true);
      setError("");
      try {
        const res = await axiosInstance.get('/clothes/list');
        setProducts(res.data);
      } catch (err) {
        setError("Failed to load products.");
      } finally {
        setLoading(false);
      }
    };
    fetchProducts();
  }, []);

  useEffect(() => {
    setSearchTerm(urlQuery ?? "");
    setIsAiSearchMode(false);
    setSelectedCategory("NEW");
    setPriceIndex(-1);
    setSort("");
    setOpenMenu(null);
    setSelectedSizes([]);
  }, [navigationKey, urlQuery]);

  useEffect(() => {
    if (!useAiResults) return;

    const controller = new AbortController();
    setAiLoading(true);
    setAiError(false);
    const timer = setTimeout(async () => {
      try {
        const res = await axiosInstance.post('/search/semantic-search', { query }, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setAiProducts(res.data);
      } catch {
        if (!controller.signal.aborted) setAiError(true);
      } finally {
        if (!controller.signal.aborted) setAiLoading(false);
      }
    }, 800);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, useAiResults]);

  // ============================================================================
  // COMPUTED VALUES
  // ============================================================================
  const matchingProducts = catalogRepresentatives((useAiResults && !aiError ? aiProducts : products).filter((product) => {
    if (!isDiscoverable(product)) return false;
    // Text search (skip if AI mode)
    if ((!useAiResults || aiError) && query && !product.name.toLowerCase().includes(query.toLowerCase())) {
      return false;
    }

    // Category filter
    if (selectedCategory !== "NEW") {
      const categoryName = product.category?.name;
      if (!categoryName?.toLowerCase().includes(selectedCategory.toLowerCase())) {
        return false;
      }
    }

    if (priceRange && (product.price < priceRange[0] || product.price > priceRange[1])) {
      return false;
    }

    // Size filter
    if (selectedSizes.length > 0) {
      const productSizes = product.sizes || [];
      const hasSelectedSize = productSizes.some(size =>
        selectedSizes.includes(size.label) && size.quantity > 0
      );
      if (!hasSelectedSize) {
        return false;
      }
    }

    if (showOnlyAvailable && !(product.sizes || []).some(size => size.quantity > 0)) return false;
    return true;
  }));
  const defaultProducts = useAiResults && !aiError ? matchingProducts : sortByColourCoverage(matchingProducts, products);
  const salesByStyle = new Map();
  if (sort === "best") {
    for (const product of products) {
      const style = catalogVariant(product)?.family ?? product.id;
      salesByStyle.set(style, (salesByStyle.get(style) ?? 0) + (product.unitsSold ?? 0));
    }
  }
  const sales = product => salesByStyle.get(catalogVariant(product)?.family ?? product.id) ?? 0;
  const date = product => new Date(product.createdAt).getTime();
  const comparators = {
    best: (a, b) => sales(b) - sales(a),
    "price-up": (a, b) => a.price - b.price,
    "price-down": (a, b) => b.price - a.price,
    oldest: (a, b) => date(a) - date(b) || a.id - b.id,
    newest: (a, b) => date(b) - date(a) || b.id - a.id,
  };
  const useShopCovers = !sort && !query && selectedCategory === "NEW" &&
    !priceRange && !selectedSizes.length && !showOnlyAvailable;
  const filteredProducts = sort ? [...defaultProducts].sort(comparators[sort]) :
    useShopCovers ? defaultProducts.map((product, index) => {
      const family = catalogVariant(product)?.family;
      const colour = shopCoverColours[family];
      if (index >= 8 || !colour) return product;
      return products.find(candidate => {
        const variant = catalogVariant(candidate);
        return variant?.family === family && variant.colour === colour &&
          candidate.mainImg?.url && isDiscoverable(candidate) &&
          !candidate.description?.includes("not the selected color");
      }) ?? product;
    }) : defaultProducts;

  // ============================================================================
  // UTILITY FUNCTIONS
  // ============================================================================
  const formatVND = (v) =>
    (Number(v) || 0).toLocaleString("vi-VN", {
      maximumFractionDigits: 0,
    }) + " VND";

  // ============================================================================
  // EVENT HANDLERS
  // ============================================================================
  const handleCategoryClick = (category) => {
    setSelectedCategory(category);
  };

  return (
    <div className="relative-container noise-overlay min-h-screen flex flex-col">
      <Header />
      {/* Hero Section */}
      <section className="relative pt-52 h-full flex flex-col items-center justify-center">
        {/* Hero Title */}
        <div className="text-center mb-10">
          <h1 className="text-5xl font-bold mb-6 font-Jsans text-[#353535]">
            Make Your Fashion Look <br /> More Charming
          </h1>
        </div>
        <div className="h-full grid grid-cols-5 gap-1  p-8 place-items-center">
          {/* Top Row - Single Image */}
          <div className="col-span-1 col-start-1 ">
            <img
              src={left}
              alt="Image 1"
              className="w-full h-full object-cover transition-transform duration-100 hover:scale-110"
            />
          </div>

          <div className="col-span-1 col-start-2">
            <div className="grid grid-rows-2 gap-0 place-items-start">
              <img
                src={smalleft}
                alt="Image 2"
                className="w-full h-auto object-cover transition-transform duration-100 hover:scale-110"
              />
              <img
                src={bigleft}
                alt="Image 3"
                className="w-full h-auto object-cover transition-transform duration-100 hover:scale-110"
              />
            </div>
          </div>
          <div className="col-span-1 col-start-3 ">
            <img
              src={middle}
              alt="Image 4"
              className="w-full h-full object-cover transition-transform duration-100 hover:scale-110"
            />
          </div>
          <div className="col-span-1 col-start-4">
            <div className="grid grid-rows-2 gap-0 place-items-end">
              <img
                src={bigright}
                alt="Image 5"
                className="w-full h-auto object-cover transition-transform duration-100 hover:scale-110"
              />
              <img
                src={smallright}
                alt="Image 6"
                className="w-full h-auto object-cover transition-transform duration-100 hover:scale-110"
              />
            </div>
          </div>
          <div className="col-span-1 col-start-5">
            <img
              src={right}
              alt="Image 7"
              className="w-full h-full object-cover transition-transform duration-100 hover:scale-110"
            />
          </div>
        </div>




        <div className="mt-20 grid grid-cols-3 gap-4 pb-8 px-12">
          {/* Quote Section */}
          <blockquote className=" font-Jsans font-medium text-[#434237] text-2xl leading-[50px]">
            <p className="text-[128px] font-jokey">“</p>
            <p>
              Find your everyday favorites. Explore simple pieces and make them your own.
            </p>
          </blockquote>
          <div className="flex justify-center mt-auto ">
            <button className="flex flex-row items-center bg-[#E6DAC4] px-6 py-2 rounded-xl  text-black font-bold text-base font-Jsans shadow-md border-[0.5px] border-[#A3A3A3] hover:bg-gray-300 transition">
              <span>SCROLL DOWN</span>
              <div className="relative ml-2 top-1 transform -translate-y-1/2 flex flex-col items-center">
                <img
                  src={down}
                  alt="Scroll Down Icon"
                  className="w-full h-full animate-move-down"
                />
                <img
                  src={down}
                  alt="Scroll Down Icon"
                  className="w-full h-full animate-move-down"
                />
              </div>
            </button>
          </div>
          {/* Pagination */}
          <div className="flex space-x-4 mt-auto ml-auto mr-8 z-10 items-center">
            <button  className="border-2 h-12 w-12 flex justify-center items-center align-middle rounded-full text-white hover:bg-gray-400">
              {"<"}
            </button>
            <button  className=" h-12 w-12 flex justify-center items-center align-middle rounded-full bg-[#434237] text-white hover:bg-gray-400">
              {">"}
            </button>
            <span className=" text-[#434237] font-kaisei text-5xl ">01   <span className="text-base">/ 05 </span></span>
          </div>
        </div>
      </section>


      {/* Product Grid Section */}
      <section className="py-8 h-full font-abeezee ">
        <div className="w-full px-8 flex gap-8">
          {/* Left Sidebar - Categories */}
          <aside className="w-64 border-t border-[#434237] flex-shrink-0 space-y-6 pt-4">
            {/* Category Links */}
            <div className="space-y-0">
              <button
                onClick={() => handleCategoryClick('NEW')}
                className={`block w-full text-left py-1.5 text-[0.9625rem] transition-colors ${
                  selectedCategory === 'NEW'
                    ? 'font-normal text-[#434237]'
                    : 'text-[#8B7355] hover:text-[#434237]'
                }`}
              >
                All Products
              </button>
              <button
                onClick={() => handleCategoryClick('NEW')}
                className="block w-full text-left py-1.5 text-[0.9625rem] text-[#8B7355] hover:text-[#434237]"
              >
                New Arrivals
              </button>
              <button
                onClick={() => handleCategoryClick('BEST SELLERS')}
                className={`block w-full text-left py-1.5 text-[0.9625rem] transition-colors ${
                  selectedCategory === 'BEST SELLERS'
                    ? 'font-normal text-[#434237]'
                    : 'text-[#8B7355] hover:text-[#434237]'
                }`}
              >
                Finish Samples
              </button>
              <button className="block w-full text-left py-1.5 text-[0.9625rem] text-[#8B7355] hover:text-[#434237]">
                Quick Ship
              </button>
            </div>

            {/* Categories Section */}
            <div>
              <h3 className="font-normal text-[0.9625rem] mb-2 text-[#434237]">Categories</h3>
              <div className="space-y-0">
                {categories.slice(1).filter(category => products.some(product =>
                  product.category?.name === category && isDiscoverable(product)
                )).map((category, index) => (
                  <button
                    key={index}
                    onClick={() => handleCategoryClick(category)}
                    aria-pressed={selectedCategory === category}
                    className={`block w-full rounded-md py-1.5 pl-4 text-left text-[0.9625rem] transition-colors ${
                      selectedCategory === category
                        ? 'bg-[#BFAF92] font-semibold text-[#25241e]'
                        : 'text-[#8B7355] hover:bg-[#BFAF92]/30 hover:text-[#434237]'
                    }`}
                  >
                    {category}
                  </button>
                ))}
              </div>
            </div>

            {/* Collections */}
            <div>
              <h3 className="font-normal text-[0.9625rem] mb-2 text-[#434237]">Collections</h3>
              <div className="space-y-0">
                <button className="block w-full text-left py-1.5 text-[0.9625rem] text-[#8B7355] hover:text-[#434237]">
                  Featured
                </button>
                <button className="block w-full text-left py-1.5 text-[0.9625rem] text-[#8B7355] hover:text-[#434237]">
                  Seasonal
                </button>
              </div>
            </div>
          </aside>

          {/* Main Content Area */}
          <div className="flex-1 border-t border-[#434237] text-[0.9625rem] font-normal">
            <h1 className="my-3 text-[1.65rem] text-[#434237]">
              {selectedCategory === 'NEW' ? 'All Products' : selectedCategory}
            </h1>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                <ShopMenu label="Sort" options={[["", "Default"], ...sortOptions]}
                  selected={[sort]} onSelect={setSort}
                  openMenu={openMenu} setOpenMenu={setOpenMenu} />
                <ShopMenu label="Price" options={[[-1, "Any price"], ...priceRanges.map(([min, max], index) => [
                  index, `${min.toLocaleString("vi-VN")}–${formatVND(max)}`,
                ])]} selected={[priceIndex]} onSelect={setPriceIndex}
                  openMenu={openMenu} setOpenMenu={setOpenMenu} />
                <ShopMenu label="Size" multiple options={sizes.map(size => [size, size])}
                  selected={selectedSizes} onSelect={size => setSelectedSizes(current => current.includes(size)
                    ? current.filter(value => value !== size) : [...current, size])}
                  openMenu={openMenu} setOpenMenu={setOpenMenu} />
              </div>
              <div className={`flex w-full max-w-sm flex-1 basis-48 items-center gap-2 rounded-full border px-3 py-1.5 transition-colors ${isAiSearchMode
                ? 'border-[#87613d] bg-[#fffaf1] ring-2 ring-[#b39471]/70 shadow-sm'
                : 'border-[#434237] focus-within:ring-2 focus-within:ring-[#BFAF92]'}`}>
                <input type="search" aria-label={isAiSearchMode ? "AI Search" : "Search"}
                  autoFocus={searchParams.get("focus") === "search"}
                  placeholder={isAiSearchMode ? "Search in English…" : "Search by product name"}
                  className="min-w-0 flex-1 bg-transparent px-2 py-1 text-[#434237] outline-none lg:w-48"
                  value={searchTerm} onChange={event => setSearchTerm(event.target.value)} />
                <button type="button" aria-label="AI Search mode" aria-pressed={isAiSearchMode}
                  onClick={() => setIsAiSearchMode(active => !active)}
                  className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 font-semibold transition-colors focus-visible:outline focus-visible:outline-2 ${isAiSearchMode
                    ? 'bg-[#664529] text-[#fffaf1] shadow-sm'
                    : 'border border-[#BFAF92] text-[#434237] hover:bg-[#fffaf1]'}`}>
                  {isAiSearchMode
                    ? <HiSparkles className="text-lg motion-safe:animate-pulse" aria-hidden="true" />
                    : <HiOutlineSparkles className="text-lg" aria-hidden="true" />}
                  <span>AI</span>
                </button>
              </div>
            </div>

            {invalidAiQuery && <p role="status" className="mb-4">Enter your AI search in English.</p>}
            {useAiResults && aiError && (
              <p role="status" className="mb-4">AI search unavailable. Showing product-name matches.</p>
            )}

            {/* Product Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {invalidAiQuery ? null : (loading || (useAiResults && aiLoading)) ? (
                <div className="col-span-4 text-center text-xl text-gray-500 py-12">Loading...</div>
              ) : error ? (
                <div className="col-span-4 text-center text-xl text-red-500 py-12">{error}</div>
              ) : filteredProducts.length === 0 ? (
                <div className="col-span-4 text-center text-xl text-gray-400 py-12">No products found.</div>
              ) : (
                filteredProducts.map((product) => (
                  <div
                    key={product.id}
                    className="cursor-pointer group"
                  >
                    {/* Product Image */}
                    <div 
                      className="relative bg-[#E8E4DC] mb-3 overflow-hidden" 
                      style={{ aspectRatio: '3/4' }}
                      onClick={() => navigate(`/product?id=${product.id}`)}
                    >
                      <img
                        src={product.mainImg?.url || product.image || ''}
                        alt={shopProductName(product)}
                        loading="lazy"
                        className={`w-full h-full ${["Pants", "Shorts"].includes(product.category?.name) ? "object-contain bg-[#f2f2f2]" : "object-cover"} group-hover:scale-105 transition-transform duration-300`}
                      />
                      
                      {/* Virtual Try-On Button - appears on hover */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedProduct(product);
                          setShowVirtualTryOn(true);
                        }}
                        className="absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-[#BFAF92] text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center gap-2 font-semibold text-[0.9625rem] hover:bg-[#a89d7e] z-10"
                      >
                        <HiSparkles className="text-lg" />
                        Try On
                      </button>
                    </div>

                    {/* Product Info */}
                    <div className="space-y-1">
                      <h3 className="text-[0.9625rem] font-normal text-gray-800 group-hover:underline">
                        <Link to={`/product?id=${product.id}`}>{shopProductName(product)}</Link>
                      </h3>
                      <p className="text-[0.9625rem] font-bold text-gray-600">
                        {formatVND(product.price)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>


      {recentProducts.length > 0 && (
        <section className="mt-20 px-8 relative" aria-labelledby="recently-viewed">
          <div className="mb-6 flex items-center justify-between gap-3">
            <h2 id="recently-viewed" className="text-2xl font-Jsans text-[#353535]">Recently viewed</h2>
            {recentProducts.length > 1 && <div className="flex gap-2 text-[#353535]">
              <button type="button" aria-label="Scroll recently viewed left" onClick={() => scrollRecent(-1)}
                className="h-10 w-10 rounded-full border border-current text-2xl hover:bg-[#f5edde]">‹</button>
              <button type="button" aria-label="Scroll recently viewed right" onClick={() => scrollRecent(1)}
                className="h-10 w-10 rounded-full border border-current text-2xl hover:bg-[#f5edde]">›</button>
            </div>}
          </div>
          <div ref={recentSlider} className="flex snap-x snap-mandatory gap-5 overflow-x-auto scrollbar-hide scroll-smooth">
            {recentProducts.map(product => {
              const image = product.mainImg?.url || product.extraImgs?.[0]?.url;
              return (
                <Link key={product.id} to={`/product?id=${product.id}`}
                  className="group block min-w-[80%] max-w-[360px] snap-start overflow-hidden rounded-lg transition-shadow hover:shadow-md sm:min-w-[48%] md:min-w-[33.3333%] lg:min-w-[25%]">
                  <div className="grid aspect-[3/4] w-full place-items-center overflow-hidden bg-[#f0e7d8]">
                    {image ? <img src={image} alt={shopProductName(product)} loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                      : <span className="text-gray-600">No image</span>}
                  </div>
                  <div className="p-3 font-Jsans text-[#353535]">
                    <p>{shopProductName(product)}</p>
                    <p className="text-sm">{Number(product.price).toLocaleString('vi-VN')} VND</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section className=" py-8 px-12 font-Jsans">
        <div className="container  text-left">
          <h2 className="text-3xl  mb-4">Quick Link</h2>
          <div className="flex flex-wrap gap-4 mb-6">
            <button className="px-6 py-2 flex items-center text-[#434237] rounded-full border border-[#434237] hover:bg-gray-300 transition">
            <span>Order Status</span>
            <img
              src={alt}
              alt="icon"
              className="w-6 h-auto object-contain" // Adjust width and height as needed
            />
            </button>
            <button className="px-6 py-2 flex items-center text-[#434237] rounded-full border border-[#434237] hover:bg-gray-300 transition">
              Shopping Help
              <img
              src={alt}
              alt="icon"
              className="w-6 h-auto object-contain" // Adjust width and height as needed
            />
            </button>
            <button className="px-6 py-2 flex items-center text-[#434237] rounded-full border border-[#434237] hover:bg-gray-300 transition">
              Return
              <img
              src={alt}
              alt="icon"
              className="w-6 h-auto object-contain" // Adjust width and height as needed
            />
            </button>
            <button className="px-6 py-2 flex items-center text-[#434237] rounded-full border border-[#434237] hover:bg-gray-300 transition">
              Your Saves
              <img
              src={alt}
              alt="icon"
              className="w-6 h-auto object-contain" // Adjust width and height as needed
            />
            </button>
          </div>
          <p className="text-[#434237] text-sm font-light leading-relaxed">
            Explore our clothing collection, check the size guide, and choose the delivery option that works for you.
          </p>
        </div>
      </section>


      {/* Footer Section */}
      <Footer />
      
      {/* Virtual Try-On Modal */}
      {showVirtualTryOn && selectedProduct && (
        <VirtualTryOn
          product={selectedProduct}
          onClose={() => {
            setShowVirtualTryOn(false);
            setSelectedProduct(null);
          }}
        />
      )}
    </div>
  );
};

export default FashionTemplate;
