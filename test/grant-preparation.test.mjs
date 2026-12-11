import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareGrant,paymentCandidate} from '../src/services/company/grantPreparation.js';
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
