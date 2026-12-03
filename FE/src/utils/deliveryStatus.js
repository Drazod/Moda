export function deliveryStatusClass(label) {
  switch(label) {
    case 'PREPARING': case 'Preparing Order': return 'bg-orange-100 text-orange-800';
    case 'SHIPPING': case 'Shipping': return 'bg-blue-900 text-white';
    case 'AWAITING_APPROVAL': case 'Awaiting Approval': return 'bg-yellow-100 text-yellow-800';
    case 'APPROVED': case 'Approved': return 'bg-blue-100 text-blue-900';
    case 'Refunded': return 'bg-[#f1d9e4] text-[#913f65]';
    case 'COMPLETE': case 'Completed': return 'bg-green-100 text-green-800';
    case 'ORDERED': case 'Order Placed': return 'bg-yellow-100 text-yellow-800';
    case 'AWAITING_PICKUP': case 'Awaiting Pickup': return 'bg-[#e9e3f0] text-[#514787]';
    default: return 'bg-gray-100 text-gray-800';
  }
}

export function transactionDateTime(value) {
  const date = new Date(value);
  if(Number.isNaN(date.getTime())) return {date:'—',time:''};
  return {date:`${new Intl.DateTimeFormat('en-GB',{weekday:'long',timeZone:'Asia/Ho_Chi_Minh'}).format(date)}, ${new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(date)}`,
    time:new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Asia/Ho_Chi_Minh'}).format(date).toLowerCase()};
}
