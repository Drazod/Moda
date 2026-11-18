import React, { useEffect, useRef } from "react";

// Native modal provides focus containment, Escape dismissal and focus restoration.
export default function OrderDialog({ title, onClose, children, small = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={onClose} onClick={event => {
      if (event.target === ref.current) {
        const rect = ref.current.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }
    }} aria-labelledby="order-dialog-title"
      className={`order-text-scale rounded-2xl bg-[#efe5d6] text-[#23211a] p-6 shadow-2xl backdrop:bg-black/50 max-h-[85vh] overflow-y-auto ${small ? 'w-[min(540px,94vw)]' : 'w-[min(1200px,96vw)]'}`}>
      <div className="flex justify-between items-start gap-4 mb-5">
        <h2 id="order-dialog-title" className="text-2xl font-semibold text-[#514787]">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close order details" className="rounded-full border border-black/30 w-9 h-9 shrink-0">✕</button>
      </div>
      {children}
    </dialog>
  );
}
