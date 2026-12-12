import * as gmaoNotices from "../db/repos/gmaoNotices.js";
import * as gmaoAutomation from "../db/repos/gmaoAutomation.js";
import * as gmaoBrief from "../db/repos/gmaoBrief.js";
import * as gmaoActions from "../db/repos/gmaoActions.js";
import * as gmaoWeek from "../db/repos/gmaoWeek.js";
import * as gmaoDuty from "../db/repos/gmaoDuty.js";
import * as gmaoCalendar from "../db/repos/gmaoCalendar.js";
import * as gmaoAvailability from "../db/repos/gmaoAvailability.js";
import * as gmaoClientReports from "../db/repos/gmaoClientReports.js";
import { readWorkbookNow } from "../gmao/readWorkbook.js";
import { importBatch } from '../gmao/importBatch.js';
import * as gmaoCasework from '../db/repos/gmaoCasework.js';
import * as teamBrief from '../db/repos/teamBrief.js';
import * as companyRegister from '../db/repos/companyRegister.js';
import { registerOf } from '../db/repos/actionConsequences.js';
import * as workFound from '../db/repos/workFound.js';
import * as teamStanding from '../db/repos/teamStanding.js';
import * as teamMarket from '../db/repos/teamMarket.js';
import * as companySales from '../db/repos/companySales.js';
import * as companyIntake from '../db/repos/companyIntake.js';
import { registerWorkspaceIpc } from '../workspace/ipc.js';
import * as companyWorkspace from '../db/repos/companyWorkspace.js';
import * as companyGrants from '../db/repos/companyGrants.js';
import * as companyTenders from '../db/repos/companyTenders.js';
import { createTenderWorkspace } from '../connectors/publicTenders.js';
import { createCompanyBrowser } from '../companyBrowser.js';
import path from 'node:path';
import {get} from '../db/connection.js';
import * as recordOperations from '../db/repos/recordOperations.js';
import {createRecordDelivery} from '../gmao/recordDelivery.js';
import * as teamRepo from "../db/repos/teamCommunication.js";
import * as teamDossiers from "../db/repos/teamDossiers.js";
/**
 * BonzAI data-layer IPC bridge.
 *
 * One handler per (table, op). The renderer-side service modules
 * (auditLog.js, goals.js, etc.) become thin pass-throughs to these.
 *
 * Conventions:
 *   - Channel name: "db:<table>:<op>"
 *   - Handlers throw on schema/db errors; caller's try/catch surfaces
 *     them in the live feed via _friendlyError
 *   - Mutations broadcast a "db:<table>:changed" event to all renderers
 *     so multi-window setups (future) and the store's onChange wiring
 *     pick up updates without polling
 */

import { ipcMain as electronIpcMain, BrowserWindow, dialog } from "electron";
import * as auditRepo from "../db/repos/audit.js";
import * as generationsRepo from "../db/repos/generations.js";
import * as blobsRepo from "../db/repos/blobs.js";
import * as blobStore from "../db/blobs.js";
import * as companiesRepo from "../db/repos/companies.js";
import * as goalsRepo from "../db/repos/goals.js";
import * as issuesRepo from "../db/repos/issues.js";
import * as schedulesRepo from "../db/repos/schedules.js";
import * as gmaoOps from "../db/repos/gmaoOperations.js";
import { printLocalPdf } from "../gmao/pdf.js";
import { reportHtml } from "../../shared/interventionReport.js";
import { createDeliveryService } from "../gmao/delivery.js";
import { createCalendarService } from "../gmao/calendar.js";
import * as gmaoRepo from "../db/repos/gmao.js";
import * as gmaoClientPortal from "../db/repos/gmaoClientPortal.js";
import * as companyAccounting from "../db/repos/companyAccounting.js";
import * as gmaoClientLinks from "../db/repos/gmaoClientLinks.js";
import { createClientPortal } from "../gmao/clientPortalServer.js";
import * as agentConnector from "../db/repos/agentConnector.js";
import { createAgentConnectorServer } from "../agentConnectorServer.js";
import * as gmaoTechnicianLinks from "../db/repos/gmaoTechnicianLinks.js";
import * as gmaoManuals from "../db/repos/gmaoManuals.js";
import * as gmaoFirstRun from "../db/repos/gmaoFirstRun.js";
import * as gmaoFluidForms from "../db/repos/gmaoFluidForms.js";
import * as gmaoAttestations from "../db/repos/gmaoAttestations.js";
import * as gmaoRegulated from "../db/repos/gmaoRegulated.js";
import * as gmaoQuoteDrafts from "../db/repos/gmaoQuoteDrafts.js";
import * as gmaoQuoteApprovals from "../db/repos/gmaoQuoteApprovals.js";
import * as treasuryRepo from "../db/repos/treasury.js";
import * as approvalsRepo from "../db/repos/approvals.js";
import * as distributionRepo from "../db/repos/distribution.js";
import * as connectorsRepo from "../db/repos/connectors.js";
import * as companionsRepo from "../db/repos/companions.js";
import * as roleplayRepo from "../db/repos/roleplay.js";
import { importRoleplayFromSessions } from "../db/import-from-store.js";
import fs from "node:fs";
import * as embeddingsRepo from "../db/repos/embeddings.js";
import * as embedWorker from "../db/embed-worker.js";
import * as embedBackfill from "../db/embed-backfill.js";
import * as embedAdapter from "../db/embed-adapter-llamacpp.js";
import * as skillsRepo from "../db/repos/skills.js";
import * as socialRepo from "../db/repos/social.js";
import * as web3Repo from "../db/repos/web3.js";
import * as memoryRepo from "../db/repos/memory.js";
import * as jobsRepo from "../db/repos/jobs.js";
import * as companyPortabilityRepo from "../db/repos/companyPortability.js";
import * as automationRepo from "../db/repos/automation.js";
import * as companyBillingRepo from '../db/repos/companyBilling.js';
import * as maintenanceRepo from '../db/repos/gmaoMaintenance.js';
import * as purchasingRepo from '../db/repos/purchasing.js';
import { COMPANY_OPERATIONS } from '../../shared/companyOperations.js';
import crypto from 'node:crypto';
import { createChorusBilling } from '../connectors/chorusBilling.js';

/**
 * Send a "table changed" event to every active renderer. The store's
 * audit-onChange listener subscribes to this and re-fetches.
 */
function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

/** Register every IPC handler. Called once from main.js after DB open. */
export function registerDbIpc({ connectorRequest, readConnectorCredential, ownerAttention, morningDigest, readProduction } = {}) {
  // A market proposal is held to the production as rendered here: its journal is in the app's store.
  teamMarket.readProductions(readProduction);
  registerWorkspaceIpc();
  const ipcMain = electronIpcMain;

  purchasingRepo.configureDelivery(connectorRequest);
  recordOperations.recoverMessages();
  const recordDelivery = createRecordDelivery({request:connectorRequest,printPdf:printLocalPdf});
  const reminderTimer = setInterval(() => {
    for (const row of get().db.prepare("SELECT id FROM companies WHERE status='active'").all()) {
      try {
        if (companyGrants.runReminders(row.id).length) { broadcast('db:companyGrants:changed',{companyId:row.id}); broadcast('db:issues:changed',{companyId:row.id}); }
        if (companyTenders.runReminders(row.id).length) { broadcast('db:companyTenders:changed',{companyId:row.id}); broadcast('db:issues:changed',{companyId:row.id}); }
        if (recordOperations.runReminders(row.id).length) {
          broadcast('db:recordOperations:changed',{companyId:row.id});
          broadcast('db:issues:changed',{companyId:row.id});
        }
      } catch (error) { console.warn('[records] Reminder preparation failed:', error.message); }
      // Recurring work and deadlines are checked here so they do not depend on an open team view.
      try {
        const due = schedulesRepo.runDue(row.id);
        if (due.created.length || due.skipped.length) { broadcast('db:schedules:changed',{companyId:row.id}); broadcast('db:audit:changed',{companyId:row.id}); }
        if (due.created.length) broadcast('db:issues:changed',{companyId:row.id});
        if (goalsRepo.markOverdue(row.id).length) { broadcast('db:goals:changed',{companyId:row.id}); broadcast('db:audit:changed',{companyId:row.id}); }
      } catch (error) { console.warn('[schedules] Scheduled work check failed:', error.message); }
    }
    // Tell the owner, outside the window, what is waiting on them (after this pass's new work).
    try { ownerAttention?.(get().db); } catch (error) { console.warn('[attention] Owner notification check failed:', error.message); }
  }, 60000);
  reminderTimer.unref();
  const chorusAction = createChorusBilling({billing:companyBillingRepo,connectors:connectorsRepo,blobs:blobStore,readCredential:readConnectorCredential});
  ipcMain.handle('db:companyBilling:chorusAction', async (_event, companyId, id, input) => {
    try {
      return await chorusAction(companyId, id, input);
    } finally {
      // An uncertain provider response may still have saved a pending journal.
      broadcast('db:companyBilling:changed', {companyId});
      broadcast('db:audit:changed', {companyId});
    }
  });
  const browser = createCompanyBrowser({BrowserWindow,dialog,assertCompany:companyGrants.assertCompany,record:(...args)=>{const value=companyGrants.persist(...args);broadcast('db:companyGrants:changed',{companyId:args[0]});return value;},
    context: (companyId,id) => companyGrants.recordById(companyId,'dossier',id),
    capture: async (companyId,dossierId,file,label) => {
      const dossier=companyGrants.recordById(companyId,'dossier',dossierId);
      const ext=path.extname(file).slice(1).toLowerCase();
      if (!['pdf','png','jpg','jpeg','txt','csv'].includes(ext) || (await fs.promises.stat(file)).size>30*1024*1024) throw new Error('Downloaded file could not be attached. Use a PDF, image or text file under 30 MB.');
      const blob=blobStore.write(await fs.promises.readFile(file),ext,{source:'company-grant-portal',sourceId:companyId});
      const doc=companyGrants.persist(companyId,'document',{label,documentType:'notice',dossierId,beneficiary:dossier.beneficiary,blob_id:blob.id,ext});
      const current=companyGrants.recordById(companyId,'dossier',dossierId);
      companyGrants.persist(companyId,'dossier',{...current,revision:current.revision+1,documentIds:[...new Set([...(current.documentIds||[]),doc.id])]},dossierId);
      broadcast('db:companyGrants:changed',{companyId});
      return doc.id;
    },
    document: (companyId,id,dossierId) => {
      if (!dossierId) throw new Error('Open the portal from an application before uploading documents.');
      const doc=companyGrants.portalPackage(companyId,{id:dossierId}).documents.find(d=>d.id===id);
      if(!doc || !/^[a-f0-9]{64}$/.test(doc.blob_id) || !/^[a-z0-9]{1,10}$/.test(doc.ext)) throw new Error('Document not found in this team.');
      return {...doc,path:blobStore.blobPath(doc.blob_id,doc.ext)};
    }
  });
  const grants = {...companyGrants,
    readDocument: async (companyId,input={}) => {
      const doc=companyGrants.snapshot(companyId).documents.find(d=>d.id===input.id);
      if(!doc || !/^[a-f0-9]{64}$/.test(doc.blob_id) || !/^[a-z0-9]{1,10}$/.test(doc.ext)) throw new Error('Document not found in this team.');
      return {...doc,base64:(await fs.promises.readFile(blobStore.blobPath(doc.blob_id,doc.ext))).toString('base64')};
    },
    draftDocument: (companyId,input={}) => {
      companyGrants.assertCompany(companyId);
      const context=companyGrants.documentContext(companyId,input);
      if(!String(input.title || '').trim() || !String(input.content || '').trim() || input.content.length>150000) throw new Error('Document title and content are required (maximum 150,000 characters).');
      const blob=blobStore.write(Buffer.from(input.content,'utf8'),'txt',{source:'company-grant-draft',sourceId:companyId});
      return companyGrants.persist(companyId,'document',{label:input.title,...context,documentType:input.documentType,draft:true,blob_id:blob.id,ext:'txt'});
    },
    attachDocument: async (companyId,input={}) => {
    companyGrants.assertCompany(companyId);
    const context=companyGrants.documentContext(companyId,input);
    if(input.validUntil && (!/^\d{4}-\d{2}-\d{2}$/.test(input.validUntil) || !Number.isFinite(Date.parse(input.validUntil)))) throw new Error('Invalid document expiry date.');
    const choice=await dialog.showOpenDialog({title:'Supporting document',properties:['openFile'],filters:[{name:'Documents',extensions:['pdf','png','jpg','jpeg','docx','xlsx','csv','txt']}]});
    if(choice.canceled) return {status:'cancelled'};
    const file=choice.filePaths[0];
    if(fs.statSync(file).size>30*1024*1024) throw new Error('Maximum document size is 30 MB.');
    const ext=path.extname(file).slice(1).toLowerCase();
    const blob=blobStore.write(await fs.promises.readFile(file),ext,{source:'company-grant',sourceId:companyId});
    return companyGrants.persist(companyId,'document',{label:input.label || path.basename(file),...context,validUntil:input.validUntil || null,documentType:String(input.documentType || '').trim(),blob_id:blob.id,ext});
  }};
  const tenders = createTenderWorkspace({repo:companyTenders,blobs:blobStore,dialog,audit:auditRepo});
  const intake = {...companyIntake, ingest: async (companyId, input) => readWorkbookNow(companyId, companyIntake.ingest(companyId, input)), importBatch: async (companyId, options={}) => {
    const choice=await dialog.showOpenDialog({title:'Importer les documents',properties: options.folder ? ['openDirectory'] : ['openFile','multiSelections']});
    if(choice.canceled) return null;
    return importBatch(companyId,choice.filePaths,{mode:options.mode,onProgress:()=>broadcast('db:companyIntake:changed',{companyId})});
  }};
  const operationalRepos = { gmaoCasework, companyWorkspace, companyIntake:intake, companySales, companyGrants:grants, companyTenders:tenders, companyBrowser:browser, recordOperations:{...recordOperations,...recordDelivery}, companyBilling: companyBillingRepo, gmaoMaintenance: maintenanceRepo, purchasing: purchasingRepo };
  for (const [namespace, methods] of Object.entries(COMPANY_OPERATIONS)) {
    const repo = operationalRepos[namespace];
    for (const method of [...methods.reads, ...methods.writes]) {
      ipcMain.handle(`db:${namespace}:${method}`, async (_event, companyId, ...args) => {
        if (['companyBrowser','companyGrants','companyTenders'].includes(namespace) && !(_event.sender.getURL().startsWith('file:') || /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(_event.sender.getURL()))) throw new Error('Use the local BonzAI workspace.');
        if (typeof repo[method] !== 'function') throw new Error(`Operational action unavailable: ${namespace}.${method}`);
        try {
          return await repo[method](companyId, ...args);
        } finally {
          if (methods.writes.includes(method) && !(namespace==='companyIntake' && ['claim','renew','mailboxCheckpoint'].includes(method))) {
            broadcast(`db:${namespace}:changed`, { companyId });
            if(namespace !== 'recordOperations')broadcast('db:recordOperations:changed', {companyId});
            if(namespace === 'companySales' || namespace === 'companyBilling' || method === 'shareEvidence') {
              broadcast('db:teams:changed', {});
              const peers=get().db.prepare('SELECT source_company_id, target_company_id FROM team_threads WHERE source_company_id=? OR target_company_id=?').all(companyId,companyId);
              for(const peerId of new Set(peers.flatMap(t=>[t.source_company_id,t.target_company_id]))) {
                broadcast('db:companySales:changed',{companyId:peerId});
                broadcast('db:issues:changed',{companyId:peerId});
                broadcast('db:gmao:changed',{companyId:peerId});
              }
            }
            if(namespace === 'purchasing') {
              if (method === 'saveLogistics') broadcast('db:teams:changed', {});
              const shared=get().db.prepare("SELECT DISTINCT source_company_id AS id FROM team_threads WHERE target_company_id=?").all(companyId);
              for(const source of shared) {broadcast('db:recordOperations:changed',{companyId:source.id});broadcast('db:gmao:changed',{companyId:source.id});}
            }
            broadcast('db:gmao:changed', { companyId });
            broadcast('db:audit:changed', { companyId });
            if (namespace === 'companyIntake' || ['recordCorrection', 'importInstallations', 'saveRequest', 'reportDefect', 'runReview', 'preparePayment', 'prepareReportTask', 'runReminders', 'startResponse'].includes(method)) {
              broadcast('db:issues:changed', { companyId });
            }
          }
        }
      });
    }
    if (['companyBilling', 'purchasing'].includes(namespace)) {
      ipcMain.handle(`db:${namespace}:generateDocument`, async (_event, companyId, id) => {
        const html = repo.documentHtml(companyId, id);
        const version = crypto.createHash('sha256').update(html).digest('hex');
        const bytes = await printLocalPdf(html);
        // Recheck after asynchronous printing so a changed document cannot be
        // attached as evidence for a newer invoice or purchase-order revision.
        if (repo.documentHtml(companyId, id) !== html) throw new Error('Document changed during PDF generation. Generate it again.');
        const blob = blobStore.write(bytes, 'pdf', { mimeType: 'application/pdf', source: namespace, sourceId: companyId });
        const result = repo.attachDocument(companyId, id, { blobId: blob.id, blobExt: 'pdf', filename: `${namespace}-${version.slice(0, 12)}.pdf`, version });
        broadcast(`db:${namespace}:changed`, { companyId });
        return result;
      });
    }
  }
  const delivery = createDeliveryService({request: connectorRequest, printPdf: printLocalPdf});
  // Planned visits go to the team's connected calendar where its owner said so (repos/gmaoCalendar.js). The pass
  // reads what is owed from the records, so running it after each change is enough to catch up.
  const calendar = createCalendarService({ request: connectorRequest });
  const holdVisits = (companyId) => { calendar.holdVisits(companyId).then((r) => { if (r.held || r.released || r.failed) broadcast("db:gmao:changed", { companyId }); }).catch(() => {}); };
  gmaoOps.recoverOutbox();
  for (const name of ['saveClient','saveServiceContract','saveSupplier','acknowledgeHandoff','saveOutbox','resolveOutbox','getDossier','searchWorkOrders']) {
    ipcMain.handle('db:gmao:'+name, async (_e,id,...args)=>{const result=await gmaoOps[name](id,...args);if(!['getDossier','searchWorkOrders'].includes(name))broadcast('db:gmao:changed',{companyId:id});return result;});
  }
  for (const name of ['generateDocument','sendOutbox','checkDelivery']) {
    ipcMain.handle('db:gmao:'+name, async (_e,id,...args)=>{try{return await delivery[name](id,...args);}finally{broadcast('db:gmao:changed',{companyId:id});}});
  }
  const notifyTeams = () => { broadcast('db:teams:changed', {}); broadcast('db:audit:changed', {}); broadcast('db:issues:changed', {}); };
  for (const name of ['list', 'directory', 'read']) ipcMain.handle('db:teams:'+name, (_e,id,...args)=>teamRepo[name](id,...args));
  for (const name of ['request','reply']) ipcMain.handle('db:teams:'+name, (_e,id,input)=>{const result=teamRepo[name](id,input,{role:'owner'});notifyTeams();return result;});
  // Maintenance dossiers handed to billing or sales: the owner uses the same repository as members.
  for (const name of ['listDossiers', 'readDossier']) ipcMain.handle('db:teams:'+name, (_e,id,...args)=>teamDossiers[name](id,...args));
  for (const name of ['requestDossier','acceptDossier']) ipcMain.handle('db:teams:'+name, (_e,id,input)=>{
    const result=teamDossiers[name](id,input,{role:'owner'});
    notifyTeams();
    for (const channel of ['gmao','companyBilling','companySales']) broadcast(`db:${channel}:changed`, {});
    return result;
  });
  ipcMain.handle('db:teams:execute', (_e,id,type,input,context)=>{
    const issue=issuesRepo.getById(id,context?.issueId);
    if(!issue || issue.assigneeRole!==context?.role)throw new Error('Team actions require the assigned task and member.');
    const actor={role:issue.assigneeRole};
    const params={...input,requestKey:context.requestKey||`${issue.id}:${type}:${input.conversationId||input.targetTeamId||''}`};
    const result=type==='team.directory'?teamRepo.directory(id):type==='team.readConversation'?teamRepo.read(id,input.conversationId):type==='team.requestWork'?teamRepo.request(id,params,actor):type==='team.reply'?teamRepo.reply(id,params,actor):type==='team.readProcurement'?teamRepo.readProcurement(id,input.conversationId):type==='team.updateProcurement'?teamRepo.updateProcurement(id,params,actor)
      :type==='team.requestInvoice'?teamDossiers.requestDossier(id,{...params,purpose:'invoice'},actor)
      :type==='team.requestQuote'?teamDossiers.requestDossier(id,{...params,purpose:'quote'},actor)
      :type==='team.listDossiers'?teamDossiers.listDossiers(id)
      :type==='team.readDossier'?teamDossiers.readDossier(id,input.conversationId)
      :type==='team.acceptDossier'?teamDossiers.acceptDossier(id,{...params,confirmed:true},actor)
      :type==='team.reportOutcome'?teamDossiers.reportOutcome(id,input.conversationId,input,actor)
      :null;
    if(!result)throw new Error('Unknown team action.');
    if(['team.requestWork','team.reply','team.updateProcurement','team.requestInvoice','team.requestQuote','team.acceptDossier','team.reportOutcome'].includes(type)) {notifyTeams();broadcast('db:gmao:changed',{});broadcast('db:companyBilling:changed',{companyId:id});broadcast('db:companySales:changed',{companyId:id});}
    return result;
  });
  // ─── durable company automation runtime ──────────────────────────
  ipcMain.handle('db:companyPortability:export', (_e, id, options) => companyPortabilityRepo.exportBundle(id, options));
  ipcMain.handle('db:companyPortability:import', (_e, bundle, options) => {
    const charter = companyPortabilityRepo.importBundle(bundle, options);
    broadcast('db:companies:changed', { companyId: charter.id });
    return charter;
  });
  ipcMain.handle("db:automation:renew", (_e, id, runId, leaseMs) => automationRepo.renew(id, runId, leaseMs));
  ipcMain.handle("db:automation:begin", (event, companyId, input) => automationRepo.begin(companyId, {...input, executorId:`${process.pid}:${event.sender.id}`}));
  ipcMain.handle("db:automation:finish", (_e, companyId, runId, input) => {
    const state = automationRepo.finish(companyId, runId, input);
    broadcast("db:automation:changed", { companyId });
    return state;
  });
  ipcMain.handle("db:automation:state", (_e, companyId) => automationRepo.getState(companyId));
  ipcMain.handle("db:automation:recent", (_e, companyId, limit) => automationRepo.recent(companyId, limit));
  ipcMain.handle("db:automation:recover", (_e, companyId, staleBefore) => {
    const result = automationRepo.recover(companyId, staleBefore);
    broadcast("db:automation:changed", { companyId });
    return result;
  });
  ipcMain.handle("db:automation:clear", (_e, companyId) => ({ ok: automationRepo.clear(companyId) }));

  // ─── audit ────────────────────────────────────────────────────────
  ipcMain.handle("db:audit:append", (_e, companyId, entry) => {
    const row = auditRepo.append(companyId, entry);
    broadcast("db:audit:changed", { companyId });
    return row;
  });
  ipcMain.handle("db:audit:recent", (_e, companyId, n) => auditRepo.recent(companyId, n));
  ipcMain.handle("db:audit:all", (_e, companyId) => auditRepo.all(companyId));
  ipcMain.handle("db:audit:filter", (_e, companyId, opts) => auditRepo.filter(companyId, opts));
  ipcMain.handle("db:audit:summarize", (_e, companyId, windowMs) => auditRepo.summarize(companyId, windowMs));
  // The trail is append-only: no channel edits or deletes entries.
  ipcMain.handle("db:audit:verify", (_e, companyId) => auditRepo.verify(companyId));
  ipcMain.handle("db:audit:export", (_e, companyId) => auditRepo.exportTrail(companyId));

  // ─── generations ──────────────────────────────────────────────────
  // The renderer hands us either a "buffer-and-meta" shape (preferred)
  // or a "base64+ext" shape. The repo writes blobs first, then the
  // generations row, all in a single transaction.
  ipcMain.handle("db:generations:create", (_e, input, blobInputs = []) => {
    const row = generationsRepo.createWithBlobs(input, blobInputs);
    broadcast("db:generations:changed", { id: row.id, pipeline: row.pipeline });
    return row;
  });
  ipcMain.handle("db:generations:list", (_e, filter) => generationsRepo.list(filter));
  ipcMain.handle("db:generations:get", (_e, id) => generationsRepo.getById(id));
  ipcMain.handle("db:generations:update", (_e, id, patch) => {
    const row = generationsRepo.update(id, patch);
    broadcast("db:generations:changed", { id });
    return row;
  });
  ipcMain.handle("db:generations:delete", (_e, id) => {
    const ok = generationsRepo.remove(id);
    if (ok) broadcast("db:generations:changed", { id });
    return { ok };
  });
  ipcMain.handle("db:generations:searchByPrompt", (_e, query, opts) => generationsRepo.searchByPrompt(query, opts));
  ipcMain.handle("db:generations:countsByPipeline", () => generationsRepo.countsByPipeline());
  ipcMain.handle("db:generations:bulkInsert", (_e, rows) => {
    const n = generationsRepo.bulkInsert(rows);
    return { inserted: n };
  });

  // ─── blobs ────────────────────────────────────────────────────────
  // Renderer writes via base64 (the only shape that round-trips IPC
  // cleanly without ArrayBuffer transfer pain). Buffer reads return as
  // Uint8Array — Vue components binding to `<img>` use `db:blobs:url`
  // which returns a `data:` URL (or, in v0.2, a `bonzai-blob://` scheme).
  ipcMain.handle("db:blobs:write", (_e, base64, ext, meta) => blobStore.writeBase64(base64, ext, meta));
  ipcMain.handle("db:blobs:writeFromPath", (_e, srcPath, ext, meta) => blobStore.writeFromPath(srcPath, ext, meta));
  ipcMain.handle("db:blobs:read", (_e, id, ext) => {
    const buf = blobsRepo.readBytes(id, ext);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  });
  ipcMain.handle("db:blobs:url", (_e, id, ext, mime) => {
    // For renderer convenience: read the file, return a data: URL.
    // Memory-efficient for moderate-size blobs (<= ~5MB). Larger media
    // should switch to a custom protocol scheme later.
    const buf = blobsRepo.readBytes(id, ext);
    const mimeOut = mime || `application/octet-stream`;
    return `data:${mimeOut};base64,${buf.toString("base64")}`;
  });
  ipcMain.handle("db:blobs:get", (_e, id) => blobsRepo.getById(id));
  ipcMain.handle("db:blobs:recent", (_e, opts) => blobsRepo.recent(opts));
  ipcMain.handle("db:blobs:diskUsage", () => blobsRepo.diskUsage());
  ipcMain.handle("db:blobs:sweepOrphans", () => blobsRepo.sweepOrphans());

  // ─── companies ────────────────────────────────────────────────────
  ipcMain.handle("db:companies:save", (_e, charter) => {
    const c = companiesRepo.save(charter);
    broadcast("db:companies:changed", { id: c.id });
    return c;
  });
  ipcMain.handle("db:companies:get", (_e, id) => companiesRepo.getById(id));
  ipcMain.handle("db:companies:list", () => companiesRepo.list());
  ipcMain.handle("db:companies:listIds", () => companiesRepo.listIds());
  ipcMain.handle("db:companies:setStatus", (_e, id, status) => companiesRepo.setStatus(id, status));
  ipcMain.handle("db:companies:dissolve", (_e, id) => {
    const ok = companiesRepo.dissolve(id);
    broadcast("db:companies:changed", { id });
    return ok;
  });
  ipcMain.handle("db:companies:bulkInsert", (_e, rows) => ({ inserted: companiesRepo.bulkInsert(rows) }));

  ipcMain.handle('db:goals:createWithTasks', (_e, companyId, input, tasks) => {
    const result = goalsRepo.createWithTasks(companyId, input, tasks);
    broadcast('db:goals:changed', { companyId }); broadcast('db:issues:changed', { companyId });
    return result;
  });

  // ─── goals ────────────────────────────────────────────────────────
  ipcMain.handle("db:goals:create", (_e, companyId, input) => {
    const r = goalsRepo.create(companyId, input);
    broadcast("db:goals:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:goals:list", (_e, companyId, filter) => goalsRepo.list(companyId, filter));
  ipcMain.handle("db:goals:get", (_e, companyId, goalId) => goalsRepo.getById(companyId, goalId));
  ipcMain.handle("db:goals:update", (_e, companyId, goalId, patch) => {
    const r = goalsRepo.update(companyId, goalId, patch);
    broadcast("db:goals:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:goals:cancel", (_e, companyId, goalId, reason) => {
    const r = goalsRepo.cancel(companyId, goalId, reason);
    broadcast("db:goals:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:goals:complete", (_e, companyId, goalId) => goalsRepo.complete(companyId, goalId));
  ipcMain.handle("db:goals:maybeComplete", (_e, companyId, goalId, siblings) => goalsRepo.maybeComplete(companyId, goalId, siblings));
  ipcMain.handle("db:goals:recordOutcome", (_e, companyId, goalId, input) => {
    const r = goalsRepo.recordOutcome(companyId, goalId, input);
    broadcast("db:goals:changed", { companyId }); broadcast("db:audit:changed", { companyId });
    return r;
  });
  // ─── schedules (recurring work) ───────────────────────────────────
  const schedulesChanged = (companyId) => { broadcast("db:schedules:changed", { companyId }); broadcast("db:audit:changed", { companyId }); };
  ipcMain.handle("db:schedules:list", (_e, companyId) => schedulesRepo.list(companyId));
  ipcMain.handle("db:schedules:create", (_e, companyId, input) => { const r = schedulesRepo.create(companyId, input); schedulesChanged(companyId); return r; });
  ipcMain.handle("db:schedules:update", (_e, companyId, id, patch) => { const r = schedulesRepo.update(companyId, id, patch); schedulesChanged(companyId); return r; });
  ipcMain.handle("db:schedules:remove", (_e, companyId, id) => { const r = schedulesRepo.remove(companyId, id); schedulesChanged(companyId); return r; });
  ipcMain.handle("db:schedules:overview", (_e, companyId) => schedulesRepo.overview(companyId));
  ipcMain.handle("db:schedules:runNow", (_e, companyId, id) => {
    const r = schedulesRepo.runNow(companyId, id);
    if (r.created) { schedulesChanged(companyId); broadcast("db:issues:changed", { companyId }); }
    return r;
  });
  ipcMain.handle("db:schedules:runDue", (_e, companyId) => {
    const r = schedulesRepo.runDue(companyId);
    if (r.created.length || r.skipped.length) schedulesChanged(companyId);
    if (r.created.length) broadcast("db:issues:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:goals:counts", (_e, companyId) => goalsRepo.counts(companyId));
  ipcMain.handle("db:goals:clear", (_e, companyId) => { goalsRepo.clear(companyId); return { ok: true }; });
  ipcMain.handle("db:goals:bulkInsert", (_e, rows) => ({ inserted: goalsRepo.bulkInsert(rows) }));

  ipcMain.handle('db:issues:reconcileExecution', (_e, id, issueId, stepId, input) => {
    const result = issuesRepo.reconcileExecution(id, issueId, stepId, input);
    broadcast('db:issues:changed', { companyId: id });
    broadcast('db:distribution:changed', { companyId: id });
    return result;
  });
  ipcMain.handle('db:issues:saveWorkflowResult', (_e, companyId, issueId, input) => {
    const result = issuesRepo.saveWorkflowResult(companyId, issueId, input);
    broadcast('db:issues:changed', { companyId });
    broadcast('db:distribution:changed', { companyId });
    broadcast('db:audit:changed', { companyId });
    return result;
  });
  ipcMain.handle('db:issues:reviewWorkflowResult', (_e, companyId, issueId, stepId, input) => {
    const result = issuesRepo.reviewWorkflowResult(companyId, issueId, stepId, input);
    broadcast('db:issues:changed', { companyId });
    broadcast('db:goals:changed', { companyId });
    broadcast('db:audit:changed', { companyId });
    return result;
  });
  ipcMain.handle("db:issues:saveExecution", (_e, companyId, id, execution, revision) => issuesRepo.saveExecution(companyId, id, execution, revision));
  ipcMain.handle('db:issues:wakeTeamWaits', (_e, id) => issuesRepo.wakeTeamWaits(id));
  ipcMain.handle('db:issues:answerQuestion', (_e, id, issueId, answer) => {
    const task = issuesRepo.answerQuestion(id, issueId, answer);
    broadcast('db:issues:changed', {companyId:id}); return task;
  });
  ipcMain.handle("db:issues:resumeApproval", (_e, companyId, id) => issuesRepo.resumeApproval(companyId, id));
  // ─── issues + attempts ────────────────────────────────────────────
  ipcMain.handle("db:issues:create", (_e, companyId, input) => {
    const r = issuesRepo.create(companyId, input);
    broadcast("db:issues:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:issues:list", (_e, companyId, filter) => issuesRepo.list(companyId, filter));
  ipcMain.handle("db:issues:get", (_e, companyId, id) => issuesRepo.getById(companyId, id));
  ipcMain.handle("db:issues:update", (_e, companyId, id, patch) => {
    const r = issuesRepo.update(companyId, id, patch);
    broadcast("db:issues:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:issues:reopen", (_e, companyId, id) => issuesRepo.reopen(companyId, id));
  ipcMain.handle("db:issues:remove", (_e, companyId, id) => {
    issuesRepo.remove(companyId, id);
    broadcast("db:issues:changed", { companyId });
    return { ok: true };
  });
  ipcMain.handle("db:issues:nextForRole", (_e, companyId, roleKey, currentCompanion) => issuesRepo.nextForRole(companyId, roleKey, currentCompanion));
  ipcMain.handle("db:issues:claimNextForRole", (_e, companyId, roleKey, currentCompanion) => {
    const r = issuesRepo.claimNextForRole(companyId, roleKey, currentCompanion);
    if (r) broadcast("db:issues:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:issues:startAttempt", (_e, companyId, issueId, role, companion) => {
    const r = issuesRepo.startAttempt(companyId, issueId, role, companion);
    broadcast("db:issues:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:issues:finishAttempt", (_e, companyId, issueId, outcome) => {
    const r = issuesRepo.finishAttempt(companyId, issueId, outcome);
    broadcast("db:issues:changed", {});
    return r;
  });
  ipcMain.handle("db:issues:attempts", (_e, issueId) => issuesRepo.attempts(issueId));
  ipcMain.handle("db:issues:counts", (_e, companyId) => issuesRepo.counts(companyId));
  ipcMain.handle("db:issues:recoverStale", (_e, companyId, staleBefore) => {
    const r = issuesRepo.recoverStale(companyId, staleBefore);
    if (r.recovered) broadcast("db:issues:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:issues:clear", (_e, companyId) => { issuesRepo.clear(companyId); return { ok: true }; });
  ipcMain.handle("db:issues:bulkInsert", (_e, rows) => ({ inserted: issuesRepo.bulkInsert(rows) }));

  // ─── HVAC GMAO ────────────────────────────────────────────────────
  const gmaoMutation = (operation) => (_e, companyId, ...args) => {
    const result = operation(companyId, ...args);
    broadcast("db:gmao:changed", { companyId });
    // Status messages covered by a contract's standing approval leave at once.
    delivery.sendStatusMails(companyId).then((r) => { if (r.sent || r.held) broadcast("db:gmao:changed", { companyId }); }).catch(() => {});
    holdVisits(companyId);
    const buyers = get().db.prepare("SELECT DISTINCT target_company_id AS id FROM team_threads WHERE source_company_id=?").all(companyId);
    for (const buyer of buyers) broadcast('db:purchasing:changed', {companyId:buyer.id});
    return result;
  };
  ipcMain.handle("db:gmao:bootstrap", gmaoMutation(gmaoRepo.bootstrap));
  ipcMain.handle("db:gmao:snapshot", (_e, companyId, now) => gmaoRepo.snapshot(companyId, now));
  ipcMain.handle("db:gmao:saveContract", gmaoMutation(gmaoRepo.saveContract));
  ipcMain.handle("db:gmao:saveSite", gmaoMutation(gmaoRepo.saveSite));
  ipcMain.handle("db:gmao:saveAsset", gmaoMutation(gmaoRepo.saveAsset));
  ipcMain.handle("db:gmao:importAssets", gmaoMutation(gmaoRepo.importAssets));
  ipcMain.handle("db:gmao:savePlan", gmaoMutation(gmaoRepo.savePlan));
  ipcMain.handle("db:gmao:createWorkOrder", gmaoMutation(gmaoRepo.createWorkOrder));
  ipcMain.handle("db:gmao:updateWorkOrder", gmaoMutation(gmaoRepo.updateWorkOrder));
  ipcMain.handle("db:gmao:transitionWorkOrder", gmaoMutation(gmaoRepo.transitionWorkOrder));
  ipcMain.handle("db:gmao:addEvent", gmaoMutation(gmaoRepo.addEvent));
  ipcMain.handle("db:gmao:recordAttachmentSheet", gmaoMutation(gmaoRepo.recordAttachmentSheet));
  ipcMain.handle("db:gmao:saveProcurement", gmaoMutation(gmaoRepo.saveProcurement));
  ipcMain.handle("db:gmao:saveNotification", gmaoMutation(gmaoRepo.saveNotification));
  ipcMain.handle("db:gmao:addDocument", gmaoMutation(gmaoRepo.addDocument));
  ipcMain.handle("db:gmao:saveCompliance", gmaoMutation(gmaoRepo.saveCompliance));
  ipcMain.handle("db:gmao:saveSubcontractor", gmaoMutation(gmaoRepo.saveSubcontractor));
  ipcMain.handle("db:gmao:saveRate", gmaoMutation(gmaoRepo.saveRate));
  ipcMain.handle("db:gmao:createQuote", gmaoMutation(gmaoRepo.createQuote));
  ipcMain.handle("db:gmao:updateQuote", gmaoMutation(gmaoRepo.updateQuote));
  ipcMain.handle("db:gmao:validateProcessStep", gmaoMutation(gmaoRepo.validateProcessStep));
  ipcMain.handle("db:gmao:recordReturnedReport", gmaoMutation(gmaoRepo.recordReturnedReport));
  ipcMain.handle("db:gmao:confirmRegisterStage", gmaoMutation(gmaoRepo.confirmRegisterStage));
  ipcMain.handle("db:gmao:recordServiceAcceptance", gmaoMutation(gmaoRepo.recordServiceAcceptance));
  ipcMain.handle("db:gmao:saveInvoice", gmaoMutation(gmaoRepo.saveInvoice));
  ipcMain.handle("db:gmao:saveOnCallShift", gmaoMutation(gmaoRepo.saveOnCallShift));
  ipcMain.handle("db:gmao:generatePreventive", gmaoMutation(gmaoRepo.generatePreventive));
  ipcMain.handle("db:gmao:evaluateSla", gmaoMutation(gmaoRepo.evaluateAndRecordSla));
  ipcMain.handle("db:gmao:ingestDocument", gmaoMutation(gmaoRepo.ingestDocument));
  ipcMain.handle("db:gmao:applyDocumentIntake", gmaoMutation(gmaoRepo.applyDocumentIntake));
  ipcMain.handle("db:gmao:resolveRecommendation", gmaoMutation(gmaoRepo.resolveRecommendation));
  ipcMain.handle("db:gmao:recommendSchedule", gmaoMutation(gmaoRepo.recommendSchedule));
  ipcMain.handle("db:gmao:recordAssetSignal", gmaoMutation(gmaoRepo.recordAssetSignal));
  ipcMain.handle("db:gmao:saveBillingLine", gmaoMutation(gmaoRepo.saveBillingLine));
  ipcMain.handle("db:gmao:reconcileBilling", gmaoMutation(gmaoRepo.reconcileWorkOrderBilling));
  ipcMain.handle("db:gmao:runAutomation", gmaoMutation(gmaoRepo.runAutomation));
  ipcMain.handle("db:gmao:exportWeeklyRegister", (_e, companyId, options) => gmaoRepo.exportWeeklyRegister(companyId, options));
  ipcMain.handle("db:gmao:exportInventory", (_e, companyId) => gmaoRepo.exportInventory(companyId));
  // Owner-only settings of the maintenance team: standing policies, mail routes, learned layouts.
  const AUTOMATION = ["policies", "savePolicy", "removePolicy", "findings", "mailRoutes", "saveMailRoute", "removeMailRoute", "noteIgnoredMail", "layouts", "saveLayout", "removeLayout"];
  ipcMain.handle("db:gmao:automation", (_e, companyId, method, input) => {
    if (!AUTOMATION.includes(method)) throw new Error("Unknown maintenance setting.");
    try { return gmaoAutomation[method](companyId, input || {}); }
    finally { if (!["policies", "findings", "mailRoutes", "layouts"].includes(method)) broadcast("db:gmao:changed", { companyId }); }
  });
  ipcMain.handle("db:gmao:ask", (_e, companyId, input) => gmaoNotices.ask(companyId, { question: input?.question, query: input?.query }));
  ipcMain.handle("db:gmao:draftReport", (_e, companyId, input) => gmaoNotices.draftReport(companyId, input || {}));
  ipcMain.handle("db:gmao:produceReport", async (_e, companyId, input) => {
    try {
      const source = gmaoNotices.reportSource(companyId, input || {});
      if (source.existing) return source.existing;
      const html = reportHtml(source), version = crypto.createHash("sha256").update(html).digest("hex");
      const bytes = await printLocalPdf(html);
      // Checked again after printing: a draft saved meanwhile is refused rather than misfiled.
      return gmaoNotices.attachReport(companyId, { workOrderId: source.workOrderId, draftId: source.draftId, bytes, version, producedBy: input?.producedBy });
    } finally { broadcast("db:gmao:changed", { companyId }); }
  });
  ipcMain.handle("db:gmao:saveReportDraft", (_e, companyId, input) => { try { return gmaoNotices.saveReportDraft(companyId, input || {}); } finally { broadcast("db:gmao:changed", { companyId }); } });
  ipcMain.handle("db:gmao:prepareFollowup", (_e, companyId, input) => { try { return gmaoNotices.prepareFollowup(companyId, input || {}); } finally { broadcast("db:gmao:changed", { companyId }); } });
  ipcMain.handle("db:gmao:briefSeen", (_e, companyId) => gmaoBrief.markSeen(companyId));
  // Opening the brief brings the proposals of acting instructions up to date first. What the owner
  // let go without asking is carried out here, and its notice leaves where the contract allows it.
  const standingActions = (companyId, locale) => {
    try {
      // The month's client reports are prepared alongside; one a client's standing approval covers is published.
      try { gmaoClientReports.propose(companyId); } catch (err) { console.warn("[GMAO] client reports:", err?.message); }
      const r = gmaoActions.propose(companyId, { locale });
      if (r.applied) delivery.sendStatusMails(companyId).then(() => broadcast("db:gmao:changed", { companyId })).catch(() => {});
      return r;
    } catch (err) { console.warn("[GMAO] standing actions:", err?.message); return null; }
  };
  ipcMain.handle("db:gmao:brief", (_e, companyId, options) => { standingActions(companyId, options?.locale); return gmaoBrief.brief(companyId, { clientId: options?.clientId || null }); });
  // The morning digest is a notification on this computer, off until the owner turns it on for a team.
  ipcMain.handle("db:gmao:digest", (_e, companyId, input) => {
    if (!morningDigest || !get().db.prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found.");
    return input && typeof input.enabled === "boolean" ? morningDigest.set(companyId, { enabled: input.enabled, locale: input.locale }) : morningDigest.get(companyId);
  });
  // A client report reaches its client only through that client's own page, once published.
  // Taking accepted work on from the maintenance brief, with a site created for the customer when there is none: the owner's click only.
  ipcMain.handle("db:gmao:takeOnHandoff", (_e, companyId, input) => { let out; try { out = companySales.takeOnHandoff(companyId, input || {}); return out; } finally { broadcast("db:gmao:changed", { companyId }); broadcast("db:teams:changed", {}); if (out) for (const t of get().db.prepare("SELECT source_company_id AS id FROM team_threads WHERE id=?").all(input?.conversationId)) { broadcast("db:companySales:changed", { companyId: t.id }); broadcast("db:team:changed", { companyId: t.id }); } } });
  ipcMain.handle("db:gmao:quoteFindingTeams", (_e, companyId) => gmaoQuoteDrafts.salesTeams(companyId));
  // The owner's click on the maintenance brief; never an agent's action. The case it opens changes the sales team's brief too.
  ipcMain.handle("db:gmao:proposeFindingToSales", (_e, companyId, input) => { let out; try { out = gmaoQuoteDrafts.proposeToSales(companyId, input || {}); return out; } finally { broadcast("db:gmao:changed", { companyId }); if (out) { broadcast("db:companySales:changed", { companyId: out.teamId }); broadcast("db:audit:changed", { companyId: out.teamId }); } } });
  // The slot the history offers a drifting work order: fixed, or set aside with a reason, on the approval card.
  ipcMain.handle("db:gmao:decideDriftSlot", gmaoMutation((companyId, input) => gmaoNotices.decideDriftSlot(companyId, input || {}, gmaoRepo.updateWorkOrder)));
  ipcMain.handle("db:gmao:dismissQuoteFinding", (_e, companyId, input) => { try { return gmaoQuoteDrafts.dismiss(companyId, input || {}); } finally { broadcast("db:gmao:changed", { companyId }); } });
  ipcMain.handle("db:gmao:reports", (_e, companyId, method, input) => {
    if (!["list", "preview", "decide", "withdraw", "setStanding"].includes(method)) throw new Error("Unknown maintenance action.");
    try { return gmaoClientReports[method](companyId, input || {}); }
    finally { if (!["list", "preview"].includes(method)) broadcast("db:gmao:changed", { companyId }); }
  });
  // The proposed week only writes slots on the team's own planning; what a client is told stays with the standing instructions.
  ipcMain.handle("db:gmao:availability", (_e, companyId, method, input) => {
    if (!["list", "save", "remove"].includes(method)) throw new Error("Unknown maintenance action.");
    try { return gmaoAvailability[method](companyId, input || {}); }
    finally { if (method !== "list") broadcast("db:gmao:changed", { companyId }); }
  });
  // The team's hours, which contract deadlines are read against. Owner-only; never an agent action.
  ipcMain.handle("db:gmao:duty", (_e, companyId, method, input) => {
    if (!["read", "saveHours"].includes(method)) throw new Error("Unknown maintenance action.");
    try { return gmaoDuty[method](companyId, input || {}); }
    finally { if (method !== "read") broadcast("db:gmao:changed", { companyId }); }
  });
  ipcMain.handle("db:gmao:week", (_e, companyId, method, input) => {
    if (!["propose", "accept", "decline", "undo"].includes(method)) throw new Error("Unknown maintenance action.");
    try { return gmaoWeek[method](companyId, input || {}); }
    finally { if (method !== "propose") { broadcast("db:gmao:changed", { companyId }); holdVisits(companyId); } }
  });
  // The standing instruction that planned visits are written in the connected calendar. Owner-only; never an agent action.
  ipcMain.handle("db:gmao:calendar", (_e, companyId, method, input) => {
    if (!["state", "save", "remove"].includes(method)) throw new Error("Unknown maintenance action.");
    try { return gmaoCalendar[method](companyId, input || {}); }
    finally { if (method !== "state") { broadcast("db:gmao:changed", { companyId }); broadcast("db:audit:changed", { companyId }); if (method === "save") holdVisits(companyId); } }
  });
  // The brief of every other team: the same model, over the shared repositories. Owner-only; never an agent action.
  const TEAM_BRIEF = { brief: (id, o) => {
      // Reading the brief prepares what the standing instructions call for, and carries out what may go alone: other views are told when it wrote.
      try { const did = teamStanding.propose(id, { locale: o?.locale }); if (did.prepared || did.applied || did.withdrawn || did.refreshed) { broadcast("db:audit:changed", { companyId: id }); if (did.applied) broadcast("db:companySales:changed", { companyId: id }); } } catch (err) { console.warn("[team] standing actions:", err?.message); }
      return teamBrief.brief(id); }, seen: (id) => teamBrief.markSeen(id), understand: (id, o) => teamBrief.understand(id, o || {}), file: (id, o) => teamBrief.file(id, o || {}),
    rules: (id) => teamStanding.rules(id), saveRule: (id, o) => teamStanding.saveRule(id, o || {}), removeRule: (id, o) => teamStanding.removeRule(id, o || {}),
    decide: (id, o) => teamStanding.decide(id, o || {}), setDraft: (id, o) => teamStanding.setDraft(id, o || {}), undo: (id, o) => teamStanding.undo(id, o || {}),
    autonomy: (id) => teamStanding.autonomy(id), setAutonomy: (id, o) => teamStanding.setAutonomy(id, o || {}), corrections: (id) => teamStanding.corrections(id), forget: (id, o) => teamStanding.forget(id, o || {}),
    // A need the owner's screen measured (a market proposal), filed or withdrawn from the owner's screen only.
    fileNeed: (id, o) => teamStanding.fileNeed(id, o || {}), withdrawNeed: (id, o) => teamStanding.withdrawNeed(id, o || {}),
    // The waiting purchases with the owner's limit, for the studio and the Review inbox: reading prepares nothing.
    market: (id) => teamStanding.needsWaiting(id, "market"), funded: (id, o) => teamStanding.recordFunding(id, o || {}), fundedJobs: (id) => teamStanding.fundedJobs(id),
    // The register of the business a team works for, built by code from its teams' records: read by the team's screen and
    // prompts, answered by the owner, and joined with another team's or separated again from the register view only.
    register: (id) => companyRegister.read(id), registerPrompt: (id, o) => companyRegister.promptLines(id, { text: String(o?.text || "").slice(0, 4000) }),
    registerGuarded: (id) => companyRegister.guarded({ companyId: id }), registerAnswer: (id, o) => companyRegister.answer(id, o || {}),
    registerJoin: (id, o) => companyRegister.join(id, { teamId: o?.teamId, joinedBy: o?.joinedBy }), registerSeparate: (id, o) => companyRegister.separate(id, { teamId: o?.teamId }),
    // What a contract profile's save would do to the registers, read as the save resolves its profile: asked by the
    // billing form before the owner's own save (review 37). It writes nothing.
    registerChange: (id, o) => registerOf(id, { type: "billing.saveContractProfile", input: o?.input && typeof o.input === "object" && !Array.isArray(o.input) ? o.input : {} }),
    // Work found in the owner's mail and calendar: proposals read on this device, and the owner's decision on each.
    workFound: (id) => workFound.list(id), workFoundDecide: (id, o) => workFound.decide(id, { id: o?.id, status: o?.status, taskId: o?.taskId }) };
  ipcMain.handle("db:team:brief", (_e, companyId, method, input) => {
    if (!Object.hasOwn(TEAM_BRIEF, method)) throw new Error("Unknown team action.");
    try { return TEAM_BRIEF[method](companyId, input); }
    finally {
      if (!["brief", "understand", "rules", "autonomy", "corrections", "seen", "market", "register", "registerPrompt", "registerGuarded", "registerChange", "workFound", "fundedJobs"].includes(method)) { broadcast("db:team:changed", { companyId }); broadcast("db:audit:changed", { companyId }); if (method !== "saveRule" && method !== "removeRule") broadcast("db:companySales:changed", { companyId }); }
    }
  });
  const ACTIONS = ["decide", "setDraft", "undo", "autonomy", "setAutonomy"]; // offerFollowup runs with "prepare the follow-up"
  ipcMain.handle("db:gmao:actions", (_e, companyId, method, input) => {
    if (!ACTIONS.includes(method)) throw new Error("Unknown maintenance action.");
    try { return gmaoActions[method](companyId, input || {}); }
    finally {
      if (method !== "autonomy") {
        broadcast("db:gmao:changed", { companyId });
        delivery.sendStatusMails(companyId).then((r) => { if (r.sent || r.held) broadcast("db:gmao:changed", { companyId }); }).catch(() => {});
        holdVisits(companyId);
      }
    }
  });
  // Sales entries for the accounting package: owner's screen only, never an agent action.
  ipcMain.handle("db:companyAccounting:state", (_e, companyId) => companyAccounting.state(companyId));
  ipcMain.handle("db:companyAccounting:saveSettings", (_e, companyId, input) => { try { return companyAccounting.saveSettings(companyId, input || {}); } finally { broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:companyAccounting:exportEntries", (_e, companyId, input) => { try { return companyAccounting.exportEntries(companyId, input || {}); } finally { broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:gmao:saveExportMapping", (_e, companyId, clientId, input) => { try { return gmaoClientPortal.saveExportMapping(companyId, clientId, input || {}); } finally { broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:gmao:removeExportMapping", (_e, companyId, clientId, input) => { try { return gmaoClientPortal.removeExportMapping(companyId, clientId, input || {}); } finally { broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:gmao:clientView", (_e, companyId, clientId, options) => gmaoClientPortal.exportClientView(companyId, clientId, options));
  // Remote client access: a loopback listener that only runs while a link is usable.
  const clientPortal = createClientPortal({ searchManuals: (companyId, input) => gmaoManuals.searchByMeaning(companyId, input, { embedQuery: embedWorker.embedQuery, hasAdapter: () => embedWorker.stats().hasAdapter }), onAccess: (link) => {
    broadcast("db:audit:changed", { companyId: link.companyId });
    // What a technician sent waits in the review: show it without a reload.
    if (link.technician) broadcast("db:companyIntake:changed", { companyId: link.companyId });
  } });
  clientPortal.sync().catch((error) => console.warn("[client-portal]", error?.message));
  // The connector for agents on this device (TEAM_OUTCOMES standard 8): listening only while the owner's switch is on.
  const agentServer = createAgentConnectorServer({ onServed: () => broadcast("db:agentConnector:served", {}) });
  agentServer.sync().catch((error) => console.warn("[agent-connector]", error?.message));
  ipcMain.handle("db:agentConnector:status", () => agentServer.status());
  // Switching on issues a token, returned once here for the owner to give the agent; switching off forgets it.
  ipcMain.handle("db:agentConnector:setEnabled", async (_e, enabled) => { const { token } = agentConnector.setEnabled(enabled === true); return { ...(await agentServer.sync()), token }; });
  ipcMain.handle("db:agentConnector:rotate", async () => { const { token } = agentConnector.rotate(); return { ...(await agentServer.sync()), token }; });
  ipcMain.handle("db:agentConnector:served", (_e, input) => agentConnector.served({ teamId: typeof input?.teamId === "string" ? input.teamId : "", limit: input?.limit }));
  const portalChange = (operation) => async (_e, companyId, ...args) => {
    const result = operation(companyId, ...args), portal = await clientPortal.sync();
    broadcast("db:audit:changed", { companyId });
    return { ...result, portal };
  };
  ipcMain.handle("db:gmao:clientLinks", (_e, companyId, clientId) => ({ links: gmaoClientLinks.listLinks(companyId, clientId), portal: clientPortal.status() }));
  ipcMain.handle("db:gmao:createClientLink", portalChange((companyId, clientId, input) => gmaoClientLinks.createLink(companyId, clientId, input)));
  ipcMain.handle("db:gmao:setClientLinkRequests", portalChange((companyId, linkId, input) => ({ link: gmaoClientLinks.setLinkRequests(companyId, linkId, input) })));
  ipcMain.handle("db:gmao:clientRequests", (_e, companyId, input) => gmaoClientLinks.clientRequests(companyId, input || {}));
  ipcMain.handle("db:gmao:decideClientRequest", (_e, companyId, input) => { try { return gmaoClientLinks.decideRequest(companyId, input || {}, gmaoRepo.createWorkOrder); } finally { broadcast("db:gmao:changed", { companyId }); } });
  ipcMain.handle("db:gmao:setClientLinkApprovals", portalChange((companyId, linkId, input) => gmaoQuoteApprovals.setLinkApprovals(companyId, linkId, input || {})));
  ipcMain.handle("db:gmao:decideQuoteApproval", (_e, companyId, input) => { try { return gmaoQuoteApprovals.decide(companyId, input || {}, gmaoRepo.updateQuote); } finally { broadcast("db:gmao:changed", { companyId }); broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:gmao:revokeClientLink", portalChange((companyId, linkId, input) => ({ link: gmaoClientLinks.revokeLink(companyId, linkId, input) })));
  // Field access for a technician: same listener, its own links. Creating or revoking one moves the listener at once.
  // Technical documents the owner imported: read on this device, searched by fixed rules, never fetched.
  // Refrigerant intervention sheets: read from the dossier, filled into the form the owner imports. Nothing is submitted.
  ipcMain.handle("db:gmao:fluidOrders", (_e, companyId) => gmaoFluidForms.orders(companyId));
  ipcMain.handle("db:gmao:fluidSheets", (_e, companyId, input) => gmaoFluidForms.sheets(companyId, input || {}));
  ipcMain.handle("db:gmao:fluidYear", (_e, companyId, input) => gmaoFluidForms.year(companyId, input || {}));
  ipcMain.handle("db:gmao:saveFluidCharge", (_e, companyId, input) => { try { return gmaoFluidForms.saveCharge(companyId, input || {}); } finally { broadcast("db:gmao:changed", { companyId }); broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:gmao:noteFluidYear", (_e, companyId, input) => { try { return gmaoFluidForms.noteYear(companyId, input || {}); } finally { broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:gmao:noteFluidSheet", (_e, companyId, input) => { try { return gmaoFluidForms.notePrepared(companyId, input || {}); } finally { broadcast("db:audit:changed", { companyId }); } });
  // Two-year maintenance attestations: read from the completed preventive work orders, printed here. Nothing is sent.
  ipcMain.handle("db:gmao:attestations", (_e, companyId) => gmaoAttestations.standing(companyId));
  ipcMain.handle("db:gmao:prepareAttestation", async (_e, companyId, input) => {
    // Logged once the page is printed: a print that fails leaves no "prepared" in the log.
    const made = gmaoAttestations.page(companyId, input || {});
    const bytes = await printLocalPdf(made.html);
    gmaoAttestations.logPrepared(companyId, made);
    broadcast("db:audit:changed", { companyId });
    return { bytes, filename: made.filename, order: made.order };
  });
  ipcMain.handle("db:gmao:saveAssetPower", (_e, companyId, input) => { try { return gmaoAttestations.savePower(companyId, input || {}); } finally { broadcast("db:gmao:changed", { companyId }); broadcast("db:audit:changed", { companyId }); } });
  // A maintenance the brief says is due becomes a preventive work order on the owner's click, under their name.
  ipcMain.handle("db:gmao:planMaintenance", (_e, companyId, input) => { try { return gmaoRegulated.plan(companyId, input || {}); } finally { broadcast("db:gmao:changed", { companyId }); broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:gmao:manuals", (_e, companyId) => gmaoManuals.list(companyId));
  ipcMain.handle("db:gmao:saveManual", (_e, companyId, input) => { try { return gmaoManuals.save(companyId, input || {}); } finally { broadcast("db:audit:changed", { companyId }); } });
  ipcMain.handle("db:gmao:removeManual", (_e, companyId, manualId, input) => { try { return gmaoManuals.remove(companyId, manualId, input || {}); } finally { broadcast("db:audit:changed", { companyId }); } });
  // By meaning when this device has the embedding model, by words otherwise; the answer says which.
  ipcMain.handle("db:gmao:searchManuals", (_e, companyId, input) => gmaoManuals.searchByMeaning(companyId, input || {}, { embedQuery: embedWorker.embedQuery, hasAdapter: () => embedWorker.stats().hasAdapter }));
  ipcMain.handle("db:gmao:firstRun", (_e, companyId, input) => (input?.step ? gmaoFirstRun.skip(companyId, input) : input && "dismissed" in input ? gmaoFirstRun.dismiss(companyId, input) : gmaoFirstRun.state(companyId)));
  ipcMain.handle("db:gmao:fieldPhotos", (_e, companyId, input) => companyIntake.fieldPhotos(companyId, input || {}));
  ipcMain.handle("db:gmao:technicianLinks", (_e, companyId) => ({ links: gmaoTechnicianLinks.listLinks(companyId), technicians: gmaoTechnicianLinks.technicians(companyId), portal: clientPortal.status() }));
  ipcMain.handle("db:gmao:createTechnicianLink", portalChange((companyId, input) => gmaoTechnicianLinks.createLink(companyId, input || {})));
  ipcMain.handle("db:gmao:releaseTechnicianLink", portalChange((companyId, linkId, input) => ({ link: gmaoTechnicianLinks.releaseLink(companyId, linkId, input || {}) })));
  ipcMain.handle("db:gmao:revokeTechnicianLink", portalChange((companyId, linkId, input) => ({ link: gmaoTechnicianLinks.revokeLink(companyId, linkId, input || {}) })));
  ipcMain.handle("db:gmao:saveClientPortal", async (_e, settings) => { gmaoClientLinks.savePortalSettings(settings); return clientPortal.sync(); });

  // ─── treasury ─────────────────────────────────────────────────────
  ipcMain.handle("db:treasury:getState", (_e, companyId) => treasuryRepo.getState(companyId));
  ipcMain.handle("db:treasury:recordRevenue", (_e, companyId, opts) => {
    const r = treasuryRepo.recordRevenue(companyId, opts);
    broadcast("db:treasury:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:treasury:paySupplier", (_e, companyId, opts) => {
    const r = treasuryRepo.paySupplier(companyId, opts);
    broadcast("db:treasury:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:treasury:listEntries", (_e, companyId, opts) => treasuryRepo.listEntries(companyId, opts));
  ipcMain.handle("db:treasury:reset", (_e, companyId) => { treasuryRepo.reset(companyId); return { ok: true }; });
  ipcMain.handle("db:treasury:bulkInsertState", (_e, rows) => ({ inserted: treasuryRepo.bulkInsertState(rows) }));
  ipcMain.handle("db:treasury:bulkInsertEntries", (_e, rows) => ({ inserted: treasuryRepo.bulkInsertEntries(rows) }));

  // ─── approvals ────────────────────────────────────────────────────
  ipcMain.handle("db:approvals:enqueue", (_e, companyId, opts) => {
    const r = approvalsRepo.enqueue(companyId, opts);
    broadcast("db:approvals:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:approvals:pending", (_e, companyId) => approvalsRepo.pending(companyId));
  ipcMain.handle("db:approvals:approve", (_e, companyId, pendingId, scope) => {
    const r = approvalsRepo.approve(companyId, pendingId, scope);
    broadcast("db:approvals:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:approvals:reject", (_e, companyId, pendingId, reason) => {
    const r = approvalsRepo.reject(companyId, pendingId, reason);
    broadcast("db:approvals:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:approvals:useTaskGrant", (_e, companyId, opts) => approvalsRepo.useTaskGrant(companyId, opts));
  ipcMain.handle("db:approvals:clear", (_e, companyId) => { approvalsRepo.clear(companyId); return { ok: true }; });
  ipcMain.handle("db:approvals:bulkInsert", (_e, rows) => ({ inserted: approvalsRepo.bulkInsert(rows) }));

  // ─── distribution / catalog ───────────────────────────────────────
  ipcMain.handle("db:distribution:publish", (_e, companyId, opts) => {
    const r = distributionRepo.publish(companyId, opts);
    broadcast("db:distribution:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:distribution:listCatalog", (_e, companyId) => distributionRepo.listCatalog(companyId));
  ipcMain.handle("db:distribution:getRecord", (_e, companyId, id) => distributionRepo.getRecord(companyId, id));
  ipcMain.handle("db:distribution:clear", (_e, companyId) => {
    distributionRepo.clear(companyId);
    broadcast("db:distribution:changed", { companyId });
    return { ok: true };
  });
  ipcMain.handle("db:distribution:remove", (_e, companyId, contentId) => {
    const ok = distributionRepo.remove(companyId, contentId);
    broadcast("db:distribution:changed", { companyId });
    return { ok };
  });
  ipcMain.handle("db:distribution:bulkInsert", (_e, rows) => ({ inserted: distributionRepo.bulkInsert(rows) }));

  // ─── connectors ───────────────────────────────────────────────────
  ipcMain.handle("db:connectors:create", (_e, companyId, input) => {
    const r = connectorsRepo.create(companyId, input);
    broadcast("db:connectors:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:connectors:list", (_e, companyId, filter) => connectorsRepo.list(companyId, filter));
  ipcMain.handle("db:connectors:get", (_e, companyId, id) => connectorsRepo.getById(companyId, id));
  ipcMain.handle("db:connectors:getByKind", (_e, companyId, kind) => connectorsRepo.getByKind(companyId, kind));
  ipcMain.handle("db:connectors:update", (_e, companyId, id, patch) => {
    const r = connectorsRepo.update(companyId, id, patch);
    broadcast("db:connectors:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:connectors:setSecretRef", (_e, companyId, id, secretRef) => {
    const r = connectorsRepo.setSecretRef(companyId, id, secretRef);
    broadcast("db:connectors:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:connectors:revoke", (_e, companyId, id, reason) => {
    const r = connectorsRepo.revoke(companyId, id, reason);
    broadcast("db:connectors:changed", { companyId });
    return r;
  });
  ipcMain.handle("db:connectors:remove", (_e, companyId, id) => {
    connectorsRepo.remove(companyId, id);
    broadcast("db:connectors:changed", { companyId });
    return { ok: true };
  });
  ipcMain.handle("db:connectors:healthSummary", (_e, companyId) => connectorsRepo.healthSummary(companyId));
  ipcMain.handle("db:connectors:clear", (_e, companyId) => { connectorsRepo.clear(companyId); return { ok: true }; });
  ipcMain.handle("db:connectors:bulkInsert", (_e, rows) => ({ inserted: connectorsRepo.bulkInsert(rows) }));

  // ─── companions + memory ──────────────────────────────────────────
  ipcMain.handle("db:companions:upsert", (_e, record) => {
    const r = companionsRepo.upsert(record);
    broadcast("db:companions:changed", { id: r.id });
    return r;
  });
  ipcMain.handle("db:companions:get", (_e, id) => companionsRepo.getById(id));
  ipcMain.handle("db:companions:list", (_e, filter) => companionsRepo.list(filter));
  ipcMain.handle("db:companions:remove", (_e, id) => {
    companionsRepo.remove(id);
    broadcast("db:companions:changed", { id });
    return { ok: true };
  });
  ipcMain.handle("db:companions:bulkInsert", (_e, rows) => ({ inserted: companionsRepo.bulkInsert(rows) }));
  ipcMain.handle("db:companions:replaceRoster", (_e, rows) => {
    const inserted = companionsRepo.replaceRoster(rows);
    broadcast("db:companions:changed", { replaced: true });
    return { inserted };
  });
  ipcMain.handle("db:companions:memoryAdd", (_e, companionId, mem) => companionsRepo.memoryAdd(companionId, mem));
  ipcMain.handle("db:companions:memoryList", (_e, companionId, scope) => companionsRepo.memoryList(companionId, scope));
  ipcMain.handle("db:companions:memoryRecall", (_e, companionId, scope, limit) => companionsRepo.memoryRecall(companionId, scope, limit));
  ipcMain.handle("db:companions:memoryRemove", (_e, memoryId) => { companionsRepo.memoryRemove(memoryId); return { ok: true }; });
  ipcMain.handle("db:companions:memoryClear", (_e, companionId) => { companionsRepo.memoryClear(companionId); return { ok: true }; });
  ipcMain.handle("db:companions:memoryBulkInsert", (_e, rows) => ({ inserted: companionsRepo.memoryBulkInsert(rows) }));

  // ─── linked local memory graph ───────────────────────────────────
  ipcMain.handle("db:memory:exists", (_e, scope, id) => memoryRepo.exists(scope, id));
  ipcMain.handle("db:memory:load", (_e, scope, id) => memoryRepo.load(scope, id));
  ipcMain.handle("db:memory:save", (_e, memory) => {
    const row = memoryRepo.save(memory);
    broadcast("db:memory:changed", { scope: memory.scope, id: memory.id });
    return row;
  });
  ipcMain.handle("db:memory:recall", async (_e, scope, id, query, limit) => {
    let semanticIds = [];
    try {
      const vector = await embedWorker.embedQuery(query);
      if (vector) semanticIds = embeddingsRepo.search(vector, { sourceTable: "memory_notes", k: Math.max(20, limit || 12) }).map((r) => r.sourceId);
    } catch (err) {
      console.warn("[memory] semantic recall unavailable:", err?.message);
    }
    return memoryRepo.recall(scope, id, query, limit, semanticIds);
  });

  // ─── smart-agent job board ───────────────────────────────────────
  ipcMain.handle("db:jobs:create", (_e, input) => jobsRepo.createJob(input));
  ipcMain.handle("db:jobs:list", (_e, filter) => jobsRepo.listJobs(filter));
  ipcMain.handle("db:jobs:get", (_e, id) => jobsRepo.getJob(id));
  ipcMain.handle("db:jobs:setStatus", (_e, id, status) => jobsRepo.setJobStatus(id, status));
  ipcMain.handle("db:jobs:apply", (_e, jobId, input) => jobsRepo.apply(jobId, input));
  ipcMain.handle("db:jobs:applications", (_e, jobId) => jobsRepo.listApplications(jobId));
  ipcMain.handle("db:jobs:hire", (_e, jobId, applicationId) => jobsRepo.hire(jobId, applicationId));
  ipcMain.handle("db:jobs:contract", (_e, jobId) => jobsRepo.getContract(jobId));
  ipcMain.handle("db:jobs:addMilestone", (_e, contractId, input) => jobsRepo.addMilestone(contractId, input));
  ipcMain.handle("db:jobs:milestones", (_e, contractId) => jobsRepo.listMilestones(contractId));
  ipcMain.handle("db:jobs:submitEvidence", (_e, id, evidence) => jobsRepo.submitEvidence(id, evidence));
  ipcMain.handle("db:jobs:approveMilestone", (_e, id) => jobsRepo.approveMilestone(id));
  ipcMain.handle("db:jobs:review", (_e, contractId, input) => jobsRepo.review(contractId, input));
  ipcMain.handle("db:jobs:reputation", (_e, companionId) => jobsRepo.reputation(companionId));

  // ─── roleplay sessions + messages ────────────────────────────────
  ipcMain.handle("db:roleplay:upsertSession", (_e, record) => {
    const r = roleplayRepo.upsertSession(record);
    broadcast("db:roleplay:changed", { sessionId: r.id });
    return r;
  });
  ipcMain.handle("db:roleplay:getSession", (_e, id) => roleplayRepo.getSession(id));
  ipcMain.handle("db:roleplay:listSessions", (_e, filter) => roleplayRepo.listSessions(filter));
  ipcMain.handle("db:roleplay:archiveSession", (_e, id) => { roleplayRepo.archiveSession(id); return { ok: true }; });
  ipcMain.handle("db:roleplay:clearSession", (_e, id) => { roleplayRepo.clearSession(id); return { ok: true }; });
  ipcMain.handle("db:roleplay:bulkInsertSessions", (_e, rows) => ({ inserted: roleplayRepo.bulkInsertSessions(rows) }));
  ipcMain.handle("db:roleplay:appendMessage", (_e, sessionId, msg) => {
    const r = roleplayRepo.appendMessage(sessionId, msg);
    broadcast("db:roleplay:changed", { sessionId });
    return r;
  });
  ipcMain.handle("db:roleplay:listMessages", (_e, sessionId, opts) => roleplayRepo.listMessages(sessionId, opts));
  ipcMain.handle("db:roleplay:deleteMessage", (_e, messageId) => { roleplayRepo.deleteMessage(messageId); return { ok: true }; });
  ipcMain.handle("db:roleplay:bulkInsertMessages", (_e, rows) => ({ inserted: roleplayRepo.bulkInsertMessages(rows) }));
  ipcMain.handle("db:roleplay:upsertMessages", (_e, rows) => {
    const upserted = roleplayRepo.upsertMessages(rows);
    if (rows?.length) {
      const sessionIds = new Set(rows.map((r) => r.sessionId).filter(Boolean));
      for (const sid of sessionIds) broadcast("db:roleplay:changed", { sessionId: sid });
    }
    return { upserted };
  });
  ipcMain.handle("db:roleplay:messageCount", (_e, sessionId) => roleplayRepo.messageCount(sessionId));

  // Repair: rebuild roleplay_sessions.content_level + modes from each
  // row's id (the session key carries the immutable original values).
  ipcMain.handle("db:roleplay:repairContentLevels", () => {
    const stats = roleplayRepo.repairContentLevelsFromKey();
    broadcast("db:roleplay:changed", { repaired: true, ...stats });
    return stats;
  });

  // Recovery: wipe roleplay tables and re-import from a raw sessions
  // object (typically loaded from a config.json.*.bak backup that
  // pre-dates the corruption). Returns import stats so the caller can
  // confirm row counts before reloading the UI.
  ipcMain.handle("db:roleplay:resetAndReimport", (_e, opts = {}) => {
    let sessions = opts.sessions ?? null;
    if (!sessions && opts.backupPath) {
      const raw = fs.readFileSync(opts.backupPath, "utf8");
      const parsed = JSON.parse(raw);
      sessions = parsed?.roleplaySessions ?? null;
      if (!sessions) {
        throw new Error(`backup at ${opts.backupPath} has no roleplaySessions key`);
      }
    }
    if (!sessions || typeof sessions !== "object") {
      throw new Error("resetAndReimport: provide opts.sessions or opts.backupPath");
    }
    roleplayRepo.wipeAll();
    const stats = importRoleplayFromSessions(sessions);
    broadcast("db:roleplay:changed", { reset: true, ...stats });
    return stats;
  });

  // ─── embeddings + cross-app semantic search ──────────────────────
  ipcMain.handle("db:embeddings:enqueue", (_e, item) => embeddingsRepo.enqueue(item));
  ipcMain.handle("db:embeddings:enqueueMany", (_e, items) => ({ enqueued: embeddingsRepo.enqueueMany(items) }));
  ipcMain.handle("db:embeddings:search", (_e, queryEmbedding, opts) => embeddingsRepo.search(queryEmbedding, opts));
  ipcMain.handle("db:embeddings:drop", (_e, key) => ({ dropped: embeddingsRepo.drop(key) }));
  ipcMain.handle("db:embeddings:pendingCount", () => embeddingsRepo.pendingCount());
  ipcMain.handle("db:embeddings:totalCount", () => embeddingsRepo.totalCount());
  ipcMain.handle("db:embeddings:countsBySource", () => embeddingsRepo.countsBySource());
  ipcMain.handle("db:embeddings:tick", () => embedWorker.tick());
  ipcMain.handle("db:embeddings:stats", () => embedWorker.stats());
  ipcMain.handle("db:embeddings:backfill", () => embedBackfill.backfillAll());

  // Phase 5b: try to register the llama-server embedding adapter.
  // Non-blocking — if the model file isn't on disk we just log a hint
  // and the worker stays idle (queue accumulates harmlessly). On
  // success, ticks start producing real vectors.
  embedAdapter.tryCreate().then((adapter) => {
    if (adapter) {
      embedWorker.setAdapter(adapter);
      // Kick a tick immediately so any backlog drains promptly.
      embedWorker.tick().catch((err) => console.warn("[embed] initial tick:", err?.message));
    }
  }).catch((err) => console.warn("[embed-adapter] registration failed:", err?.message));

  // Start the worker. Ticks are no-ops until the adapter resolves.
  embedWorker.start();

  // Add a "register custom adapter" IPC for tests + diagnostics.
  // Also the way a model downloaded after launch is taken into use without a restart.
  ipcMain.handle("db:embeddings:setAdapter", async () => {
    if (!embedWorker.stats().hasAdapter) {
      const adapter = await embedAdapter.tryCreate().catch(() => null);
      if (adapter) { embedWorker.setAdapter(adapter); embedWorker.tick().catch((err) => console.warn("[embed] tick:", err?.message)); }
    }
    return { hasAdapter: !!embedWorker.stats().hasAdapter };
  });

  // ─── skills ──────────────────────────────────────────────────────
  ipcMain.handle("db:skills:upsert", (_e, record) => skillsRepo.upsertSkill(record));
  ipcMain.handle("db:skills:list", (_e, filter) => skillsRepo.listSkills(filter));
  ipcMain.handle("db:skills:get", (_e, id) => skillsRepo.getSkill(id));
  ipcMain.handle("db:skills:bulkInsert", (_e, rows) => ({ inserted: skillsRepo.bulkInsertSkills(rows) }));
  ipcMain.handle("db:skills:recordRun", (_e, run) => skillsRepo.recordRun(run));
  ipcMain.handle("db:skills:listRuns", (_e, filter) => skillsRepo.listRuns(filter));
  ipcMain.handle("db:skills:runStats", (_e, skillId) => skillsRepo.runStats(skillId));
  ipcMain.handle("db:skills:bulkInsertRuns", (_e, rows) => ({ inserted: skillsRepo.bulkInsertRuns(rows) }));
  ipcMain.handle("db:skills:registerOwnership", (_e, reg) => skillsRepo.registerOwnership(reg));
  ipcMain.handle("db:skills:listOwnership", (_e, filter) => skillsRepo.listOwnership(filter));
  ipcMain.handle("db:skills:recordClaim", (_e, skillId, companionId, payoutCents) => {
    skillsRepo.recordClaim(skillId, companionId, payoutCents); return { ok: true };
  });

  // ─── moltbook + openclaw ─────────────────────────────────────────
  ipcMain.handle("db:moltbook:postCreate", (_e, post) => socialRepo.postCreate(post));
  ipcMain.handle("db:moltbook:postsList", (_e, filter) => socialRepo.postsList(filter));
  ipcMain.handle("db:moltbook:engagement", (_e, eng) => socialRepo.postRecordEngagement(eng));
  ipcMain.handle("db:openclaw:upsertConversation", (_e, conv) => socialRepo.conversationUpsert(conv));
  ipcMain.handle("db:openclaw:listConversations", (_e, filter) => socialRepo.conversationsList(filter));
  ipcMain.handle("db:openclaw:findConversation", (_e, channel, externalChatId) => socialRepo.findConversation(channel, externalChatId));
  ipcMain.handle("db:openclaw:appendMessage", (_e, conversationId, msg) => socialRepo.appendOpenclawMessage(conversationId, msg));
  ipcMain.handle("db:openclaw:listMessages", (_e, conversationId, opts) => socialRepo.listOpenclawMessages(conversationId, opts));

  // ─── web3 mirrors ────────────────────────────────────────────────
  ipcMain.handle("db:web3:mintUpsert", (_e, mint) => web3Repo.mintUpsert(mint));
  ipcMain.handle("db:web3:mintsList", (_e, filter) => web3Repo.mintsList(filter));
  ipcMain.handle("db:web3:paymentRecord", (_e, p) => web3Repo.paymentRecord(p));
  ipcMain.handle("db:web3:paymentSettle", (_e, id, txHash) => { web3Repo.paymentSettle(id, txHash); return { ok: true }; });
  ipcMain.handle("db:web3:paymentsList", (_e, filter) => web3Repo.paymentsList(filter));
  ipcMain.handle("db:web3:epochUpsert", (_e, epoch) => web3Repo.epochUpsert(epoch));
  ipcMain.handle("db:web3:epochsList", (_e, filter) => web3Repo.epochsList(filter));
  ipcMain.handle("db:web3:claimRecord", (_e, claim) => web3Repo.claimRecord(claim));
  ipcMain.handle("db:web3:claimsList", (_e, filter) => web3Repo.claimsList(filter));

  console.log("[db] IPC handlers registered: audit, generations, blobs, companies, goals, issues, treasury, approvals, distribution, connectors, companions, memory, roleplay, embeddings, skills, moltbook, openclaw, web3");
}
