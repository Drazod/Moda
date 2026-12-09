import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { IoShareSocialOutline, IoClose } from 'react-icons/io5';
import axiosInstance from '../../configs/axiosInstance';
import { showCartNotice } from '../../context/CartContext';

const actionStyle = 'rounded-xl bg-[#434237] px-4 py-2.5 font-semibold text-white hover:bg-[#655b49] disabled:opacity-50';

export default function ShareProductButton({ product }) {
  const [open, setOpen] = useState(false);
  const [destination, setDestination] = useState('friends');
  const [friends, setFriends] = useState([]);
  const [friendId, setFriendId] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    axiosInstance.get('/friendship/friends', { signal: controller.signal })
      .then(({ data }) => setFriends(data.friends || []))
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load your friends.');
      });
    return () => controller.abort();
  }, [open]);

  const submit = async event => {
    event.preventDefault();
    if (loading || (destination === 'friends' && !friendId)) return;
    setLoading(true);
    setError('');
    try {
      if (destination === 'feed') {
        await axiosInstance.post('/posts', { productId: product.id, caption: message.trim() });
        window.dispatchEvent(new Event('style-feed-refresh'));
      } else {
        const { data } = await axiosInstance.post('/chat/conversation', { friendId: Number(friendId) });
        await axiosInstance.post('/chat/share-product', {
          conversationId: data.conversation.id, productId: product.id, message: message.trim(),
        });
      }
      showCartNotice({ name: 'Share', img: product.mainImg?.url },
        destination === 'feed' ? 'Shared to your Feed' : 'Sent to your friend');
      setOpen(false);
      setMessage('');
      setFriendId('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not share this product. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => { setError(''); setOpen(true); }}
        className="rounded-lg border border-[#434237] p-3 text-[#434237] transition hover:bg-[#434237] hover:text-white"
        aria-label="Share product" title="Share product">
        <IoShareSocialOutline className="text-xl" />
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#29251e]/55 p-2 backdrop-blur-sm sm:p-4"
          onClick={() => { if (!loading) setOpen(false); }}>
          <form onSubmit={submit} onClick={event => event.stopPropagation()}
            onKeyDown={event => { if (event.key === 'Escape' && !loading) setOpen(false); }}
            role="dialog" aria-modal="true" aria-label="Share product"
            className="max-h-[90dvh] w-full max-w-[33.6rem] space-y-4 text-[1.2rem] overflow-y-auto rounded-2xl border border-[#d9ccb3] bg-[#f5f1e8] p-4 font-Jsans text-[#434237] shadow-2xl sm:p-7">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-2xl font-semibold">Share</h2>
              <button type="button" aria-label="Close share" disabled={loading} onClick={() => setOpen(false)}
                className="rounded-full p-2 hover:bg-[#fffaf1]"><IoClose size={20} /></button>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-[#d9ccb3] bg-[#fffaf1] p-3">
              {product.mainImg?.url && <img src={product.mainImg.url} alt="" className="h-[4.2rem] w-[4.2rem] rounded-lg object-contain" />}
              <div className="min-w-0">
                <p className="break-words font-semibold">{product.name}</p>
                <p className="text-[1.05rem]">{Number(product.price).toLocaleString('vi-VN')} VND</p>
              </div>
            </div>
            <div className="flex gap-2" aria-label="Share destination">
              {['feed', 'friends'].map(option => (
                <button key={option} type="button" disabled={loading} aria-pressed={destination === option}
                  onClick={() => { setDestination(option); setError(''); }}
                  className={`flex-1 rounded-xl border border-[#bfaf92] px-4 py-2 font-semibold ${destination === option ? (option === 'friends' ? 'bg-[#e6dac4] text-[#434237]' : 'bg-[#434237] text-white') : 'bg-[#fffaf1]'}`}>
                  {option === 'feed' ? 'Feed' : 'Friends'}
                </button>
              ))}
            </div>
            {destination === 'feed' ? (
              <div>
                <h3 className="font-semibold">Share to your feed</h3>
                <p className="text-[1.05rem]">Audience: <strong>Friends</strong></p>
              </div>
            ) : (
              <label className="block font-semibold">
                Message to friends
                <select value={friendId} onChange={event => setFriendId(event.target.value)}
                  className="mt-2 block w-full rounded-xl border border-[#d9ccb3] bg-[#fffaf1] p-2">
                  <option value="">Choose a friend</option>
                  {friends.map(friend => <option key={friend.id} value={friend.id}>{friend.name}</option>)}
                </select>
                <span className="mt-1 block text-[0.9rem] font-normal">Product cards and their notes are not end-to-end encrypted.</span>
              </label>
            )}
            <label className="block text-[1.05rem]">
              Add a note (optional)
              <textarea value={message} onChange={event => setMessage(event.target.value)} maxLength={500}
                className="mt-2 block h-24 w-full resize-none overflow-y-auto rounded-xl border border-[#d9ccb3] bg-[#fffaf1] p-2" />
            </label>
            {error && <p role="alert" className="text-[1.05rem] text-red-800">{error}</p>}
            <button type="submit" disabled={loading || (destination === 'friends' && !friendId)} className={`w-full ${actionStyle}`}>
              {loading ? 'Sharing…' : destination === 'feed' ? 'Share now!' : 'Send'}
            </button>
          </form>
        </div>, document.body)}
    </>
  );
}
