import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  FiCompass, FiGrid, FiHome, FiMessageCircle, FiMoreHorizontal,
  FiRepeat, FiSearch, FiShoppingBag, FiShoppingCart, FiUser, FiUsers,
} from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import CartModal from '../layouts/cart';

const navigation = [
  { icon: FiCompass, label: 'Style Feed', path: '/feed' },
  { icon: FiGrid, label: 'Marketplace', path: '/modattach/marketplace' },
  { icon: FiRepeat, label: 'Trading', path: '/modattach/marketplace/my-trades' },
  { icon: FiUsers, label: 'Friends', path: '/modattach/friends' },
  { icon: FiMessageCircle, label: 'Messages', path: '/modattach/chat' },
  { icon: FiUser, label: 'Profile', path: '/profile' },
];

const moreLinks = [
  { icon: FiHome, label: 'Home', path: '/home' },
  { icon: FiSearch, label: 'Search', path: '/store?focus=search' },
  { icon: FiShoppingBag, label: 'Shop', path: '/store' },
];

export default function SideNav({ onCartOpen }) {
  const { pathname } = useLocation();
  const { items } = useCart();
  const { user } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const cartCount = items.reduce((sum, item) => sum + (item.qty || 0), 0);

  useEffect(() => setMoreOpen(false), [pathname]);

  const current = pathname.startsWith('/modattach/marketplace/trades/')
    ? '/modattach/marketplace/my-trades'
    : pathname.startsWith('/modattach/marketplace/') && pathname !== '/modattach/marketplace/my-trades'
      ? '/modattach/marketplace'
      : pathname;

  return (
    <div className="w-14 shrink-0 min-[560px]:w-40">
      <aside className="fixed inset-y-0 left-0 z-40 flex w-14 flex-col border-r border-[#d9ccb3] bg-[#eee3ce] p-2 text-[#434237] min-[560px]:w-40 min-[560px]:p-3"
        onKeyDown={event => { if (event.key === 'Escape') setMoreOpen(false); }}>
        <Link to="/modattach" title="ModAttach" aria-label="ModAttach"
          className="mb-5 flex h-12 items-center justify-center text-lg font-semibold min-[560px]:justify-start min-[560px]:px-2">
          <span className="modattach-wordmark text-2xl min-[560px]:hidden">M</span>
          <span className="modattach-wordmark hidden text-2xl min-[560px]:inline">ModAttach</span>
        </Link>
        <nav aria-label="ModAttach" className="flex-1 space-y-1 overflow-y-auto">
          {navigation.map(({ icon: Icon, label, path }) => {
            const displayedLabel = path === '/profile' ? user?.name || label : label;
            return (
            <Link key={path} to={path} title={displayedLabel} aria-label={displayedLabel}
              aria-current={current === path ? 'page' : undefined}
              className={`flex items-center justify-center gap-2.5 rounded-xl px-2 py-3 text-sm min-[560px]:justify-start ${current === path ? 'bg-[#434237] text-white' : 'hover:bg-[#e1d3b9]'}`}>
              <Icon size={19} className="shrink-0" aria-hidden="true" />
              <span className="hidden min-w-0 truncate min-[560px]:inline">{displayedLabel}</span>
            </Link>
            );
          })}
        </nav>
        <div className="relative border-t border-[#d9ccb3] pt-2">
          {moreOpen && (
            <div id="modattach-more" className="absolute bottom-12 left-0 w-44 rounded-xl border border-[#d9ccb3] bg-[#faf5ea] p-1 shadow-xl">
              {moreLinks.map(({ icon: Icon, label, path }) => (
                <Link key={path} to={path} onClick={() => setMoreOpen(false)}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-[#eee3ce]">
                  <Icon aria-hidden="true" />{label}
                </Link>
              ))}
              <button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-[#eee3ce]"
                onClick={() => { setMoreOpen(false); if (onCartOpen) onCartOpen(); else setCartOpen(true); }}>
                <FiShoppingCart aria-hidden="true" /> Cart{cartCount > 0 && ` (${cartCount})`}
              </button>
            </div>
          )}
          <button type="button" aria-label="More" title="More" aria-expanded={moreOpen}
            aria-controls={moreOpen ? 'modattach-more' : undefined}
            onClick={() => setMoreOpen(open => !open)}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl px-2 py-3 text-sm hover:bg-[#e1d3b9] min-[560px]:justify-start">
            <FiMoreHorizontal size={20} aria-hidden="true" />
            <span className="hidden min-[560px]:inline">More</span>
          </button>
        </div>
      </aside>
      {!onCartOpen && cartOpen && <CartModal open={cartOpen} onClose={() => setCartOpen(false)} />}
    </div>
  );
}
