import { randomUUID } from 'crypto';
import { effectiveState, policyError as fail } from './fulfillmentPolicy.services';
export const ACTIVE_REFUNDS = ['REQUESTED','AWAITING_APPROVAL','APPROVED'];
export const portion = (total:number, quantity:number, start:number, count:number) =>
  Math.floor(total*(start+count)/quantity)-Math.floor(total*start/quantity);
// Exact cumulative allocation: integer VND, deterministic order; totals always reconcile.
export function allocations(lines:any[], voucher:number, points:number) {
  const subtotal=lines.reduce((s,l)=>s+l.price*l.quantity,0);
  if(!Number.isSafeInteger(subtotal)||subtotal<=0||!Number.isSafeInteger(voucher)||!Number.isSafeInteger(points)||voucher<0||points<0||voucher+points>subtotal) fail('Order amounts require reconciliation');
  let gross=0,net=0;
  return lines.map(l=>{const value=l.price*l.quantity;
    const v=portion(voucher,subtotal,gross,value);gross+=value;
    const p=points?portion(points,subtotal-voucher,net,value-v):0;net+=value-v;
    return {id:l.id,refundVoucher:v,refundUsedPoints:p,refundCash:value-v-p};
  });
}
export async function snapshotRefunds(tx:any, id:number) {
  const order=await tx.transaction.findUniqueOrThrow({where:{id},include:{transactionDetails:{orderBy:{id:'asc'},include:{refunds:true}}}});
  if(order.transactionDetails.every((l:any)=>l.refundCash!==null))return order;
  // Only current order format can be reconstructed from immutable order detail prices.
  if(order.fulfillmentPolicyVersion!==1||order.subtotal===null||order.voucherDiscount===null||order.transactionDetails.some((l:any)=>l.refundedQuantity||l.refunds.length)) fail('Legacy order requires manual reconciliation before refund');
  const rows=allocations(order.transactionDetails,order.voucherDiscount,order.pointsUsed);
  if(order.subtotal!==order.transactionDetails.reduce((s:number,l:any)=>s+l.price*l.quantity,0)||order.amount!==rows.reduce((s:number,l:any)=>s+l.refundCash,0))fail('Order totals require reconciliation');
  for(const row of rows){const {id,...data}=row;await tx.transactionDetail.update({where:{id},data});}
  return tx.transaction.findUniqueOrThrow({where:{id},include:{transactionDetails:{orderBy:{id:'asc'},include:{refunds:true}}}});
}
export function refundEligible(order:any,line:any, now=new Date()) {
  if(order.fulfillmentPolicyVersion!==1||order.paymentStatus!=='PAID')return false;
  const state=effectiveState(order,line.shipping,now);
  return line.shipping?.type==='PICKUP'?state==='AWAITING_PICKUP'&&!!order.pickupDeadline&&new Date(order.pickupDeadline)>now:state==='COMPLETE'&&!!line.shipping?.receiptConfirmedAt;
}
export async function lockedOrder(tx:any,id:number) {
  await tx.$queryRaw`SELECT id FROM \`Transaction\` WHERE id = ${id} FOR UPDATE`;
  return tx.transaction.findUniqueOrThrow({where:{id},include:{transactionDetails:{orderBy:{id:'asc'},include:{shipping:true,refunds:true}}}});
}
export async function assertBranch(tx:any,user:any,line:any) {
  if(user.role==='HOST')return;
  if(user.role!=='ADMIN'||!line.shipping?.branchId||!await tx.branch.findFirst({where:{id:line.shipping.branchId,managerId:user.id}}))fail('This refund belongs to another branch',403);
}
export async function requestRefundTx(tx:any,userId:number,body:any) {
  if(body.acceptPoints!==true)fail('Confirm refunds are issued as Loyalty Points only',400);
  const id=Number(body.transactionDetailId),qty=Number(body.quantity);
  if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(qty)||qty<1||typeof body.reason!=='string'||!body.reason.trim())fail('Valid item, whole quantity and reason are required',400);
  const detail=await tx.transactionDetail.findUnique({where:{id}});
  if(!detail)fail('Order item not found',404);
  let order=await lockedOrder(tx,detail.transactionId);
  if(order.userId!==userId)fail('Order item not found',404);
  const line=order.transactionDetails.find((l:any)=>l.id===id);
  if(!refundEligible(order,line))fail('Refund is unavailable for this delivery/payment state');
  await snapshotRefunds(tx,order.id);order=await lockedOrder(tx,order.id);
  const pickup=line.shipping.type==='PICKUP';
  if(pickup&&order.transactionDetails.some((l:any)=>l.shipping?.type!=='PICKUP'||l.shipping.branchId!==line.shipping.branchId||!refundEligible(order,l)))fail('Mixed or legacy Pickup order requires reconciliation');
  const lines=pickup?order.transactionDetails:[order.transactionDetails.find((l:any)=>l.id===id)];
  const groupKey=pickup?`pickup-${order.id}-${randomUUID()}`:null;
  const records=[];
  for(const l of lines){
    if(l.refunds.some((r:any)=>ACTIVE_REFUNDS.includes(r.status)||r.status==='PENDING'))fail('A refund for this item is already under review');
    const quantity=pickup?l.quantity-l.refundedQuantity:qty;
    if(quantity<1||quantity>l.quantity-l.refundedQuantity)fail('Refund quantity exceeds the remaining quantity');
    const cash=portion(l.refundCash,l.quantity,l.refundedQuantity,quantity),used=portion(l.refundUsedPoints,l.quantity,l.refundedQuantity,quantity);
    records.push(await tx.refund.create({data:{userId,transactionDetailId:l.id,quantity,refundAmount:cash,pointsReturned:cash+used,usedPointsReturned:used,groupKey,reason:body.reason.trim().slice(0,1024),status:'AWAITING_APPROVAL'}}));
  }
  return {refund:records[0],refunds:records,message:pickup?'Entire Pickup order refund requested. Store handover is locked.':'Refund requested. Awaiting approval.',timeline:['Requested','Awaiting Approval']};
}
export async function processRefundTx(tx:any,user:any,id:number,body:any) {
  const first=await tx.refund.findUnique({where:{id},include:{transactionDetail:true}});
  if(!first)fail('Refund not found',404);
  const order=await lockedOrder(tx,first.transactionDetail.transactionId);
  const rows=await tx.refund.findMany({where:first.groupKey?{groupKey:first.groupKey}:{id},orderBy:{id:'asc'}});
  for(const r of rows)await assertBranch(tx,user,order.transactionDetails.find((l:any)=>l.id===r.transactionDetailId));
  const target=body.status;
  if(!['APPROVED','REJECTED','COMPLETED'].includes(target))fail('Select Approve, Reject or Complete',400);
  if(rows.every((r:any)=>r.status===target))return {refund:rows.find((r:any)=>r.id===id),refunds:rows};
  if(rows.some((r:any)=>target==='COMPLETED'?r.status!=='APPROVED':r.status!=='AWAITING_APPROVAL'))fail('Refund state changed. Refresh before continuing.');
  const pickup=!!first.groupKey;
  if(order.paymentStatus!=='PAID'||order.fulfillmentPolicyVersion!==1)fail('Payment requires reconciliation');
  if(target==='APPROVED') {
    if(pickup){
      if(order.transactionDetails.some((l:any)=>l.shipping?.type!=='PICKUP'||!['AWAITING_PICKUP','CLOSING_PICKUP'].includes(l.shipping.State)))fail('Pickup is no longer awaiting handover');
      // A timely request may be approved after 72h; timer/handover use the same order lock.
      await tx.shipping.updateMany({where:{transactionDetail:{transactionId:order.id}},data:{State:'CLOSING_PICKUP'}});
    }
  }
  if(target==='REJECTED'&&pickup&&order.pickupDeadline<=new Date())await tx.shipping.updateMany({where:{transactionDetail:{transactionId:order.id},State:'AWAITING_PICKUP'},data:{State:'UNSUPPORTED'}});
  let netCredit=0;
  if(target==='COMPLETED') {
    if(!pickup&&body.returnReceived!==true)fail('Confirm the returned goods were received and inspected',400);
    const earned=await tx.pointHistory.aggregate({where:{transactionId:order.id,type:'EARNED_PAYMENT'},_sum:{points:true}});
    const totalEarned=earned._sum.points||0;
    let cashOffset=0;const earnedByLine=new Map<number,number>();
    for(const l of order.transactionDetails){earnedByLine.set(l.id,order.amount>0?portion(totalEarned,order.amount,cashOffset,l.refundCash):0);cashOffset+=l.refundCash||0;}
    for(const r of rows){
      const l=order.transactionDetails.find((l:any)=>l.id===r.transactionDetailId);
      if(l.refundCash===null||r.quantity>l.quantity-l.refundedQuantity||!l.shipping?.branchId)fail('Refund or stock requires reconciliation');
      if(pickup?l.shipping.State!=='CLOSING_PICKUP':l.shipping.State!=='COMPLETE')fail('Delivery changed during review');
      const reversed=l.refundCash>0 ? portion(earnedByLine.get(l.id)||0,l.refundCash,Math.floor(l.refundCash*l.refundedQuantity/l.quantity),r.refundAmount) : 0;
      if(!pickup){
        if(await tx.c2CListing.count({where:{sellerId:order.userId,clothesId:l.clothesId,OR:[{sizeId:l.sizeId},{sizeId:null}],status:{in:['ACTIVE','RESERVED']}}}))fail('Remove the active C2C listing before refund settlement');
        const changed=await tx.inventory.updateMany({where:{userId:order.userId,clothesId:l.clothesId,sizeId:l.sizeId,sourceReference:String(order.id),quantity:{gte:r.quantity}},data:{quantity:{decrement:r.quantity}}});
        if(changed.count!==1)fail('Customer ownership changed; reconcile the returned goods first');
      }
      await tx.stock.upsert({where:{branchId_sizeId:{branchId:l.shipping.branchId,sizeId:l.sizeId}},create:{branchId:l.shipping.branchId,sizeId:l.sizeId,quantity:r.quantity},update:{quantity:{increment:r.quantity}}});
      await tx.size.update({where:{id:l.sizeId},data:{quantity:{increment:r.quantity}}});
      await tx.transactionDetail.update({where:{id:l.id},data:{refundedQuantity:{increment:r.quantity}}});
      netCredit+=r.pointsReturned-reversed;
      for(const [points,type,description] of [[r.refundAmount,'RETURNED_REFUND','Paid amount converted to Loyalty Points'],[r.usedPointsReturned,'RETURNED_REFUND','Purchase Points restored'],[-reversed,'ADMIN_ADJUSTMENT','Earned Points reversed for refund']] as const){
        if(points)await tx.pointHistory.create({data:{userId:order.userId,transactionId:order.id,refundId:r.id,points,type,description}});
      }
      await tx.refund.update({where:{id:r.id},data:{earnedPointsReversed:reversed}});
    }
    if(netCredit<0)fail('Points require manual reconciliation');
    await tx.user.update({where:{id:order.userId},data:{points:{increment:netCredit}}});
    if(pickup&&order.couponCode){
      const redemption=await tx.couponRedemption.findFirst({where:{transactionId:order.id,status:'USED'}});
      if(redemption){await tx.$queryRaw`SELECT id FROM Coupon WHERE id = ${redemption.couponId} FOR UPDATE`;
        const changed=await tx.couponRedemption.updateMany({where:{id:redemption.id,status:'USED'},data:{status:'RELEASED',paymentRef:null}});
        if(changed.count)await tx.coupon.update({where:{id:redemption.couponId},data:{stock:{increment:1}}});
      }
    }
  }
  await tx.refund.updateMany({where:{id:{in:rows.map((r:any)=>r.id)}},data:{status:target,adminNote:String(body.adminNote||'').slice(0,1024),...(target==='APPROVED'?{approvedAt:new Date()}:{}),...(target==='COMPLETED'?{completedAt:new Date(),...(!pickup?{returnReceivedAt:new Date()}:{} )}:{})}});
  await tx.notice.create({data:{userId:order.userId,title:'Refund updated',subtitle:`Order #${order.id}`,content:target==='COMPLETED'?`Refund completed in Loyalty Points. Net balance change: +${netCredit}.`:`Refund ${target.toLowerCase()}.`,pages:['profile'],state:true}});
  return {refund:await tx.refund.findUnique({where:{id}}),refunds:await tx.refund.findMany({where:{id:{in:rows.map((r:any)=>r.id)}}})};
}
