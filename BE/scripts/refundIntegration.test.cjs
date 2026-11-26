// Explicit local DB integration. Every fixture and order is rolled back.
require('dotenv/config');
const {test,after}=require('node:test');const assert=require('node:assert/strict');
const fs=require('fs'),Module=require('module'),ts=require('typescript');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText,file);
const {PrismaClient}=require('@prisma/client');const prisma=new PrismaClient();let active;
const proxy=new Proxy({}, {get:(_,key)=>key==='$transaction'?async fn=>fn(active):active[key]});
const load=Module._load;Module._load=function(request,parent,...rest){if(request==='..'&&/controllers/.test(parent?.filename||''))return {prisma:proxy};return load.call(this,request,parent,...rest)};
const coupon=require('../src/services/coupon.services.ts');const reservation=require('../src/services/reservation.services.ts');
const pay=require('../src/controllers/vnpay.controller.ts');const cod=require('../src/controllers/cart.controller.ts');const quote=require('../src/services/vnpay.services.ts');
const fulfillment=require('../src/services/fulfillmentPolicy.services.ts');
const shipping=require('../src/controllers/shipping.controller.ts');
Object.assign(process.env,{VNPAY_TMN_CODE:'TEST',VNPAY_HASH_SECRET:'integration-test-only',VNPAY_PAYMENT_URL:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',VNPAY_RETURN_URL:'https://example.test/vnpay/payment-return',VNPAY_FRONTEND_URL:'https://example.test'});
const response=()=>({code:200,status(n){this.code=n;return this},json(body){this.body=body;return this}});
async function fixture(tx){
 const tag=Date.now()+'-'+Math.random().toString(36).slice(2);const branch=await tx.branch.findFirstOrThrow({where:{isActive:true,code:'ONLINE-WH'}});
 const user=await tx.user.create({data:{name:'Voucher rollback test',email:tag+'@rollback.test',password:'unused',phone:'0',address:'Test',points:10000}});
 const other=await tx.user.create({data:{name:'Other rollback test',email:tag+'-other@rollback.test',password:'unused',phone:'0',address:'Test'}});
 const category=await tx.category.create({data:{name:tag}});const product=await tx.clothes.create({data:{name:tag,description:'rollback fixture',price:200000,categoryId:category.id}});
 const size=await tx.size.create({data:{label:'M',quantity:1,clothesId:product.id}});const stock=await tx.stock.create({data:{sizeId:size.id,branchId:branch.id,quantity:1}});
 const cart=await tx.cart.create({data:{userId:user.id}});const item=await tx.cartItem.create({data:{cartId:cart.id,ClothesId:product.id,sizeId:size.id,quantity:1,sourceBranchId:branch.id}});
 const voucher=await tx.coupon.create({data:{couponCode:tag,description:'test',discountType:'FIXED',discount:50000,stock:1,audience:'ASSIGNED',expiryDate:new Date(Date.now()+86400000)}});
 await tx.userCoupon.create({data:{userId:user.id,couponId:voucher.id}});return{user,other,cart,item,size,stock,voucher};
}
async function rollback(body){const sentinel=new Error('rollback');await assert.rejects(prisma.$transaction(async tx=>{active=tx;await body(tx,await fixture(tx));throw sentinel},{timeout:90000,isolationLevel:'Serializable'}),error=>error===sentinel);}
after(()=>prisma.$disconnect());
const refunds=require('../src/services/refund.services.ts');
const couponController=require('../src/controllers/coupon.controller.ts');
async function pickupOrder(tx,f,extra={}){
 const branch=await tx.branch.findFirstOrThrow({where:{isActive:true,code:{not:'ONLINE-WH'}}});
 await tx.stock.update({where:{id:f.stock.id},data:{branchId:branch.id}});
 await tx.cartItem.update({where:{id:f.item.id},data:{fulfillmentMethod:'pickup',pickupBranchId:branch.id,sourceBranchId:null}});
 await reservation.reserveCart(tx,f.cart.id);
 const res=response();await pay.createPayment({user:{id:f.user.id},body:{orderId:f.cart.id,address:'',pointsUsed:0,...extra},headers:{origin:'https://example.test'},socket:{remoteAddress:'127.0.0.1'}},res);
 assert.equal(res.code,200,JSON.stringify(res.body));
 await pay.settle({vnp_TxnRef:res.body.txnRef,vnp_Amount:String(res.body.amount*100),vnp_ResponseCode:'00',vnp_TransactionStatus:'00',vnp_TransactionNo:'987654'});
 const payment=await tx.vnpayPayment.findUniqueOrThrow({where:{txnRef:res.body.txnRef}});assert.equal(payment.status,'SUCCEEDED');
 return tx.transaction.findUniqueOrThrow({where:{id:payment.transactionId},include:{transactionDetails:{include:{shipping:true}}}});
}

test('integer snapshots preserve totals with multiple quantities and rounding',()=>{
 const lines=[{id:1,price:100001,quantity:3},{id:2,price:70000,quantity:2}];
 const a=refunds.allocations(lines,132001,9999);
 assert.equal(a.reduce((s,l)=>s+l.refundCash,0),298003);
 assert.equal(a.reduce((s,l)=>s+l.refundVoucher,0),132001);
 assert.equal(a.reduce((s,l)=>s+l.refundUsedPoints,0),9999);
 for(const l of a){let n=0;const qty=lines.find(x=>x.id===l.id).quantity;for(let i=0;i<qty;i++)n+=refunds.portion(l.refundCash,qty,i,1);assert.equal(n,l.refundCash);}
});
test('COD requires Paid and Complete, settles once, restores stock and reverses earned points',()=>rollback(async(tx,f)=>{
 const res=response();await cod.placeOrder({user:{id:f.user.id},params:{id:String(f.cart.id)},body:{address:'Test',couponCode:f.voucher.couponCode,pointsUsed:1000}},res);assert.equal(res.code,201,JSON.stringify(res.body));
 const detail=await tx.transactionDetail.findFirstOrThrow({where:{transactionId:res.body.order.id}});
 const body={transactionDetailId:detail.id,quantity:1,reason:'Returned',acceptPoints:true};
 await assert.rejects(refunds.requestRefundTx(tx,f.user.id,body),/unavailable/);
 for(const state of ['PREPARING','SHIPPING','COMPLETE']){const r=response();await shipping.updateShippingState({user:{id:f.other.id,role:'HOST'},params:{id:String(detail.id)},body:{state,paymentCollected:true}},r);assert.equal(r.code,200,JSON.stringify(r.body));}
 await assert.rejects(refunds.requestRefundTx(tx,f.other.id,body),/not found/);
 await assert.rejects(refunds.requestRefundTx(tx,f.user.id,{...body,acceptPoints:false}),/Confirm/);
 const request=await refunds.requestRefundTx(tx,f.user.id,body),id=request.refund.id;
 assert.equal(request.refund.refundAmount,149000);assert.equal(request.refund.pointsReturned,150000);
 await assert.rejects(refunds.requestRefundTx(tx,f.user.id,body),/already/);
 await assert.rejects(refunds.processRefundTx(tx,{id:f.other.id,role:'ADMIN'},id,{status:'APPROVED'}),/another branch/);
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},id,{status:'APPROVED'});
 const before=(await tx.user.findUnique({where:{id:f.user.id}})).points;
 await assert.rejects(refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},id,{status:'COMPLETED'}),/Confirm/);
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},id,{status:'COMPLETED',returnReceived:true});
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},id,{status:'COMPLETED',returnReceived:true});
 assert.equal((await tx.user.findUnique({where:{id:f.user.id}})).points,before+150000-149);
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,1);
 assert.equal((await tx.transactionDetail.findUnique({where:{id:detail.id}})).refundedQuantity,1);
 assert.equal((await tx.refund.findUnique({where:{id}})).earnedPointsReversed,149);
 assert.equal((await tx.transaction.findUnique({where:{id:detail.transactionId}})).paymentStatus,'PAID');
}));
test('Pickup timely refund locks handover, survives deadline, closes and restores stock only once',()=>rollback(async(tx,f)=>{
 const order=await pickupOrder(tx,f),line=order.transactionDetails[0];
 const request=await refunds.requestRefundTx(tx,f.user.id,{transactionDetailId:line.id,quantity:1,reason:'Not collecting',acceptPoints:true});
 const r=response();await shipping.updateShippingState({user:{id:f.other.id,role:'HOST'},params:{id:String(line.id)},body:{state:'COMPLETE'}},r);assert.equal(r.code,409);
 await tx.transaction.update({where:{id:order.id},data:{pickupDeadline:new Date(0)}});await fulfillment.expirePickupOrders(proxy);
 assert.equal((await tx.shipping.findUnique({where:{id:line.shipping.id}})).State,'AWAITING_PICKUP');
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},request.refund.id,{status:'APPROVED'});
 assert.equal((await tx.shipping.findUnique({where:{id:line.shipping.id}})).State,'CLOSING_PICKUP');
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},request.refund.id,{status:'COMPLETED'});
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},request.refund.id,{status:'COMPLETED'});
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,1);
 assert.equal((await tx.transaction.findUnique({where:{id:order.id}})).paymentStatus,'PAID');
}));
test('Pickup rejection after deadline becomes Unsupported; no points, no stock release',()=>rollback(async(tx,f)=>{
 const order=await pickupOrder(tx,f),line=order.transactionDetails[0];
 const request=await refunds.requestRefundTx(tx,f.user.id,{transactionDetailId:line.id,quantity:1,reason:'Test',acceptPoints:true});
 const before=(await tx.user.findUnique({where:{id:f.user.id}})).points;
 await tx.transaction.update({where:{id:order.id},data:{pickupDeadline:new Date(0)}});
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},request.refund.id,{status:'REJECTED'});
 assert.equal((await tx.shipping.findUnique({where:{id:line.shipping.id}})).State,'UNSUPPORTED');
 assert.equal((await tx.user.findUnique({where:{id:f.user.id}})).points,before);
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,0);
 await assert.rejects(refunds.requestRefundTx(tx,f.user.id,{transactionDetailId:line.id,quantity:1,reason:'again',acceptPoints:true}),/unavailable/);
}));
test('unverified legacy orders cannot use automated refund',()=>{assert.equal(refunds.refundEligible({fulfillmentPolicyVersion:0,paymentStatus:'PAID'},{shipping:{type:'SHIP',State:'COMPLETE'}}),false);});

test('Pickup restores original voucher use and spent Points only after full settlement',()=>rollback(async(tx,f)=>{
 const order=await pickupOrder(tx,f,{couponCode:f.voucher.couponCode,pointsUsed:1000});
 const line=order.transactionDetails[0],expiry=(await tx.coupon.findUnique({where:{id:f.voucher.id}})).expiryDate;
 const r=await refunds.requestRefundTx(tx,f.user.id,{transactionDetailId:line.id,quantity:1,reason:'Refund all',acceptPoints:true});
 assert.equal((await tx.coupon.findUnique({where:{id:f.voucher.id}})).stock,0);
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},r.refund.id,{status:'APPROVED'});
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},r.refund.id,{status:'COMPLETED'});
 const restored=await tx.coupon.findUnique({where:{id:f.voucher.id}});assert.equal(restored.stock,1);assert.equal(+restored.expiryDate,+expiry);
 assert.equal((await coupon.validateCoupon(tx,f.user.id,f.voucher.couponCode,200000)).discountAmount,50000);
 assert.equal((await tx.refund.findUnique({where:{id:r.refund.id}})).usedPointsReturned,1000);
 const list=response();await couponController.getAvailableCoupons({user:{id:f.user.id}},list);assert.equal(list.body.coupons.find(c=>c.id===f.voucher.id).status,'AVAILABLE');
}));
test('Pickup after collection cannot request refund',()=>rollback(async(tx,f)=>{
 const order=await pickupOrder(tx,f),line=order.transactionDetails[0];
 const res=response();await shipping.updateShippingState({user:{id:f.other.id,role:'HOST'},params:{id:String(line.id)},body:{state:'COMPLETE'}},res);assert.equal(res.code,200);
 await assert.rejects(refunds.requestRefundTx(tx,f.user.id,{transactionDetailId:line.id,quantity:1,reason:'Too late',acceptPoints:true}),/unavailable/);
}));

test('Pickup rejected within deadline may submit a fresh group and settle',()=>rollback(async(tx,f)=>{
 const order=await pickupOrder(tx,f),line=order.transactionDetails[0],body={transactionDetailId:line.id,quantity:1,reason:'Test',acceptPoints:true};
 const a=await refunds.requestRefundTx(tx,f.user.id,body);await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},a.refund.id,{status:'REJECTED'});
 const b=await refunds.requestRefundTx(tx,f.user.id,body);assert.notEqual(a.refund.groupKey,b.refund.groupKey);
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},b.refund.id,{status:'APPROVED'});
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},b.refund.id,{status:'COMPLETED'});
 assert.equal((await tx.refund.findUnique({where:{id:a.refund.id}})).status,'REJECTED');
}));
test('Ship VNPay paid before delivery cannot refund; partial quantities reconcile and cannot over-refund',()=>rollback(async(tx,f)=>{
 await tx.stock.update({where:{id:f.stock.id},data:{quantity:2}});await tx.size.update({where:{id:f.size.id},data:{quantity:2}});await tx.cartItem.update({where:{id:f.item.id},data:{quantity:2,totalprice:400000}});
 const res=response();await pay.createPayment({user:{id:f.user.id},body:{orderId:f.cart.id,address:'Test',couponCode:f.voucher.couponCode,pointsUsed:1000},headers:{origin:'https://example.test'},socket:{}},res);assert.equal(res.code,200,JSON.stringify(res.body));
 await pay.settle({vnp_TxnRef:res.body.txnRef,vnp_Amount:'34900000',vnp_ResponseCode:'00',vnp_TransactionStatus:'00'});
 const payment=await tx.vnpayPayment.findUniqueOrThrow({where:{txnRef:res.body.txnRef}}),line=await tx.transactionDetail.findFirstOrThrow({where:{transactionId:payment.transactionId}});
 const body={transactionDetailId:line.id,quantity:1,reason:'Return one',acceptPoints:true};
 await assert.rejects(refunds.requestRefundTx(tx,f.user.id,body),/unavailable/);
 for(const state of ['PREPARING','SHIPPING','COMPLETE']){const r=response();await shipping.updateShippingState({user:{id:f.other.id,role:'HOST'},params:{id:String(line.id)},body:{state}},r);assert.equal(r.code,200);}
 const before=(await tx.user.findUnique({where:{id:f.user.id}})).points;
 for(let i=0;i<2;i++){const request=await refunds.requestRefundTx(tx,f.user.id,body);await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},request.refund.id,{status:'APPROVED'});await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},request.refund.id,{status:'COMPLETED',returnReceived:true});}
 assert.equal((await tx.user.findUnique({where:{id:f.user.id}})).points,before+350000-349);
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,2);
 assert.equal((await tx.coupon.findUnique({where:{id:f.voucher.id}})).stock,0);
 await assert.rejects(refunds.requestRefundTx(tx,f.user.id,body),/exceeds/);
}));
test('Pickup approval and settlement operate on the entire multi-line group',()=>rollback(async(tx,f)=>{
 const branch=await tx.branch.findFirstOrThrow({where:{isActive:true,code:{not:'ONLINE-WH'}}});
 const size=await tx.size.create({data:{label:'L',quantity:1,clothesId:f.item.ClothesId}});
 const stock=await tx.stock.create({data:{sizeId:size.id,branchId:branch.id,quantity:1}});
 await tx.cartItem.create({data:{cartId:f.cart.id,ClothesId:f.item.ClothesId,sizeId:size.id,quantity:1,totalprice:200000,fulfillmentMethod:'pickup',pickupBranchId:branch.id}});
 const order=await pickupOrder(tx,f),line=order.transactionDetails[0];
 const request=await refunds.requestRefundTx(tx,f.user.id,{transactionDetailId:line.id,quantity:1,reason:'All items',acceptPoints:true});assert.equal(request.refunds.length,2);
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},request.refunds[1].id,{status:'APPROVED'});
 await refunds.processRefundTx(tx,{id:f.other.id,role:'HOST'},request.refund.id,{status:'COMPLETED'});
 const rows=await tx.refund.findMany({where:{groupKey:request.refund.groupKey}});assert.ok(rows.every(r=>r.status==='COMPLETED'));
 assert.equal((await tx.stock.findUnique({where:{id:stock.id}})).quantity,1);
 const updated=await tx.shipping.findMany({where:{transactionDetail:{transactionId:order.id}}});assert.ok(updated.every(s=>s.State==='CLOSING_PICKUP'));
}));
