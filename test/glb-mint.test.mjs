import { confirmedReceipt } from '../src/services/transactionReceipt.js';
import {portableKind,portableManifest,portablePlayUri,sha256Hex,webPlayPageUrl,webPlayUrl} from '../src/services/portableAsset.js';
import {fetchPermanent} from '../src/services/ipfsGateways.js';
import {buildAudioPlayer,buildVideoPlayer} from '../src/services/nftMediaPlayer.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ethers as realEthers } from 'ethers';
import {mintLicenseStatus,resolveMintMediaBytes,validateMintFormat} from '../src/services/mintValidation.js';
import { uploadGLBArtifact } from '../src/components/gen3d/glbExport.js';
let confirmationFails=false, stopAtMetadata=true;
let exportFails=false, uploadFails=false, requests=[], metadata=null, switches=0, built=[];
const bytes=new Uint8Array(20), header=new DataView(bytes.buffer);
header.setUint32(0,0x46546c67,true);header.setUint32(4,2,true);header.setUint32(8,20,true);
const mocks={
 confirmedReceipt,portableKind,portableManifest,sha256Hex,webPlayPageUrl,webPlayUrl,fetchPermanent,buildAudioPlayer,buildVideoPlayer,
 mintLicenseStatus,resolveMintMediaBytes,validateMintFormat,
 // The cover is drawn on a canvas in the app; here it is any picture.
 renderNFTCover:async()=>new Uint8Array([137,80,78,71]),
 getSigner:async()=>({getAddress:async()=> '0x0000000000000000000000000000000000000001'}),
 markAsMinted:async()=>{throw new Error('Local disk unavailable');},
 ethers:{...realEthers,Contract:class {
   async getCollection(){return '0x0000000000000000000000000000000000000002';}
   async mintFees(){return 1n;}
   async mint(){return {hash:'0xsubmitted',wait:async()=>{if(confirmationFails)throw new Error('RPC timeout');return {hash:'0xconfirmed',status:1,logs:[{}]};}};}
   interface={parseLog:()=>({name:'ContentMinted',args:{tokenId:7n}})};
 },BrowserProvider:class{async getSigner(){return {address:'0x0000000000000000000000000000000000000001'};}}},
 // The record is built off screen in the app; here it yields a model and a page the size of nothing.
 buildPortableAsset:async({code,kind})=>{assert.equal(code,'selected-history-source');if(exportFails)throw new Error('Export failed');built.push(kind);
  return {glb:bytes,facts:{bytes:20,meshes:1,materials:1,textures:0,animations:0,extensions:[],selfContained:true},page:new TextEncoder().encode('<!doctype html><title>3D test</title>'),pageName:'3d-test.html',parts:{scans:0,paintings:0,track:false},kind:portableKind(kind),engine:'three.js r182'};},uploadGLBArtifact,
 storageService:{disconnect(){},async initStorage(){},async uploadContent(args){requests.push(args);if(uploadFails)throw new Error('GLB upload failed');return {url:`ipfs://file-${requests.length}`,gatewayUrl:`https://gateway/file-${requests.length}`,transactionId:`file-${requests.length}`};},async uploadMetadata(value){metadata=value;if(stopAtMetadata)throw new Error('Stop before transaction');return {url:'ipfs://metadata',gatewayUrl:'https://gateway/metadata'};}},
 checkAllLevels:async()=>{},canMintContentType:()=>({canMint:true}),switchNetwork:async()=>{switches++;},getEip1193Provider:()=>({}),
 mintStore:{state:{network:'test'},activeMintNetwork:{value:{label:'test'}}},CONFIG:{networks:{configured:{explorer:'https://explorer.test'}},treasury:{address:'test'},contentNFT:{economy:{factoryAddress:'0x0000000000000000000000000000000000000003'}}},ECONOMY_NETWORK_KEY:'configured',
 buildBonzaiUtilitySnapshot:()=>({}),buildContributionManifest:()=>({}),CONTENT_TYPE_MAP:{object:4,image:1,audio:2,video:3,text:0,training:5},COLLECTIBLES_CLONE_ABI:[],
};
globalThis.__glbMintMocks=mocks;
let source=await readFile(new URL('../src/services/contentNFT.service.js',import.meta.url),'utf8');
source=source.replace(/^import[\s\S]*?from ['"][^'"]+['"];\s*$/gm,'');
source=source.replace("const { MODEL_REQUIREMENTS } = await import('../skills/flagship.js');",'const MODEL_REQUIREMENTS = {};');
{const fetched="      const { buildPortableAsset } = await import('./portableAsset.service.js');\n";assert.equal(source.split(fetched).length,2,'the 3D exporter is fetched once, at the 3D mint');source=source.replace(fetched,'');}
source=source.replaceAll('console.warn(', 'silentLog(').replaceAll('console.error(', 'silentLog(');
source=`const silentLog=()=>{};const {${Object.keys(mocks).join(',')}}=globalThis.__glbMintMocks;\nconst brandTextUrl='',brandImageUrl='',brandAudioUrl='',brandVideoUrl='',brand3DUrl='',logoUrl='';\n`+source;
const {mintContent}=await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const args={content:'selected-history-source',contentType:'application/javascript',inferenceType:'object',generation:{threeCode:'selected-history-source',type:'bonzai-object',model:'test',license:'MIT'},title:'3D test'};
test('3D mint uploads the model, the source and the playable page, and names each by an address that cannot change',async()=>{
 const result=await mintContent(args);
 assert.equal(result.success,false);assert.match(result.error,/Stop before transaction/);
 assert.deepEqual(requests.slice(0,3).map(r=>r.contentType),['model/gltf-binary','application/javascript','text/html'],'the three files go up before anything else');
 assert.equal(metadata.animation_url,'ipfs://file-1','an object is shown by its model');
 assert.deepEqual(metadata.properties.files.map(f=>[f.role,f.type,f.uri]),[['model','model/gltf-binary','ipfs://file-1'],['source','application/javascript','ipfs://file-2'],['play','text/html','ipfs://file-3']]);
 assert.equal(metadata.properties.interactive_viewer,'ipfs://file-3');
 assert.equal(metadata.properties.provenance.threeCode,'selected-history-source');
 // An owner checks any copy against the token, and finds out what each file is for without BonzAI.
 for(const file of metadata.properties.files){assert.match(file.sha256,/^[0-9a-f]{64}$/);assert.ok(file.size>0);}
 assert.equal(metadata.properties.files[0].sha256,await sha256Hex(bytes));
 assert.equal(metadata.properties.files[1].sha256,await sha256Hex(new TextEncoder().encode('selected-history-source')));
 const portable=metadata.properties.portable;
 assert.equal(portable.version,1);assert.equal(portable.kind,'object');assert.equal(portable.source.engine,'three.js r182');
 assert.match(portable.use.join(' '),/Blender, Unity, Unreal Engine, Godot/);assert.match(portable.use.join(' '),/no server and no account/);
 assert.equal(portable.holderUse.granted,true);assert.match(portable.holderUse.terms,/any application/);
 assert.equal(portablePlayUri(metadata),'ipfs://file-3','a site finds the page to open');
 assert.doesNotMatch(JSON.stringify(metadata.properties.files),/https?:/,'no file hangs on one gateway');
});
test('a 3D token names the page where anyone plays it, and a minted one is given its address on bonzai.sh',()=>{
 assert.equal(webPlayPageUrl('ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'),'https://bonzai.sh/play?page=bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi');
 assert.equal(webPlayPageUrl('ipfs://x" onload="'),null);assert.equal(webPlayPageUrl('https://example.com/page'),null);
 assert.equal(webPlayUrl({chainId:4663,contractAddress:'0x00000000000000000000000000000000000000a1',tokenId:'7'}),'https://bonzai.sh/play/4663/0x00000000000000000000000000000000000000a1/7');
 assert.equal(webPlayUrl({chainId:4663,contractAddress:'not-an-address',tokenId:'7'}),null);assert.equal(webPlayUrl({}),null);
});
test('a level and a game are shown by the page that plays them, and the creator decides what an owner may do',async()=>{
 for(const kind of ['level','game']) {
  requests=[];metadata=null;built=[];
  await mintContent({...args,generation:{...args.generation,assetKind:kind,type:`bonzai-${kind}`},marketplacePolicy:{holderUse:false}});
  assert.deepEqual(built,[kind]);
  assert.equal(metadata.properties.portable.kind,kind);
  assert.equal(metadata.animation_url,'ipfs://file-3',`a ${kind} opens as its playable page`);
  assert.equal(metadata.properties.model.uri,'ipfs://file-1','and still carries its model');
  assert.deepEqual(metadata.properties.portable.holderUse,{granted:false});
  assert.ok(metadata.attributes.some(a=>a.trait_type==='Portable'));
 }
});
test('failed GLB preparation or upload cannot reach collectible metadata or minting',async()=>{
 requests=[];metadata=null;switches=0;exportFails=true;
 const local=await mintContent(args);assert.match(local.error,/Export failed/);assert.equal(switches,0);assert.equal(requests.length,0);
 exportFails=false;uploadFails=true;
 const remote=await mintContent(args);assert.match(remote.error,/GLB upload failed/);assert.equal(requests.length,1);assert.equal(metadata,null);
});
test('license restrictions stop all uploads and wallet requests',async()=>{
 requests=[];switches=0;exportFails=false;uploadFails=false;
 for(const generation of [{license:'CC-BY-NC-4.0'},{model:'flux-klein'},{}]) {
  const result=await mintContent({...args,generation});assert.equal(result.success,false);
 }
 assert.equal(requests.length,0);assert.equal(switches,0);
});
test('text is never silently decoded as base64 and metadata retains original settings',async()=>{
 requests=[];metadata=null;
 await mintContent({...args,inferenceType:'text',contentType:'text/plain',content:'YWJj',generation:{model:'original',license:'MIT',parameters:{seed:0,width:512},metadata:{subject:'original'}}});
 assert.equal(new TextDecoder().decode(requests[0].data),'YWJj');
 assert.equal(metadata.properties.provenance.inspector.seed,0);
 assert.equal(metadata.properties.provenance.inspector.outputText,'YWJj');
 assert.equal(metadata.properties.generationMetadata.subject,'original');
 assert.equal(metadata.properties.files[0].type,'text/plain');
 assert.equal(metadata.properties.files[0].sha256,await sha256Hex(new TextEncoder().encode('YWJj')));
});
test('image, audio, video and model manifests attach the selected original file',async()=>{
 for(const [inferenceType,contentType] of [['image','image/png'],['audio','audio/wav'],['video','video/mp4'],['training','application/json']]) {
  requests=[];metadata=null;
  const content=inferenceType==='training'?'{}':new Uint8Array([1,2,3,4]);
  await mintContent({...args,inferenceType,contentType,content,generation:{license:'MIT',model:'recorded',parameters:{seed:0}}});
  assert.equal(requests[0].contentType,contentType);
  assert.deepEqual(requests[0].data,inferenceType==='training'?new TextEncoder().encode('{}'):content);
  assert.equal(metadata.properties.files[0].type,contentType);
  assert.equal(metadata.properties.provenance.inspector.model,'recorded');
  if(['audio','video'].includes(inferenceType)) {
   // The player that marketplaces open names the file by its content address and can ask any gateway for it.
   const player=new TextDecoder().decode(requests.find(r=>r.contentType==='text/html').data);
   assert.match(player,/data-ipfs="file-1"/);assert.match(player,/dweb\.link/);assert.doesNotMatch(player,/https:\/\/gateway\/file-1/,'not the one gateway the upload answered from');
   assert.equal(metadata.animation_url,metadata.properties.files.find(f=>f.role==='play').uri);
  }
 }
});

test('confirmed mint survives local persistence failure and uncertain confirmation forbids blind retry',async()=>{
 stopAtMetadata=false;requests=[];
 const result=await mintContent({...args,inferenceId:'saved-record'});
 assert.equal(result.success,true);assert.equal(result.inferenceId,'saved-record');assert.equal(result.tokenId,'7');
 assert.match(result.localRecordWarning,/confirmed onchain/);
 confirmationFails=true;
 const uncertain=await mintContent(args);
 assert.equal(uncertain.success,false);assert.equal(uncertain.confirmationPending,true);assert.equal(uncertain.transactionHash,'0xsubmitted');
});

test('missing mint configuration stops before uploading or requesting a wallet signature', async()=>{
 const original=mocks.CONFIG.contentNFT.economy.factoryAddress;
 try { mocks.CONFIG.contentNFT.economy.factoryAddress=null;requests=[];const result=await mintContent(args);assert.equal(result.success,false);assert.match(result.error,/not configured/);assert.equal(requests.length,0); }
 finally {mocks.CONFIG.contentNFT.economy.factoryAddress=original;}
});
test('a changed signing account cannot mint previously reviewed attribution', async()=>{
 // Simulate the account reviewed for attribution differing from the final signer.
 const originalGetAddress=mocks.ethers.BrowserProvider.prototype.getSigner;
 try {
  mocks.ethers.BrowserProvider.prototype.getSigner=async()=>({address:'0x0000000000000000000000000000000000000099'});
  stopAtMetadata=false;confirmationFails=false;exportFails=false;uploadFails=false;
  const result=await mintContent(args);assert.equal(result.success,false);assert.match(result.error,/Wallet changed/);
 } finally {mocks.ethers.BrowserProvider.prototype.getSigner=originalGetAddress;}
});
