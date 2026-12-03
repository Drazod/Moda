// Run with --e2e after BE fixture creation; Playwright is supplied from the host cache.
if(process.argv.includes('--e2e')) {
 const fs=require('fs'),assert=require('node:assert/strict');
 const f=JSON.parse(fs.readFileSync('/tmp/moda-receipt-e2e.json','utf8'));
 const {chromium}=require(process.env.MODA_PLAYWRIGHT_MODULE);
 (async()=>{
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1366,height:768}}),page=await context.newPage();
  page.setDefaultTimeout(20000);
  const log=[];
  try {
   await page.goto('https://moda-local-demo.vercel.app/login');
   await page.getByRole('textbox',{name:'email',exact:true}).fill(f.email);
   await page.getByRole('textbox',{name:'password',exact:true}).fill(f.password);
   await page.getByRole('button',{name:'Sign in',exact:true}).click();
   await page.waitForURL(url=>!url.pathname.includes('/login'));
   await page.goto('https://moda-local-demo.vercel.app/transactions');
   const open=async o=>{
    await page.getByRole('button',{name:`View Order #${o.id}`,exact:true}).click();
    const actions=page.locator('[aria-label="Order item actions"]');await actions.waitFor();
    const icons=await actions.locator(':scope > *').evaluateAll(els=>els.map(e=>({label:e.getAttribute('aria-label'),y:e.getBoundingClientRect().y})));
    assert.deepEqual(icons.map(i=>i.label),['Confirm receipt','Leave a review','Request refund','View product']);
    assert.ok(icons.every(i=>Math.abs(i.y-icons[0].y)<1),'Four actions must stay on one row');
   };
   const close=async()=>{await page.getByRole('button',{name:'Close order details',exact:true}).click();};
   const refundIds=new Map();
   const requestRefund=async o=>{
    await page.getByRole('button',{name:'Request refund',exact:true}).click();
    const geometry=await page.locator('input[name="quantity"]').evaluate(el=>{const label=document.querySelector('label[for="refund-quantity"]');const a=el.getBoundingClientRect(),b=label.getBoundingClientRect();return {width:a.width,right:a.x>b.right};});assert.ok(geometry.width<=110&&geometry.right);
    assert.equal(await page.getByRole('checkbox',{name:'Acknowledge return conditions'}).locator('..').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    await page.locator('input[name="quantity"]').fill('');
    await page.locator('input[name="quantity"]').fill('1');
    assert.equal(await page.locator('textarea[name="reason"]').evaluate(el=>getComputedStyle(el).resize),'none');
    await page.locator('textarea[name="reason"]').fill('Reason line\n'.repeat(80));
    assert.equal(await page.locator('textarea[name="reason"]').evaluate(el=>el.scrollHeight>el.clientHeight),true);
    await page.locator('textarea[name="reason"]').fill('E2E receipt acceptance — fixture only');
    for(const box of await page.getByRole('checkbox').all()) await box.check();
    const response=page.waitForResponse(r=>r.url().endsWith('/refund/request')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Submit Request',exact:true}).click();
    const created=await response;assert.equal(created.status(),201);const data=await created.json();assert.equal(data.refund.userId,f.userId);refundIds.set(o.id,data.refund.id);
    await page.getByText('Refund ID',{exact:true}).waitFor();
    await page.getByText('Refund requested',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Orders',exact:true}).click();
    await page.getByRole('button',{name:`View Order #${o.id}`,exact:true}).getByText('Awaiting Approval',{exact:true}).waitFor();
    await open(o);await page.waitForFunction(()=>document.querySelector('button[aria-label=\"Request refund\"]').disabled);await close();
   };
   for(const o of f.orders.filter(o=>['COD','VNPAY'].includes(o.flow))){
    await open(o);
    assert.equal(await page.locator('[aria-label="Order item actions"] > *').count(),4);
    assert.equal(await page.locator('[aria-label="Order item actions"] svg').evaluateAll(nodes=>nodes.every(n=>n.getAttribute('stroke-width')==='2.8')),true);
    assert.equal(await page.getByRole('button',{name:'Request refund',exact:true}).isDisabled(),true);
    assert.equal(await page.getByRole('button',{name:'Leave a review',exact:true}).isDisabled(),true);
    const label=o.flow==='COD'?'Received & Paid':'Received';
    await page.getByRole('button',{name:'Confirm receipt',exact:true}).click();
    await page.getByRole('dialog').last().getByText('Quantity: 1',{exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog').last().locator('p').count(),5);
    await page.getByRole('dialog').last().getByRole('button',{name:'Back',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Request refund',exact:true}).isDisabled(),true);
    await page.getByRole('button',{name:'Confirm receipt',exact:true}).click();
    const received=page.waitForResponse(r=>r.url().endsWith(`/shipping/${o.lineId}/received`));
    await page.getByRole('dialog').last().getByRole('button',{name:label,exact:true}).click();
    assert.equal((await received).status(),200);
    await page.getByRole('dialog').getByText('Completed',{exact:true}).waitFor();
    await page.getByText('Receipt confirmed',{exact:true}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('button[aria-label="Request refund"]').disabled);
    assert.equal(await page.getByRole('button',{name:'Leave a review',exact:true}).isEnabled(),true);
    assert.equal(await page.getByRole('button',{name:'Leave a review',exact:true}).evaluate(el=>getComputedStyle(el).color),'rgb(173, 82, 120)');
    await page.getByRole('button',{name:'Leave a review',exact:true}).click();
    assert.equal(await page.getByRole('heading',{name:'Write a Review',exact:true}).evaluate(el=>getComputedStyle(el).color),'rgb(81, 71, 135)');
    assert.equal(await page.getByRole('heading',{name:'Item Details',exact:true}).count(),0);
    await page.getByText(`Order: #${o.id}`,{exact:true}).waitFor();
    await page.getByRole('textbox',{name:'Your Review',exact:true}).fill('E2E verified delivery review');
    if(o.flow==='VNPAY'){
     await context.setOffline(true);await page.getByRole('button',{name:'Submit Review',exact:true}).click();
     await page.getByText('Failed to submit review',{exact:true}).waitFor();
     assert.equal(await page.getByRole('textbox',{name:'Your Review',exact:true}).inputValue(),'E2E verified delivery review');
     await context.setOffline(false);
    }
    const review=page.waitForResponse(r=>r.url().endsWith('/comments/submit')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Submit Review',exact:true}).click();assert.equal((await review).status(),201);
    await page.getByText('Write a Review',{exact:true}).waitFor({state:'hidden'});
    await page.getByText('Review submitted',{exact:true}).waitFor();
    await open(o);await page.waitForFunction(()=>document.querySelector('button[aria-label="Leave a review"]').disabled);
    await requestRefund(o);log.push(o.flow+': receipt, Completed/Paid, Review once, Refund request persisted and locked');
   }
   const pickup=f.orders.find(o=>o.flow==='PICKUP');await open(pickup);
   assert.equal(await page.getByRole('button',{name:'Request refund',exact:true}).isEnabled(),true);
   assert.equal(await page.getByRole('button',{name:'Leave a review',exact:true}).isDisabled(),true);
   assert.equal(await page.getByRole('button',{name:'Confirm receipt',exact:true}).isDisabled(),true);
   await page.getByRole('button',{name:'Request refund',exact:true}).click();
   assert.equal(await page.locator('input[name="quantity"]').isDisabled(),true);
   await page.locator('textarea[name="reason"]').fill('E2E Pickup before collection — fixture only');for(const box of await page.getByRole('checkbox').all()) await box.check();
   const response=page.waitForResponse(r=>r.url().endsWith('/refund/request')&&r.request().method()==='POST');await page.getByRole('button',{name:'Submit Request',exact:true}).click();assert.equal((await response).status(),201);
   await page.getByText('Refund ID',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Orders',exact:true}).click();await open(pickup);await page.waitForFunction(()=>document.querySelector('button[aria-label=\"Request refund\"]').disabled);await close();
   log.push('PICKUP: Awaiting Pickup refund available; no receipt/review; pending refund locked');
   const legacy=f.orders.find(o=>o.flow==='LEGACY_COD');await open(legacy);
   assert.equal(await page.locator('[aria-label="Order item actions"] > *').count(),4);
   assert.equal(await page.getByRole('button',{name:'Confirm receipt',exact:true}).isEnabled(),true);
   assert.equal(await page.getByRole('button',{name:'Request refund',exact:true}).isDisabled(),true);
   await page.getByRole('button',{name:'Confirm receipt',exact:true}).click();
   const legacyReceived=page.waitForResponse(r=>r.url().endsWith(`/shipping/${legacy.lineId}/received`));
   await page.getByRole('dialog').last().getByRole('button',{name:'Received & Paid',exact:true}).click();assert.equal((await legacyReceived).status(),200);
   await page.getByRole('dialog').getByText('Completed',{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Request refund',exact:true}).isDisabled(),true);await close();
   log.push('LEGACY_COD: 4 icons, real owner receipt allowed, historical Refund stays blocked');
   await page.reload();for(const o of f.orders){await open(o);await page.waitForFunction(()=>document.querySelector('button[aria-label=\"Request refund\"]').disabled);await close();}
   // Change only the fixture COD refund through the authenticated Admin API.
   const admin=JSON.parse(fs.readFileSync('/home/vinh/moda-backups/test-accounts/moda-admin.json','utf8'));
   const api='https://wannabe-universe-shifter.ngrok-free.dev';
   const login=await page.request.post(api+'/auth/login',{headers:{'ngrok-skip-browser-warning':'1'},data:{email:admin.email,password:admin.password}});
   assert.equal(login.status(),200);const auth=await login.json();const headers={Authorization:'Bearer '+auth.token,'ngrok-skip-browser-warning':'1'};
   const cod=f.orders.find(o=>o.flow==='COD'),refundId=refundIds.get(cod.id);assert.ok(refundId);
   for(const status of ['APPROVED','COMPLETED']){
    const result=await page.request.put(api+`/refund/admin/process/${refundId}`,{headers,data:{status,returnReceived:status==='COMPLETED',adminNote:'E2E fixture only'}});assert.equal(result.status(),200);
    await page.reload();const row=page.getByRole('button',{name:`View Order #${cod.id}`,exact:true});
    await row.getByText(status==='APPROVED'?'Approved':'1 item Refunded',{exact:true}).waitFor();
   }
   log.push('Fixture refund lifecycle: Awaiting Approval -> Approved -> Refunded shown in Orders Status');
   if(process.argv.includes('--check-existing')){
    const credentials=JSON.parse(fs.readFileSync('/home/vinh/moda-backups/test-accounts/moda-user.json','utf8'));
    const c=await browser.newContext({viewport:{width:1366,height:768}}),p=await c.newPage();
    await p.goto('https://moda-local-demo.vercel.app/login');
    await p.getByRole('textbox',{name:'email',exact:true}).fill(credentials.email);
    await p.getByRole('textbox',{name:'password',exact:true}).fill(credentials.password);
    await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(url=>!url.pathname.includes('/login'));
    await p.goto('https://moda-local-demo.vercel.app/transactions');await p.getByRole('button',{name:'View Order #24',exact:true}).click();
    assert.equal(await p.locator('[aria-label="Order item actions"] > *').count(),4);
    assert.equal(await p.getByRole('button',{name:'Confirm receipt',exact:true}).isDisabled(),true);
    assert.equal(await p.getByRole('button',{name:'Request refund',exact:true}).isDisabled(),true);
    assert.equal(await p.getByRole('dialog').locator('span').filter({hasText:/^Refunded$/}).evaluate(el=>getComputedStyle(el).color),'rgb(145, 63, 101)');
    await p.getByRole('button',{name:'Close order details',exact:true}).click();
    await p.getByRole('button',{name:'View Order #38',exact:true}).click();
    assert.equal(await p.locator('[aria-label="Order item actions"] > *').count(),4);
    await p.getByRole('button',{name:'Close order details',exact:true}).click();
    await p.getByRole('button',{name:'View Order #023',exact:true}).waitFor();
    await p.getByRole('button',{name:'Refunds',exact:true}).click();
    await p.locator('.history-refund-row').first().waitFor();
    assert.match(await p.locator('.history-refund-row').first().innerText(),/[A-Za-z]+, [0-9]+ [A-Za-z]+/);
    const columns=await p.locator('.history-refund-grid').evaluateAll(rows=>rows.slice(0,2).map(row=>Array.from(row.children).map(cell=>cell.getBoundingClientRect().x)));
    assert.equal(columns[0].length,6);assert.equal(columns[1].length,6);assert.ok(columns[0].every((x,i)=>Math.abs(x-columns[1][i])<1));
    const layout=await p.locator('.history-refund-grid').evaluateAll(rows=>({single:Array.from(rows[0].children).every(el=>el.clientHeight<=parseFloat(getComputedStyle(el).lineHeight)+1),gap:rows[1].getBoundingClientRect().top-rows[0].getBoundingClientRect().bottom}));assert.ok(layout.single&&layout.gap>=10);
    log.push('Local account read-only: #24 Refunded highlighted pink, #38 four actions; #023 and themed Refund history verified');
   }
   console.log(JSON.stringify({result:'PASS',url:page.url(),viewport:'1366x768',checks:log,persistence:'Reload preserved Review/Refund locks',gateway:'VNPay payment state is seeded fixture, no real gateway payment'}));
  }catch(e){console.error('Browser E2E failed:',e.stack);console.error(JSON.stringify(log));console.error((await page.locator('body').innerText()).slice(-4000));process.exitCode=1;}finally{await browser.close();}
 })();
}else{
// Compile the actual modal, stubbing only HTTP. No application/database writes.
const {buildSync}=require('esbuild');const fs=require('fs');const assert=require('node:assert/strict');const {test}=require('node:test');
const source=fs.readFileSync('src/components/dash/dashRfM/RefundDetailModal.jsx','utf8').replace("import axiosInstance from '../../../configs/axiosInstance';",`const axiosInstance={put:async(url,body)=>{globalThis.refundCalls?.push({url,body});return {data:{refund:{id:1,status:body.status}}};}};`);
if(process.argv.includes('--browser')){
 const entry=`import React from 'react';import {createRoot} from 'react-dom/client';${source.replace("import React, { useState } from 'react';","import { useState } from 'react';").replace('export default RefundDetailModal;','')}
 const root=createRoot(document.getElementById('root'));globalThis.refundCalls=[];globalThis.alert=()=>{};globalThis.renderRefund=(refund)=>root.render(<RefundDetailModal key={refund.id} refund={refund} onClose={()=>{}} onUpdate={()=>{globalThis.updated=true;}}/>);`;
 const result=buildSync({stdin:{contents:entry,resolveDir:process.cwd(),loader:'jsx'},bundle:true,minify:true,platform:'browser',write:false});
 fs.writeFileSync('/tmp/moda-refund-modal-browser.js',result.outputFiles[0].text);console.log('Browser harness ready');
}else{
 const code=buildSync({stdin:{contents:source,resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'node',format:'cjs',external:['react'],write:false}).outputFiles[0].text;
 const Module=require('module');const m=new Module(__filename,module);m.filename=__filename;m.paths=module.paths;m._compile(code,__filename);const Modal=m.exports.default;
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
 const html=(status,groupKey=null)=>renderToStaticMarkup(React.createElement(Modal,{refund:{id:1,status,groupKey,createdAt:'2026-11-27',updatedAt:'2026-11-27'},onClose(){},onUpdate(){}}));
 test('approved Ship renders real controlled return-inspection checkbox',()=>{const s=html('APPROVED');assert.match(s,/type="checkbox"/);assert.match(s,/returned goods have been received and inspected/);assert.match(s,/Complete Points settlement/);});
 test('Pickup completion needs no returned-shipment checkbox',()=>{assert.doesNotMatch(html('APPROVED','pickup-test'),/type="checkbox"/);});
 test('Awaiting Approval offers decisions, not completion',()=>{const s=html('AWAITING_APPROVAL');assert.match(s,/value="APPROVED"/);assert.match(s,/value="REJECTED"/);assert.doesNotMatch(s,/value="COMPLETED"/);});
 test('completed requests have no further completion choice',()=>{assert.doesNotMatch(html('COMPLETED'),/Complete Points settlement/);});
}

if (!process.argv.includes('--browser')) {
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
 const result=buildSync({entryPoints:['src/components/user/refundModal.jsx'],bundle:true,platform:'node',format:'cjs',external:['react'],write:false});
 const Module=require('module'),m=new Module(__filename,module);m.filename=__filename;m.paths=module.paths;m._compile(result.outputFiles[0].text,__filename);
 test('User refund respects explicit zero availability and disables submission',()=>{
  const html=renderToStaticMarkup(React.createElement(m.exports.default,{transaction:{id:1,availableForRefund:0,originalQuantity:3,refundedQuantity:0},onClose(){},onSubmit(){}}));
  assert.match(html,/Available for refund: 0/);assert.match(html,/No items available for refund/);assert.match(html,/<button[^>]*disabled=""[^>]*>No Items Available/);
 });
}

if (!process.argv.includes('--browser')) {
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
 const source=fs.readFileSync('src/components/user/orderDialog.jsx','utf8').replace("import axiosInstance from '../../configs/axiosInstance';",'const axiosInstance={post:async()=>({})};');
 const code=buildSync({stdin:{contents:source,resolveDir:process.cwd()+'/src/components/user',loader:'jsx'},bundle:true,platform:'node',format:'cjs',external:['react'],write:false}).outputFiles[0].text;
 const Module=require('module'),m=new Module(__filename,module);m.filename=__filename;m.paths=module.paths;m._compile(code,__filename);
 const html=method=>renderToStaticMarkup(React.createElement(m.exports.ReceiptConfirmation,{item:{method,transactionDetailId:1,clothesName:'Test shirt',size:'2XL',quantity:1},onClose(){},onConfirmed(){}}));
 test('COD confirmation clearly confirms receipt and payment',()=>{assert.match(html('COD'),/Received &amp; Paid/);assert.match(html('COD'),/paid the COD amount/);});
 test('VNPay confirmation only confirms receipt',()=>{assert.match(html('vnpay'),/>Received</);assert.doesNotMatch(html('vnpay'),/paid the COD amount/);});
 test('User actions trust backend eligibility and confirmation refreshes history',()=>{const page=fs.readFileSync('src/layouts/transactionHistoryPage.jsx','utf8');assert.match(page,/item.canRefund === true/);assert.match(page,/item.canConfirmReceipt === true/);assert.match(page,/setRefreshVersion\(v => v \+ 1\)/);});
 const dates=buildSync({entryPoints:['src/utils/deliveryStatus.js'],bundle:true,platform:'node',format:'cjs',write:false}).outputFiles[0].text;
 const dateModule=new Module(__filename,module);dateModule.filename=__filename;dateModule.paths=module.paths;dateModule._compile(dates,__filename);
 test('Refund date matches Orders and rolls over in GMT+7 independent of browser zone',()=>{
  assert.deepEqual(dateModule.exports.transactionDateTime('2026-12-02T18:00:00Z'),{date:'Thursday, 3 Dec',time:'1:00 am'});
  assert.deepEqual(dateModule.exports.transactionDateTime('invalid'),{date:'—',time:''});
 });

}

}
