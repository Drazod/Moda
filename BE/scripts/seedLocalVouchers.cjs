// Explicit, idempotent local-only grant; never executed at API startup.
require('dotenv/config');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
(async()=>{
  const user = await prisma.user.findUnique({where:{email:'moda-user@example.test'}});
  if(!user || user.role!=='USER') throw new Error('Local test USER account not found');
  const expiryDate = new Date('2027-11-19T16:59:59.000Z');
  await prisma.$transaction(async tx=>{
    for(const [couponCode,discountType,discount] of [['MODA_LOCAL_50K','FIXED',50000],['MODA_LOCAL_70K','FIXED',70000],['MODA_LOCAL_100K','FIXED',100000],['MODA_LOCAL_30','PERCENT',30],['MODA_LOCAL_50','PERCENT',50],['MODA_LOCAL_50K_2','FIXED',50000],['MODA_LOCAL_70K_2','FIXED',70000],['MODA_LOCAL_100K_2','FIXED',100000],['MODA_LOCAL_30_2','PERCENT',30],['MODA_LOCAL_50_2','PERCENT',50]]) {
      const coupon=await tx.coupon.upsert({where:{couponCode},create:{couponCode,description:discountType==='FIXED'?`${discount.toLocaleString('en-US')} VND off`:`${discount}% off`,discountType,discount,expiryDate,stock:1,audience:'ASSIGNED',isActive:true},update:{}});
      if(coupon.audience!=='ASSIGNED')throw new Error('Existing sample code has an unexpected audience');
      await tx.userCoupon.upsert({where:{userId_couponId:{userId:user.id,couponId:coupon.id}},create:{userId:user.id,couponId:coupon.id},update:{}});
    }
  });
  console.log('Ten local voucher grants ensured; existing stock, expiry and usage left unchanged.');
})().catch(error=>{console.error(error.message);process.exitCode=1}).finally(()=>prisma.$disconnect());
