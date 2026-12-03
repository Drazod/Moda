import React, { useState } from 'react';
import { FaTimes } from 'react-icons/fa';

const RefundModal = ({ transaction, onClose, onSubmit }) => {
  const pickup = transaction?.deliveryType === 'PICKUP';
  // User acknowledgment only; Admin must still confirm receipt and inspection of returned goods.
  const [acceptReturn, setAcceptReturn] = useState(false);
  const [acceptPoints, setAcceptPoints] = useState(false);
  const maxQuantity = transaction?.availableForRefund ?? ((transaction?.originalQuantity || transaction?.quantity || 0) - (transaction?.refundedQuantity || 0));
  const [formData, setFormData] = useState({
    quantity: pickup ? maxQuantity : Math.min(1, maxQuantity),
    reason: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(maxQuantity <= 0 ? 'No items available for refund' : '');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    
    if (!acceptReturn) {setError('Please acknowledge the return conditions');setLoading(false);return;}
    if (!acceptPoints) {setError('Please confirm the Loyalty Points refund policy');setLoading(false);return;}
    if (!Number.isSafeInteger(formData.quantity) || formData.quantity < 1 || formData.quantity > maxQuantity) {
      setError(`Cannot refund more than ${maxQuantity} items`);
      setLoading(false);
      return;
    }
    
    try {
      await onSubmit({
        transactionDetailId: transaction.transactionDetailId || transaction.id,
        quantity: parseInt(formData.quantity),
        reason: formData.reason,
        acceptPoints
      });
      // Success handled by parent component (modal will close)
      setLoading(false);
    } catch (error) {
      console.error('Refund submission error:', error);
      setError(error.response?.data?.message || 'Failed to submit refund request');
      setLoading(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    
    if (name === 'quantity') {
      const numValue = parseInt(value);
      // Ensure quantity doesn't exceed maximum available
      if (numValue > maxQuantity) {
        setError(`Cannot refund more than ${maxQuantity} items`);
        return;
      } else if (numValue < 1) {
        setError('Quantity must be at least 1');
        return;
      } else {
        setError(''); // Clear error if valid
      }
    }
    
    setFormData(prev => ({
      ...prev,
      [name]: name === 'quantity' ? (value === '' ? '' : Number(value)) : value
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div role="dialog" aria-modal="true" aria-label="Request Refund" className="bg-[#efe5d6] rounded-2xl p-6 sm:p-8 w-full max-w-[640px] max-h-[90dvh] overflow-y-auto dashboard-scroll mx-4">
        <div className="flex items-center justify-between gap-4 mb-5"><h2 className="text-2xl font-semibold text-[#514787]">Request Refund</h2><button type="button" aria-label="Close refund request" disabled={loading} onClick={onClose} className="p-2 rounded-full hover:bg-[#e6dac4]"><FaTimes size={20} /></button></div>
        
        <div className="mb-4 p-4 bg-[#e2d6c2] rounded-lg border border-[#c6b79c] space-y-1">
          <p className="text-sm text-gray-700">Order: {String(transaction?.transactionId || transaction?.orderId || '').replace(/^#?/, '#')}</p>
          <p className="text-sm text-gray-700">Item: {transaction?.clothesName || transaction?.itemName || transaction?.clothes?.name}</p>
          {transaction?.size && <p className="text-sm text-gray-700">Size: {transaction.size}</p>}
          {transaction?.color && <p className="text-sm text-gray-700">Color: {transaction.color}</p>}
          <p className="text-sm text-gray-700">Unit Price: {typeof transaction?.unitPrice === 'string' ? transaction.unitPrice : `${Number(transaction?.price || 0).toLocaleString('vi-VN')} VND`}</p>
          <div className="mt-2 text-sm">
            <span className="inline-block rounded-lg border border-[#557a5b] bg-[#dce9d8] px-3 py-2 text-[#284c34] font-bold">Available for refund: {maxQuantity} / {transaction?.originalQuantity || transaction?.quantity}</span>
            {transaction?.refundedQuantity > 0 && (
              <span className="text-orange-600 ml-2">({transaction.refundedQuantity} already refunded)</span>
            )}
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-100 border border-red-300 rounded-lg text-red-700 text-sm">
            {error}
          </div>
        )}

        <label className="flex items-start gap-3 mb-3 text-sm italic text-[#434237]"><input aria-label="Acknowledge return conditions" type="checkbox" checked={acceptReturn} onChange={e=>setAcceptReturn(e.target.checked)} className="accent-[#355b48] mt-1 h-4 w-4 shrink-0" /><span>{pickup ? 'This request covers the entire Pickup order. Store handover is locked during review.' : 'Returned goods must be received and inspected before settlement.'}</span></label>
        <label className="flex items-start gap-3 mb-4 text-sm italic text-[#434237]">
          <input aria-label="Accept Loyalty Points refund policy" className="accent-[#355b48] mt-1 h-4 w-4 shrink-0" type="checkbox" checked={acceptPoints} onChange={e=>setAcceptPoints(e.target.checked)} required />
          Refunds are credited as MODA Loyalty Points. No bank refund will be issued for the same amount. Used Points are restored and earned Points are reversed proportionally.
        </label>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <label htmlFor="refund-quantity" className="block text-sm font-medium text-[#434237]">Quantity to Refund</label>
              <p className="mt-1 text-xs italic text-[#676155]">Maximum available for refund: {maxQuantity}</p>
            </div>
            <input
              id="refund-quantity"
              type="number"
              name="quantity"
              min="1"
              max={maxQuantity}
              disabled={pickup}
              value={formData.quantity}
              onChange={handleChange}
              className="w-24 shrink-0 text-center px-3 py-2 rounded-lg border border-[#b9ab92] bg-[#f9f7f1] focus:outline-none focus:ring-2 focus:ring-[#514787]"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[#434237] mb-2">
              Reason for Refund
            </label>
            <textarea
              aria-label="Reason for Refund"
              name="reason"
              value={formData.reason}
              onChange={handleChange}
              rows="4"
              className="w-full h-28 min-h-28 max-h-28 resize-none overflow-y-auto dashboard-scroll p-3 rounded-lg border border-[#b9ab92] bg-[#f9f7f1] focus:outline-none focus:ring-2 focus:ring-[#514787]"
              placeholder="Please explain why you want to return this item..."
              required
            />
          </div>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 px-4 border border-[#434237] text-[#434237] rounded-lg hover:bg-[#434237] hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !acceptReturn || !acceptPoints || maxQuantity <= 0 || formData.quantity > maxQuantity}
              className="flex-1 py-3 px-4 bg-[#514787] text-white rounded-lg hover:bg-[#41386d] transition-colors disabled:opacity-50"
            >
              {loading ? 'Submitting...' : maxQuantity <= 0 ? 'No Items Available' : 'Submit Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default RefundModal;
