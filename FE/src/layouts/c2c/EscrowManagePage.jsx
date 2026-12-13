import { useAdminList } from '../../components/dash/dashHeader';
import { useEffect, useState } from 'react';
import { tradeNotice, tradeDialog } from './tradeTheme';
import axiosInstance from '../../configs/axiosInstance';
import { useAuth } from '../../context/AuthContext';
import { pointsTradeStatus } from './pointsTradeStatus';

export default function EscrowManagePage() {
  const { matches, compare } = useAdminList();
  const { user } = useAuth();
  const [trades, setTrades] = useState(null);
  const [error, setError] = useState('');
  const [releasing, setReleasing] = useState(null);

  async function refresh() {
    try {
      const { data } = await axiosInstance.get('/c2c/escrow');
      setTrades(Array.isArray(data.data) ? data.data : []);
      setError('');
    } catch {
      setError('Could not load escrow trades.');
    }
  }

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, []);

  async function settle(trade, action) {
    const refund = action === 'accept';
    const recipient = refund ? trade.buyer.name : trade.seller.name;
    if (!await tradeDialog(`${refund ? 'Return' : 'Release'} ${trade.agreedPrice} Points to ${recipient}?`)) return;
    setReleasing(trade.id);
    try {
      const path = `/c2c/escrow/${trade.id}`;
      if (action === 'release') await axiosInstance.post(`${path}/release`);
      else await axiosInstance.post(`${path}/penalty`, { action });
      tradeNotice(refund ? 'Penalty accepted. Buyer refunded.' : 'Points released. Trade completed.');
    } catch (requestError) {
      tradeNotice(requestError.response?.data?.message || 'Could not release Points');
    } finally {
      await refresh();
      setReleasing(null);
    }
  }

  const visible = (trades || []).filter(t => matches(t.id,t.listing?.clothes?.name,t.buyer?.name,t.seller?.name,pointsTradeStatus[t.status],t.agreedPrice)).sort(compare);
  const colors = { DELIVERED: 'bg-blue-100 text-blue-700', DISPUTED: 'bg-yellow-100 text-yellow-700',
    COMPLETED: 'bg-green-100 text-green-700', CANCELLED: 'bg-red-100 text-red-700',
    SHIPPING: 'bg-blue-100 text-blue-700', PAYMENT_CONFIRMED: 'bg-purple-100 text-purple-700',
    PAYMENT_PENDING: 'bg-yellow-100 text-yellow-700', DISPUTE_RESOLVED: 'bg-green-100 text-green-700' };

  return (
    <section className="w-full rounded-2xl bg-white p-6 text-gray-800 shadow-sm">
      <h1 className="text-2xl font-semibold">Escrow Manage</h1>
      <p className="mt-1 text-sm">Release held Loyalty Points after the buyer confirms receipt.</p>
      {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
      {!error && !trades && <p className="mt-4">Loading trades…</p>}
      {trades && !visible.length && <p className="mt-4">No matching Points trades.</p>}
      {trades?.length > 0 && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-gray-500">
              <tr>{['Item', 'Buyer', 'Seller', 'Points', 'Progress', 'Action'].map(label => (
                <th key={label} scope="col" className="p-3">{label}</th>
              ))}</tr>
            </thead>
            <tbody>
              {visible.map(trade => (
                <tr key={trade.id} className="border-b border-[#D9CCB3]">
                  <td className="p-3">{trade.listing.clothes.name}<small className="block">{trade.id}</small></td>
                  <td className="p-3">{trade.buyer.name}</td>
                  <td className="p-3">{trade.seller.name}</td>
                  <td className="p-3">{Number(trade.agreedPrice).toLocaleString()}</td>
                  <td className="p-3">
                    <span className={`rounded-full px-3 py-1 text-sm font-medium ${colors[trade.status] || "bg-gray-100 text-gray-700"}`}>{pointsTradeStatus[trade.status] || trade.status}</span>
                    {trade.disputeReason && <p className="mt-1 max-w-xs break-words text-xs">{trade.disputeReason}</p>}
                  </td>
                  <td className="p-3">
                    {['DELIVERED', 'DISPUTED'].includes(trade.status) && (
                      user?.id === trade.buyer.id || user?.id === trade.seller.id
                        ? 'Another Admin must decide'
                        : <div className="flex flex-wrap gap-2">
                            {(trade.status === 'DISPUTED' ? [['accept', 'Accept · Refund'], ['reject', 'Reject · Release']] : [['release', 'Release Points']])
                              .map(([action, label]) => <button key={action} disabled={releasing !== null} onClick={() => settle(trade, action)}
                                className="rounded-lg bg-[#434237] px-3 py-2 text-white disabled:opacity-50">{label}</button>)}
                          </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
