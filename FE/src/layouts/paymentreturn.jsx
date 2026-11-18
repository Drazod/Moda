import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axiosInstance from '../configs/axiosInstance';

export default function PaymentReturn() {
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function verify() {
      try {
        // Reject duplicate query keys rather than silently changing signed input.
        const params = {};
        for (const [key, value] of new URLSearchParams(location.search)) {
          if (!key.startsWith('vnp_')) continue;
          if (Object.hasOwn(params, key)) throw new Error('Duplicate result');
          params[key] = value;
        }
        const { data } = await axiosInstance.post('/vnpay/payment-return', params);
        if (data.cancelled) {
          let previous;
          try { previous = JSON.parse(sessionStorage.getItem('modaPaymentReturn') || 'null'); } catch { /* use cart fallback */ }
          // Only return to the same site's cart-capable pages, never an arbitrary URL.
          const path = previous?.txnRef === data.txnRef && /^\/(home|store|product|cart)(\?|$)/.test(previous.path)
            ? previous.path : '/cart';
          const destination = new URL(path, window.location.origin);
          destination.searchParams.set('openCart', '1');
          destination.searchParams.set('payment', 'cancelled');
          destination.searchParams.set('txnRef', data.txnRef);
          navigate(destination.pathname + destination.search, { replace: true });
        } else {
          navigate(`/payment-success?txnRef=${encodeURIComponent(data.txnRef)}`, { replace: true });
        }
      } catch {
        setError('Unable to verify the payment result. Check Transaction History before trying another payment.');
      }
    }
    verify();
  }, [location.search, navigate]);
  return <main className="min-h-screen bg-[#e6dac4] flex flex-col items-center justify-center gap-5 p-6 text-center font-Jsans">
    <h1 className="text-2xl">{error || 'Checking your payment result…'}</h1>
    {error && <button onClick={() => navigate('/transactions')} className="bg-[#434237] text-white rounded px-6 py-3">Transaction History</button>}
  </main>;
}
