import { displayVoucherCode } from '../../utils/deliveryStatus';
import React, { useEffect, useState } from 'react';
import axiosInstance from '../../configs/axiosInstance';
const money = value => `${Number(value).toLocaleString('en-US')} VND`;

export default function VoucherPanel({ onClose, onApply, selectedCode = '' }) {
  const [vouchers,setVouchers] = useState([]);
  const [selected,setSelected] = useState(selectedCode);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  useEffect(() => {
    let active = true;
    axiosInstance.get('/coupon/available').then(({data}) => {
      if (!active) return;
      const all = data.coupons || []; setVouchers(all);
      if (!all.some(v => v.couponCode === selectedCode && v.status === 'AVAILABLE')) setSelected('');
    }).catch(() => { if(active)setError('Could not load vouchers. Please reopen to retry.'); }).finally(() => { if(active)setLoading(false); });
    const escape = event => { if(event.key === 'Escape')onClose(); };
    document.addEventListener('keydown',escape);
    return () => {active=false;document.removeEventListener('keydown',escape);};
  },[]);
  const chosen = vouchers.find(v => v.couponCode === selected && v.status === 'AVAILABLE');
  return <div className="fixed inset-0 z-[10000] bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-labelledby="voucher-heading" onClick={event=>event.stopPropagation()}
      className="w-full max-w-[560px] max-h-[85dvh] rounded-2xl bg-[#E6DAC4] shadow-2xl flex flex-col overflow-hidden text-[#353535]">
      <header className="p-5 flex justify-between items-center border-b border-black/15"><h2 id="voucher-heading" className="text-2xl font-semibold">All Vouchers</h2><button type="button" aria-label="Close vouchers" onClick={onClose}>✕</button></header>
      <div className="p-4 dashboard-scroll space-y-3 flex-1" role="radiogroup" aria-label="Select one voucher">
        {loading && <p>Loading vouchers...</p>}{error && <p role="alert">{error}</p>}
        {!loading&&!error&&!vouchers.length&&<p>No vouchers assigned yet.</p>}
        {vouchers.map(v=>{
          const available=v.status==='AVAILABLE'; const picked=selected===v.couponCode;
          const dim=!available||Boolean(selected&&!picked);
          return <button type="button" role="radio" aria-checked={picked} disabled={!available} key={v.id}
            onClick={()=>setSelected(picked?'':v.couponCode)} className={`block w-full text-left rounded-xl border p-4 transition ${dim?'bg-[#b3a88f] border-black/10':'bg-[#faf4e8] border-[#54766b]'} ${picked?'ring-2 ring-[#345a46]':''} disabled:cursor-not-allowed`}>
            <div className="flex justify-between gap-3"><strong className="text-xl font-bold">{v.discountType==='FIXED'?money(v.discount):`−${v.discount}%`}</strong><span className={v.status==='USED'?'text-[#8a2929] font-semibold':available?'text-[#286041] font-semibold':'text-[#6f5540]'}>{v.status==='USED'?'Used':available?'Available':v.status==='RESERVED'?'Reserved':v.status==='EXPIRED'?'Expired':v.status==='INACTIVE'?'Inactive':'Unavailable'}</span></div>
            <p className="mt-1 font-normal">{displayVoucherCode(v.couponCode)}</p>
            <p className="text-sm mt-1">Your uses left: {v.remainingUses}</p>
            <p className="text-sm mt-1">{v.conditions}</p>
          </button>;
        })}
      </div>
      <footer className="p-4 border-t border-black/15 flex gap-3"><button type="button" onClick={()=>setSelected('')} className="px-4 py-3 rounded-xl border border-black/25">No voucher</button><button type="button" disabled={loading||!!error} onClick={()=>onApply(chosen||null)} className="flex-1 rounded-xl bg-[#345a46] text-white py-3 disabled:opacity-50">Confirm</button></footer>
    </section>
  </div>;
}
