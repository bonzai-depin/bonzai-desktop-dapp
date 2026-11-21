import * as companies from '../db/repos/companies.js';
import * as billing from '../db/repos/companyBilling.js';
import * as distribution from '../db/repos/distribution.js';
// Demonstrations can no longer be started. A rehearsal already stored on this computer stays readable.
// Also populate deliverables for rehearsals created before the guided workspace.
export function ensureDemoDeliverables(id) {
 const charter=companies.getById(id);
 if(!charter?.demoRun) throw new Error('Not a demonstration workspace.');
 const result=charter.demoResult;
 if(!result) return charter;
 const existing=distribution.listCatalog(id);
 const invoice=result.kind==='billing' && result.recordId ? billing.snapshot(id).invoices.find(row=>row.id===result.recordId) : null;
 if(invoice?.document?.blobId && !existing.some(row=>row.meta?.demoInvoicePdf)) {
  distribution.publish(id,{pipeline:'document',role:'owner',blobId:invoice.document.blobId,blobExt:'pdf',
    prompt:'DEMO invoice PDF',meta:{title:'DEMO invoice PDF',demoInvoicePdf:true,demoRun:true}});
 }
 for(const [index,step] of result.steps.entries()) {
  if(existing.some(row=>row.meta?.demoStep===index)) continue;
  distribution.publish(id,{pipeline:'text',role:'owner',prompt:step.label,
   payload:['# '+step.label,'','Demonstration — fictional records and simulated external actions.','',
    'Status: '+step.status,step.error || '',step.evidence ? '\n```json\n'+JSON.stringify(step.evidence,null,2)+'\n```' : 'See the operational record for this step.'].join('\n'),
   meta:{title:step.label,demoStep:index,demoRun:true,payloadEncoding:'text'}});
 }
 return charter;
}
