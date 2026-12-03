// Explicit local DB integration. Every fixture and order is rolled back.
require('dotenv/config');
const dbUrl=new URL(process.env.DATABASE_URL);if(!['127.0.0.1','localhost'].includes(dbUrl.hostname)||dbUrl.port!=='3307'||dbUrl.pathname!=='/moda_dev')throw Error('Integration tests require local moda_dev:3307');
const {test,after}=require('node:test');const assert=require('node:assert/strict');
const fs=require('fs'),Module=require('module'),ts=require('typescript');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText,file);
const {PrismaClient}=require('@prisma/client');const prisma=new PrismaClient();let active;
const proxy=new Proxy({}, {get:(_,key)=>key==='$transaction'?async fn=>fn(active):active[key]});
const load=Module._load;Module._load=function(request,parent,...rest){if(request==='..'&&/controllers/.test(parent?.filename||''))return {prisma:proxy};if(request==='../services/upload.services')return {};return load.call(this,request,parent,...rest)};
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
const browserFixture=process.argv.includes('--prepare-demo-refunds')?'prepare-demo-refunds':process.argv.find(a=>a.startsWith('--browser-fixture='))?.split('=')[1];
if(!browserFixture)after(()=>prisma.$disconnect());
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

// Optional browser acceptance data. Local DB only; removable without touching real orders.
if(browserFixture){
 (async()=>{
  const file='/tmp/moda-receipt-e2e.json';
  if(browserFixture==='prepare-demo-refunds'){
   const result=await prisma.$transaction(async tx=>{
    for(const id of [24,38])await tx.$queryRaw`SELECT id FROM \`Transaction\` WHERE id = ${id} FOR UPDATE`;
    const before=await tx.transaction.findMany({where:{id:{in:[24,38]}},include:{user:{select:{email:true}},transactionDetails:{include:{shipping:true,refunds:true}}}});
    if(before.length!==2)throw Error('Expected both demo orders');
    const backup='/tmp/moda-demo-refund-before-'+Date.now()+'.json';
    fs.writeFileSync(backup,JSON.stringify({orders:before,inventory:await tx.inventory.findMany({where:{sourceReference:{in:['24','38']},userId:before[0].userId}})}),{mode:0o600});
    for(const o of before){
     if(o.user.email!=='moda-user@example.test'||o.paymentStatus!=='PAID'||o.transactionDetails.some(l=>l.refunds.length||l.refundedQuantity||l.shipping?.type!=='SHIP'))throw Error('Demo order needs manual reconciliation');
     const subtotal=o.transactionDetails.reduce((sum,l)=>sum+l.price*l.quantity,0);
     const voucher=o.voucherDiscount ?? (o.couponCode===null&&o.pointsUsed===0&&o.amount===subtotal?0:null);
     if(voucher===null||o.subtotal!==null&&o.subtotal!==subtotal||subtotal-voucher-o.pointsUsed!==o.amount)throw Error('Immutable totals do not reconcile');
     await tx.transaction.update({where:{id:o.id},data:{fulfillmentPolicyVersion:1,subtotal,voucherDiscount:voucher}});
     await refunds.snapshotRefunds(tx,o.id);
     for(const l of o.transactionDetails)if(l.shipping.State==='COMPLETE'&&l.shipping.receiptConfirmedAt){
      const where={userId_clothesId_sizeId_sourceReference:{userId:o.userId,clothesId:l.clothesId,sizeId:l.sizeId,sourceReference:String(o.id)}};
      const inventory=await tx.inventory.findUnique({where});
      if(inventory&&inventory.quantity!==l.quantity)throw Error('Ownership quantity needs reconciliation');
      if(!inventory)await tx.inventory.create({data:{...where.userId_clothesId_sizeId_sourceReference,quantity:l.quantity,source:'STORE'}});
     }
    }
    return {backup,orders:before.map(o=>({id:o.id,paymentStatus:o.paymentStatus,delivery:o.transactionDetails.map(l=>l.shipping.State),receiptPreserved:true}))};
   },{timeout:30000,isolationLevel:'Serializable'});console.log(JSON.stringify(result));
  }else if(browserFixture==='create'){
   if(fs.existsSync(file))throw Error('Existing E2E fixture: clean it before reseeding');
   const password=require('crypto').randomBytes(24).toString('base64url');
   const data=await prisma.$transaction(async tx=>{
    const f=await fixture(tx);
    await tx.user.update({where:{id:f.user.id},data:{name:'MODA E2E receipt fixture',isVerified:true,password:await require('bcryptjs').hash(password,10)}});
    const store=await tx.branch.findFirstOrThrow({where:{isActive:true,code:{not:'ONLINE-WH'}}});
    const orders=[];
    for(const flow of ['COD','VNPAY','PICKUP','LEGACY_COD']){
     const order=await tx.transaction.create({data:{userId:f.user.id,method:['COD','LEGACY_COD'].includes(flow)?'COD':'vnpay',amount:200000,subtotal:200000,voucherDiscount:0,pointsUsed:0,fulfillmentPolicyVersion:flow==='LEGACY_COD'?0:1,paymentStatus:['COD','LEGACY_COD'].includes(flow)?'PAYMENT_DUE':'PAID',paidAt:['COD','LEGACY_COD'].includes(flow)?null:new Date(),pickupDeadline:flow==='PICKUP'?new Date(Date.now()+72*3600000):null,transactionDetails:{create:{clothesId:f.size.clothesId,sizeId:f.size.id,quantity:1,price:200000,refundCash:200000,refundUsedPoints:0,refundVoucher:0,shipping:{create:{userId:f.user.id,address:'E2E fixture only — not a real shipment',branchId:flow==='PICKUP'?store.id:f.stock.branchId,type:flow==='PICKUP'?'PICKUP':'SHIP',State:flow==='PICKUP'?'AWAITING_PICKUP':'SHIPPING'}}}}},include:{transactionDetails:true}});
     orders.push({id:order.id,lineId:order.transactionDetails[0].id,flow});
    }
    return {userId:f.user.id,otherId:f.other.id,email:f.user.email,password,orders,sizeId:f.size.id,clothesId:f.size.clothesId,voucherId:f.voucher.id,categoryId:(await tx.clothes.findUniqueOrThrow({where:{id:f.size.clothesId}})).categoryId};
   },{timeout:30000});
   fs.writeFileSync(file,JSON.stringify(data),{mode:0o600});console.log(JSON.stringify({fixtureCreated:true,orders:data.orders}));
  }else if(browserFixture==='clean'){
   const f=JSON.parse(fs.readFileSync(file,'utf8')),ids=f.orders.map(o=>o.id),users=[f.userId,f.otherId];
   await prisma.$transaction(async tx=>{
    await tx.comment.deleteMany({where:{userId:{in:users}}});
    await tx.refund.deleteMany({where:{userId:{in:users}}});
    await tx.pointHistory.deleteMany({where:{userId:{in:users}}});
    await tx.inventory.deleteMany({where:{userId:{in:users}}});
    await tx.notice.deleteMany({where:{userId:{in:users}}});
    await tx.shipping.deleteMany({where:{transactionDetail:{transactionId:{in:ids}}}});
    await tx.transactionDetail.deleteMany({where:{transactionId:{in:ids}}});
    await tx.transaction.deleteMany({where:{id:{in:ids},userId:f.userId}});
    await tx.cartItem.deleteMany({where:{cart:{userId:{in:users}}}});
    await tx.cart.deleteMany({where:{userId:{in:users}}});
    await tx.userCoupon.deleteMany({where:{userId:{in:users}}});
    await tx.coupon.delete({where:{id:f.voucherId}});
    await tx.stock.deleteMany({where:{sizeId:f.sizeId}});await tx.size.delete({where:{id:f.sizeId}});
    await tx.clothes.delete({where:{id:f.clothesId}});await tx.category.delete({where:{id:f.categoryId}});
    await tx.user.deleteMany({where:{id:{in:users}}});
   },{timeout:30000});
   fs.unlinkSync(file);console.log('E2E fixture removed; real accounts/orders unchanged');
  }else throw Error('Unknown fixture action');
 })().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>prisma.$disconnect());
}else{
test('historical display codes keep numeric keys intact',()=>{assert.equal(fulfillment.formatOrderCode(9),'#009');assert.equal(fulfillment.formatOrderCode(23),'#023');assert.equal(fulfillment.formatOrderCode(24),'#24');assert.equal(fulfillment.formatOrderCode(38),'#38');});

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
 for(const state of ['PREPARING','SHIPPING','COMPLETE']){const r=response();await (state==='COMPLETE'?shipping.confirmDeliveryReceived:shipping.updateShippingState)({user:state==='COMPLETE'?{id:f.user.id}:{id:f.other.id,role:'HOST'},params:{id:String(detail.id)},body:{state,received:true,paymentCollected:true}},r);assert.equal(r.code,200,JSON.stringify(r.body));}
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
 for(const state of ['PREPARING','SHIPPING','COMPLETE']){const r=response();await (state==='COMPLETE'?shipping.confirmDeliveryReceived:shipping.updateShippingState)({user:state==='COMPLETE'?{id:f.user.id}:{id:f.other.id,role:'HOST'},params:{id:String(line.id)},body:{state,received:true}},r);assert.equal(r.code,200);}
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

// Acceptance through the actual User/Admin controllers on rollback-only database orders.
const userController=require('../src/controllers/user.controller.ts');
const orderController=require('../src/controllers/order.controller.ts');
const refundController=require('../src/controllers/refund.controller.ts');
const reviews=require('../src/controllers/comment.controller.ts');
for(const flow of ['COD_SHIP','VNPAY_SHIP','PICKUP']) test(`User/Admin acceptance: ${flow} states, ISO dates, Refund and Review`,()=>rollback(async(tx,f)=>{
 let order;
 if(flow==='PICKUP') order=await pickupOrder(tx,f);
 else if(flow==='COD_SHIP') {
  const r=response();await cod.placeOrder({user:{id:f.user.id},params:{id:String(f.cart.id)},body:{address:'Test'}},r);assert.equal(r.code,201);order=r.body.order;
 } else {
  const r=response();await pay.createPayment({user:{id:f.user.id},body:{orderId:f.cart.id,address:'Test'},headers:{origin:'https://example.test'},socket:{}},r);assert.equal(r.code,200);
  await pay.settle({vnp_TxnRef:r.body.txnRef,vnp_Amount:String(r.body.amount*100),vnp_ResponseCode:'00',vnp_TransactionStatus:'00'});
  const payment=await tx.vnpayPayment.findUniqueOrThrow({where:{txnRef:r.body.txnRef}});order={id:payment.transactionId};
 }
 const line=await tx.transactionDetail.findFirstOrThrow({where:{transactionId:order.id}});
 const admin={id:f.other.id,role:'HOST'};
 const readViews=async()=>{
  const u=response(),a=response();await userController.userTransactionHistory({user:{id:f.user.id}},u);await orderController.getOrderListForAdmin({user:admin},a);
  assert.equal(u.code,200,JSON.stringify(u.body));assert.equal(a.code,200,JSON.stringify(a.body));
  const entry=a.body.orders.find(x=>x.orderId===`#${order.id}`);assert.ok(entry);assert.match(entry.date,/^\d{4}-\d{2}-\d{2}T/);assert.equal(new Date(entry.date).getFullYear(),new Date().getFullYear());return{u:u.body,a:entry};
 };
 await readViews();
 const reviewBody={transactionDetailId:line.id,content:'Acceptance review',rating:5};
 for(const body of [{...reviewBody,content:'   '},{...reviewBody,rating:1.5}]){const r=response();await reviews.submitComment({user:{id:f.user.id},body},r);assert.equal(r.code,400);}
 const before=response();await reviews.submitComment({user:{id:f.user.id},body:reviewBody},before);assert.equal(before.code,400);
 if(flow!=='PICKUP') {
  for(const state of ['PREPARING','SHIPPING']) {const r=response();await shipping.updateShippingState({user:admin,params:{id:String(line.id)},body:{state}},r);assert.equal(r.code,200);}
  const denied=response();await refundController.requestRefund({user:{id:f.user.id},body:{transactionDetailId:line.id,quantity:1,reason:'Too early',acceptPoints:true}},denied);assert.equal(denied.code,409);
  if(flow==='COD_SHIP'){const missing=response();await shipping.confirmDeliveryReceived({user:{id:f.user.id},params:{id:String(line.id)},body:{received:true}},missing);assert.equal(missing.code,400);}
  const complete=response();await shipping.confirmDeliveryReceived({user:{id:f.user.id},params:{id:String(line.id)},body:{received:true,paymentCollected:flow==='COD_SHIP'}},complete);assert.equal(complete.code,200);
  const own=response();await reviews.submitComment({user:{id:f.user.id},body:reviewBody},own);assert.equal(own.code,201,JSON.stringify(own.body));
  const duplicate=response();await reviews.submitComment({user:{id:f.user.id},body:reviewBody},duplicate);assert.equal(duplicate.code,400);
  const other=response();await reviews.submitComment({user:{id:f.other.id},body:reviewBody},other);assert.equal(other.code,404);
 }
 const request=response();await refundController.requestRefund({user:{id:f.user.id},body:{transactionDetailId:line.id,quantity:1,reason:'Acceptance refund',acceptPoints:true}},request);assert.equal(request.code,201,JSON.stringify(request.body));
 const id=request.body.refund.id;
 for(const status of ['APPROVED','COMPLETED']){const r=response();await refundController.processRefundRequest({user:admin,params:{refundId:String(id)},body:{status,returnReceived:flow!=='PICKUP'}},r);assert.equal(r.code,200,JSON.stringify(r.body));}
 const history=response();await refundController.getRefundHistory({user:{id:f.user.id}},history);assert.equal(history.body.refunds.find(x=>x.id===id).status,'COMPLETED');
 const views=await readViews();assert.equal(views.a.paymentStatus,'PAID');assert.equal(views.a.items[0].state,flow==='PICKUP'?'CLOSING_PICKUP':'COMPLETE');
 assert.equal((await tx.refund.findUnique({where:{id}})).status,'COMPLETED');
}));

test('branch Admin sees and progresses only managed branch orders',()=>rollback(async(tx,f)=>{
 await tx.user.update({where:{id:f.other.id},data:{role:'ADMIN'}});
 await tx.branch.update({where:{id:f.stock.branchId},data:{managerId:f.other.id}});
 const placed=response();await cod.placeOrder({user:{id:f.user.id},params:{id:String(f.cart.id)},body:{address:'Test'}},placed);assert.equal(placed.code,201);
 const line=await tx.transactionDetail.findFirstOrThrow({where:{transactionId:placed.body.order.id}});
 const manager={id:f.other.id,role:'ADMIN'},list=response();await orderController.getOrderListForAdmin({user:manager},list);assert.equal(list.code,200);assert.ok(list.body.orders.some(x=>x.orderId===`#${placed.body.order.id}`));
 const update=response();await shipping.updateShippingState({user:manager,params:{id:String(line.id)},body:{state:'PREPARING'}},update);assert.equal(update.code,200);
 const denied=response();await orderController.getOrderListForAdmin({user:{id:f.user.id,role:'ADMIN'}},denied);assert.equal(denied.code,403);
}));


test('receipt proof is required for Ship refund even on a Paid Completed order',()=>{
 const order={fulfillmentPolicyVersion:1,paymentStatus:'PAID'};
 assert.equal(refunds.refundEligible(order,{shipping:{type:'SHIP',State:'COMPLETE'}}),false);
 assert.equal(refunds.refundEligible(order,{shipping:{type:'SHIP',State:'COMPLETE',receiptConfirmedAt:new Date()}}),true);
});
test('owner receipt rejects wrong owner, pre-shipping, missing acknowledgment and duplicate side effects',()=>rollback(async(tx,f)=>{
 const r=response();await cod.placeOrder({user:{id:f.user.id},params:{id:String(f.cart.id)},body:{address:'Test'}},r);assert.equal(r.code,201);
 const line=await tx.transactionDetail.findFirstOrThrow({where:{transactionId:r.body.order.id}});
 const receive=async(user=f.user,body={received:true,paymentCollected:true})=>{const out=response();await shipping.confirmDeliveryReceived({user,params:{id:String(line.id)},body},out);return out;};
 assert.equal((await receive(f.other)).code,404);assert.equal((await receive()).code,409);
 for(const state of ['PREPARING','SHIPPING']){const out=response();await shipping.updateShippingState({user:{id:f.other.id,role:'HOST'},params:{id:String(line.id)},body:{state}},out);assert.equal(out.code,200);}
 const admin=response();await shipping.updateShippingState({user:{id:f.other.id,role:'HOST'},params:{id:String(line.id)},body:{state:'COMPLETE',paymentCollected:true}},admin);assert.equal(admin.code,409);
 assert.equal((await receive(f.user,{received:false,paymentCollected:true})).code,400);
 assert.equal((await receive(f.user,{received:true})).code,400);
 assert.equal((await receive()).code,200);assert.equal((await receive()).code,200);
 const fresh=await tx.shipping.findUniqueOrThrow({where:{transactionDetailId:line.id}});assert.ok(fresh.receiptConfirmedAt);assert.equal(fresh.State,'COMPLETE');
 assert.equal(await tx.pointHistory.count({where:{transactionId:line.transactionId,type:'EARNED_PAYMENT'}}),1);
 assert.equal((await tx.inventory.findFirstOrThrow({where:{sourceReference:String(line.transactionId),userId:f.user.id}})).quantity,1);
}));
test('Pickup cannot be completed by the user receipt endpoint',()=>rollback(async(tx,f)=>{
 const order=await pickupOrder(tx,f);const r=response();await shipping.confirmDeliveryReceived({user:{id:f.user.id},params:{id:String(order.transactionDetails[0].id)},body:{received:true}},r);assert.equal(r.code,409);
}));

test('unpaid VNPay and non-shipping states cannot confirm receipt',()=>{
 const order={fulfillmentPolicyVersion:1,method:'vnpay',paymentStatus:'PENDING'};
 const line={type:'SHIP',State:'SHIPPING'};
 assert.equal(fulfillment.canConfirmReceipt(order,line),false);
 assert.equal(fulfillment.canConfirmReceipt({...order,paymentStatus:'PAID'},line),true);
 assert.equal(fulfillment.canConfirmReceipt({...order,paymentStatus:'PAID'},{...line,State:'ORDERED'}),false);
 assert.equal(fulfillment.canConfirmReceipt({...order,paymentStatus:'PAID',transactionDetails:[{refunds:[{status:'AWAITING_APPROVAL'}]}]},line),false);
});

for(const wasPaid of [false,true])test(`legacy Ship owner receipt preserves history (already Paid: ${wasPaid}) without rewards, inventory or automatic Refund`,()=>rollback(async(tx,f)=>{
 const placed=response();await cod.placeOrder({user:{id:f.user.id},params:{id:String(f.cart.id)},body:{address:'Test'}},placed);assert.equal(placed.code,201);
 const id=placed.body.order.id;await tx.transaction.update({where:{id},data:{fulfillmentPolicyVersion:0,...(wasPaid?{paymentStatus:'PAID',paidAt:new Date('2026-11-01T00:00:00Z')}:{})}});
 const line=await tx.transactionDetail.findFirstOrThrow({where:{transactionId:id}});
 for(const state of ['PREPARING','SHIPPING']){const r=response();await shipping.updateShippingState({user:{id:f.other.id,role:'HOST'},params:{id:String(line.id)},body:{state}},r);assert.equal(r.code,200);}
 const before=(await tx.user.findUniqueOrThrow({where:{id:f.user.id}})).points;
 const r=response();await shipping.confirmDeliveryReceived({user:{id:f.user.id},params:{id:String(line.id)},body:{received:true,paymentCollected:true}},r);assert.equal(r.code,200);
 const order=await tx.transaction.findUniqueOrThrow({where:{id},include:{transactionDetails:{include:{shipping:true}}}});
 assert.equal(order.paymentStatus,'PAID');assert.ok(order.transactionDetails[0].shipping.receiptConfirmedAt);
 if(wasPaid)assert.equal(order.paidAt.toISOString(),'2026-11-01T00:00:00.000Z');
 assert.equal((await tx.user.findUniqueOrThrow({where:{id:f.user.id}})).points,before);
 assert.equal(await tx.inventory.count({where:{sourceReference:String(id),userId:f.user.id}}),0);
 assert.equal(await tx.pointHistory.count({where:{transactionId:id,type:'EARNED_PAYMENT'}}),0);
 assert.equal(refunds.refundEligible(order,order.transactionDetails[0]),false);
}));
test('receipt remains blocked for unverified payment, future policy or mixed historical orders',()=>{
 const line={type:'SHIP',State:'SHIPPING'};
 const order={fulfillmentPolicyVersion:0,method:'COD',paymentStatus:'UNKNOWN'};
 assert.equal(fulfillment.canConfirmReceipt(order,line),false);
 assert.equal(fulfillment.canConfirmReceipt({...order,paymentStatus:'PAYMENT_DUE'},line),true);
 assert.equal(fulfillment.canConfirmReceipt({...order,paymentStatus:'PAYMENT_DUE',fulfillmentPolicyVersion:2},line),false);
 assert.equal(fulfillment.canConfirmReceipt({...order,paymentStatus:'PAYMENT_DUE',transactionDetails:[{shipping:line},{shipping:{type:'PICKUP'}}]},line),false);
});

}
