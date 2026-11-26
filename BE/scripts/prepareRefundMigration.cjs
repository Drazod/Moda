// Read-only backup before the additive refund migration. Never prints account data.
require('dotenv/config');
const {PrismaClient}=require('@prisma/client');const fs=require('fs');const p=new PrismaClient();
(async()=>{const out={createdAt:new Date().toISOString()};for(const table of ['Transaction','TransactionDetail','Shipping','Refund','PointHistory','Stock','Size','Coupon','CouponRedemption'])out[table]=await p.$queryRawUnsafe('SELECT * FROM `'+table+'`');out.userPoints=await p.$queryRawUnsafe('SELECT id, points FROM User');const path='/tmp/moda-refund-before-'+Date.now()+'.json';fs.writeFileSync(path,JSON.stringify(out,(_,v)=>typeof v==='bigint'?v.toString():v),{mode:0o600});console.log('Backup saved:',path);})().finally(()=>p.$disconnect());
