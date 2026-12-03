import { Request, Response } from 'express';
import { prisma } from '..';
import { allowedNextStates, policyError, canConfirmReceipt } from '../services/fulfillmentPolicy.services';
import { addPointsFromPaymentTx } from './points.controller';

// Legacy writer (reference only) accepted the requested state directly:
// await prisma.shipping.update({ where: { transactionDetailId: parseInt(id) }, data: { State: state } });
// Validate the next step and branch permission under the order lock before writing.
export const updateShippingState = (req: Request, res: Response) => changeDeliveryState(req,res,false);
export const confirmDeliveryReceived = (req: Request, res: Response) => changeDeliveryState(req,res,true);

const changeDeliveryState = async (req: Request, res: Response, ownerReceipt: boolean) => {
  if(!req.user) return res.status(401).json({message:'User not authenticated'});
  const detailId=Number(req.params.id), target=ownerReceipt?'COMPLETE':req.body.state;
  if(!Number.isSafeInteger(detailId)||detailId<1) return res.status(400).json({message:'Invalid delivery line'});
  try {
    const result=await prisma.$transaction(async tx=>{
      const detail=await tx.transactionDetail.findUnique({where:{id:detailId},include:{shipping:true}});
      if(!detail?.shipping) policyError('Delivery not found',404);
      await tx.$queryRaw`SELECT id FROM \`Transaction\` WHERE id = ${detail!.transactionId} FOR UPDATE`;
      const order=await tx.transaction.findUniqueOrThrow({where:{id:detail!.transactionId},include:{transactionDetails:{include:{shipping:true}}}});
      const shipping=order.transactionDetails.find(d=>d.id===detailId)!.shipping!;
      if(ownerReceipt) {
        if(order.userId!==req.user!.id) policyError('Delivery not found',404);
        if(shipping.type!=='SHIP') policyError('Pickup handover must be confirmed at the store');
        if(req.body.received!==true) policyError('Confirm that you received the items',400);
        if(order.method.toUpperCase()==='COD' && req.body.paymentCollected!==true) policyError('Confirm receipt and COD payment',400);
        if(shipping.State==='COMPLETE' && shipping.receiptConfirmedAt) return {state:'COMPLETE',receiptConfirmedAt:shipping.receiptConfirmedAt};
        if(!canConfirmReceipt(order,shipping)) policyError('Receipt confirmation is available only while Shipping on an eligible order');
      } else if(req.user!.role!=='HOST') {
        const manager=await tx.branch.findFirst({where:{managerId:req.user!.id}});
        if(!manager||manager.id!==shipping.branchId) policyError('This delivery belongs to another branch',403);
      }
      if(await tx.refund.count({where:{transactionDetail:{transactionId:order.id},status:{in:['REQUESTED','AWAITING_APPROVAL','APPROVED']}}})) policyError('Store handover is locked while a refund is under review');
      if(!ownerReceipt && !allowedNextStates(order,shipping).includes(target)) policyError('This transition is not allowed. Refresh the order status.');
      const pickup=shipping.type==='PICKUP';
      if(pickup && order.transactionDetails.some(d=>d.shipping?.type!=='PICKUP'||d.shipping.branchId!==shipping.branchId||d.shipping.State!==shipping.State)) policyError('Legacy mixed order requires manual reconciliation');
      if(target==='COMPLETE' && !pickup && order.method.toUpperCase()==='COD' && req.body.paymentCollected!==true) policyError('Confirm COD payment collection before completing delivery',400);
      if(pickup && target==='AWAITING_PICKUP') {
        // Rejecting a cancellation must recheck the original deadline; it never grants another 72 hours.
        const next=order.pickupDeadline && order.pickupDeadline<=new Date()?'UNSUPPORTED':'AWAITING_PICKUP';
        await tx.shipping.updateMany({where:{transactionDetail:{transactionId:order.id},State:'CANCELLATION_REQUESTED'},data:{State:next}});
      } else if(pickup) {
        await tx.shipping.updateMany({where:{transactionDetail:{transactionId:order.id}},data:{State:target}});
        if(target==='CANCELLED') await tx.transaction.update({where:{id:order.id},data:{cancellationSettlementPending:true}});
      } else await tx.shipping.update({where:{id:shipping.id},data:{State:target,...(ownerReceipt?{receiptConfirmedAt:new Date()}:{})}});
      const lines=await tx.transactionDetail.findMany({where:{transactionId:order.id},include:{shipping:true}});
      if(target==='COMPLETE') {
        const completed=order.fulfillmentPolicyVersion===1?(pickup?lines:lines.filter(d=>d.id===detailId)):[];
        for(const line of completed) await tx.inventory.upsert({
          where:{userId_clothesId_sizeId_sourceReference:{userId:order.userId,clothesId:line.clothesId,sizeId:line.sizeId,sourceReference:String(order.id)}},
          create:{userId:order.userId,clothesId:line.clothesId,sizeId:line.sizeId,sourceReference:String(order.id),source:'STORE',quantity:line.quantity},
          update:{quantity:{increment:line.quantity}},
        });
        if(order.method.toUpperCase()==='COD' && lines.every(d=>d.shipping?.State==='COMPLETE')) {
          await tx.transaction.update({where:{id:order.id},data:{paymentStatus:'PAID',paidAt:order.paidAt || new Date()}});
          if(order.fulfillmentPolicyVersion===1 && !await tx.pointHistory.count({where:{transactionId:order.id,type:'EARNED_PAYMENT'}})) await addPointsFromPaymentTx(tx,{userId:order.userId,transactionId:order.id,amountPaid:order.amount});
        }
      }
      await tx.notice.create({data:{title:'Order status updated',subtitle:`Order #${order.id}`,content:target==='CANCELLED'?'Cancellation approved. Refund settlement is pending.':`Delivery status: ${target}`,pages:['profile'],state:true,userId:order.userId}});
      return {state:target};
    },{isolationLevel:'Serializable',timeout:15000});
    return res.json({message:'Order status updated',...result});
  }catch(error:any){return res.status(error.code==='P2034'?409:error.status||500).json({message:error.status?error.message:'Could not update order. Refresh and retry.'});}
};

export const requestPickupCancellation = async (req:Request,res:Response)=>{
  return res.status(410).json({message:'Use Request Refund instead of cancellation.'});
  /* Historical cancellation flow
  if(!req.user) return res.status(401).json({message:'User not authenticated'});
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1) return res.status(400).json({message:'Invalid order'});
  try {
    await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM \`Transaction\` WHERE id = ${id} FOR UPDATE`;
      const order=await tx.transaction.findUnique({where:{id},include:{transactionDetails:{include:{shipping:true}}}});
      if(!order||order.userId!==req.user!.id) policyError('Order not found',404);
      if(!order!.transactionDetails.length||order!.paymentStatus!=='PAID'||!order!.pickupDeadline||order!.transactionDetails.some(d=>d.shipping?.type!=='PICKUP'||effectiveState(order,d.shipping)!=='AWAITING_PICKUP')) policyError('Cancellation is available only before pickup and within 72 hours of payment.');
      await tx.shipping.updateMany({where:{transactionDetail:{transactionId:id}},data:{State:'CANCELLATION_REQUESTED'}});
      await tx.transaction.update({where:{id},data:{cancellationRequestedAt:new Date(),cancellationReason:String(req.body.reason||'Customer requested cancellation').slice(0,1024)}});
    },{isolationLevel:'Serializable'});
    return res.status(201).json({message:'Cancellation requested. Store handover is locked while this request is reviewed.'});
  }catch(error:any){return res.status(error.code==='P2034'?409:error.status||500).json({message:error.status?error.message:'Could not request cancellation. Refresh and retry.'});}
  */
};
