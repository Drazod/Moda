import { FaTimes } from 'react-icons/fa';
import axiosInstance from '../../configs/axiosInstance';
import React, { useEffect, useRef, useId, useState } from "react";

// Native modal provides focus containment, Escape dismissal and focus restoration.
export default function OrderDialog({ title, onClose, children, small = false }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => {
      if (event.target === ref.current) {
        const rect = ref.current.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }
    }} aria-labelledby={titleId}
      className={`order-text-scale rounded-2xl bg-[#efe5d6] text-[#23211a] p-5 sm:p-6 shadow-2xl backdrop:bg-black/50 max-h-[90dvh] overflow-y-auto dashboard-scroll ${small ? 'w-[min(540px,94vw)]' : 'w-[min(1320px,96vw)]'}`}>
      <div className="flex justify-between items-start gap-4 mb-5">
        <h2 id={titleId} className="text-2xl font-semibold text-[#514787]">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close order details" className="p-2 hover:bg-[#e6dac4] rounded-full transition-colors shrink-0"><FaTimes size={20} /></button>
      </div>
      {children}
    </dialog>
  );
}

export function ReceiptConfirmation({item, onClose, onConfirmed, onError}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cod = item.method?.toUpperCase() === 'COD';
  const label = cod ? 'Received & Paid' : 'Received';
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await axiosInstance.post(`/shipping/${item.transactionDetailId}/received`, {received:true, paymentCollected:cod});
      onConfirmed();
    } catch (err) {
      const message=err.response?.data?.message || 'Could not confirm receipt. Please refresh and retry.';
      setError(message);onError?.(message);
    } finally { setBusy(false); }
  };
  return <OrderDialog small title={label} onClose={() => { if (!busy) onClose(); }}>
    <div className="space-y-2 pb-4 mb-4 border-b border-[#b9ab92]">
      <p className="font-medium">{item.clothesName} · {item.size}</p>
      <p>Quantity: {item.originalQuantity || item.quantity}</p>
    </div>
    <div className="space-y-3">
      <p>{cod ? 'Confirm that you received these items and paid the COD amount.' : 'Confirm that you received these items.'}</p>
      <p>The delivery status will become Completed.</p>
      <p>Request Refund will then be available for eligible items.</p>
    </div>
    {error && <p role="alert" className="mt-4 text-[#8a2929]">{error}</p>}
    <div className="mt-6 flex justify-end gap-3">
      <button disabled={busy} onClick={onClose} className="rounded-full border border-[#8b806b] px-5 py-2 disabled:opacity-50">Back</button>
      <button disabled={busy} onClick={confirm} className="rounded-full bg-[#355b48] text-white px-5 py-2 hover:bg-[#274536] disabled:opacity-50">{busy ? 'Confirming…' : label}</button>
    </div>
  </OrderDialog>;
}
