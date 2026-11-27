import React, { useState } from 'react';
import { FaTimes } from 'react-icons/fa';
import axiosInstance from '../../../configs/axiosInstance';

const RefundDetailModal = ({ refund, onClose, onUpdate }) => {
    const [status, setStatus] = useState(refund.status);
    const [adminNote, setAdminNote] = useState(refund.adminNote || '');
    const [returnReceived, setReturnReceived] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    // Pickup groups have no returned shipment; Ship requires physical inspection.
    const requiresReturnConfirmation = !refund.groupKey && status === 'COMPLETED';
    const canSubmit = !loading && status !== refund.status &&
        (!requiresReturnConfirmation || returnReceived);


    const getStatusClass = (status) => {
        switch (status) {
            case 'AWAITING_APPROVAL':
            case 'PENDING':
                return 'bg-yellow-100 text-yellow-700 border-yellow-300';
            case 'APPROVED':
                return 'bg-blue-100 text-blue-700 border-blue-300';
            case 'REJECTED':
                return 'bg-red-100 text-red-700 border-red-300';
            case 'COMPLETED':
                return 'bg-green-100 text-green-700 border-green-300';
            default:
                return 'bg-gray-100 text-gray-700 border-gray-300';
        }
    };

    const formatDate = (dateStr) => {
        const d = new Date(dateStr);
        return d.toLocaleDateString('en-US', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const formatPrice = (price) => {
        if (typeof price === 'number') {
            return price.toLocaleString('vi-VN') + ' VND';
        }
        return price;
    };

    const handleUpdateRefund = async () => {
        if (!canSubmit) {
            setError(requiresReturnConfirmation && !returnReceived
                ? 'Confirm that returned goods were received and inspected before completing the refund.'
                : 'Select an available next step. Notes are saved with that decision.');
            return;
        }
        setError('');

        setLoading(true);
        try {
            const response = await axiosInstance.put(`/refund/admin/process/${refund.id}`, {
                status,
                adminNote, returnReceived
            });

            const updatedRefund = response.data.refund;
            await onUpdate(updatedRefund);
            alert('Refund updated successfully');
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to update refund');
            console.error('Update refund error:', err);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
            <div className="bg-white rounded-2xl p-8 w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto">
                {/* Header */}
                <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-semibold text-gray-800">Refund Request Details</h2>
                    <button
                        onClick={onClose}
                        disabled={loading}
                        aria-label="Close refund details"
                        className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                    >
                        <FaTimes size={20} />
                    </button>
                </div>

                {/* Refund Info */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                    <div className="space-y-4">
                        <div>
                            <label className="text-sm font-medium text-gray-600">Refund ID</label>
                            <p className="text-lg font-semibold">#{refund.id}</p>
                        </div>
                        
                        <div>
                            <label className="text-sm font-medium text-gray-600">Current Status</label>
                            <div className={`inline-block px-3 py-1 rounded-full text-sm font-medium border ${getStatusClass(refund.status)}`}>
                                {refund.status}
                            </div>
                        </div>

                        <div>
                            <label className="text-sm font-medium text-gray-600">Request Date</label>
                            <p className="text-gray-800">{formatDate(refund.createdAt)}</p>
                        </div>

                        {refund.updatedAt !== refund.createdAt && (
                            <div>
                                <label className="text-sm font-medium text-gray-600">Last Updated</label>
                                <p className="text-gray-800">{formatDate(refund.updatedAt)}</p>
                            </div>
                        )}
                    </div>

                    <div className="space-y-4">
                        <div>
                            <label className="text-sm font-medium text-gray-600">Customer</label>
                            <p className="text-gray-800 font-medium">{refund.user?.name || 'N/A'}</p>
                            <p className="text-sm text-gray-500">{refund.user?.email}</p>
                        </div>

                        <div>
                            <label className="text-sm font-medium text-gray-600">Refund Amount</label>
                            <p className="text-lg font-semibold text-green-600">{formatPrice(refund.refundAmount)}</p>
                        </div>

                        <div>
                            <label className="text-sm font-medium text-gray-600">Points to Return</label>
                            <p className="text-gray-800">{refund.pointsReturned || 0} points</p>
                        </div>
                    </div>
                </div>

                {/* Item Details */}
                <div className="bg-gray-50 rounded-lg p-4 mb-6">
                    <h3 className="font-semibold text-gray-800 mb-3">Item Details</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className="text-sm font-medium text-gray-600">Product Name</label>
                            <p className="text-gray-800">{refund.transactionDetail?.clothes?.name}</p>
                        </div>
                        <div>
                            <label className="text-sm font-medium text-gray-600">Size</label>
                            <p className="text-gray-800">{refund.transactionDetail?.size?.label}</p>
                        </div>
                        <div>
                            <label className="text-sm font-medium text-gray-600">Quantity to Refund</label>
                            <p className="text-gray-800">{refund.quantity}</p>
                        </div>
                        <div>
                            <label className="text-sm font-medium text-gray-600">Original Order</label>
                            <p className="text-gray-800">#{refund.transactionDetail?.transaction?.id}</p>
                        </div>
                    </div>
                </div>

                {/* Customer Reason */}
                <div className="mb-6">
                    <label className="text-sm font-medium text-gray-600">Customer's Reason</label>
                    <div className="mt-1 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                        <p className="text-gray-800">{refund.reason || 'No reason provided'}</p>
                    </div>
                </div>

                {/* Admin Controls */}
                <div className="border-t pt-6">
                    <h3 className="font-semibold text-gray-800 mb-4">Admin Actions</h3>
                    
                    <p className="text-sm text-gray-600 mb-4">Refunds are settled in MODA Loyalty Points only. Approval does not credit Points. {refund.groupKey ? 'This decision applies to the entire Pickup refund group; no returned shipment confirmation is required.' : 'Complete settlement only after receiving and inspecting the returned goods.'}</p>
                    {refund.status === 'APPROVED' && !refund.groupKey && (
                        <label className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 mb-4 text-sm text-gray-800">
                            <input type="checkbox" checked={returnReceived}
                                onChange={e => { setReturnReceived(e.target.checked); setError(''); }}
                                disabled={loading} className="mt-1 shrink-0" />
                            <span>I confirm the returned goods have been received and inspected, and can be restored to saleable stock.</span>
                        </label>
                    )}
                    {refund.returnReceivedAt && <p className="text-sm text-gray-600 mb-3">Return received and inspected: {formatDate(refund.returnReceivedAt)}</p>}
                    {['PENDING', 'REQUESTED'].includes(refund.status) && <p className="text-sm text-amber-800 mb-3">This historical request requires reconciliation before processing.</p>}
                    {error && <p role="alert" className="text-sm text-red-700 mb-3">{error}</p>}
                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-2">
                                Update Status
                            </label>
                            <select
                                value={status}
                                onChange={(e) => { setStatus(e.target.value); setError(''); }}
                                className="w-full p-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                disabled={loading}
                            >
                                <option value={refund.status}>{refund.status}</option>
                                {refund.status === 'AWAITING_APPROVAL' && <><option value="APPROVED">Approve</option><option value="REJECTED">Reject</option></>}
                                {refund.status === 'APPROVED' && <option value="COMPLETED">Complete Points settlement</option>}
                            </select>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-600 mb-2">
                                Admin Notes
                            </label>
                            <textarea
                                value={adminNote}
                                onChange={(e) => setAdminNote(e.target.value)}
                                rows="4"
                                placeholder="Notes are saved with the next refund decision..."
                                className="w-full p-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                disabled={loading}
                            />
                        </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex gap-3 mt-6">
                        <button
                            onClick={onClose}
                            className="flex-1 py-3 px-4 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
                            disabled={loading}
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleUpdateRefund}
                            disabled={!canSubmit}
                            className="flex-1 py-3 px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {loading ? 'Updating...' : 'Update Refund'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default RefundDetailModal;