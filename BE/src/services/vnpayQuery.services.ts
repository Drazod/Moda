import { expirePickupOrders } from './fulfillmentPolicy.services';
import crypto from 'crypto';
import axios from 'axios';
import { config, vnpayDate } from './vnpay.services';
import { cleanupReservations } from './reservation.services';

const hmac = (secret: string, value: string) => crypto.createHmac('sha512',secret).update(value).digest('hex');
export function verifyQueryResult(data: Record<string,string>, secret: string) {
  const fields = ['vnp_ResponseId','vnp_Command','vnp_ResponseCode','vnp_Message','vnp_TmnCode','vnp_TxnRef','vnp_Amount','vnp_BankCode','vnp_PayDate','vnp_TransactionNo','vnp_TransactionType','vnp_TransactionStatus','vnp_OrderInfo','vnp_PromotionCode','vnp_PromotionAmount'];
  if (!data || typeof data !== 'object' || !/^[a-f0-9]{128}$/i.test(data.vnp_SecureHash || '')) return false;
  const expected = hmac(secret,fields.map(key=>data[key]??'').join('|'));
  return crypto.timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(data.vnp_SecureHash,'hex'));
}
export async function queryPayment(attempt: any) {
  const cfg = config();
  const request = { vnp_RequestId: crypto.randomUUID().replace(/-/g,''), vnp_Version:'2.1.0', vnp_Command:'querydr',
    vnp_TmnCode:cfg.tmnCode, vnp_TxnRef:attempt.txnRef, vnp_TransactionDate:vnpayDate(attempt.createdAt),
    vnp_CreateDate:vnpayDate(new Date()), vnp_IpAddr:'127.0.0.1', vnp_OrderInfo:`Query MODA payment ${attempt.txnRef}` };
  const checksum = hmac(cfg.secret,Object.values(request).join('|'));
  const { data } = await axios.post('https://sandbox.vnpayment.vn/merchant_webapi/api/transaction', { ...request, vnp_SecureHash:checksum }, { timeout:10000 });
  if (!verifyQueryResult(data,cfg.secret) || data.vnp_Command!=='querydr' || data.vnp_TmnCode!==cfg.tmnCode || data.vnp_TxnRef!==attempt.txnRef || data.vnp_TransactionType!=='01') throw new Error('Unverified query result');
  return data as Record<string,string>;
}
export function startReservationWorker(prisma: any, settle: (params: Record<string,string>, source: string)=>Promise<any>) {
  let running=false;
  const run=async()=>{
    if(running)return;
    running=true;
    try {
      // Never settle old amounts awaiting the separately agreed manual reconciliation.
      const pending=await prisma.vnpayPayment.findMany({where:{reservationVersion:1,status:'PENDING',expiresAt:{lt:new Date()},
        OR:[{lastCheckedAt:null},{lastCheckedAt:{lt:new Date(Date.now()-5*60000)}}]},take:20,orderBy:{expiresAt:'asc'}});
      for(const payment of pending) {
        try {
          const result=await queryPayment(payment);
          if(result.vnp_ResponseCode==='00' && ['00','02'].includes(result.vnp_TransactionStatus)) {
            await settle({ ...result,vnp_ResponseCode:result.vnp_TransactionStatus==='00'?'00':'99' },'QUERYDR');
          }
        }catch { /* Unknown/unsigned/network errors never release resources. */ }
        await prisma.vnpayPayment.updateMany({where:{txnRef:payment.txnRef,status:'PENDING'},data:{lastCheckedAt:new Date()}});
      }
      await cleanupReservations(prisma);
      await expirePickupOrders(prisma);
    }catch { console.error('Reservation maintenance deferred; resources retained safely'); }
    finally {running=false;}
  };
  const timer=setInterval(run,60000);timer.unref();void run();
  return ()=>clearInterval(timer);
}
