import { useAuth } from '../context/AuthContext';
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import SideNav from '../components/SideNav';
import CartModal from './cart';
import axiosInstance from '../configs/axiosInstance';
import { showCartNotice } from '../context/CartContext';
import { IoSearch, IoPaperPlaneOutline } from 'react-icons/io5';

const FriendsPage = () => {
  const navigate = useNavigate();
  const {user}=useAuth();
  const [activeTab, setActiveTab] = useState('friends'); // 'friends', 'requests', 'search'
  const [friends, setFriends] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState([]);
  const historyKey = user?.id ? `moda:friends:search:${user.id}` : null;
  const query = searchQuery.trim();

  useEffect(() => {
    setRecent([]);
    if (!historyKey) return;
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || '[]');
      if (Array.isArray(saved)) setRecent(saved.filter(term => typeof term === 'string').slice(0, 5));
    } catch {
      // Storage can be disabled; search remains available.
    }
  }, [historyKey]);

  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('friendship-refresh', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('friendship-refresh', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setLoading(true);
    Promise.all([
      axiosInstance.get('/friendship/friends', options),
      axiosInstance.get('/friendship/requests', options),
    ]).then(([friendResponse, requestResponse]) => {
      if (controller.signal.aborted) return;
      setFriends(friendResponse.data.friends || []);
      setPendingRequests(requestResponse.data.requests || []);
    }).catch(() => {
      if (!controller.signal.aborted) showCartNotice({ name: 'Friends' }, 'Could not refresh friends or requests');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [user?.id, revision]);

  useEffect(() => {
    if (activeTab !== 'search' || !query || !historyKey) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    const controller = new AbortController();
    setSearchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const { data } = await axiosInstance.get('/friendship/search', {
          params: { query }, signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setSearchResults(data.users || []);
      } catch {
        if (!controller.signal.aborted) showCartNotice({ name: 'Friends' }, 'Could not search users');
      } finally {
        if (!controller.signal.aborted) setSearchLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [activeTab, query, historyKey, revision]);

  const rememberSearch = term => {
    if (!historyKey || !term) return;
    const next = [term, ...recent.filter(item => item.toLowerCase() !== term.toLowerCase())].slice(0, 5);
    setRecent(next);
    try { localStorage.setItem(historyKey, JSON.stringify(next)); } catch { /* Optional storage */ }
  };

  const changeRelationship = async (method, url, data) => {
    setBusy(true);
    try {
      const response = await axiosInstance({ method, url, data });
      showCartNotice({ name: 'Friends' }, response.data.message);
    } catch (error) {
      showCartNotice({ name: 'Friends' }, error.response?.data?.message || 'Could not update relationship');
    } finally {
      setRevision(value => value + 1);
      setBusy(false);
    }
  };

  const acceptRequest = id => changeRelationship('put', `/friendship/accept/${id}`);
  const rejectRequest = id => changeRelationship('delete', `/friendship/reject/${id}`);
  const removeFriend = id => {
    if (confirm('Are you sure you want to remove this friend?')) {
      void changeRelationship('delete', `/friendship/remove/${id}`);
    }
  };

  const startChat = (friendId) => {
    navigate(`/modattach/chat?friendId=${friendId}`);
  };

  return (
    <div className="flex min-h-screen bg-[#f5f1e8] font-Jsans text-[#434237]">
      {/* Side Navigation */}
      <SideNav onCartOpen={() => setCartOpen(true)} />

      {/* Main Content */}
      <div className="min-w-0 flex-1 p-2 sm:p-6">
        {/* Top Section with Search */}
        <div className='mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-[#d9ccb3] bg-[#faf5ea]'>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#d9ccb3] bg-[#eee3ce] px-3 py-5 sm:px-6">
          <h1 className="text-3xl font-semibold">Friends</h1>
          
          {/* Search Bar */}
          <div className="w-full sm:max-w-xs">
            <div className="relative">
              <IoSearch className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 text-lg" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchResults([]);
                  setActiveTab('search');
                }}
                onFocus={() => setActiveTab('search')}
                onBlur={() => { if (!searchLoading && searchResults.length) rememberSearch(query); }}
                onKeyDown={(e) => e.key === 'Enter' && rememberSearch(query)}
                maxLength={254}
                placeholder="Search friends..."
                className="w-full pl-10 pr-4 py-2 border border-[#d9ccb3] bg-white rounded-xl focus:outline-[#8b795f]"
              />
            </div>
          </div>
        </div>

        {/* Content Area */}
        <div className="px-3 py-5 sm:px-6">
          {/* Tabs */}
          <div className="mb-6 flex items-start gap-3 sm:gap-4">
            <button
              onClick={() => setActiveTab('friends')}
              className={`pb-3 font-medium text-sm transition ${
                activeTab === 'friends'
                  ? 'border-b-2 border-black text-black'
                  : 'text-gray-500 hover:text-black'
              }`}
            >
              My Friends ({friends.length})
            </button>
            <span aria-hidden="true" className="mt-0.5 h-5 w-px shrink-0 bg-[#BFAF92]" />
            <button
              onClick={() => setActiveTab('requests')}
              className={`pb-3 font-medium text-sm transition relative ${
                activeTab === 'requests'
                  ? 'border-b-2 border-black text-black'
                  : 'text-gray-500 hover:text-black'
              }`}
            >
              Requests
              {pendingRequests.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-[#434237] text-white text-xs rounded-full w-5 h-5 flex items-center justify-center">
                  {pendingRequests.length}
                </span>
              )}
            </button>
          </div>

        {/* Search Tab */}
        {activeTab === 'search' && (
          <div>
            {!query && recent.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 mb-4">
                <span className="text-sm">Recent searches</span>
                {recent.map(term => (
                  <button key={term} className="rounded-lg bg-gray-100 px-3 py-1 text-sm"
                    onClick={() => { setSearchQuery(term); rememberSearch(term); }}>{term}</button>
                ))}
                <button className="rounded-lg bg-[#434237] px-3 py-1 text-sm font-semibold text-white hover:bg-[#5a594f]" onClick={() => {
                  setRecent([]);
                  try { localStorage.removeItem(historyKey); } catch { /* Optional storage */ }
                }}>Clear</button>
              </div>
            )}
            {searchLoading ? (
              <div className="text-center py-12">Searching...</div>
            ) : searchResults.length > 0 ? (
              <div className="grid gap-4 max-w-2xl">
                {searchResults.map((user) => (
                  <div key={user.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5dac4] bg-[#fffaf1] p-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-full bg-gray-200 flex items-center justify-center text-lg font-semibold text-gray-600">
                        {user.name?.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm">{user.name}</h3>
                        <p className="break-all text-xs text-gray-600">{user.email}</p>
                      </div>
                    </div>
                    
                    {!user.friendshipStatus && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          rememberSearch(query);
                          void changeRelationship('post', '/friendship/request', { addresseeId: user.id });
                        }}
                        className="px-4 py-1.5 bg-[#434237] text-white text-sm font-medium rounded-lg hover:bg-[#5a594f] transition"
                      >
                        Follow
                      </button>
                    )}
                    {user.requestDirection === 'outgoing' && (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="rounded-lg bg-[#eee3ce] px-3 py-1.5 font-semibold">Request sent</span>
                        <button disabled={busy} className="rounded-lg border border-[#bfaf92] bg-white px-3 py-1.5 font-medium hover:bg-[#eee3ce]" onClick={() =>
                          changeRelationship('delete', `/friendship/cancel/${user.friendshipId}`)}>Withdraw</button>
                      </div>
                    )}
                    {user.requestDirection === 'incoming' && (
                      <div className="flex items-center gap-2 text-sm">
                        <span>Incoming request</span>
                        <button disabled={busy} className="rounded-lg bg-[#434237] px-3 py-1.5 text-white"
                          onClick={() => acceptRequest(user.friendshipId)}>Accept</button>
                        <button disabled={busy} className="underline"
                          onClick={() => rejectRequest(user.friendshipId)}>Reject</button>
                      </div>
                    )}
                    {user.friendshipStatus === 'ACCEPTED' && (
                      <button
                        onClick={() => startChat(user.id)}
                        className="px-4 py-1.5 bg-gray-200 text-black text-sm font-medium rounded-lg hover:bg-gray-300 transition"
                      >
                        Message
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : searchQuery && !searchLoading ? (
              <div className="text-center py-12 text-gray-500">
                No users found matching "{searchQuery}"
              </div>
            ) : (
              <div className="text-center py-12 text-gray-500">
                Search for friends by name or email
              </div>
            )}
          </div>
        )}

        {/* Pending Requests Tab */}
        {activeTab === 'requests' && (
          <div>
            {loading ? (
              <div className="text-center py-12">Loading...</div>
            ) : pendingRequests.length > 0 ? (
              <div className="grid gap-4 max-w-2xl">
                {pendingRequests.map((request) => (
                  <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5dac4] bg-[#fffaf1] p-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-full bg-gray-200 flex items-center justify-center text-lg font-semibold text-gray-600">
                        {request.requester?.name?.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm">{request.requester?.name}</h3>
                        <p className="break-all text-xs text-gray-600">{request.requester?.email}</p>
                      </div>
                    </div>
                    
                    <div className="flex gap-2">
                      <button
                        disabled={busy}
                        onClick={() => acceptRequest(request.id)}
                        className="px-4 py-1.5 bg-[#434237] text-white text-sm font-medium rounded-lg hover:bg-[#5a594f] transition"
                      >
                        Accept
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => rejectRequest(request.id)}
                        className="px-4 py-1.5 bg-gray-200 text-black text-sm font-medium rounded-lg hover:bg-gray-300 transition"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 text-gray-500">
                No pending friend requests
              </div>
            )}
          </div>
        )}

        {/* Friends Tab */}
        {activeTab === 'friends' && (
          <div>
            {loading ? (
              <div className="text-center py-12">Loading...</div>
            ) : friends.length > 0 ? (
              <div className="grid gap-4 max-w-2xl">
                {friends.map((friend) => (
                  <div key={friend.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5dac4] bg-[#fffaf1] p-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-full bg-gray-200 flex items-center justify-center text-lg font-semibold text-gray-600">
                        {friend?.name?.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm">{friend?.name}</h3>
                        <p className="break-all text-xs text-gray-600">{friend?.email}</p>
                      </div>
                    </div>
                    
                    <div className="flex gap-2">
                      <button
                        onClick={() => startChat(friend.id)}
                        className="px-4 py-1.5 bg-gray-200 text-black text-sm font-medium rounded-lg hover:bg-gray-300 transition"
                        title="Send message"
                      >
                        Message
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => removeFriend(friend.friendshipId)}
                        className="px-4 py-1.5 bg-gray-100 text-gray-600 text-sm font-medium rounded-lg hover:bg-gray-200 transition"
                        title="Remove friend"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 text-gray-500">
                <p>You don't have any friends yet</p>
                <button
                  onClick={() => setActiveTab('search')}
                  className="mt-4 px-6 py-2 bg-black text-white text-sm rounded-lg hover:bg-gray-800 transition"
                >
                  Find Friends
                </button>
              </div>
            )}
          </div>
        )}
        </div>
        </div>

      </div>

      {/* Message Popup Button (Bottom Right) */}
      <button
        onClick={() => navigate('/modattach/chat')}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full border border-[#bfaf92] bg-[#434237] px-4 py-3 text-white shadow-xl ring-4 ring-[#e6dac4] hover:bg-[#5a594f]"
        title="Messages"
      >
        <IoPaperPlaneOutline className="text-xl" aria-hidden="true" />
        <span className="text-sm font-semibold">Messages</span>
      </button>

      {/* Cart Modal */}
      <CartModal open={cartOpen} onClose={() => setCartOpen(false)} />
    </div>
  );
};

export default FriendsPage;
