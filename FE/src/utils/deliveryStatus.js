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


// Replace only the seeded placeholders in the UI. Keep branch IDs and saved
// coupon codes unchanged so inventory, checkout, and order history still match.
const demoStoreContacts = {
  '01': { address: '12 Nguyen Kim, HCMC', phone: '0280 112 233' },
  '02': { address: '34 CMT8, HCMC', phone: '0708 233 112' },
  '03': { address: '56 Le Duan, HCMC', phone: '0806 111 222' },
  '04': { address: '78 Nguyen Du', phone: '0607 333 444' },
  '05': { address: '91 Le Loi, HCMC', phone: '0809 555 666' },
};

export function displayStore({ code, name, address, phone } = {}) {
  const legacyNumber = /^Demo store (0[1-5])$/i.exec(name ?? '')?.[1];
  const number = /^DEMO-STORE-(0[1-5])$/.exec(code ?? '')?.[1] ?? legacyNumber;
  if (!number) return { name, address, phone };

  const contact = demoStoreContacts[number];
  return {
    name: !name || legacyNumber ? `Store ${Number(number)}` : name,
    address: !address || address === 'Local demo address; not a real pickup location' ? contact.address : address,
    phone: !phone || phone === 'N/A' ? contact.phone : phone,
  };
}

export function displayVoucherCode(code) {
  return code?.replace(/^MODA_LOCAL_(?=(?:50K|70K|100K|30|50)(?:_2)?$)/, 'MODA_') ?? '';
}

export function displayPaymentMethod(method) {
  switch (method?.toUpperCase()) {
    case 'VNPAY': return 'VNPay';
    case 'MOMO': return 'MoMo';
    case 'COD': return 'COD';
    default: return method || 'Unavailable';
  }
}
