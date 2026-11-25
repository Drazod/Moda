import { Link } from "react-router-dom";
import React, { useEffect, useState } from "react";
import OrderDialog from "../components/user/orderDialog";
import Sidebar from "../components/user/sidebar";
import axiosInstance from '../configs/axiosInstance';
import { FiExternalLink, FiRefreshCw, FiMessageSquare } from "react-icons/fi";
import RefundModal from "../components/user/refundModal";
import CommentModal from "../components/user/commentModal";

const ITEM_GRID = "grid grid-cols-[20px_60px_minmax(180px,1fr)_120px_65px_85px_150px_120px] min-w-[960px]";

export default function TransactionHistoryPage() {
  const [transactions, setTransactions] = useState([]);
  const [groupedTransactions, setGroupedTransactions] = useState([]);
  const [activeOrderId, setActiveOrderId] = useState(null);
  const [page, setPage] = useState(0);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [showCommentModal, setShowCommentModal] = useState(false);
  const [selectedTransaction, setSelectedTransaction] = useState(null);
  const [refundHistory, setRefundHistory] = useState([]);
  const [activeTab, setActiveTab] = useState('orders'); // 'orders' or 'refunds'
  const pageSize = 9;
  const pageCount = Math.ceil(groupedTransactions.length / pageSize);
  const pagedTransactions = groupedTransactions.slice(page * pageSize, (page + 1) * pageSize);

  useEffect(() => {
    const fetchTransactions = async () => {
      try {
        // Fetch detailed transactions with individual items
        const res = await axiosInstance.get('/user/transactions');
        if (Array.isArray(res.data?.transactions)) {
          // Group transactions as orders with their items
          const orders = res.data.transactions.map(transaction => ({
            orderId: transaction.orderId,
            date: transaction.date,
            time: transaction.time,
            totalPrice: transaction.price,
            pointsUsed: transaction.pointsUsed || 0,
            method: transaction.method,
            paymentStatus: transaction.paymentStatus,
            cancellationSettlementPending: transaction.cancellationSettlementPending,
            couponCode: transaction.couponCode,
            subtotal: transaction.subtotal,
            voucherDiscount: transaction.voucherDiscount,
            canRefundAny: transaction.canRefundAny,
            items: transaction.items.map(item => ({
              ...item,
              transactionId: transaction.orderId,
              orderId: transaction.orderId,
              date: transaction.date,
              time: transaction.time,
              id: item.transactionDetailId
            }))
          }));
          setTransactions(orders);
          setGroupedTransactions(orders);
        }
      } catch (error) {
        console.error("Failed to fetch transaction details:", error);
      }
    };
    fetchTransactions();
  }, []);

  useEffect(() => {
    const fetchRefundHistory = async () => {
      if (activeTab === 'refunds') {
        try {
          const res = await axiosInstance.get('/refund/history');
          if (Array.isArray(res.data?.refunds)) {
            setRefundHistory(res.data.refunds);
          }
        } catch (error) {
          console.error("Failed to fetch refund history:", error);
        }
      }
    };
    fetchRefundHistory();
  }, [activeTab]);

  const handleRefundRequest = (transaction) => {
    setActiveOrderId(null);
    setSelectedTransaction(transaction);
    setShowRefundModal(true);
  };

  const handleCommentRequest = (transaction) => {
    setActiveOrderId(null);
    setSelectedTransaction(transaction);
    setShowCommentModal(true);
  };

  const handleCommentSubmit = async (commentData) => {
    try {
      // Use the correct transaction detail ID field

      const response = await axiosInstance.post('/comments/submit', commentData);
      
      // Backend returns success with message, not success field
      if (response.status === 201 && response.data.message) {
        console.log('Comment submitted successfully:', response.data);
        alert('Review submitted successfully!');
      } else {
        console.error('Comment submission failed:', response.data.message);
        alert('Failed to submit review. Please try again.');
      }
    } catch (error) {
      console.error('Error submitting comment:', error);
      // Handle specific error responses
      if (error.response?.data?.message) {
        alert(`Error: ${error.response.data.message}`);
      } else {
        alert('An error occurred while submitting your review. Please try again.');
      }
    } finally {
      setShowCommentModal(false);
      setSelectedTransaction(null);
    }
  };

  const onRefundSubmit = async (refundData) => {
    try {
      await axiosInstance.post('/refund/request', refundData);
      setShowRefundModal(false);
      setSelectedTransaction(null);
      // Refresh transactions to show updated refund quantities
      const res = await axiosInstance.get('/user/transactions');
      if (Array.isArray(res.data?.transactions)) {
        const orders = res.data.transactions.map(transaction => ({
          orderId: transaction.orderId,
          date: transaction.date,
          time: transaction.time,
          totalPrice: transaction.price,
            pointsUsed: transaction.pointsUsed || 0,
            method: transaction.method,
            paymentStatus: transaction.paymentStatus,
            cancellationSettlementPending: transaction.cancellationSettlementPending,
            couponCode: transaction.couponCode,
          canRefundAny: transaction.canRefundAny,
          items: transaction.items.map(item => ({
            ...item,
            transactionId: transaction.orderId,
            orderId: transaction.orderId,
            date: transaction.date,
            time: transaction.time,
            id: item.transactionDetailId
          }))
        }));
        setTransactions(orders);
        setGroupedTransactions(orders);
      }
      // Switch to refunds tab to show the new request
      setActiveTab('refunds');
    } catch (error) {
      console.error("Failed to submit refund request:", error);
      throw error; // Re-throw to let RefundModal handle the error display
    }
  };

  return (
    <div className="account-shell transaction-page flex bg-[#e6dac4] font-Jsans order-text-scale">
      <Sidebar />
      <div className="transaction-content flex-1 min-w-0 py-6 pr-6">
        <div className="transaction-heading flex items-center justify-between mb-6">
          <h2 className="text-2xl font-semibold">Transaction History</h2>
          
          {/* Tab Navigation */}
          <div className="flex bg-[#BFAF92] rounded-lg p-1">
            <button
              onClick={() => setActiveTab('orders')}
              className={`px-4 py-2 rounded-md transition-colors ${
                activeTab === 'orders' 
                  ? 'bg-[#434237] text-white' 
                  : 'text-[#434237] hover:bg-[#efe5d6]'
              }`}
            >
              Orders
            </button>
            <button
              onClick={() => setActiveTab('refunds')}
              className={`px-4 py-2 rounded-md transition-colors ${
                activeTab === 'refunds' 
                  ? 'bg-[#434237] text-white' 
                  : 'text-[#434237] hover:bg-[#efe5d6]'
              }`}
            >
              Refunds
            </button>
          </div>
        </div>
        <div className="transaction-scroll dashboard-scroll bg-[#BFAF92] rounded-2xl shadow p-0">
          {/* Orders Tab */}
          {activeTab === 'orders' && (
            <>
              {/* Orders Header */}
              <div className="history-order-grid rounded-t-2xl bg-[#23211A] " style={{minHeight:'58px'}}>
                <div className="text-white font-semibold text-lg">Order</div>
                <div className="text-white font-semibold text-lg">Items Summary</div>
                <div className="text-white font-semibold text-lg">Total Price</div>
                <div className="text-white font-semibold text-lg">Status</div>
                <div className="text-white font-semibold text-lg">Date</div>
              </div>
          <div className="">
            {pagedTransactions.map((order, idx) => {
              const isExpanded = activeOrderId === order.orderId;
              const itemCount = order.items.length;
              const itemsSummary = order.items.map(item => item.clothesName).join(', ');
              const truncatedSummary = itemsSummary.length > 50 ? itemsSummary.substring(0, 50) + '...' : itemsSummary;
              
              return (
                <div key={order.orderId || idx} className="">
                  {/* Order Summary Row */}
                  <div role="button" tabIndex={0} aria-haspopup="dialog" aria-label={`View Order ${order.orderId}`}
                    onClick={() => setActiveOrderId(order.orderId)}
                    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setActiveOrderId(order.orderId); } }}
                    className="history-order-grid py-4 hover:bg-[#f5f1e8] transition cursor-pointer focus-visible:outline focus-visible:outline-2">
                    <div className="font-semibold text-base text-[#434237]">
                      {order.orderId}
                    </div>
                    <div className="text-base text-[#434237]">
                      <div className="font-medium">{truncatedSummary}</div>
                      <div className="text-xs text-gray-600">{itemCount} item{itemCount > 1 ? 's' : ''}</div>
                    </div>
                    <div className="font-bold text-base text-[#434237] whitespace-nowrap">
                      {order.totalPrice}
                      {order.pointsUsed > 0 && <div className="text-xs font-medium mt-1">Points used: {order.pointsUsed.toLocaleString("en-US")}</div>}
                    </div>
                    <div className="text-base">
                      <div className="flex flex-col items-start gap-2">
                        {(order.items.every(item => item.state === 'COMPLETE') ? ['Completed'] :
                          [...new Set(order.items.map(item => item.deliveryStatus || item.state))].sort((a, b) => (a === 'Order Placed' ? -1 : b === 'Order Placed' ? 1 : 0))
                        ).map(label => (
                          <span key={label} className={`inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold ${
                            label === 'Awaiting Pickup' ? 'bg-[#e9e3f0] text-[#514787]' :
                            label === 'Completed' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
                          }`}>{label === 'Awaiting Pickup' ? `(${label})` : label}</span>
                        ))}
                      </div>
                      <p className="text-xs mt-2 text-[#59564d]">{order.items[0]?.paymentStatusLabel || order.paymentStatus || 'Unverified'}</p>
                    </div>
                    <div className="text-base text-[#434237]">
                      <div className="text-sm">{order.date}</div>
                      <div className="text-xs text-gray-600">{order.time}</div>
                    </div>
                  </div>

                  {/* Expanded Items */}
                  {isExpanded && (
                    <OrderDialog title={`Order ${order.orderId}`} onClose={() => setActiveOrderId(null)}>
                      <div className="mb-5 space-y-1">
                        <p>{order.date} · {order.time}</p>
                        <p>Payment method: <strong>{order.method?.toLowerCase() === 'vnpay' ? 'VNPay' : order.method || 'Unavailable'}</strong></p>
                        <p>Payment Status: <strong>{order.items[0]?.paymentStatusLabel || order.paymentStatus || 'Unverified'}</strong></p>
                        <p>Total Price: <strong>{order.totalPrice}</strong></p>
                        {order.items[0]?.pickupDeadline && <p>Pickup by: <strong>{new Date(order.items[0].pickupDeadline).toLocaleString()}</strong> (72 hours after confirmed payment)</p>}
                        {order.items[0]?.canCancel && <button className="text-[#8a2929] underline" onClick={async()=>{
                          if(!window.confirm('Request cancellation of this entire Pickup order? Store handover will be locked during review.'))return;
                          try {await axiosInstance.post(`/order/${String(order.orderId).replace('#','')}/cancellation`,{});window.location.reload();}
                          catch(error){window.alert(error.response?.data?.message || 'Could not request cancellation');}
                        }}>Request cancellation</button>}
                        {order.items.some(item=>item.state==='CANCELLATION_REQUESTED') && <p className="text-[#8a2929]">Cancellation under review. Store handover is locked.</p>}
                        {order.cancellationSettlementPending && <p>Cancelled. Refund settlement pending; payment has not been refunded.</p>}
                        {order.pointsUsed > 0 && <p>Points used: <strong>{order.pointsUsed.toLocaleString('en-US')}</strong></p>}
                        {order.couponCode && <p>Voucher: {order.couponCode}</p>}
                        {order.subtotal != null && <p>Subtotal: {order.subtotal.toLocaleString('en-US')} VND</p>}
                        {order.voucherDiscount != null && <p>Voucher discount: −{order.voucherDiscount.toLocaleString('en-US')} VND</p>}
                      </div>
                    <div className="bg-[#f9f7f1] px-3 py-2 overflow-x-auto rounded-lg">
                      <div className={`${ITEM_GRID} text-[16.56px] font-bold text-[#434237] mb-2`}>
                        <div className=""></div>
                        <div className="">Item</div>
                        <div className="min-w-0">Details</div>
                        <div className="text-center">Delivery Status</div>
                        <div className="text-center">Qty</div>
                        <div className="text-center">Refunded</div>
                        <div className="text-right pr-4">Unit Price</div>
                        <div className="text-center">Actions</div>
                      </div>
                      {order.items.map((item, itemIdx) => {
                        const quantity = item.originalQuantity || item.quantity || 0;
                        const availableForRefund = item.availableForRefund ?? (quantity - (item.refundedQuantity || 0));
                        const canRefund = item.canRefund ?? (availableForRefund > 0 && item.state === 'COMPLETE');
                        
                        return (
                          <div key={item.id || itemIdx} className={`${ITEM_GRID} items-center py-2 text-sm`}>
                            <div className=""></div>
                            <div className="text-[#434237]">#{itemIdx + 1}</div>
                            <div className="min-w-0 pr-4 text-[#434237]">
                              <div className="font-medium text-[#514787]">{item.clothesName || item.itemName || item.clothes?.name}</div>
                              {item.size && <div className="text-xs text-gray-600">Size: {item.size}</div>}
                              {item.deliveryType && <div className="text-xs text-gray-600">{item.deliveryType === 'PICKUP' ? 'Store pickup' : 'Ship to home'}</div>}
                              {item.deliveryAddress && <div className="text-xs text-gray-600">{item.deliveryAddress}</div>}
                              {item.color && <div className="text-xs text-gray-600">Color: {item.color}</div>}
                            </div>
                            <div className="text-center text-[#434237]">{item.deliveryStatus || item.state || "Unknown"}{item.completionDescription && <p className="text-xs">{item.completionDescription}</p>}</div>
                            <div className="text-center text-[#434237]">
                              {quantity}
                            </div>
                            <div className="text-center text-[#434237]">
                              {item.refundedQuantity || 0}
                            </div>
                            <div className="text-right pr-4 whitespace-nowrap font-bold text-[#434237]">
                              {item.unitPrice || (item.price ? `${item.price.toLocaleString('vi-VN')} VND` : 'N/A')}
                            </div>
                            <div className="flex justify-center gap-3">
                              <button 
                                onClick={() => handleRefundRequest(item)}
                                disabled={!canRefund}
                                className={`${canRefund ? 'text-green-700 hover:text-green-900' : 'text-green-700/40 cursor-not-allowed'}`}
                                aria-label="Request refund"
                                title={canRefund ? `Refund up to ${availableForRefund} items` : 'Refund available after completion'}
                              >
                                <FiRefreshCw size={16} />
                              </button>
                              {item.state === 'COMPLETE' && (
                                <button 
                                  onClick={() => handleCommentRequest(item)}
                                  disabled={item.hasCommented || item.canComment === false}
                                  className="hover:text-[#434237] text-green-600 disabled:opacity-40 disabled:cursor-not-allowed"
                                  aria-label="Leave a review" title={item.hasCommented ? "Review already submitted" : "Leave a review"}
                                >
                                  <FiMessageSquare size={16} />
                                </button>
                              )}
                              {item.clothesId && <Link to={`/product?id=${item.clothesId}`} className="hover:text-[#434237] text-gray-600" title="View product" aria-label="View product">
                                <FiExternalLink size={16} />
                              </Link>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    </OrderDialog>
                  )}
                </div>
              );
            })}
            {transactions.length === 0 && (
              <div className="py-8 text-center text-gray-500">No transactions found.</div>
            )}
            {pageCount > 1 && (
              <nav aria-label="Transaction history pages" className="flex items-center justify-center gap-4 py-3">
                <button aria-label="Previous page" disabled={page === 0} onClick={() => setPage(p => Math.max(0, p - 1))}
                  className="h-11 w-11 rounded-full bg-[#434237] text-white text-2xl disabled:opacity-40">←</button>
                <span aria-live="polite">{page + 1} / {pageCount}</span>
                <button aria-label="Next page" disabled={page >= pageCount - 1} onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))}
                  className="h-11 w-11 rounded-full bg-[#434237] text-white text-2xl disabled:opacity-40">→</button>
              </nav>
            )}
          </div>
            </>
          )}

          {/* Refunds Tab */}
          {activeTab === 'refunds' && (
            <>
              {/* Refunds Header */}
              <div className="rounded-t-2xl bg-[#23211A] flex items-center px-6" style={{minHeight:'58px'}}>
                <div className="w-[120px] text-white font-semibold text-lg">Refund ID</div>
                <div className="flex-1 text-white font-semibold text-lg">Item</div>
                <div className="w-[100px] text-white font-semibold text-lg">Quantity</div>
                <div className="w-[120px] text-white font-semibold text-lg">Amount</div>
                <div className="w-[100px] text-white font-semibold text-lg">Status</div>
                <div className="w-[160px] text-white font-semibold text-lg">Date</div>
              </div>
              <div className="px-6 pt-2 pb-4">
                {refundHistory.map((refund, idx) => (
                  <div key={refund.id || idx} className="flex items-center border-b border-[#e6dac4] py-3 hover:bg-[#efe5d6] transition">
                    <div className="w-[120px] font-semibold text-base text-[#fff]" style={{color:'#fff', fontWeight:600}}>#{refund.id}</div>
                    <div className="flex-1 text-base text-[#fff] opacity-80" style={{color:'#fff', opacity:0.8}}>{refund.item}</div>
                    <div className="w-[100px] text-base text-[#fff] opacity-80" style={{color:'#fff', opacity:0.8}}>{refund.quantity}</div>
                    <div className="w-[120px] text-base text-[#fff] opacity-80" style={{color:'#fff', opacity:0.8}}>
                      {refund.refundAmount?.toLocaleString('vi-VN')} VND
                    </div>
                    <div className="w-[100px] text-base">
                      <span className={`px-2 py-1 rounded-full text-xs font-semibold ${
                        refund.status === 'APPROVED' ? 'bg-green-100 text-green-800' :
                        refund.status === 'REJECTED' ? 'bg-red-100 text-red-800' :
                        refund.status === 'PENDING' ? 'bg-yellow-100 text-yellow-800' :
                        'bg-gray-100 text-gray-800'
                      }`}>
                        {refund.status}
                      </span>
                    </div>
                    <div className="w-[160px] text-base text-[#fff] opacity-80" style={{color:'#fff', opacity:0.8}}>
                      {new Date(refund.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                ))}
                {refundHistory.length === 0 && (
                  <div className="py-8 text-center text-gray-500">No refund requests found.</div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Refund Modal */}
        {showRefundModal && (
          <RefundModal
            transaction={selectedTransaction}
            onClose={() => {
              setShowRefundModal(false);
              setSelectedTransaction(null);
            }}
            onSubmit={onRefundSubmit}
          />
        )}

        {/* Comment Modal */}
        {showCommentModal && (
          <CommentModal
            transaction={selectedTransaction}
            onClose={() => {
              setShowCommentModal(false);
              setSelectedTransaction(null);
            }}
            onSubmit={handleCommentSubmit}
          />
        )}
      </div>
    </div>
  );
}
