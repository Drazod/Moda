export const DELIVERY_LABELS: Record<string,string> = {
  PENDING:'Awaiting Payment', ORDERED:'Order Placed', PREPARING:'Preparing Order', SHIPPING:'Shipping',
  COMPLETE:'Completed', AWAITING_PICKUP:'Awaiting Pickup', CANCELLATION_REQUESTED:'Cancellation Requested',
  CANCELLED:'Cancelled', UNSUPPORTED:'Unsupported Order', CLOSING_PICKUP:'Closing Pickup',
};
export const PAYMENT_LABELS: Record<string,string> = {UNKNOWN:'Unverified',PENDING:'Pending',PAYMENT_DUE:'Payment Due',PAID:'Paid'};
export const policyError = (message: string, status=409): never => {throw Object.assign(new Error(message),{status});};
export function assertCartFlow(items: any[], payment?: string) {
  if (!items.length) return;
  if(items.some(i=>!['ship','pickup'].includes(i.fulfillmentMethod))) policyError('Select a valid delivery method',400);
  const methods=new Set(items.map(i=>i.fulfillmentMethod));
  if(methods.size!==1) policyError('Ship to Home and Pickup require separate orders. Complete this order or remove its items first.');
  if(items[0].fulfillmentMethod==='pickup') {
    if(items.some(i=>!i.pickupBranchId)) policyError('Select a pickup store',400);
    if(new Set(items.map(i=>i.pickupBranchId)).size!==1) policyError('One Pickup order can use only one store. Please create a separate order for another store.');
    if(payment==='COD') policyError('Pickup requires VNPay. COD is available only for Ship to Home.',400);
  }
}
export function effectiveState(order:any, shipping:any, now=new Date()) {
  if(!shipping) return 'PENDING';
  if(order.fulfillmentPolicyVersion===0 && shipping.type==='PICKUP' && shipping.State==='ORDERED' && order.paymentStatus==='PAID') return 'AWAITING_PICKUP';
  if(shipping.type==='PICKUP' && shipping.State==='AWAITING_PICKUP' && !(order.transactionDetails||[]).some((l:any)=>(l.refunds||[]).some((r:any)=>['REQUESTED','AWAITING_APPROVAL','APPROVED'].includes(r.status))) && order.pickupDeadline && new Date(order.pickupDeadline)<=now) return 'UNSUPPORTED';
  return shipping.State;
}
export function allowedNextStates(order:any, shipping:any, now=new Date()): string[] {
  const state=effectiveState(order,shipping,now);
  if(shipping?.type==='PICKUP') {
    if((order.transactionDetails||[]).some((l:any)=>(l.refunds||[]).some((r:any)=>['REQUESTED','AWAITING_APPROVAL','APPROVED'].includes(r.status)))) return [];
    if(state==='AWAITING_PICKUP' && order.paymentStatus==='PAID') return ['COMPLETE'];
    if(state==='CANCELLATION_REQUESTED') return ['CANCELLED','AWAITING_PICKUP'];
    return [];
  }
  if(state==='ORDERED') return ['PREPARING'];
  if(state==='PREPARING') return ['SHIPPING'];
  // Ship completion belongs to the order owner through receipt confirmation.
  if(state==='SHIPPING') return [];
  return [];
}
export function canConfirmReceipt(order:any, shipping:any) {
  return [0,1].includes(order.fulfillmentPolicyVersion) && shipping?.type==='SHIP' && shipping.State==='SHIPPING'
    && !(order.transactionDetails||[]).some((l:any)=>l.shipping?.type!=='SHIP')
    && ((order.method.toUpperCase()==='COD'&&['PAYMENT_DUE','PAID'].includes(order.paymentStatus))||(order.method.toUpperCase()==='VNPAY'&&order.paymentStatus==='PAID'))
    && !(order.transactionDetails||[]).some((l:any)=>(l.refunds||[]).some((r:any)=>['REQUESTED','AWAITING_APPROVAL','APPROVED'].includes(r.status)));
}
export function deliveryView(order:any, shipping:any) {
  const state=effectiveState(order,shipping);
  return {state,canConfirmReceipt:canConfirmReceipt(order,shipping),receiptConfirmedAt:shipping?.receiptConfirmedAt || null,deliveryStatus:DELIVERY_LABELS[state]||state,paymentStatus:order.paymentStatus,
    paymentStatusLabel:PAYMENT_LABELS[order.paymentStatus]||'Unverified',pickupDeadline:order.pickupDeadline,
    completionDescription:state==='COMPLETE'?(shipping.type==='PICKUP'?'Collected at store':order.method.toUpperCase()==='COD'?(order.fulfillmentPolicyVersion===0&&order.paymentStatus!=='PAID'?'Delivery recorded; payment unverified':'Delivered and paid'):'Delivered'):null,
    allowedNextStates:allowedNextStates(order,shipping),
    canCancel:false,
    refundLocked:(order.transactionDetails||[]).some((l:any)=>(l.refunds||[]).some((r:any)=>['REQUESTED','AWAITING_APPROVAL','APPROVED'].includes(r.status))),
    cancellationSettlementPending:order.cancellationSettlementPending};
}
// Both timer and requests lock the same order as handover/cancellation. Never expire a cancellation in review.
export async function expirePickupOrders(prisma:any) {
  const orders=await prisma.transaction.findMany({where:{pickupDeadline:{lte:new Date()},transactionDetails:{some:{shipping:{is:{State:'AWAITING_PICKUP',type:'PICKUP'}}}}},select:{id:true},take:100});
  for(const order of orders) await prisma.$transaction(async(tx:any)=>{
    await tx.$queryRaw`SELECT id FROM \`Transaction\` WHERE id = ${order.id} FOR UPDATE`;
    const fresh=await tx.transaction.findUnique({where:{id:order.id}});
    if(fresh?.pickupDeadline && fresh.pickupDeadline<=new Date() && !await tx.refund.count({where:{transactionDetail:{transactionId:order.id},status:{in:['REQUESTED','AWAITING_APPROVAL','APPROVED']}}})) await tx.shipping.updateMany({where:{transactionDetail:{transactionId:order.id},type:'PICKUP',State:'AWAITING_PICKUP'},data:{State:'UNSUPPORTED'}});
  });
}

// Display only: database keys and payment references stay numeric and unchanged.
export function formatOrderCode(id:number) {
  return `#${id>0 && id<=23 ? String(id).padStart(3,'0') : id}`;
}
