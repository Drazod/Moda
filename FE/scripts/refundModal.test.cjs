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
