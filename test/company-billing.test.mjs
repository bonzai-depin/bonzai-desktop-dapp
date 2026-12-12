import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';import {createRequire} from 'node:module';import {build} from 'esbuild';
import {calculateInvoice,invoiceIssues} from '../src/services/company/billingDomain.js';
import {billingDocumentHtml} from '../src/services/company/billingDocuments.js';
const require=createRequire(import.meta.url);
// A line that gave no rate of tax was billed at 0 %: an agent's call, or a window's, that left the rate out made
// an invoice with no tax on it and nobody was told. A rate is said or the invoice is refused; only an explicit 0
// bills at 0 %. The refusal reaches the owner in their language.
test('an invoice line with no rate of tax is refused, and only an explicit zero bills at 0 %',async()=>{
 const line={description:'Service',quantity:1,unitCents:10000};
 assert.throws(()=>calculateInvoice({lines:[line]}),/Chaque ligne doit indiquer son taux de TVA\./);
 for(const none of [undefined,null,'','  '])assert.throws(()=>calculateInvoice({lines:[{...line,vatRate:none}]}),/taux de TVA/,String(none));
 // One line without a rate refuses the whole invoice, whatever the others say.
 assert.throws(()=>calculateInvoice({lines:[{...line,vatRate:20},line]}),/taux de TVA/);
 for(const zero of [0,'0']){const i=calculateInvoice({lines:[{...line,vatRate:zero}]});assert.deepEqual([i.subtotalCents,i.vatCents,i.totalCents,i.lines[0].vatRate],[10000,0,10000,0]);}
 assert.deepEqual([calculateInvoice({lines:[{...line,vatRate:20}]}).vatCents,calculateInvoice({lines:[{...line,vatRate:'5.5'}]}).vatCents],[2000,550]);
 const {billingText}=await import('../src/services/company/billingText.js'),{operationError}=await import('../src/i18n/operations.js');
 const refusal=new Error('Chaque ligne doit indiquer son taux de TVA.');
 assert.deepEqual([billingText(refusal.message,'fr'),billingText(refusal.message,'en'),operationError(refusal,'fr'),operationError(refusal,'en'),operationError(refusal,'es')],
  ['Chaque ligne doit indiquer son taux de TVA.','Every line must state its VAT rate.','Chaque ligne doit indiquer son taux de TVA.','Every line must state its VAT rate.','Cada línea debe indicar su tipo de IVA.']);
 for(const locale of ['zh','ko','ja','ru'])assert.ok(!/taux de TVA|VAT rate/.test(operationError(refusal,locale)),locale);
});
test('price revision uses separate notified index; deductions and advances retain exact cents',()=>{
 const i=calculateInvoice({lines:[{description:'Service',quantity:2,unitCents:10000,vatRate:20,deductionCents:1000,deductionReference:'OS-1'}],priceRevision:{enabled:true,indexName:'ICHT',baseIndex:100,currentIndex:110,notifiedAt:1,evidenceReference:'Notification'},advanceAppliedCents:5000,advanceReference:'Paid advance'});
 assert.equal(i.coefficient,1.085);assert.equal(i.subtotalCents,20700);assert.equal(i.vatCents,4140);assert.equal(i.totalCents,24840);assert.equal(i.amountDueCents,19840);
 assert.throws(()=>calculateInvoice({lines:[{description:'Bad',quantity:1,unitCents:100,vatRate:20,deductionCents:200,deductionReference:'x'}]}),/dépasse/);
 assert.throws(()=>calculateInvoice({lines:[{description:'Bad',unitCents:1.5,vatRate:20}]}),/centimes/);
 const html=billingDocumentHtml({...i,id:'x',status:'draft',lines:[{...i.lines[0],description:'<script>bad</script>'}]},{});assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('Brouillon'));assert.ok(!html.includes('<script>'));
});
test('period and service acceptance checks block premature validation',()=>{
 const issues=invoiceIssues({kind:'forfait',periodStart:Date.UTC(2026,0,2),periodEnd:Date.UTC(2026,0,31),lines:[{subtotalCents:100}],workOrderIds:['missing']},{cadence:'monthly'},[]);
 assert.ok(issues.some(i=>i.includes('complets')));assert.ok(issues.some(i=>i.includes('Service fait')));assert.ok(issues.some(i=>i.includes('montants HT')));
});
test('production SQLite billing lifecycle',async()=>{
 const folder=fs.mkdtempSync(path.join(process.cwd(),'.company-tests-billing-')),data=fs.mkdtempSync(path.join(os.tmpdir(),'bonzai-billing-'));
 try{const outfile=path.join(folder,'billing.mjs');await build({entryPoints:['test/fixtures/company/billing.js'],outfile,bundle:true,format:'esm',platform:'node',packages:'external',logLevel:'silent',plugins:[{name:'isolation',setup(b){b.onResolve({filter:/connection\.js$/},a=>a.importer.includes('/src/main/')?{path:path.resolve('test/fixtures/company/connection.js')}:null);b.onResolve({filter:/^electron$/},()=>({path:'electron',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`export const app={getPath:()=>${JSON.stringify(data)}}`,loader:'js'}));}}]});const result=spawnSync(require('electron'),[outfile],{encoding:'utf8',timeout:30000,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});assert.equal(result.status,0,result.stdout+'\n'+result.stderr);console.log(result.stdout.trim());}
 finally{fs.rmSync(folder,{recursive:true,force:true});fs.rmSync(data,{recursive:true,force:true});}
});
