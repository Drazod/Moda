import { displayPaymentMethod, displayVoucherCode } from '../utils/deliveryStatus';
import { Link } from "react-router-dom";
import React, { useEffect, useState } from "react";
import OrderDialog, { ReceiptConfirmation } from "../components/user/orderDialog";
import Sidebar from "../components/user/sidebar";
import axiosInstance from '../configs/axiosInstance';
import { FiExternalLink, FiRefreshCw, FiMessageSquare, FiCheckCircle } from "react-icons/fi";
import RefundModal from "../components/user/refundModal";
import { deliveryStatusClass, transactionDateTime } from "../utils/deliveryStatus";
import { showCartNotice } from "../context/CartContext";
import CommentModal from "../components/user/commentModal";

const ITEM_GRID = "grid grid-cols-[20px_60px_minmax(180px,1fr)_150px_60px_155px_165px_208px] min-w-[1180px]";

export default function TransactionHistoryPage() {
  const notifyAction = (title,message) => showCartNotice({name:title},message,document.querySelector('dialog[open]'));
  const [receiptItem, setReceiptItem] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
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
  }, [refreshVersion]);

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
      await axiosInstance.post('/comments/submit', commentData, { headers: { 'Content-Type': undefined } });
      setShowCommentModal(false); setSelectedTransaction(null); setRefreshVersion(v=>v+1);
      notifyAction('Review submitted','Thank you for sharing your review.');
    } catch(error) {notifyAction('Review not submitted',error.response?.data?.message || 'Please try again.');throw error;}
  };

  const onRefundSubmit = async (refundData) => {
    // Previously POST and history GET shared a catch; a refresh failure must not report a successful request as failed.
    try { await axiosInstance.post('/refund/request', refundData); }
    catch(error) {notifyAction('Refund request not submitted',error.response?.data?.message || 'Please try again.');throw error;}
    setShowRefundModal(false);setSelectedTransaction(null);setRefreshVersion(v=>v+1);setActiveTab('refunds');
    notifyAction('Refund requested','Your request is awaiting approval.');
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
                      {order.items.some(i=>i.refundedQuantity>0) && <p className="inline-block rounded-full px-3 py-1 mb-2 text-xs font-semibold bg-[#f1d9e4] text-[#913f65]">{order.items.reduce((sum,i)=>sum+(i.refundedQuantity||0),0)} {order.items.reduce((sum,i)=>sum+(i.refundedQuantity||0),0) === 1 ? 'item' : 'items'} Refunded</p>}
                      <div className="flex flex-col items-start gap-2">
                        {[...new Set(order.items.map(item=>item.refundStatus))].filter(status=>['REQUESTED','AWAITING_APPROVAL','APPROVED'].includes(status)).map(status=><span key={`refund-${status}`} className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${deliveryStatusClass(status==='REQUESTED'?'AWAITING_APPROVAL':status)}`}>{status==='APPROVED'?'Approved':'Awaiting Approval'}</span>)}
                        {(order.items.every(item => item.state === 'COMPLETE') ? ['Completed'] :
                          [...new Set(order.items.map(item => item.deliveryStatus || item.state))].sort((a, b) => (a === 'Order Placed' ? -1 : b === 'Order Placed' ? 1 : 0))
                        ).map(label => (
                          <span key={label} className={`inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold ${
                            deliveryStatusClass(label)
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
                      <div className="mb-5 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(240px,0.7fr)] gap-5 items-start"><div className="space-y-2 leading-relaxed">
                        <p>{order.date} · {order.time}</p>
                        <p>Payment method: <strong>{displayPaymentMethod(order.method)}</strong></p>
                        <p>Payment Status: <strong>{order.items[0]?.paymentStatusLabel || order.paymentStatus || 'Unverified'}</strong></p>
                        <p>Total Price: <strong>{order.totalPrice}</strong></p>
                        {order.items[0]?.pickupDeadline && <p>Pickup by: <strong>{new Date(order.items[0].pickupDeadline).toLocaleString()}</strong> (72 hours after confirmed payment)</p>}
                        {order.couponCode && <p>Voucher: {displayVoucherCode(order.couponCode)}</p>}
                        {order.subtotal != null && <p>Subtotal: {order.subtotal.toLocaleString('en-US')} VND</p>}
                        {order.voucherDiscount != null && <p>Voucher discount: −{order.voucherDiscount.toLocaleString('en-US')} VND</p>}
                      </div><aside className="flex flex-col items-end gap-3 text-right">
                        {order.items.some(item=>item.refundLocked) && <p role="status" className="w-fit max-w-full rounded-xl border border-[#d5a8bf] bg-[#f1d9e4] px-4 py-3 text-sm leading-relaxed text-[#913f65]">{order.items.some(item=>item.deliveryType==='PICKUP') ? <><span className="block">Refund under review.</span><span className="block">Pickup handover is locked.</span></> : <><span className="block">Refund under review. Another request is locked</span><span className="block">while this request is processed.</span></>}</p>}
                        {order.items.some(item=>item.refundedQuantity>0) && <p className="w-fit max-w-full rounded-xl border border-[#d5a8bf] bg-[#f1d9e4] px-4 py-2 font-semibold text-[#913f65]">{order.items.reduce((sum,item)=>sum+(item.refundedQuantity||0),0)} {order.items.reduce((sum,item)=>sum+(item.refundedQuantity||0),0)===1 ? 'item' : 'items'} Refunded</p>}
                      </aside></div>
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
      // The server is the source of truth; do not recreate refund rules in the browser.
      const canRefund = item.canRefund === true;
                        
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
                            <div className="text-center text-[#434237]"><span className={`inline-block rounded-full px-2 py-1 text-xs ${deliveryStatusClass(item.state)}`}>{item.deliveryStatus || item.state || "Unknown"}</span>{item.completionDescription && <p className="text-xs">{item.completionDescription}</p>}</div>
                            <div className="text-center text-[#434237]">
                              {quantity}
                            </div>
                            <div className="text-center text-[#434237] px-2"><span className={`inline-block rounded-full px-3 py-1 text-xs font-medium ${item.refundedQuantity > 0 ? 'bg-[#f1d9e4] text-[#913f65]' : item.refundStatus === 'AWAITING_APPROVAL' ? 'bg-yellow-100 text-yellow-800' : item.refundStatus === 'APPROVED' ? 'bg-blue-100 text-blue-900' : ''}`}>
                              {item.refundedQuantity === quantity ? 'Refunded' : item.refundedQuantity > 0 ? `${item.refundedQuantity}/${quantity} Refunded` : item.refundStatus === 'AWAITING_APPROVAL' ? 'Awaiting Approval' : item.refundStatus === 'APPROVED' ? 'Approved' : 0}</span>
                            </div>
                            <div className="text-right pr-4 whitespace-nowrap font-bold text-[#434237]">
                              {item.unitPrice || (item.price ? `${item.price.toLocaleString('vi-VN')} VND` : 'N/A')}
                            </div>
                            <div className="grid grid-cols-4 gap-2 justify-items-center" aria-label="Order item actions">
                              <button type="button" onClick={() => setReceiptItem({...item, method:order.method})}
                                disabled={item.canConfirmReceipt !== true}
                                className="w-10 h-10 flex items-center justify-center rounded-lg text-[#355b48] hover:bg-[#e1e9df] disabled:text-stone-400 disabled:cursor-not-allowed disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2"
                                aria-label="Confirm receipt"
                                title={item.canConfirmReceipt === true ? (order.method?.toUpperCase() === 'COD' ? 'Received & Paid' : 'Received') : item.receiptConfirmedAt ? 'Receipt already confirmed' : item.deliveryType === 'PICKUP' ? 'Pickup collection is confirmed by the store' : 'Available while Shipping with a confirmed payment method'}>
                                <FiCheckCircle size={20} strokeWidth={2.8} />
                              </button>
                              <button type="button" onClick={() => handleCommentRequest(item)}
                                disabled={item.state !== 'COMPLETE' || item.hasCommented || item.canComment !== true}
                                className="w-10 h-10 flex items-center justify-center rounded-lg text-[#ad5278] hover:bg-[#f1dce5] disabled:text-stone-400 disabled:cursor-not-allowed disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2"
                                aria-label="Leave a review" title={item.hasCommented ? 'Review already submitted' : item.state === 'COMPLETE' && item.canComment === true ? 'Leave a review' : 'Review available after Completed'}>
                                <FiMessageSquare size={20} strokeWidth={2.8} />
                              </button>
                              <button type="button" onClick={() => handleRefundRequest(item)} disabled={!canRefund}
                                className="w-10 h-10 flex items-center justify-center rounded-lg text-[#355b48] hover:bg-[#e1e9df] disabled:text-stone-400 disabled:cursor-not-allowed disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2"
                                aria-label="Request refund"
                                title={canRefund ? (item.deliveryType === 'PICKUP' ? 'Request refund for entire Pickup order' : `Refund up to ${availableForRefund} items`) : item.refundUnavailableReason || 'Refund unavailable: check payment, receipt confirmation, delivery, deadline or pending requests'}>
                                <FiRefreshCw size={20} strokeWidth={2.8} />
                              </button>
                              {item.clothesId ? <Link to={`/product?id=${item.clothesId}`} className="w-10 h-10 flex items-center justify-center rounded-lg text-[#434237] hover:bg-[#e6dac4] focus-visible:outline focus-visible:outline-2" title="View product" aria-label="View product">
                                <FiExternalLink size={20} strokeWidth={2.8} />
                              </Link> : <button type="button" disabled aria-label="View product" title="Product unavailable" className="w-10 h-10 flex items-center justify-center rounded-lg text-stone-400 cursor-not-allowed"><FiExternalLink size={20} strokeWidth={2.8} /></button>}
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
              <div className="history-refund-grid bg-[#23211A] text-white font-semibold text-lg rounded-t-2xl min-h-[58px]">
                <div>Refund ID</div><div>Item</div><div>Quantity</div><div>Amount</div><div>Status</div><div>Date</div>
              </div>
              <div className="pt-3">
                {refundHistory.map(refund => {
                  const stamp=transactionDateTime(refund.createdAt);
                  const label={AWAITING_APPROVAL:'Awaiting Approval',REQUESTED:'Requested',PENDING:'Pending',APPROVED:'Approved',REJECTED:'Rejected',COMPLETED:'Refunded'}[refund.status] || refund.status;
                  const color=refund.status==='COMPLETED' ? deliveryStatusClass('Refunded') : refund.status==='REJECTED' ? 'bg-red-100 text-red-800' : refund.status==='APPROVED' ? 'bg-blue-100 text-blue-900' : 'bg-yellow-100 text-yellow-800';
                  return <div key={refund.id} className="history-refund-grid history-refund-row text-[#434237] text-base">
                    <div className="font-semibold">#{refund.id}</div><div className="min-w-0 break-words">{refund.item}</div><div>{refund.quantity}</div>
                    <div className="font-semibold">{refund.pointsReturned?.toLocaleString('vi-VN')} Points{refund.earnedPointsReversed>0 && <p className="text-xs font-normal mt-1">−{refund.earnedPointsReversed.toLocaleString('vi-VN')} earned Points</p>}</div>
                    <div><span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${color}`}>{label}</span></div>
                    <div><p className="text-sm">{stamp.date}</p><p className="text-xs text-[#676155]">{stamp.time}</p></div>
                  </div>;
                })}
                {refundHistory.length===0 && <div className="py-8 text-center text-[#676155]">No refund requests found.</div>}
              </div>
            </>
          )}
        </div>

        {receiptItem && <ReceiptConfirmation item={receiptItem} onClose={() => setReceiptItem(null)} onError={message=>notifyAction('Receipt not confirmed',message)} onConfirmed={() => { notifyAction('Receipt confirmed','Delivery status updated to Completed.');setReceiptItem(null); setRefreshVersion(v => v + 1); }} />}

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
