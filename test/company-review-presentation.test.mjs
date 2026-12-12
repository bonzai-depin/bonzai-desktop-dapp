import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import { artifactText, artifactLanguage, artifactTitle } from '../src/services/company/artifactPresentation.js';
import { inboxItems } from '../src/services/company/inboxPresentation.js';
import { bonzaiCodeBlockPlugin } from '../src/shared/markdownCode.js';

test('workflow records render structured results as code and preserve ordinary Markdown',()=>{
  const record={pipeline:'skill',payload:'{"tasks":["Inspect filters"],"done":false}'};
  assert.equal(artifactLanguage(record),'json');assert.match(artifactText(record),/\n  "tasks"/);
  assert.equal(artifactLanguage({pipeline:'text',payload:'# Inspection\n\n- Measure flow'}),'');
  assert.equal(artifactLanguage({pipeline:'fineTune',payload:{status:'completed'}}),'json');
  assert.equal(artifactLanguage({pipeline:'3d',meta:{format:'javascript'}}),'javascript');
  assert.equal(artifactTitle({payload:'<think>hidden</think>\n# **Inspection**'}),'Inspection');
});
test('shared code renderer highlights common aliases and escapes generated markup',()=>{
  const md=new MarkdownIt({html:false}).use(bonzaiCodeBlockPlugin);
  const html=md.render('```js\nconst value = "<img src=x onerror=alert(1)>";\n```');
  assert.match(html,/bz-code-token--keyword[^>]*>const/);
  assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);assert.match(html,/aria-label="Copy code"/);
  assert.match(md.render('```python\n# preserved comment\n```'),/bz-code-token--comment/);
});
test('review queue retains distinct records and hides completed messages until history is requested',()=>{
  const state={approvals:[{id:'same',action:{type:'email.send',subject:'Approval'}}],gmao:{documentIntake:[{id:'same',status:'to_review',originalName:'Quote.pdf'}],outbox:[{id:'draft',status:'draft'},{id:'unknown',status:'unknown'},{id:'sent',status:'delivered'}],notifications:[{id:'ready',deliveryStatus:'ready'}]}};
  const items=inboxItems(state);
  assert.equal(items.length,5);assert.equal(new Set(items.map(item=>item.key)).size,5);
  assert.ok(items.every(item=>item.pending));assert.equal(inboxItems(state,'fr',true).filter(item=>!item.pending).length,1);
  assert.equal(inboxItems(state,'fr')[0].status,'Validation requise');
});

test('one state of one job is one line to prepare, however many times it was queued',async()=>{
  const {pendingNotifications,notificationTitle,orderName}=await import('../src/services/company/notificationPresentation.js');
  const {reviewCount}=await import('../src/services/company/workspaceNavigation.js');
  // Seven rows for one work order and one state filled "À traiter" with the same line seven
  // times: the owner could not tell whether seven things or one were waiting.
  const row=(id,extra={})=>({id,workOrderId:'wo1',notificationType:`triaged-00000000-0000-4000-8000-00000000000${id}`,channel:'email',recipient:'client@example.invalid',subject:'OI OI-001 : état validé',deliveryStatus:'ready',metadata:{status:'triaged'},preparedAt:Number(id),...extra});
  const queued=[1,2,3,4,5,6,7].map(n=>row(String(n)));
  const other=row('8',{workOrderId:'wo2'}),next=row('9',{metadata:{status:'assigned'},notificationType:'assigned-x'}),done=row('0',{deliveryStatus:'prepared'});
  const shown=pendingNotifications([...queued,other,next,done]);
  assert.deepEqual(shown.map(n=>[n.id,n.repeats]),[['7',7],['8',1],['9',1]],'the latest stands for its twins; another job or another state stays its own line');
  // The reference is named once, also on rows stored before this was mended.
  assert.equal(shown[0].subject,'OI-001 : état validé');
  assert.equal(notificationTitle("Prise en charge de l'OI OI_000100001"),"Prise en charge de l'OI_000100001");
  assert.equal(notificationTitle('OI 4512 : état validé'),'OI 4512 : état validé');
  assert.deepEqual([orderName('OI-001'),orderName('OT-2026-00001'),orderName('4512'),orderName('OISEAU-1')],['OI-001','OT-2026-00001','OI 4512','OI OISEAU-1']);
  // The list and the count beside it agree.
  const state={gmao:{notifications:[...queued,other,next,done]}};
  assert.equal(inboxItems(state).filter(item=>item.kind==='notification').length,3);
  assert.equal(reviewCount(state),3);
});

// A message the owner said left reads as their statement in the inbox history too, never as the provider's acceptance.
test('a message stated as sent reads as the owner\'s statement in the inbox history', () => {
  const said = { id: 'm1', channel: 'email', status: 'submitted', recipient: 'client@acme.example', subject: 'OT-1', receipt: { manuallyReconciled: true, statedBy: 'Camille' } };
  const taken = { ...said, id: 'm2', receipt: { providerId: 'p-1' } };
  const status = (locale, record) => inboxItems({ gmao: { outbox: [record] } }, locale, true).find((i) => i.kind === 'message').status;
  assert.deepEqual([status('fr', said), status('en', said), status('en', taken) === status('en', said)], ['Déclaré parti par Camille', 'Stated as sent by Camille', false]);
});
