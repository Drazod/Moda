import React, { useState } from "react";
import { deliveryStatusClass } from "../../utils/deliveryStatus";
import OrderDialog from "./orderDialog";

export default function OrderStatusCard({ items = [] }) {
  const [selected, setSelected] = useState(null);
  return (
    <section className="z-10 flex flex-col min-w-0 min-h-0">
      <h3 className="text-lg font-normal px-2 mb-2">CURRENT ITEMS</h3>
      <div className="dashboard-scroll rounded-2xl shadow bg-[#BFAF92] flex-1 min-h-0 space-y-3 p-4">
        {items.map(item => <button key={item.transactionDetailId} onClick={() => setSelected(item)}
          className="current-item-row w-full rounded-xl border border-black/10 bg-white/40 p-4 grid grid-cols-[60px_minmax(0,1fr)_90px_140px] max-sm:grid-cols-2 items-center gap-3 text-left text-sm hover:bg-white/65 focus-visible:outline focus-visible:outline-2"
          aria-label={`View status for Order ${item.id}, ${item.item}`}>
          <strong className="current-item-id">{item.id}</strong><span className="current-item-name">{item.item} x{item.quantity}</span><span className="current-item-date">{item.date}</span><span className="current-item-price font-semibold">{item.price}</span>
        </button>)}
        {!items.length && <p>No orders yet.</p>}
      </div>
      {selected && <OrderDialog title={`Order ${selected.id}`} small onClose={() => setSelected(null)}>
        <p className="font-semibold mb-3 text-[#514787]">{selected.item} x{selected.quantity}</p>
        <p className="mb-4">{selected.date} · {selected.price}</p>
        <p>Delivery Status: <strong className={`inline-block rounded-full px-2 py-1 ${deliveryStatusClass(selected.status)}`}>{selected.status}</strong></p>
        <p className="mt-3">Payment Status: <strong>{selected.paymentStatus || 'Unverified'}</strong></p>
        {selected.pickupDeadline && <p className="mt-3">Pickup by: {new Date(selected.pickupDeadline).toLocaleString()}</p>}
        {selected.completionDescription && <p className="mt-3">{selected.completionDescription}</p>}
      </OrderDialog>}
    </section>
  );
}
