// Real Express routes/controllers with an isolated in-memory DB and email adapter.
// Does not connect to MySQL or send mail. Checks the HTTP boundary, not implementation text.
const {test,after,beforeEach}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),Module=require('node:module'),ts=require('typescript');
require.extensions['.ts']=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText,file);
const bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken');
const secret='local-account-boundary-test-only';let row,writes,sent,emailFailure;
const find=async({where})=>row && (!where.id||where.id===row.id)&&(!where.email||where.email===row.email)?{...row}:null;
const prisma={user:{findUnique:find,findFirst:find,update:async({data})=>{writes++;Object.assign(row,data);return {...row};},updateMany:async({where,data})=>{if(!row||row.isVerified!==where.isVerified||row.otpCode!==where.otpCode||row.otpExpiry<=where.otpExpiry.gt)return{count:0};writes++;Object.assign(row,data);return{count:1};},create:async({data})=>{writes++;row={id:4,role:'USER',points:0,...data};return row;}},transaction:{findMany:async()=>[]}};
const original=Module._load;Module._load=function(request,parent,...args){
 if(request==='..'&&/\/(controllers|middlewares)\//.test(parent?.filename||''))return{prisma};
 if(request==='../configs')return{JWT_SECRET:secret};
 if(request==='../utils/email')return{sendOtpEmail:async(...args)=>{sent.push(args);if(emailFailure)throw new Error('SMTP unavailable');}};
 if(request==='../services/upload.services')return{uploadToFirebase:async()=>{throw Error('Unexpected upload');}};
 return original.call(this,request,parent,...args);
};
const express=require('express'),app=express();app.use(express.json());
app.use('/auth',require('../src/routes/auth.routes.ts').default);app.use('/user',require('../src/routes/user.routes.ts').default);
const server=app.listen(0,'127.0.0.1');const ready=new Promise(r=>server.on('listening',r));
const token=()=>jwt.sign({id:row.id,email:row.email},secret,{expiresIn:'1h'});
async function call(path,body,auth=true,method='POST') {await ready;const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'Content-Type':'application/json',...(auth?{Authorization:`Bearer ${token()}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:response.status,body:await response.json()};}
beforeEach(()=>{emailFailure=false;writes=0;sent=[];row={id:4,email:'user@example.test',name:'User',phone:'1',address:'Test',role:'USER',points:123,isVerified:true,password:bcrypt.hashSync('Strong1A',4),otpCode:null,otpExpiry:null,encryptedPrivateKey:'private-envelope',masterKeyWrappedByPin:'wrapped',resetToken:'private-reset',publicKey:'public-key'};});
after(()=>{server.closeAllConnections();server.close();});
test('profile cannot mutate role, balance, verification, password or nested relations',async()=>{for(const body of [{role:'HOST'},{points:1000000},{isVerified:true},{password:'bad'},{managedBranch:{connect:{id:1}}},{name:'Okay',role:'HOST'}]){const r=await call('/user/update',body);assert.equal(r.status,400);}assert.equal(writes,0);assert.equal(row.points,123);});
test('profile accepts trimmed user fields and exposes no auth or Chat envelope fields',async()=>{const r=await call('/user/update',{name:' New name ',phone:'123',address:' New address '});assert.equal(r.status,200);assert.equal(row.name,'New name');assert.equal(r.body.user.role,'USER');for(const key of ['password','otpCode','otpExpiry','resetToken','encryptedPrivateKey','masterKeyWrappedByPin','publicKey'])assert.equal(key in r.body.user,false);});
test('legacy profile requires login and owner, and never exposes raw user',async()=>{assert.equal((await call('/auth/4/changeProfile',{name:'a'},false,'PUT')).status,401);assert.equal((await call('/auth/5/changeProfile',{name:'a'},true,'PUT')).status,403);assert.equal(writes,0);const r=await call('/auth/4/changeProfile',{name:'Owner'},true,'PUT');assert.equal(r.status,200);assert.equal('password' in r.body,false);});
test('retired points endpoint cannot deduct or create history',async()=>{const r=await call('/user/deduct-points',{pointsUsed:100,orderId:100});assert.equal(r.status,410);assert.equal(writes,0);assert.equal(row.points,123);});
test('unverified login returns verification action; existing tokens also fail',async()=>{row.isVerified=false;assert.equal((await call('/auth/login',{email:row.email,password:'Strong1A'},false)).body.code,'EMAIL_VERIFICATION_REQUIRED');assert.equal((await call('/user/profile',undefined,true,'GET')).status,401);});
test('verified USER and HOST can log in without leaking private fields',async()=>{for(const role of ['USER','HOST']){row.role=role;const r=await call('/auth/login',{email:row.email,password:'Strong1A'},false);assert.equal(r.status,200);assert.equal(r.body.user.role,role);assert.ok(r.body.token);assert.equal('password' in r.body.user,false);}});
test('register again cannot replace an unverified account password or identity',async()=>{row.isVerified=false;const password=row.password;const r=await call('/auth/register',{email:row.email,name:'Attacker',password:'Strong2B'},false);assert.equal(r.status,409);assert.equal(writes,0);assert.equal(row.password,password);assert.equal(row.name,'User');});
test('resend reuses live code and never changes password or verification state',async()=>{row.isVerified=false;row.otpCode='123456';row.otpExpiry=new Date(Date.now()+60000);const password=row.password;const r=await call('/auth/resend-otp',{email:row.email},false);assert.equal(r.status,200);assert.equal(sent.length,1);assert.equal(sent[0][1],'123456');assert.equal(writes,0);assert.equal(row.password,password);assert.equal(row.isVerified,false);});
test('OTP rejects bad/expired codes, consumes code once, and returns public account',async()=>{row.isVerified=false;row.otpCode='654321';row.otpExpiry=new Date(Date.now()+60000);assert.equal((await call('/auth/verify-otp',{email:row.email,otp:'000000'},false)).status,400);row.otpExpiry=new Date(0);assert.equal((await call('/auth/verify-otp',{email:row.email,otp:'654321'},false)).status,400);row.otpExpiry=new Date(Date.now()+60000);const r=await call('/auth/verify-otp',{email:row.email,otp:'654321'},false);assert.equal(r.status,200);assert.ok(r.body.token);assert.equal(row.isVerified,true);assert.equal('password' in r.body.user,false);assert.equal(row.otpCode,null);assert.equal((await call('/auth/verify-otp',{email:row.email,otp:'654321'},false)).status,400);});
test('public OTP rate limiter blocks repeated guesses without a login',()=>{const limit=require('../src/middlewares/authAttemptLimit.ts').authAttemptLimit(2);let passed=0,status=0;const res={setHeader(){},status(n){status=n;return this;},json(){}};for(let i=0;i<3;i++)limit({body:{email:'guess@example.test'},ip:'127.0.0.1'},res,()=>passed++);assert.equal(passed,2);assert.equal(status,429);});

test('failed OTP delivery keeps account unverified and directs verification retry without changing password',async()=>{
 row=null;emailFailure=true;const r=await call('/auth/register',{email:'new@example.test',name:'New user',password:'Strong1A'},false);
 assert.equal(r.status,503);assert.equal(r.body.deliveryFailed,true);assert.equal(r.body.code,'EMAIL_VERIFICATION_REQUIRED');assert.equal(row.isVerified,false);assert.ok(row.otpCode);assert.equal('token' in r.body,false);
 const password=row.password;const again=await call('/auth/resend-otp',{email:row.email},false);assert.equal(again.status,503);assert.equal(row.password,password);assert.equal(row.isVerified,false);
});

// Execute the actual worker with isolated OAuth/fetch adapters. No provider traffic.
async function emailWorkerScenario(env, options={}) {
 const vm=require('node:vm');
 const source=ts.transpileModule(fs.readFileSync(require('node:path').join(__dirname,'../src/utils/email.worker.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 return new Promise((resolve,reject)=>{
  let out='',err='',start;const requests=[];
  const timer=setTimeout(()=>reject(Error('Worker scenario did not finish')),1000);
  const fakeProcess={env,argv:[],send(){},once(name,fn){if(name==='message')start=fn},on(){},stdout:{write:v=>out+=v},stderr:{write:v=>err+=v},exit(code){clearTimeout(timer);resolve({code,out,err,requests})}};
  const OAuth2Client=class {setCredentials(){} async getAccessToken(){if(options.invalidGrant)throw Error('invalid_grant');return{token:'unit-access-token'}}};
  const sandbox={exports:{},require:name=>{if(name==='google-auth-library')return{OAuth2Client};throw Error('Unexpected worker import')},process:fakeProcess,Buffer,AbortSignal,console,
   fetch:async(url,request)=>{requests.push({url,request});return{ok:!options.reject,status:options.reject?403:200,json:async()=>options.reject?{name:'validation_error',error:{status:'PERMISSION_DENIED'}}:{id:'unit-message-id'}};}};
  vm.runInNewContext(source,sandbox);start({to:'receiver@unit.example',subject:'Your OTP Code',html:'<p>Unit OTP: 123456</p>',fromName:'MODA'});
 });
}
test('Resend worker sends with configured sender without requiring Gmail credentials',async()=>{
 const r=await emailWorkerScenario({EMAIL_PROVIDER:'resend',RESEND_API_KEY:'unit-resend-key',EMAIL_FROM:'MODA <otp@unit.example>'});assert.equal(r.code,0);assert.equal(r.requests.length,1);assert.equal(r.requests[0].url,'https://api.resend.com/emails');assert.equal(JSON.parse(r.requests[0].request.body).from,'MODA <otp@unit.example>');assert.equal(JSON.parse(r.out).id,'unit-message-id');
});
test('Resend placeholder sender fails before any provider request',async()=>{
 const r=await emailWorkerScenario({EMAIL_PROVIDER:'resend',RESEND_API_KEY:'unit-resend-key',EMAIL_FROM:'otp@yourdomain.com'});assert.equal(r.code,1);assert.equal(r.requests.length,0);
});
test('provider rejection never reports email sent',async()=>{
 const r=await emailWorkerScenario({EMAIL_PROVIDER:'resend',RESEND_API_KEY:'unit-resend-key',EMAIL_FROM:'otp@unit.example'},{reject:true});assert.equal(r.code,1);assert.equal(r.out,'');
});
test('default Gmail worker emits MIME with correctly encoded HTML',async()=>{
 const r=await emailWorkerScenario({EMAIL_USER:'sender@unit.example',GMAIL_CLIENT_ID:'unit-client',GMAIL_CLIENT_SECRET:'unit-secret',GMAIL_REFRESH_TOKEN:'unit-refresh'});assert.equal(r.code,0);const raw=JSON.parse(r.requests[0].request.body).raw;const mime=Buffer.from(raw,'base64url').toString();assert.match(mime,/Content-Transfer-Encoding: base64/);assert.equal(Buffer.from(mime.split('\r\n\r\n')[1],'base64').toString(),'<p>Unit OTP: 123456</p>');
});
test('Gmail invalid grant fails without attempting to send a message',async()=>{
 const r=await emailWorkerScenario({EMAIL_USER:'sender@unit.example',GMAIL_CLIENT_ID:'unit-client',GMAIL_CLIENT_SECRET:'unit-secret',GMAIL_REFRESH_TOKEN:'unit-refresh'},{invalidGrant:true});assert.equal(r.code,1);assert.equal(r.requests.length,0);assert.equal(r.out,'');
});
