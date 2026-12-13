import axiosInstance from '../../configs/axiosInstance';
import React, { useState, useEffect, useRef } from 'react';
import { FaChevronDown, FaBell } from 'react-icons/fa';
import adminAvatar from '../../assets/dash/dashUser/dashUser_Logo.jpg';
import { useAuth } from '../../context/AuthContext';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

export function useAdminList() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const asc = params.get('sort') === 'asc';
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const timestamp = row => Date.parse(row.createdAt || row.date || row.requestDate || row.lastBuyDate || '') || 0;
  return {
    query, asc,
    change: (key, value) => setParams(p => {
      const next = new URLSearchParams(p);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true }),
    matches: (...fields) => words.every(word => fields.join(' ').toLowerCase().includes(word)),
    compare: (a, b) => (asc ? 1 : -1) * (timestamp(a) - timestamp(b) || Number(a.id || 0) - Number(b.id || 0)),
  };
}

const DashHeader = () => {
  const { query, asc, change } = useAdminList();
  const { pathname } = useLocation();
  const showsList = !/(?:profile|settings|create-admin)$/.test(pathname);
  const [bell, setBell] = useState(false);
  const [activity, setActivity] = useState([]);
  const [activityError, setActivityError] = useState(false);
  const bellRef = useRef(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user?.id) return;
    const abort = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      const paths = ['/order/admin-list', '/refund/admin/all', '/c2c/escrow'];
      const results = await Promise.allSettled(paths.map(path => axiosInstance.get(path, { signal: abort.signal })));
      pending = false;
      if (abort.signal.aborted) return;
      const rows = (i, key) => results[i].status === 'fulfilled' && Array.isArray(results[i].value.data?.[key])
        ? results[i].value.data[key] : [];
      setActivityError(results.every(result => result.status === 'rejected'));
      setActivity([
        ...rows(0, 'orders').flatMap(order => (order.items || []).map(item => ({
          key: `order-${item.transactionDetailId}`, label: `Order ${order.orderId} · ${item.deliveryStatus || item.state}`,
          date: item.activityAt || order.date, page: 'order-manage',
        }))),
        ...rows(1, 'refunds').map(row => ({ key: `refund-${row.id}`, label: `Refund #${row.id} · ${row.status}`,
          date: row.updatedAt || row.createdAt || row.requestDate, page: 'refund-manage' })),
        ...rows(2, 'data').map(row => ({ key: `trade-${row.id}`, label: `Trade #${row.id} · ${row.status}`,
          date: row.updatedAt || row.createdAt, page: 'escrow-manage' })),
      ].filter(row => Number.isFinite(Date.parse(row.date))).sort((a,b) => Date.parse(b.date)-Date.parse(a.date)).slice(0,12));
    }
    refresh();
    const timer = setInterval(refresh, 45000);
    return () => { clearInterval(timer); abort.abort(); };
  }, [user?.id]);

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/login');
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!bellRef.current?.contains(event.target)) setBell(false);
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  return (
    <header className="flex items-center justify-between">
      <h1 className="text-4xl font-bold">Dashboard</h1>
      <div className="flex items-center space-x-4">
        {showsList && <>
        <input 
          type="search" aria-label="Search this page" value={query} onChange={e => change("q", e.target.value)}
          placeholder="Search this page…"
          className="w-80 px-4 py-3 rounded-full border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <select aria-label="List order" value={asc ? 'asc' : 'desc'} onChange={e => change('sort', e.target.value === 'asc' ? 'asc' : '')}
          className="rounded-full border border-gray-200 bg-white p-3 text-sm">
          <option value="desc">Descending</option><option value="asc">Ascending</option>
        </select>
        </>}
        <div ref={bellRef} className="relative" onKeyDown={e => { if (e.key === 'Escape') setBell(false); }}>
          <button type="button" aria-label="Admin activity" aria-expanded={bell} onClick={() => setBell(!bell)}
            className="rounded-full bg-white p-3 shadow-sm"><FaBell className="text-xl text-gray-600" /></button>
          {bell && <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl bg-white p-4 shadow-lg">
            <h2 className="font-semibold">Recent orders, refunds and trades</h2>
            {!activity.length ? <p>{activityError ? 'Unable to load activity.' : 'No recent activity available.'}</p> :
              <ul className="mt-2 max-h-80 overflow-y-auto">{activity.map(row => <li key={row.key} className="border-t">
                <Link to={`/dash-board/${row.page}`} onClick={() => setBell(false)} className="block py-2 hover:bg-stone-50">
                  {row.label}<time className="block text-xs text-gray-600" dateTime={row.date}>{new Date(row.date).toLocaleString('en-GB',{timeZone:'Asia/Ho_Chi_Minh'})}</time>
                </Link>
              </li>)}</ul>}
          </div>}
        </div>

        <div ref={dropdownRef} className="relative">
          <div 
            onClick={() => setIsDropdownOpen(!isDropdownOpen)} 
            className="flex items-center space-x-3 bg-white p-2 rounded-full shadow-sm cursor-pointer"
          >
            <img 
              src={adminAvatar}
              alt="Zod Father" 
              className="w-10 h-10 rounded-full object-cover"
            />
            <div>
              <p className="font-semibold text-sm">{user?.name || 'Unknown'}</p>
              <p className="text-xs text-gray-500">{user?.role || 'Role'}</p>
            </div>
            <FaChevronDown className={`text-gray-400 transition-transform duration-300 ${isDropdownOpen ? 'rotate-180' : ''}`} />
          </div>

          {isDropdownOpen && (
            <div className="absolute right-0 mt-2 w-48 bg-white rounded-md shadow-lg py-2 z-50">
              <a href="/dash-board/profile" className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">Profile</a>
              <a href="/dash-board/settings" className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">Settings</a>
              {user?.role === 'HOST' && (
                <a href="/dash-board/create-admin" className="block px-4 py-2 text-sm text-green-700 hover:bg-green-100">Create Admin</a>
              )}
              <div className="border-t my-1"></div>
              <button 
                onClick={handleLogout}
                className="block w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-gray-100"
              >
                Logout
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default DashHeader;