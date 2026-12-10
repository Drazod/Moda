import { useEffect, useState } from 'react';
import { tradeNotice, tradeDialog } from './tradeTheme';
import axiosInstance from '../../configs/axiosInstance';
import { useAuth } from '../../context/AuthContext';
import { pointsTradeStatus } from './pointsTradeStatus';

export default function EscrowManagePage() {
  const { user } = useAuth();
  const [trades, setTrades] = useState(null);
  const [error, setError] = useState('');
  const [releasing, setReleasing] = useState(null);

  async function refresh() {
    try {
      const { data } = await axiosInstance.get('/c2c/escrow');
      setTrades(data.data);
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

  return (
    <section className="m-4 rounded-2xl border border-[#D9CCB3] bg-[#F5F1E8] p-5 text-[#434237]">
      <h1 className="text-2xl font-semibold">Escrow Manage</h1>
      <p className="mt-1 text-sm">Release held Loyalty Points after the buyer confirms receipt.</p>
      {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
      {!error && !trades && <p className="mt-4">Loading trades…</p>}
      {trades?.length === 0 && <p className="mt-4">No Points trades yet.</p>}
      {trades?.length > 0 && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#E6DAC4]">
              <tr>{['Item', 'Buyer', 'Seller', 'Points', 'Progress', 'Action'].map(label => (
                <th key={label} scope="col" className="p-3">{label}</th>
              ))}</tr>
            </thead>
            <tbody>
              {trades.map(trade => (
                <tr key={trade.id} className="border-b border-[#D9CCB3]">
                  <td className="p-3">{trade.listing.clothes.name}<small className="block">{trade.id}</small></td>
                  <td className="p-3">{trade.buyer.name}</td>
                  <td className="p-3">{trade.seller.name}</td>
                  <td className="p-3">{Number(trade.agreedPrice).toLocaleString()}</td>
                  <td className="p-3">
                    {pointsTradeStatus[trade.status]}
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
