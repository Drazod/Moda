import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axiosInstance from '../configs/axiosInstance';

const PaymentSuccess = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const txnRef = new URLSearchParams(location.search).get('txnRef');
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!txnRef) { setError('Open Transaction History to check this payment.'); return; }
    let active = true;
    let timer;
    let count = 0;
    async function check() {
      try {
        const { data } = await axiosInstance.get(`/vnpay/status/${encodeURIComponent(txnRef)}`);
        if (!active) return;
        setPayment(data);
        setError('');
        if (data.status === 'PENDING' && ++count < 30) timer = setTimeout(check, 2000);
      } catch (err) {
        if (!active) return;
        if (err.response?.status === 401) {
          navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
          return;
        }
        setError('Unable to check confirmation. Please check Transaction History later. Do not pay again.');
      }
    }
    check();
    return () => { active = false; clearTimeout(timer); };
  }, [txnRef, navigate, location.pathname, location.search]);

  const success = payment?.status === 'SUCCEEDED';
  const failed = payment?.status === 'FAILED';
  const review = payment?.status === 'PAID_REVIEW';
  const title = success ? 'Payment Successful!' : failed ? 'Payment Not Completed' : review ? 'Payment Under Review' : 'Waiting for Payment Confirmation';
  return (
    <div className="min-h-screen flex flex-col items-center text-center justify-center bg-[#bfaf92] font-Jsans px-4">
      <h1 className="text-7xl font-dancing mb-10">Moda</h1>
      <div className="w-full max-w-lg bg-[#efe5d6] rounded-2xl p-8 shadow-lg">
        <h2 className={`text-2xl font-semibold mb-4 ${success ? 'text-green-700' : failed ? 'text-red-700' : 'text-[#434237]'}`}>{title}</h2>
        <p className="mb-4 text-gray-700">{error || (success
          ? `Your sandbox payment for Order #${payment.orderId} has been confirmed.`
          : failed ? 'The gateway reported an unsuccessful payment. No order was created for this attempt.'
          : review ? 'Your payment requires reconciliation. Please contact support and do not pay again.'
          : 'We are waiting for the gateway confirmation. Do not submit another payment for the same cart.')}</p>
        {payment && <p className="mb-4 font-semibold">{new Intl.NumberFormat('en-US').format(payment.amount)} VND</p>}
        <p className="text-xs break-all text-gray-600 mb-6">{txnRef ? `Payment reference: ${txnRef}` : ''}</p>
        <button onClick={() => navigate('/transactions')} className="w-full py-3 rounded bg-[#434237] text-white font-semibold">Transaction History</button>
        <button onClick={() => navigate('/store')} className="w-full mt-3 py-3 rounded border border-[#434237]">Continue Shopping</button>
      </div>
    </div>
  );
};
// Previous browser-side writes (inactive reference; never re-enable on page load):
// const orderId = query.get('orderId');
// const pointsUsed = parseInt(query.get('pointsUsed') || '0', 10);
// if (orderId) deleteCart({ cartId: 1 }); // Legacy bug: fixed cart ID, unrelated to the payment.
// if (pointsUsed > 0) {
//   await axiosInstance.post('/user/deduct-points', { pointsUsed, orderId });
// } // Reloading the page could repeat this write; URL values are not payment confirmation.
// Previous success page deleted a fixed cart and deducted points in the browser.
// Those writes now belong exclusively to the atomic, authenticated gateway confirmation.
export default PaymentSuccess;
