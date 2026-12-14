import {createHmac,timingSafeEqual} from 'node:crypto';
export function validSignature(secret:string, message:string|Buffer, signature:unknown){
 if(typeof signature!=='string'||!(/^[0-9a-f]{64}$/i.test(signature)))return false;
 return timingSafeEqual(createHmac('sha256',secret).update(message).digest(),Buffer.from(signature,'hex'));
}
export function matchesCapturedPayment(p:{id?:unknown;order_id?:unknown;amount?:unknown;currency?:unknown;status?:unknown;captured?:unknown;amount_refunded?:unknown},orderId:string,amount:number){
 return typeof p.id==='string'&&/^pay_[A-Za-z0-9]+$/.test(p.id)&&p.order_id===orderId&&p.amount===amount&&p.currency==='INR'&&p.status==='captured'&&p.captured===true&&p.amount_refunded===0;
}
export function testGatewayEnabled(env:Record<string,string|undefined>){let database='';try{database=new URL(env.DATABASE_URL||'').pathname.slice(1)}catch{return false}return database==='yogaos_razorpay_test'&& ['development','test'].includes(env.NODE_ENV||'')&&env.RAZORPAY_TEST_ENABLED==='true'&&/^rzp_test_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID||'')&&!!env.RAZORPAY_KEY_SECRET&&!!env.RAZORPAY_TENANT_ID;}
export function toPaise(amount:unknown){const v=Number(amount),p=Math.round(v*100);if(!Number.isSafeInteger(p)||p<100||p>2147483647||Math.abs(v*100-p)>0.00001)throw new Error('Invalid INR amount');return p;}
