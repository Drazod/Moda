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
Object.assign(process.env,{VNPAY_TMN_CODE:'TEST',VNPAY_HASH_SECRET:'integration-test-only',VNPAY_PAYMENT_URL:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',VNPAY_RETURN_URL:'https://example.test/vnpay/payment-return',VNPAY_FRONTEND_URL:'https://example.test'});
const response=()=>({code:200,status(n){this.code=n;return this},json(body){this.body=body;return this}});
async function fixture(tx){
 const tag=Date.now()+'-'+Math.random().toString(36).slice(2);const branch=await tx.branch.findFirstOrThrow({where:{isActive:true}});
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
test('fixed/percentage discounts cap and round in VND',()=>{assert.equal(coupon.discountFor(200000,{discountType:'FIXED',discount:50000}),50000);assert.equal(coupon.discountFor(30000,{discountType:'FIXED',discount:50000}),30000);assert.equal(coupon.discountFor(200001,{discountType:'PERCENT',discount:30}),60000);assert.throws(()=>coupon.discountFor(10,{discountType:'PERCENT',discount:101}));});
test('assigned owner, frozen quote, competing holds, cancellation and one lifetime use',()=>rollback(async(tx,f)=>{
 await assert.rejects(coupon.validateCoupon(tx,f.other.id,f.voucher.couponCode,200000),/not assigned/);
 await coupon.reserveCoupon(tx,f.user.id,f.voucher.couponCode,200000,'rollback-ref',new Date(Date.now()+900000));
 await assert.rejects(coupon.reserveCoupon(tx,f.user.id,f.voucher.couponCode,200000,'competing',new Date()),/held/);
 await tx.coupon.update({where:{id:f.voucher.id},data:{discount:70000,isActive:false,expiryDate:new Date(0)}});
 assert.equal(await coupon.heldDiscount(tx,f.user.id,'rollback-ref',200000),50000);
 await coupon.releaseCoupon(tx,'rollback-ref');assert.equal((await tx.coupon.findUnique({where:{id:f.voucher.id}})).stock,1);
 await tx.coupon.update({where:{id:f.voucher.id},data:{isActive:true,expiryDate:new Date(Date.now()+86400000)}});
 const order=await tx.transaction.create({data:{userId:f.user.id,amount:130000,method:'COD',couponCode:f.voucher.couponCode}});
 await coupon.consumeCoupon(tx,f.user.id,f.voucher.couponCode,order.id,200000);
 await assert.rejects(coupon.validateCoupon(tx,f.user.id,f.voucher.couponCode,200000),/available|already used/);
 assert.equal((await tx.coupon.findUnique({where:{id:f.voucher.id}})).stock,0);
}));
test('unique stock held at correct branch and expiry releases only logical hold',()=>rollback(async(tx,f)=>{
 await reservation.reserveCart(tx,f.cart.id);const otherCart=await tx.cart.create({data:{userId:f.other.id}});
 await tx.cartItem.create({data:{cartId:otherCart.id,ClothesId:f.item.ClothesId,sizeId:f.size.id,quantity:1,sourceBranchId:f.stock.branchId}});
 await assert.rejects(reservation.reserveCart(tx,otherCart.id),/reserved|unreserved/);
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,1);
 await tx.cart.update({where:{id:f.cart.id},data:{reservationExpiresAt:new Date(0)}});
 await reservation.cleanupReservations(proxy);
 await reservation.reserveCart(tx,otherCart.id);
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,1);
}));
test('COD voucher plus points commits one use and one stock deduction',()=>rollback(async(tx,f)=>{
 const res=response();await cod.placeOrder({user:{id:f.user.id},params:{id:String(f.cart.id)},body:{address:'Test',couponCode:f.voucher.couponCode,pointsUsed:1000}},res);
 assert.equal(res.code,201,JSON.stringify(res.body));assert.equal(res.body.order.amount,149000);
 const order=await tx.transaction.findUnique({where:{id:res.body.order.id}});assert.equal(order.voucherDiscount,50000);assert.equal(order.pointsUsed,1000);
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,0);
 const again=response();await cod.placeOrder({user:{id:f.user.id},params:{id:String(f.cart.id)},body:{address:'Test',couponCode:f.voucher.couponCode,pointsUsed:1000}},again);assert.equal(again.code,409);
}));
test('VNPay held quote survives admin edit, duplicate IPN consumes once',()=>rollback(async(tx,f)=>{
 const res=response();await pay.createPayment({user:{id:f.user.id},body:{orderId:f.cart.id,address:'Test',couponCode:f.voucher.couponCode,pointsUsed:1000},headers:{origin:'https://example.test'},socket:{remoteAddress:'127.0.0.1'}},res);
 assert.equal(res.code,200,JSON.stringify(res.body));assert.equal(res.body.amount,149000);
 await tx.coupon.update({where:{id:f.voucher.id},data:{isActive:false,discount:100000,expiryDate:new Date(0)}});
 const params={vnp_TxnRef:res.body.txnRef,vnp_Amount:'14900000',vnp_ResponseCode:'00',vnp_TransactionStatus:'00',vnp_TransactionNo:'123456'};
 assert.equal((await pay.settle(params)).RspCode,'00');assert.equal((await pay.settle(params)).RspCode,'02');
 const payment=await tx.vnpayPayment.findUnique({where:{txnRef:res.body.txnRef}});assert.equal(payment.status,'SUCCEEDED');
 assert.equal((await tx.couponRedemption.findUnique({where:{paymentRef:res.body.txnRef}})).status,'USED');
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,0);
}));
test('signed late success after release is recorded for review, not another redemption',()=>rollback(async(tx,f)=>{
 const res=response();await pay.createPayment({user:{id:f.user.id},body:{orderId:f.cart.id,address:'Test',couponCode:f.voucher.couponCode,pointsUsed:0},headers:{origin:'https://example.test'},socket:{remoteAddress:'127.0.0.1'}},res);
 await coupon.releaseCoupon(tx,res.body.txnRef);
 const reply=await pay.settle({vnp_TxnRef:res.body.txnRef,vnp_Amount:'15000000',vnp_ResponseCode:'00',vnp_TransactionStatus:'00'});
 assert.equal(reply.RspCode,'00');assert.equal((await tx.vnpayPayment.findUnique({where:{txnRef:res.body.txnRef}})).status,'PAID_REVIEW');
 assert.equal((await tx.coupon.findUnique({where:{id:f.voucher.id}})).stock,1);
}));
test('public last-use hold prevents a second user and release makes it available again',()=>rollback(async(tx,f)=>{
 await tx.coupon.update({where:{id:f.voucher.id},data:{audience:'PUBLIC'}});
 await coupon.reserveCoupon(tx,f.user.id,f.voucher.couponCode,200000,'last-use-ref',new Date(Date.now()+900000));
 await assert.rejects(coupon.reserveCoupon(tx,f.other.id,f.voucher.couponCode,200000,'other-ref',new Date()),/currently reserved/);
 await coupon.releaseCoupon(tx,'last-use-ref');
 assert.equal(await coupon.reserveCoupon(tx,f.other.id,f.voucher.couponCode,200000,'other-ref',new Date(Date.now()+900000)),50000);
}));
test('expired cart with unknown payment retains stock until a terminal result',()=>rollback(async(tx,f)=>{
 await reservation.reserveCart(tx,f.cart.id);
 await tx.cart.update({where:{id:f.cart.id},data:{reservationExpiresAt:new Date(0)}});
 const attempt=await tx.vnpayPayment.create({data:{txnRef:'hold-'+f.cart.id,cartId:f.cart.id,userId:f.user.id,amount:200000,address:'Test',cartFingerprint:'x'.repeat(64),expiresAt:new Date(0),reservationVersion:1}});
 await reservation.cleanupReservations(proxy);
 assert.equal(await tx.stockReservation.count({where:{cartId:f.cart.id,status:'ACTIVE'}}),1);
 await tx.vnpayPayment.update({where:{txnRef:attempt.txnRef},data:{status:'FAILED'}});
 await reservation.cleanupReservations(proxy);
 assert.equal(await tx.stockReservation.count({where:{cartId:f.cart.id,status:'ACTIVE'}}),0);
}));
test('querydr authenticates complete response, rejects changed amount',()=>{
 const {verifyQueryResult}=require('../src/services/vnpayQuery.services.ts');const crypto=require('crypto');
 const fields=['vnp_ResponseId','vnp_Command','vnp_ResponseCode','vnp_Message','vnp_TmnCode','vnp_TxnRef','vnp_Amount','vnp_BankCode','vnp_PayDate','vnp_TransactionNo','vnp_TransactionType','vnp_TransactionStatus','vnp_OrderInfo','vnp_PromotionCode','vnp_PromotionAmount'];
 const data={vnp_ResponseId:'test',vnp_Command:'querydr',vnp_ResponseCode:'00',vnp_Amount:'15000000'};
 data.vnp_SecureHash=crypto.createHmac('sha512','test').update(fields.map(k=>data[k]||'').join('|')).digest('hex');
 assert.equal(verifyQueryResult(data,'test'),true);assert.equal(verifyQueryResult({...data,vnp_Amount:'1'},'test'),false);
});

test('IPN with points spent elsewhere records review without partial order or stock changes',()=>rollback(async(tx,f)=>{
 const res=response();await pay.createPayment({user:{id:f.user.id},body:{orderId:f.cart.id,address:'Test',couponCode:f.voucher.couponCode,pointsUsed:1000},headers:{origin:'https://example.test'},socket:{remoteAddress:'127.0.0.1'}},res);
 await tx.user.update({where:{id:f.user.id},data:{points:0}});
 await pay.settle({vnp_TxnRef:res.body.txnRef,vnp_Amount:'14900000',vnp_ResponseCode:'00',vnp_TransactionStatus:'00'});
 assert.equal((await tx.vnpayPayment.findUnique({where:{txnRef:res.body.txnRef}})).status,'PAID_REVIEW');
 assert.equal(await tx.transaction.count({where:{userId:f.user.id}}),0);
 assert.equal((await tx.stock.findUnique({where:{id:f.stock.id}})).quantity,1);
 assert.equal((await tx.coupon.findUnique({where:{id:f.voucher.id}})).stock,1);
}));

test('maintenance rechecks expiry after lock and cannot release a renewed cart',async()=>{
 let released=false;
 const tx={$queryRaw:async()=>[],cart:{findUnique:async()=>({state:'PENDING',reservationExpiresAt:new Date(Date.now()+86400000)})},stockReservation:{updateMany:async()=>{released=true;}}};
 await reservation.cleanupReservations({cart:{findMany:async()=>[{id:1}]},$transaction:async fn=>fn(tx)});
 assert.equal(released,false);
});
