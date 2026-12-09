// --browser uses real local login for read-only UI and a separate context for synthetic key tests.
if(process.argv.includes('--browser')) {
 const {chromium}=require(process.env.MODA_PLAYWRIGHT_MODULE),fs=require('fs'),assert=require('node:assert/strict');
 const {buildSync}=require('../../FE/node_modules/esbuild');
 (async()=>{
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  try {
   const context=await browser.newContext({viewport:{width:1366,height:768}}),page=await context.newPage();page.setDefaultTimeout(20000);
   const credentials=JSON.parse(fs.readFileSync('/home/vinh/moda-backups/test-accounts/moda-user.json','utf8'));
   await page.goto('https://moda-local-demo.vercel.app/login');await page.getByRole('textbox',{name:'email',exact:true}).fill(credentials.email);await page.getByRole('textbox',{name:'password',exact:true}).fill(credentials.password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(url=>!url.pathname.includes('/login')).catch(async error=>{console.error('Login page message:',(await page.locator('body').innerText()).slice(-500));throw error;});
   await page.goto('https://moda-local-demo.vercel.app/marketplace/create');await page.getByRole('heading',{name:'Create New Listing',exact:true}).waitFor();
   await page.goto('https://moda-local-demo.vercel.app/friends');await page.getByText('Friends',{exact:true}).first().waitFor();
   await page.goto('https://moda-local-demo.vercel.app/chat');await page.getByRole('heading',{name:'Enter PIN',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Set Up PIN',exact:true}).count(),0);
   const isolated=await browser.newContext(),audit=await isolated.newPage();await audit.goto('https://moda-local-demo.vercel.app/');
   const code=buildSync({entryPoints:['../FE/src/utils/encryption.js'],bundle:true,platform:'browser',format:'iife',globalName:'ChatAudit',write:false}).outputFiles[0].text;await audit.addScriptTag({content:code});
   const proof=await audit.evaluate(async()=>{
    const e=ChatAudit,keys=['chat_public_key','chat_pin_token','chat_pin_token_iv','chat_pin_protected'];
    localStorage.setItem('auth_user',JSON.stringify({id:987650}));const pair=await e.generateKeyPair(),pub=await e.exportPublicKey(pair.publicKey);await e.storeKeysSecurely(pub,pair.privateKey,'test-pin-only');
    const source=await new Promise((resolve,reject)=>{const r=indexedDB.open(e.getChatDbName());r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    const key=await new Promise((resolve,reject)=>{const r=source.transaction('keys','readonly').objectStore('keys').get('privateKey');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});source.close();
    for(const k of keys)localStorage.setItem(k,localStorage.getItem(e.chatStorageKey(k)));
    const old=await new Promise((resolve,reject)=>{const r=indexedDB.open('ModaChatEncryption',2);r.onupgradeneeded=()=>r.result.createObjectStore('keys');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    await new Promise((resolve,reject)=>{const tx=old.transaction('keys','readwrite');tx.objectStore('keys').put(key,'privateKey');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});old.close();
    localStorage.setItem('auth_user',JSON.stringify({id:987651}));await e.migrateLegacyChatKeys(pub);const restored=await e.retrieveStoredKeys('test-pin-only');
    const ciphertext=await e.encryptMessageAES('legacy migration proof',pair.publicKey,pair.publicKey);
    const text=await e.decryptMessageAES(ciphertext.encryptedContent,ciphertext.iv,ciphertext.encryptedAESKey,restored.privateKey);
    const kept=localStorage.getItem('chat_public_key')===pub;
    localStorage.setItem('auth_user',JSON.stringify({id:987652}));await e.migrateLegacyChatKeys('different-public-key');
    return {sameKey:text==='legacy migration proof',legacyPreserved:kept,otherUserIsolated:!e.hasStoredKeys()};
   });assert.deepEqual(proof,{sameKey:true,legacyPreserved:true,otherUserIsolated:true});
   console.log(JSON.stringify({result:'PASS',checks:['marketplace/create opens existing form','Friends renders','existing local account asks Unlock, never resets PIN','isolated browser legacy key migration keeps PIN/key and separates another account'],proof,scope:'No signup, PIN setup, friendship, message or trade written to real DB; real two-user OTP E2E remains pending'}));
  }finally{await browser.close();}
 })().catch(e=>{console.error(e.message);process.exitCode=1});
}else{
// Isolated Chat/crypto regression: no real DB, inbox, PIN or storage uploads.
const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),Module=require('module'),ts=require('typescript');
const {buildSync}=require('../../FE/node_modules/esbuild');
const code=buildSync({entryPoints:['../FE/src/utils/encryption.js'],bundle:true,platform:'node',format:'cjs',write:false}).outputFiles[0].text;
const cryptoModule=new Module(__filename,module);cryptoModule.filename=__filename;cryptoModule.paths=module.paths;cryptoModule._compile(code,__filename);const crypto=cryptoModule.exports;
const storage=new Map();global.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
global.window={crypto:require('node:crypto').webcrypto,btoa:s=>Buffer.from(s,'binary').toString('base64'),atob:s=>Buffer.from(s,'base64').toString('binary')};
let state,events,failWrap,uploads,failProductNote;
const conversation={id:7,user1Id:1,user2Id:2};
const prisma={
 clothes:{findUnique:async({where})=>where.id===9?{id:9,name:"Test product"}:null},
 conversation:{findUnique:async({where})=>where.id===7?conversation:null,update:async()=>conversation},
 message:{create:async({data})=>{if(failProductNote && data.messageType==='PRODUCT' && !data.productId)throw Error('test note failure');const m={id:state.messages.length+1,...data};state.messages.push(m);return m},findMany:async()=>state.messages},
 user:{findUniqueOrThrow:async()=>state.user,update:async({data})=>{Object.assign(state.user,data);return state.user}},
 recoveryCodeWrap:{deleteMany:async()=>{state.wraps=[];return{count:10}},createMany:async({data})=>{if(failWrap)throw Error('test storage failure');state.wraps=data;return{count:data.length}},updateMany:async({where,data})=>{const rows=state.wraps.filter(w=>w.userId===where.userId&&w.codeHash===where.codeHash&&!w.isUsed);rows.forEach(w=>Object.assign(w,data));return{count:rows.length}}},
 $queryRaw:async()=>[],
 $transaction:async fn=>{const old=structuredClone(state);try{return await fn(prisma)}catch(e){state=old;throw e}}
};
require.extensions['.ts']=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText,file);
const load=Module._load;Module._load=function(request,parent,...args){
 if(/chat.controller/.test(parent?.filename||'')){
  if(request==='..'||request==='../index'){
   const roomEmitter = rooms => ({
    to: room => roomEmitter([...rooms, room]),
    emit: (name, payload) => rooms.forEach(room => events.push({ room, name, payload })),
   });
   return { prisma, io: roomEmitter([]) };
  }
  if(request==='../config/redis')return{getCache:async()=>null,setCache:async()=>{},delCache:async()=>{},delCachePattern:async()=>{}};
  if(request==='../services/upload.services')return{uploadToFirebase:async(file,token)=>{uploads.push({file,token});return 'https://example.test/chat.png'}};
 }
 return load.call(this,request,parent,...args);
};
const chat=require('../src/controllers/chat.controller.ts');const hash=require('../src/utils/crypto.ts').hashRecoveryCode;
const response=()=>({code:200,status(n){this.code=n;return this},json(body){this.body=body;return this}});
const envelope=()=>({publicKey:'original-public-key',encryptedPrivateKey:'wrapped-private-key',privateKeyIV:'iv',masterKeyWrappedByPin:'wrapped-master',pinWrapIV:'pin-iv',recoveryCodeWraps:Array.from({length:10},(_,i)=>({code:'TEST-CODE-'+i,wrappedMasterKey:'wrapped',wrapIV:'iv'}))});
beforeEach(()=>{storage.clear();localStorage.setItem('auth_user',JSON.stringify({id:1}));state={user:{id:1,publicKey:'original-public-key',publicKeyDevices:[],encryptedPrivateKey:'original-backup'},wraps:[],messages:[]};events=[];uploads=[];failWrap=false;failProductNote=false;});

test('both participants decrypt wrapped message keys; an outsider cannot',async()=>{
 const a=await crypto.generateKeyPair(),b=await crypto.generateKeyPair(),outsider=await crypto.generateKeyPair();
 const encrypted=await crypto.encryptMessageAES('MODA two-sided test',a.publicKey,b.publicKey);
 assert.ok(encrypted.aesKey.startsWith('rsa:'));assert.ok(encrypted.aesKey.length>300);
 assert.equal(await crypto.decryptMessageAES(encrypted.encryptedContent,encrypted.iv,encrypted.encryptedAESKey,b.privateKey),'MODA two-sided test');
 const senderKey=await crypto.decryptMessage(encrypted.aesKey.slice(4),a.privateKey);
 assert.equal(await crypto.decryptMessageWithAESKey(encrypted.encryptedContent,encrypted.iv,senderKey),'MODA two-sided test');
 await assert.rejects(crypto.decryptMessage(encrypted.encryptedAESKey,outsider.privateKey));
});
test('clean browser recovers old messages once and opens the same key with a new PIN', async () => {
  const recipient = await crypto.generateKeyPair();
  const sender = await crypto.generateKeyPair();
  const publicKey = await crypto.exportPublicKey(recipient.publicKey);
  const privateKey = await crypto.exportPrivateKey(recipient.privateKey);
  const codes = crypto.generateRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);

  const oldBackup = await crypto.createEnvelopeEncryption(privateKey, 'old-test-pin', codes);
  const openBackup = (backup, pin) => crypto.decryptPrivateKeyWithPin(
    backup.encryptedPrivateKey, backup.privateKeyIV, backup.masterKeyWrappedByPin, backup.pinWrapIV, pin
  );
  await assert.rejects(openBackup(oldBackup, 'wrong-test-pin'));
  const oldMessage = await crypto.encryptMessageAES('Message from before PIN recovery', sender.publicKey, recipient.publicKey);
  let used = false;
  const api = {
    get: async () => ({ data: {
      ...oldBackup, publicKey,
      recoveryCodeWraps: used ? [] : oldBackup.recoveryCodeWraps.map(wrap => ({ ...wrap, codeHash: hash(wrap.code) })),
    } }),
    post: async () => { assert.equal(used, false); used = true; },
  };

  const recovered = await crypto.recoverWithCode(codes[0], api);
  assert.equal(await crypto.exportPublicKey(recovered.publicKey), publicKey);
  await assert.rejects(crypto.recoverWithCode(codes[0], api));
  assert.equal(await crypto.decryptMessageAES(
    oldMessage.encryptedContent, oldMessage.iv, oldMessage.encryptedAESKey, recovered.privateKey
  ), 'Message from before PIN recovery');

  const newBackup = await crypto.createEnvelopeEncryption(
    await crypto.exportPrivateKey(recovered.privateKey), 'new-test-pin', crypto.generateRecoveryCodes()
  );
  await assert.rejects(openBackup(newBackup, 'old-test-pin'));
  assert.equal(await openBackup(newBackup, 'new-test-pin'), privateKey);
});
test('Chat key namespaces are isolated across accounts',()=>{const a=crypto.chatStorageKey('chat_pin_token'),db=crypto.getChatDbName();localStorage.setItem('auth_user',JSON.stringify({id:2}));assert.notEqual(crypto.chatStorageKey('chat_pin_token'),a);assert.notEqual(crypto.getChatDbName(),db);localStorage.removeItem('auth_user');assert.throws(()=>crypto.getChatDbName());});
test('server rejects plaintext and raw sender AES keys before writing messages',async()=>{for(const body of [{conversationId:7,content:'plaintext'},{conversationId:7,isEncrypted:true,encryptedContent:'cipher',iv:'iv',encryptedAESKey:'wrapped',aesKey:'raw-key'}]){const r=response();await chat.sendMessage({user:{id:1},body},r);assert.equal(r.code,400);}assert.equal(state.messages.length,0);});
test('conversation ownership protects send and read; wrapped payload emits to both participants',async()=>{
 const body={conversationId:7,isEncrypted:true,encryptedContent:'cipher',iv:'iv',encryptedAESKey:'wrapped',aesKey:'rsa:wrapped'};
 const no=response();await chat.sendMessage({user:{id:3},body},no);assert.equal(no.code,403);
 const read=response();await chat.getMessages({user:{id:3},params:{conversationId:'7'},query:{}},read);assert.equal(read.code,403);
 const yes=response();await chat.sendMessage({user:{id:1},body},yes);assert.equal(yes.code,201);assert.equal(state.messages[0].content,null);assert.deepEqual(events.map(e=>e.room),['2','1']);
});
test('malformed or replacement key backup cannot erase existing PIN keys',async()=>{
 for(const body of [{...envelope(),recoveryCodeWraps:[]},{...envelope(),publicKey:'different-public-key'}]){const r=response();await chat.setupEncryption({user:{id:1},headers:{},body},r);assert.ok([400,409].includes(r.code));assert.equal(state.user.encryptedPrivateKey,'original-backup');}
});
test('key backup and recovery wraps commit or roll back together',async()=>{failWrap=true;const r=response();await chat.setupEncryption({user:{id:1},headers:{},body:envelope()},r);assert.equal(r.code,500);assert.equal(state.user.encryptedPrivateKey,'original-backup');failWrap=false;const ok=response();await chat.setupEncryption({user:{id:1},headers:{},body:envelope()},ok);assert.equal(ok.code,200);assert.equal(state.wraps.length,10);});
test('recovery code can be consumed only once and only by its owner',async()=>{state.wraps=[{userId:1,codeHash:hash('TEST-ONLY'),isUsed:false}];for(const [userId,status] of [[2,404],[1,200],[1,404]]){const r=response();await chat.useRecoveryCode({user:{id:userId},body:{recoveryCode:'TEST-ONLY'}},r);assert.equal(r.code,status);}});
test('share commits a product card and optional separate note together', async () => {
  const request = {user:{id:1}, body:{conversationId:7, productId:9, message:'Test note'}};
  failProductNote = true;
  const failed = response();
  await chat.shareProduct(request, failed);
  assert.equal(failed.code, 500);
  assert.equal(state.messages.length, 0);
  assert.equal(events.length, 0);

  failProductNote = false;
  const result = response();
  await chat.shareProduct(request, result);
  assert.equal(result.code, 201);
  const [card, note] = result.body.messages;
  assert.equal(card.productId, 9);
  assert.equal(card.content, null);
  assert.equal(note.productId, undefined);
  assert.equal(note.content, 'Test note');
  assert.equal(note.isEncrypted, false);
  assert.deepEqual(events.map(event => event.payload.message.id), [card.id, card.id, note.id, note.id]);

  const noNote = response();
  await chat.shareProduct({...request, body:{...request.body, message:'  '}}, noNote);
  assert.equal(noNote.body.messages.length, 1);
});

test('image upload validates limits/signatures and requests a download token',async()=>{const bad=response();await chat.uploadChatImage({user:{id:1},file:{size:8,mimetype:'image/png',buffer:Buffer.from('notimage')}},bad);assert.equal(bad.code,400);const ok=response();await chat.uploadChatImage({user:{id:1},file:{size:8,mimetype:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10])}},ok);assert.equal(ok.code,201);assert.equal(uploads[0].token,true);assert.match(uploads[0].file.originalname,/^chat-1-/);});

}
