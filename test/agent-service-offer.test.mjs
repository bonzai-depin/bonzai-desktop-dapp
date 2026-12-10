import test from 'node:test';
import assert from 'node:assert/strict';
import {ethers} from 'ethers';
import {serviceOffer,validateServiceOffer,verifyOfferPayment,serviceKnowledge,renderingOfferDraft} from '../src/services/agentServiceOffer.js';
import {measuredRendering} from '../src/shared/renderEstimate.js';
import {operationText} from '../src/i18n/operations.js';
import {readFileSync} from 'node:fs';
import {buildSmartAgentJobTerms,verifySmartAgentQuote} from '../src/services/smartAgentJobTerms.js';
import {createAgentServiceAssets} from '../src/main/agentServiceAssets.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const address='0x1111111111111111111111111111111111111111';
const asset={chainId:4663,collection:address,tokenId:'0',title:'Refrigeration handbook',kind:'text',digest:ethers.id('content'),use:'knowledge',license:'Use for this job; cite the source.'};
const offer=()=>serviceOffer({title:'Maintenance specialist',outcome:'A cited diagnosis',price:'10',assets:[asset]});
test('public offer contains only explicit asset references and rights; any changed terms change its commitment',()=>{
 const original=offer();assert.equal(validateServiceOffer(original),original);
 const clean=serviceOffer({...original,secret:'never',assets:[{...asset,path:'/private/company',text:'secret knowledge'}]});assert.equal(clean.hash,original.hash);assert.doesNotMatch(JSON.stringify(clean),/private|secret knowledge|never/);
 assert.throws(()=>validateServiceOffer({...original,secret:'leaked'}),/Invalid public/);
 for(const updated of [{...original,price:'20'},{...original,assets:[{...asset,license:'different'}]},{...original,assets:[{...asset,digest:ethers.id('new')}]}])assert.throws(()=>validateServiceOffer(updated),/changed/);
 assert.throws(()=>serviceOffer({...original,assets:[asset,asset]}),/each asset once/);
 assert.throws(()=>validateServiceOffer(original,{chainId:4663,capabilities:['workflow']}),/compatible/);
});
test('the reviewed price and version are enforced in funded terms; quote changes require a new review',()=>{
 const service=offer(),quote={serviceOffer:service,decimals:18,tokenAddress:address,worker:address,tokenId:'1',chainId:4663,escrow:address,arbitrator:address};
 const {terms}=buildSmartAgentJobTerms(quote,{title:'Diagnosis',outcome:'Explain failure',amount:'10',execution:{capability:'text',input:{prompt:'Diagnosis'}},executionPeer:'provider'});
 assert.equal(terms.serviceOffer.hash,service.hash);assert.equal(verifyOfferPayment(service,terms),undefined);
 assert.throws(()=>buildSmartAgentJobTerms(quote,{title:'Diagnosis',outcome:'Explain failure',amount:'10'}),/inputs for this service/);
 assert.throws(()=>buildSmartAgentJobTerms(quote,{title:'Diagnosis',outcome:'Explain failure',amount:'9.9',execution:{capability:'text',input:{prompt:'Diagnosis'}},executionPeer:'provider'}),/below/);
 assert.throws(()=>verifyOfferPayment(service,{...terms,serviceOffer:{...service,assets:[{...asset,use:'delivery'}]}}),/differs/);
 assert.throws(()=>verifySmartAgentQuote(quote,{...quote,serviceOffer:serviceOffer({...service,price:'12'})}),/package changed/);
});
test('knowledge retrieval is bounded, relevant and traceable without unrelated company memory',()=>{
 const retrieved=serviceKnowledge([{asset,text:'Compressor pressure readings.\n'.repeat(300)},{asset:{...asset,tokenId:'1',title:'Other'},text:'Unrelated content.\n'.repeat(300)}],'compressor pressure',4000);
 assert.ok(retrieved.text.length<=4000);assert.match(retrieved.text,/Compressor/);assert.equal(retrieved.citations.length,2);assert.doesNotMatch(retrieved.text,/Unrelated/);
});
test('asset originals are resolved from saved mint records, pinned by hash and never disclosed by inspection',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'agent-assets-'));
 try{
  const records=[{id:'t',contentType:'text',generationId:'source',chainId:4663,contractAddress:address,tokenId:'0'},{id:'m',contentType:'training',generationId:'model',chainId:4663,contractAddress:address,tokenId:'2'}];
  let text='Licensed private knowledge';let calls=[];
  await fs.mkdir(path.join(root,'model'));await fs.writeFile(path.join(root,'model','metadata.json'),JSON.stringify({filename:'model.gguf',base_model:'Qwen',type:'abliteration'}));await fs.writeFile(path.join(root,'model','model.gguf'),'GGUF-weights');
  const lib=createAgentServiceAssets({mints:()=>records,store:{get:()=>[{id:'source',question:'My domain',answer:{text}}]},trainedRoot:()=>root,outputRoots:()=>[root],blobs:{},chat:async(source,prompt)=>{calls.push({file:source.file,prompt});return 'Actual output';}});
  const ref=await lib.inspect('t');assert.doesNotMatch(JSON.stringify(ref),/Licensed private knowledge/);assert.equal((await lib.use({id:'t'},{...ref,use:'knowledge'})).text,text);
  text='changed';await assert.rejects(()=>lib.use({id:'t'},{...ref,use:'knowledge'}),/changed/);
  const model=await lib.inspect('m');assert.deepEqual(model.uses,['model','delivery']);assert.doesNotMatch(JSON.stringify(model),new RegExp(root));
  assert.equal((await lib.use({id:'m'},{...model,use:'model'},'Approved brief')).text,'Actual output');assert.equal(calls.length,1);assert.equal(calls[0].prompt,'Approved brief');
  await fs.writeFile(path.join(root,'model','alternate.gguf'),'GGUF-alternate');
  const multiModel=await lib.inspect('m');
  await fs.writeFile(path.join(root,'model','metadata.json'),JSON.stringify({filename:'alternate.gguf',base_model:'Qwen',type:'abliteration'}));
  await assert.rejects(()=>lib.use({id:'m'},{...multiModel,use:'model'},'brief'),/changed/);assert.equal(calls.length,1);
  await fs.writeFile(path.join(root,'model','model.gguf'),'GGUF-replaced');await assert.rejects(()=>lib.use({id:'m'},{...model,use:'model'},'brief'),/changed/);assert.equal(calls.length,1);
  await assert.rejects(()=>lib.inspect('../../private'),/unavailable/);
  records[1].generationId='../private';await assert.rejects(()=>lib.inspect('m'),/Invalid model/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('LoRAs are offered as explicitly licensed originals, not falsely advertised as standalone inference models',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'agent-adapter-'));try{
  await fs.mkdir(path.join(root,'adapter'));await fs.writeFile(path.join(root,'adapter','metadata.json'),'{}');await fs.writeFile(path.join(root,'adapter','adapter_model.safetensors'),'weights');await fs.writeFile(path.join(root,'adapter','adapter_config.json'),'{}');
  const lib=createAgentServiceAssets({mints:()=>[{id:'a',contentType:'training',generationId:'adapter',chainId:4663,contractAddress:address,tokenId:'3'}],trainedRoot:()=>root,store:{},blobs:{}});
  const ref=await lib.inspect('a');assert.equal(ref.kind,'lora');assert.deepEqual(ref.uses,['delivery']);await assert.rejects(()=>lib.use({id:'a'},{...ref,use:'model'},'brief'),/changed/);
  assert.deepEqual(await lib.use({id:'a'},{...ref,use:'delivery'}),{pipeline:'fineTune',meta:{modelId:'adapter',licensedOriginal:true}});
  await fs.symlink('/etc/hosts',path.join(root,'adapter','linked'));await assert.rejects(()=>lib.inspect('a'),/Linked/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('a rendering offer licenses no asset and states only the settings and the time per shot its device measured',()=>{
 const render=serviceOffer({title:'Shot rendering',outcome:'Up to twelve shots rendered at these settings, delivered in order',price:'12.5',assets:[],rendering:{settings:'512x288:240f:8s',secondsPerShot:95}});
 assert.deepEqual(render.rendering,{settings:'512x288:240f:8s',secondsPerShot:95});
 assert.equal(validateServiceOffer(render,{chainId:4663,capabilities:['video']}),render);
 assert.throws(()=>validateServiceOffer(render,{chainId:4663,capabilities:['video','image']}),/video rendering only/);
 assert.throws(()=>serviceOffer({...render,assets:[asset]}),/licenses no asset/);
 assert.throws(()=>serviceOffer({...render,rendering:{settings:'512x288:240f:8s',secondsPerShot:0}}),/measured on its device/);
 assert.throws(()=>serviceOffer({...render,rendering:{settings:'best quality',secondsPerShot:95}}),/measured on its device/);
 assert.equal(serviceOffer({...render,rendering:{...render.rendering,quality:'cinematic'}}).hash,render.hash,'no quality is claimed: a claimed one is dropped');
 assert.throws(()=>validateServiceOffer({...render,rendering:{...render.rendering,secondsPerShot:60}}),/changed/,'a faster claim changes the commitment');
 assert.throws(()=>serviceOffer({title:'Diagnosis',outcome:'A cited diagnosis',price:'10',assets:[]}),/at least one tokenized asset/,'any other offer still licenses an asset');
 assert.equal(offer().rendering,undefined,'an existing offer keeps its commitment');
});

// A buyer chooses a provider on the time per shot its offer states. That figure is worth something only
// if it is what the provider's device measured: the editor reads it from the timings kept here, at the
// moment of signing, and a provider renders for others only after accepting the model's terms itself.
test('a rendering offer is built from what this device measured, and only with the provider\'s own acceptance of the terms',()=>{
 const timings={'512x288:240f:8s':[90,95.2,100,'fast',-3],'512x512:124f:8s':[40],'best quality':[1],'512x288:124f:8s':[]};
 assert.deepEqual(measuredRendering(timings),[{settings:'512x288:240f:8s',secondsPerShot:96,measured:3},{settings:'512x512:124f:8s',secondsPerShot:40,measured:1}]);
 const draft=renderingOfferDraft({timings,settings:'512x288:240f:8s',accepted:true,title:'Shot rendering',outcome:'Shots in order',price:'12'});
 assert.deepEqual(draft.service.rendering,{settings:'512x288:240f:8s',secondsPerShot:96},'the median measured here, rounded up');
 assert.deepEqual(draft.capabilities,['video']);
 assert.deepEqual(draft.defaults,{video:{license_accepted:true}},'the acceptance lives in the provider\'s own rendering defaults');
 assert.equal(validateServiceOffer(serviceOffer(draft.service),{chainId:4663,capabilities:draft.capabilities}).rendering.secondsPerShot,96);
 assert.throws(()=>renderingOfferDraft({timings,settings:'512x288:124f:8s',accepted:true,title:'a',outcome:'b',price:'1'}),/on this device first/,'a time never measured here cannot be offered');
 assert.throws(()=>renderingOfferDraft({timings,settings:'512x288:240f:8s',accepted:false,title:'a',outcome:'b',price:'1'}),/Accept the MiniMax H3 terms/);
 // The editor offers rendering, signs it from the timings it reads again at that moment, and publishes the provider's defaults with it.
 const editor=readFileSync(new URL('../src/components/AgentServiceOfferEditor.vue',import.meta.url),'utf8');
 assert.match(editor,/value="rendering"/);
 assert.match(editor,/await loadTimings\(\);\s*const offer=renderingOfferDraft\(\{timings:renderTimings\.value/);
 assert.match(editor,/publishWorker\(.*?,offer\.capabilities,\[\],offer\.defaults,null,offer\.service\)/);
 // The buyer reads that figure as the provider's statement, in every language.
 const panel=readFileSync(new URL('../src/components/AgentWorkersPanel.vue',import.meta.url),'utf8');
 assert.match(panel,/renderingLabel\(worker\.grant\.offer\.rendering\)/);
 assert.match(panel,/renderingLabel\(selected\.grant\.offer\.rendering\)/);
 const stated='{seconds} s per shot, stated by the provider';
 const lines=['en','fr','es','ja','ko','ru','zh'].map(l=>operationText(stated,l,{seconds:96}));
 assert.equal(new Set(lines).size,7);
 assert.ok(lines.every(l=>l.includes('96')));
});

test('a provider writes an offer in their own language: every line of the offer dialog comes from the catalog in all seven', async () => {
  // The offer is what a buyer pays for; a provider who cannot read the dialog cannot tell what they sign.
  const {agentScreenMessages} = await import('../src/i18n/screen-agents.js');
  const source = readFileSync(new URL('../src/components/AgentServiceOfferEditor.vue', import.meta.url), 'utf8');
  assert.equal((source.match(/\$ui\(/g) || []).length, 0, 'no legacy phrase is left in the dialog');
  const keys = [...new Set([...source.matchAll(/'agentScreen\.([A-Za-z0-9]+)'/g)].map((m) => m[1]))];
  assert.ok(keys.length >= 45, `${keys.length} keys`);
  const en = agentScreenMessages.en.agentScreen;
  for (const key of keys) {
    assert.ok(en[key], `${key} has an English line`);
    for (const locale of ['zh', 'ko', 'ja', 'es', 'fr', 'ru']) {
      const line = agentScreenMessages[locale].agentScreen[key];
      assert.ok(line, `${locale} ${key}`);
      // Names (Proveedor, MiniMax H3) may match, a whole sentence may not.
      if (en[key].split(' ').length > 2) assert.notEqual(line, en[key], `${locale} ${key} is translated`);
    }
  }
  // The measured time is counted: one shot, or several.
  assert.match(en.offerMeasured, /\{count\} shot\|.*\{count\} shots/);
});
