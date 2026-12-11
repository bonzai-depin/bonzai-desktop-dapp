import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {prepareGrant,paymentCandidate} from '../src/services/company/grantPreparation.js';
import {grantDocumentScope,documentBelongsToGrant,currentGrantDocument} from '../src/services/company/grantDocuments.js';
// Which document a grant application may reuse (services/company/grantDocuments.js): the company's own identity and
// qualification for every application, a beneficiary's tax notice for that beneficiary, and anything else only for the
// application it was filed under. An installation's invoice never proves another installation's expense.
test('preparation reuses current company documents but never another beneficiary or draft',()=>{
 const dossier={id:'alice-1',beneficiary:'Alice',requiredDocumentTypes:['company_identity','tax_notice','invoice'],documentIds:[],ruleSource:'https://example.org',ruleVersion:'v1',eligibilityReviewedAt:1};
 const documents=[
  {id:'a',documentType:'company_identity'},
  {id:'t',documentType:'tax_notice',beneficiary:'Alice'},
  {id:'t-bob',documentType:'tax_notice',beneficiary:'Bob'},
  {id:'b',documentType:'invoice',beneficiary:'Bob',dossierId:'bob-1'},
  {id:'c',documentType:'invoice',beneficiary:'Alice',dossierId:'alice-1',draft:true},
  {id:'d',documentType:'invoice',beneficiary:'Alice',dossierId:'alice-1',validUntil:'2020-01-01'},
  {id:'e',documentType:'invoice',beneficiary:'Alice',dossierId:'alice-2'},
  {id:'f',documentType:'invoice',beneficiary:'Alice'},
 ];
 const result=prepareGrant(dossier,documents);
 assert.deepEqual(result.documentIds,['a','t'],'the company identity and her own tax notice, nothing of Bob');
 assert.deepEqual(result.missing,['invoice'],'a draft, an expired invoice, her other installation’s and one filed nowhere prove nothing here');
 assert.ok(result.blockers.includes('Some required documents are missing.'));
 // Her invoice, current and filed under this application, completes it.
 const complete=prepareGrant(dossier,[...documents,{id:'g',documentType:'invoice',beneficiary:'Alice',dossierId:'alice-1',validUntil:'2999-01-01'}]);
 assert.deepEqual(complete.documentIds,['a','t','g']);assert.deepEqual(complete.missing,[]);
 assert.deepEqual(complete.blockers,[],'nothing is missing, the rule is cited and eligibility was reviewed');
 // A company document filed under Bob stays Bob's: Alice's application does not take it.
 assert.deepEqual(prepareGrant({...dossier,requiredDocumentTypes:['company_identity']},[{id:'x',documentType:'company_identity',beneficiary:'Bob'}]).documentIds,[]);
});
// Review 37, item 13. A tax notice proves one household's income. Filed with no household named and under no
// application, it is nobody's: it was the one document type that could have been reused for whoever applied next.
test('a tax notice that names no household is nobody’s: it is filed under an application, and no application takes it',()=>{
 const dossier={id:'alice-1',beneficiary:'Alice',requiredDocumentTypes:['tax_notice']};
 const nameless={id:'n',documentType:'tax_notice'};
 assert.equal(grantDocumentScope(nameless),'application','the filing form asks for its application (companyGrants.js documentContext)');
 assert.equal(documentBelongsToGrant(nameless,dossier),false);
 assert.deepEqual(prepareGrant(dossier,[nameless]).documentIds,[],'Alice’s application does not take a notice that names no one');
 assert.deepEqual(prepareGrant(dossier,[nameless]).missing,['tax_notice']);
 for(const blank of ['',null,undefined]) assert.equal(grantDocumentScope({documentType:'tax_notice',beneficiary:blank}),'application',String(blank));
 // Named, it is that household's for each of its applications, and no other household's.
 const hers={id:'t',documentType:'tax_notice',beneficiary:'Alice'};
 assert.equal(grantDocumentScope(hers),'beneficiary');
 assert.deepEqual(prepareGrant(dossier,[nameless,hers]).documentIds,['t']);
 assert.deepEqual(prepareGrant({...dossier,id:'alice-2'},[hers]).documentIds,['t'],'her second application reuses her notice');
 assert.deepEqual(prepareGrant({...dossier,id:'bob-1',beneficiary:'Bob'},[nameless,hers]).documentIds,[]);
 // Filed under one application, it stays with that application.
 assert.equal(grantDocumentScope({...hers,dossierId:'alice-1'}),'application');
 assert.deepEqual(prepareGrant({...dossier,id:'alice-2'},[{...hers,dossierId:'alice-1'}]).documentIds,[]);
});
// A document is good through the last day written on it, on the clock of the device that prepares the application, and
// not one minute into the next day: an attestation expired yesterday must be asked for again before the file leaves.
test('a document is current through the last day it is valid, and no longer the day after',()=>{
 const dossier={id:'alice-1',beneficiary:'Alice',requiredDocumentTypes:['company_identity']};
 const kbis={id:'k',documentType:'company_identity',validUntil:'2026-03-31'};
 const at=(...parts)=>new Date(...parts).getTime();
 assert.equal(currentGrantDocument(kbis,dossier,at(2026,2,31,0,0,0)),true,'the morning of its last day');
 assert.equal(currentGrantDocument(kbis,dossier,at(2026,2,31,23,59,59)),true,'the last second of its last day');
 assert.equal(currentGrantDocument(kbis,dossier,at(2026,3,1,0,0,0)),false,'midnight: it has expired');
 assert.equal(currentGrantDocument(kbis,dossier,at(2026,3,1,23,59,59)),false,'the day after is not a day of grace');
 assert.deepEqual(prepareGrant(dossier,[kbis],at(2026,2,31,23,59,59)).documentIds,['k']);
 assert.deepEqual(prepareGrant(dossier,[kbis],at(2026,3,1,0,0,0)).missing,['company_identity']);
 assert.equal(currentGrantDocument({...kbis,validUntil:undefined},dossier,at(2999,0,1)),true,'a document with no end date does not expire');
 // The same on any device's clock, far east and far west of Greenwich, and across a change of hour.
 const code=`import {currentGrantDocument} from './src/services/company/grantDocuments.js';
  const d={id:'k',documentType:'company_identity',validUntil:process.argv[1]},x={id:'a',beneficiary:'A'},[y,m,day]=process.argv[1].split('-').map(Number);
  console.log([new Date(y,m-1,day,23,59,59),new Date(y,m-1,day+1,0,0,0)].map((t)=>currentGrantDocument(d,x,t.getTime())).join());`;
 for(const zone of ['Pacific/Auckland','America/Martinique','America/Los_Angeles','Pacific/Kiritimati','Europe/Paris'])
  for(const day of ['2026-03-31','2026-03-28','2026-10-24','2026-12-31']){
   const run=spawnSync(process.execPath,['--input-type=module','-e',code,day],{cwd:new URL('..',import.meta.url).pathname,env:{...process.env,TZ:zone},encoding:'utf8'});
   assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'true,false',`${zone} ${day}`);
  }
});
test('1000 distinct applications retain beneficiary boundaries during preparation',()=>{
 const docs=Array.from({length:1000},(_,i)=>({id:String(i),beneficiary:`b${i}`,dossierId:`d${i}`,documentType:'invoice'}));
 for(let i=0;i<1000;i++) assert.deepEqual(prepareGrant({id:`d${i}`,beneficiary:`b${i}`,requiredDocumentTypes:['invoice']},docs).documentIds,[String(i)]);
 // The same beneficiary with a second application: the first one's invoice does not follow.
 assert.deepEqual(prepareGrant({id:'d-second',beneficiary:'b7',requiredDocumentTypes:['invoice']},docs).documentIds,[]);
 // An application whose beneficiary is someone else's cannot take a document by naming its application.
 assert.deepEqual(prepareGrant({id:'d7',beneficiary:'b8',requiredDocumentTypes:['invoice']},docs).documentIds,[]);
});
test('payment matching requires a unique exact reference and refuses excess or ambiguous payments',()=>{
 const d={id:'1',stage:'awarded',applicationReference:'ABC',awardedCents:50000,receivedCents:10000};
 assert.equal(paymentCandidate([d],{id:'bank1',reference:'ABC',amountCents:40000}).id,'1');
 assert.equal(paymentCandidate([d],{id:'bank1',reference:'ABC',amountCents:40001}),null);
 assert.equal(paymentCandidate([d,{...d,id:'2'}],{id:'bank1',reference:'ABC',amountCents:1}),null);
 assert.equal(paymentCandidate([d],{id:'bank1',reference:'AB',amountCents:1}),null);
});
