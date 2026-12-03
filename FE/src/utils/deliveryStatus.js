export function deliveryStatusClass(label) {
  switch(label) {
    case 'PREPARING': case 'Preparing Order': return 'bg-orange-100 text-orange-800';
    case 'SHIPPING': case 'Shipping': return 'bg-blue-900 text-white';
    case 'COMPLETE': case 'Completed': return 'bg-green-100 text-green-800';
    case 'ORDERED': case 'Order Placed': return 'bg-yellow-100 text-yellow-800';
    case 'AWAITING_PICKUP': case 'Awaiting Pickup': return 'bg-[#e9e3f0] text-[#514787]';
    default: return 'bg-gray-100 text-gray-800';
  }
}
