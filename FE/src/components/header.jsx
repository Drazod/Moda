import React, { useState, useEffect } from "react";
import "../index.css";
import { FaUserCircle, FaShoppingCart } from "react-icons/fa";
import { IoChatbubble, IoSearchOutline, IoCloseCircle } from "react-icons/io5";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import CartModal from "../layouts/cart";
import { Link, NavLink, useNavigate } from "react-router-dom";

export default function Header() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get('openCart') === '1');
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );
  const [scrolled, setScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const { user } = useAuth();
  const { items } = useCart();
  const cartCount = items.reduce((sum, it) => sum + (it.qty || 0), 0);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      const rootElement = document.getElementById('root');
      if (rootElement) {
        setScrolled(rootElement.scrollTop > 50);
      }
    };
    
    const rootElement = document.getElementById('root');
    if (rootElement) {
      rootElement.addEventListener("scroll", handleScroll);
      return () => rootElement.removeEventListener("scroll", handleScroll);
    }
  }, []);

  const handleSearch = (e) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    navigate({ pathname: "/store", search: new URLSearchParams({ q, focus: "search" }).toString() });
    setSearchOpen(false);
  };

  const closeSearch = () => {
    setSearchQuery("");
    setSearchOpen(false);
  };

  const displayName = user?.name || user?.username || user?.email || "Profile";

  return (
    <header
      className={`fixed top-0 left-0 w-full grid ${
        isMobile ? "grid-cols-1 gap-y-1" : "grid-cols-[minmax(0,1fr)_minmax(max-content,2fr)_minmax(max-content,1fr)_minmax(max-content,1fr)] gap-x-4"
      } items-center text-[22px] px-3 md:px-6 xl:px-12 py-2 z-30 font-Jsans transition-all duration-300 ${
        scrolled ? "bg-[#BFAF92] text-black" : "bg-transparent text-black"
      }`}
    >
      {/* Center: Brand */}
      {!isMobile && (
        <div className="flex ">
          <Link to="/">
            <h1 className="text-[44px] moda-wordmark mr-6">Moda</h1>
          </Link>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 xl:gap-x-6">
        <Link to="/store" aria-label="Shop now" className="rounded-full py-2 px-4 hover:text-gray-600">
          Shop
        </Link>
        <Link to="/home#story" className="hover:text-gray-600">Feature</Link>
        <Link to="/home#contact" className="hover:text-gray-600">Contact</Link>
        {/* Expandable Search */}
        <div className="lg:relative">
          <button
            type="button"
            aria-expanded={searchOpen}
            onClick={() => searchOpen ? closeSearch() : setSearchOpen(true)}
            className="flex items-center space-x-2 hover:text-gray-600 cursor-pointer transition-all"
          >
            <IoSearchOutline className="text-[22px]" aria-hidden="true" />
            <span>Search</span>
          </button>
          {searchOpen && (
            <form onSubmit={handleSearch} className="absolute inset-x-3 top-full z-10 mt-2 flex items-center lg:left-0 lg:right-auto">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    closeSearch();
                  }
                }}
                placeholder="Search clothes or keywords..."
                aria-label="Search clothes or keywords"
                autoFocus
                className="w-full pl-4 pr-10 py-2 rounded-full bg-white text-black border border-gray-300 focus:outline-none focus:ring-2 focus:ring-[#BFAF92] transition-all duration-300 shadow-md lg:w-64"
              />
              <button
                type="button"
                aria-label="Close search"
                onClick={closeSearch}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <IoCloseCircle className="text-[22px]" />
              </button>
            </form>
          )}
        </div>
      </div>

      <div className="flex items-center gap-[6.6px] xl:gap-[13.2px]">
        <NavLink to="/fitting-room" className={({ isActive }) =>
          `moda-wordmark rounded-md border border-current px-2 py-0.5 transition-colors ${isActive
            ? 'bg-[#434237] text-[#fffaf1]' : 'text-[#434237] hover:bg-[#e6dac4]'}`
        }>FitRoom</NavLink>
        <span aria-hidden="true" className="h-6 w-px shrink-0 bg-[#434237]/50" />
        <Link to="/modattach" className="moda-wordmark font-bold hover:text-gray-600">ModAttach</Link>
      </div>

      <div className="flex min-w-0 items-center justify-end gap-x-3 text-[17.6px] font-medium xl:gap-x-6">
        <button onClick={() => setOpen(true)} className="flex items-center gap-2 hover:text-gray-600"
          aria-label="Open cart" type="button">
          <span className="relative shrink-0">
            <FaShoppingCart className="text-[22px]" aria-hidden="true" />
            {cartCount > 0 && (
              <span className="absolute -top-2 -right-2 min-w-[18px] rounded-full bg-black px-1 text-center text-[12.1px] leading-[18px] text-white">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </span>
          Cart
        </button>
        <Link to="/chat" className="flex items-center gap-2 hover:text-gray-600">
          <IoChatbubble className="text-[26.4px]" aria-hidden="true" /> Chat
        </Link>
        <Link to={user ? "/profile" : "/login"} title={user ? displayName : undefined}
          className="flex min-w-0 items-center gap-2 hover:text-gray-600">
          <FaUserCircle className="shrink-0 text-[22px]" aria-hidden="true" />
          <span className="truncate md:max-w-24 xl:max-w-40">{user ? displayName : "Login"}</span>
        </Link>
        <CartModal open={open} onClose={() => setOpen(false)} />
      </div>

      {isMobile && (
        <div className="flex justify-center mt-4">
          <Link to="/home">
            <h1 className="text-[33px] moda-wordmark">Moda</h1>
          </Link>
        </div>
      )}
    </header>
  );
}
