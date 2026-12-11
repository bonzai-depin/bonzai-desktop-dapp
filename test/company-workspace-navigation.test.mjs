import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceNavigation,workspaceSection,reviewCount,resolveWorkspaceDestination,maintenanceDestination,NAVIGATION_GROUPS,rowLeavingOrder,toolbarGivingWay,workspaceViews,maintenanceViews} from '../src/services/company/workspaceNavigation.js';
import {VIEW_DESCRIPTIONS,viewDescription} from '../src/services/company/guide/viewGuide.js';
import {operationText} from '../src/i18n/operations.js';
import {companyScreenRows} from '../src/i18n/screen-company.js';
import {buildWorkspaceBlueprint,hydrateWorkspaceChannels} from '../src/services/company/workspaceBlueprints.js';

test('GMAO starts with the daily cockpit, schedule, work orders and clients as direct destinations',()=>{
 const views=workspaceNavigation([{view:'gmao'},{view:'gmao'},{view:'issues'}]);
 assert.deepEqual(views.map(view=>view.label),['Today','Schedule','Work orders','Clients','Parts requests','Billing','Inbox','Results','Getting started','Operations settings','Team','Mission','Backlog','Chat','Activity','Company register','Tools','Team settings']);
 assert.equal(new Set(views.map(view=>view.key)).size,views.length);
 assert.ok(!views.some(view=>['Maintenance','Work','Other teams'].includes(view.label)));
 for(const view of views)assert.equal(workspaceSection(view.value,view.focus,true),view.section);
 assert.equal(workspaceSection('gmao','purchasing',true),'parts');
 assert.equal(workspaceSection('gmao','settings',true),'settings');
});
test('default landing follows business context while explicit task/result deep links remain intact',()=>{
 const channels=hydrateWorkspaceChannels(buildWorkspaceBlueprint({templateId:'hvac_residential'}),{});
 assert.equal(resolveWorkspaceDestination('',channels,true).key,'today');
 assert.equal(resolveWorkspaceDestination('gmao',channels,true).key,'today');
 assert.equal(resolveWorkspaceDestination('command',channels,true).value,'command');
 assert.equal(resolveWorkspaceDestination('deliverables',channels,true).value,'deliverables');
 assert.equal(resolveWorkspaceDestination('preventive',channels,true).key,'schedule');
 assert.equal(resolveWorkspaceDestination('dispatch',channels,true).key,'work-orders');
 assert.equal(resolveWorkspaceDestination('billing',channels,true).key,'billing');
 assert.equal(resolveWorkspaceDestination('finance',channels,true).key,'billing');
 assert.equal(resolveWorkspaceDestination('clients',channels,true).key,'clients');
 for(const review of ['ai','documents','outbox','review'])assert.equal(resolveWorkspaceDestination(review,channels,true).value,'approvals');
 assert.equal(maintenanceDestination('interventions').key,'work-orders');
 assert.equal(resolveWorkspaceDestination('unknown',channels,true).key,'today');
});

test('purchasing and finance teams open their own operational records directly', () => {
 const purchasing=hydrateWorkspaceChannels(buildWorkspaceBlueprint({templateId:'purchasing_team'}),{});
 assert.equal(resolveWorkspaceDestination('',purchasing).value,'overview');
 assert.ok(workspaceNavigation(purchasing).some(view=>view.value==='purchasing'));
 assert.ok(!workspaceNavigation(purchasing).some(view=>view.value==='billing'));
 assert.notEqual(resolveWorkspaceDestination('billing',purchasing).value,'billing');
 assert.equal(resolveWorkspaceDestination('billing',[{key:'receivables',view:'issues'}]).value,'billing');
});
test('other businesses retain their actual tools without fake maintenance pages',()=>{
 const views=workspaceNavigation([]);
 assert.deepEqual(views.map(view=>view.label),['Today','Inbox','Results','Getting started','Team','Mission','Backlog','Chat','Activity','Company register','Tools','Team settings']);
 assert.equal(resolveWorkspaceDestination('').value,'overview');
 assert.equal(resolveWorkspaceDestination('work').value,'issues');
 assert.equal(workspaceSection('connectors'),'connectors');
});
test('Inbox counts pending human decisions, not already reviewed documents or sent messages',()=>{
 const state={approvals:[{id:'approval'}],gmao:{documentIntake:[{status:'to_review'},{status:'accepted'}],outbox:[{status:'draft'},{status:'failed'},{status:'unknown'},{status:'submitted'},{status:'delivered'}],notifications:[{deliveryStatus:'ready'},{deliveryStatus:'prepared'}]}};
 assert.equal(reviewCount(state),6);
 assert.equal(workspaceNavigation([{view:'gmao'}],state).find(view=>view.value==='approvals').badge,6);
});

test('all team views stay together and old links resolve to the same work',()=>{
 for(const channels of [[],[{view:'gmao'}]]) {
  const views=workspaceNavigation(channels);
  assert.deepEqual(views.filter(view=>view.utility).map(view=>view.label),['Team','Mission','Backlog','Chat','Activity','Company register','Tools','Team settings']);
  for(const view of views.filter(view=>view.utility)) assert.equal(workspaceSection(view.value),view.section);
 }
 for(const key of ['chat','requests','command','team-exchanges'])assert.equal(resolveWorkspaceDestination(key).value,'command');
 assert.equal(resolveWorkspaceDestination('backlog').value,'issues');
 assert.equal(resolveWorkspaceDestination('mission').value,'mission');
});

test('Tools and Team settings are direct team controls, independent from operation settings',()=>{
 const views=workspaceNavigation([{view:'gmao'}]);
 for(const value of ['connectors','charter']) {
  const view=views.find(item=>item.value===value);assert.equal(view.utility,true);
  assert.equal(workspaceSection(value,'settings',true),value);
 }
 assert.equal(resolveWorkspaceDestination('tools').value,'connectors');
 assert.equal(resolveWorkspaceDestination('team-settings').value,'charter');
 assert.equal(resolveWorkspaceDestination('settings',[],true).value,'gmao');
 assert.ok(!workspaceNavigation([]).some(item=>item.label==='Operations settings'));
});


test('the two settings are named apart, and neither is an unlabelled gear', () => {
 const views = workspaceNavigation([{ view: 'gmao' }]);
 const settings = views.filter(view => view.icon === 'settings');
 assert.deepEqual(settings.map(view => [view.label, view.group]), [['Operations settings', 'help'], ['Team settings', 'team']]);
 assert.notEqual(settings[0].value, settings[1].value);
});

// The owner must never be lost: the row reads in the order of a working day, in three groups,
// every tab says its name, and a place is reached from one tab only.
const TEAM_TYPES = {
 maintenance: [{ view: 'gmao' }, { view: 'issues' }],
 workflow: [{ view: 'studio' }],
 purchasing: [{ key: 'purchasing-room', view: 'purchasing' }],
 sales: [{ key: 'pipeline', view: 'sales' }],
 grants: [{ view: 'grants' }],
 tenders: [{ view: 'tenders' }],
 domains: [{ key: 'support', view: 'issues', label: 'Support', icon: 'support_agent' }, { key: 'receivables', view: 'issues' }],
 plain: [],
};
const EXPECTED = {
 maintenance: { work: ['Today', 'Schedule', 'Work orders', 'Clients', 'Parts requests', 'Billing'], owner: ['Inbox', 'Results'], help: ['Getting started', 'Operations settings'] },
 workflow: { work: ['Workflow'], owner: ['Review', 'Results'], help: ['Getting started'] },
 purchasing: { work: ['Today', 'Purchasing'], owner: ['Inbox', 'Results'], help: ['Getting started'] },
 sales: { work: ['Today', 'Customers & sales'], owner: ['Inbox', 'Results'], help: ['Getting started'] },
 grants: { work: ['Today', 'Grant dossiers'], owner: ['Inbox', 'Results'], help: ['Getting started'] },
 tenders: { work: ['Today', 'Public tenders'], owner: ['Inbox', 'Results'], help: ['Getting started'] },
 domains: { work: ['Today', 'Support', 'Billing'], owner: ['Inbox', 'Results'], help: ['Getting started'] },
 plain: { work: ['Today'], owner: ['Inbox', 'Results'], help: ['Getting started'] },
};
for (const [type, channels] of Object.entries(TEAM_TYPES)) test(`${type} team: work, then what waits for the owner, then help; the team in the dock`, () => {
 const views = workspaceNavigation(channels);
 const groups = Object.fromEntries(NAVIGATION_GROUPS.map(group => [group.key, views.filter(view => view.group === group.key).map(view => view.label)]));
 const { team, ...row } = groups;
 assert.deepEqual(row, EXPECTED[type]);
 assert.deepEqual(team, type === 'workflow' ? ['Team', 'Backlog', 'Activity', 'Company register', 'Tools', 'Team settings'] : ['Team', 'Mission', 'Backlog', 'Chat', 'Activity', 'Company register', 'Tools', 'Team settings']);
 // Groups come in order, never interleaved.
 assert.deepEqual([...new Set(views.map(view => view.group))], NAVIGATION_GROUPS.map(group => group.key));
 assert.ok(views.every(view => view.label && view.icon && view.group), 'every item shows an icon and a label');
 assert.ok(!views.some(view => 'iconOnly' in view), 'no tab is icon-only');
 assert.equal(new Set(views.map(view => view.key)).size, views.length);
 const destinations = views.map(view => [view.value, view.focus || view.section].join(':'));
 assert.equal(new Set(destinations).size, destinations.length, 'no destination appears twice: ' + destinations);
 assert.ok(!views.some(view => view.value === 'market' || /market/i.test(view.label)), 'the agent market is reached from the header only');
 for (const view of views) assert.ok(viewDescription(view), `${view.key} says what it is for`);
});

test('every view a team can show says what it is for', () => {
 for (const view of [...workspaceViews, ...maintenanceViews]) assert.ok(VIEW_DESCRIPTIONS[view.key], `no description for "${view.key}"`);
});

 test('business queues preserve their identity and do not expose unrelated customer billing', () => {
  for (const profile of ['revenue','support','hospitality','creative','commerce','legal','product','knowledge']) {
   const channels=hydrateWorkspaceChannels(buildWorkspaceBlueprint({profile}));
   const domains=channels.filter(view=>view.view==='issues' && view.key!=='work');
   for(const domain of domains) {
    assert.ok(workspaceNavigation(channels).some(view=>view.key===domain.key));
    assert.equal(resolveWorkspaceDestination(domain.key,channels).key,domain.key);
   }
   assert.ok(!workspaceNavigation(channels).some(view=>view.value==='billing'));
   assert.notEqual(resolveWorkspaceDestination('billing',channels).value,'billing');
  }
 });
 test('legacy Paperasse finance blueprints do not turn tax and legal dossiers into invoice teams', () => {
  const legacy=buildWorkspaceBlueprint({profile:'finance'});
  for(const templateId of ['paperasse_accounting','paperasse_personal_tax','paperasse_notarial']) {
   const channels=hydrateWorkspaceChannels(legacy,{},templateId);
   assert.deepEqual(workspaceNavigation(channels).filter(view=>view.domain).map(view=>view.key),['evidence','preparation']);
   assert.ok(!workspaceNavigation(channels).some(view=>view.value==='billing'));
  }
 });

test('a narrow view row keeps where the owner is and what waits for them; help leaves first', () => {
 const views = workspaceNavigation(TEAM_TYPES.maintenance);
 const labels = (section) => rowLeavingOrder(views, section).map(key => views.find(view => view.key === key).label);
 assert.deepEqual(labels('schedule'), ['Operations settings', 'Getting started', 'Results', 'Billing', 'Parts requests', 'Clients', 'Work orders', 'Today', 'Schedule', 'Inbox']);
 // On Results, Results stays: the owner always sees the tab they are on.
 assert.deepEqual(labels('deliverables').slice(-2), ['Results', 'Inbox']);
 assert.deepEqual(labels('approvals').slice(-2), ['Today', 'Inbox']);
 for (const channels of Object.values(TEAM_TYPES)) {
  const all = workspaceNavigation(channels), order = rowLeavingOrder(all, 'overview');
  assert.deepEqual([...order].sort(), all.filter(view => view.group !== 'team').map(view => view.key).sort(), 'every tab of the row has its turn, none twice, none from the dock');
 }
});

test('a narrow toolbar gives up labels before teams, and the open team last', () => {
 // An icon with its tooltip still says what it is; a team in a menu is one click further away.
 assert.deepEqual(toolbarGivingWay(['a', 'b', 'c', 'd'], 'b'), ['state', 'import', 'home', 'new', 'team:d', 'team:c', 'team:a', 'all', 'team:b']);
 assert.deepEqual(toolbarGivingWay(['a', 'b'], null), ['state', 'import', 'home', 'new', 'team:b', 'team:a', 'all']);
 assert.deepEqual(toolbarGivingWay([], 'x'), ['state', 'import', 'home', 'new', 'all']);
});

// Review 37, item 10. An owner who reads Russian found “Team settings”, “Today” and “Inbox” in English on the tabs and
// above the page, beside tips already in Russian. Every name of the navigation is said in the owner's language.
test('every tab, the heading it opens and the navigation itself are named in the owner’s language', () => {
  const names = new Set([...workspaceViews, ...maintenanceViews].map((view) => view.label));
  for (const group of NAVIGATION_GROUPS) names.add(group.label);
  for (const spoken of ['Team workspace', 'Team views']) names.add(spoken);
  assert.ok(names.size >= 28, 'the views, their groups and the two rows are read');
  // A word that is the same in that language is no miss.
  const same = { Mission: ['fr'], Clients: ['fr'], Workflow: ['fr'] };
  for (const name of names) {
    const english = operationText(name, 'en'), french = operationText(name, 'fr');
    assert.ok(english && !/[àâçéèêëîïôùûœ’]/.test(english), `“${name}” has an English name`);
    if (!same[english]?.includes('fr')) assert.notEqual(french, english, `“${english}” is left in English in fr`);
    for (const locale of ['es', 'ja', 'ko', 'ru', 'zh']) {
      const said = operationText(name, locale);
      assert.ok(said && said !== english && said !== french && said !== name, `“${english}” is left as “${said}” in ${locale}`);
    }
  }
  // The tab is called what the list of what was sent to a model calls it: that line opens this page.
  ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'].forEach((locale, index) => {
    assert.equal(operationText('Team settings', locale), companyScreenRows.partSettings[index], `the settings in ${locale}`);
    assert.equal(operationText('Mission', locale), companyScreenRows.partMission[index], `the mission in ${locale}`);
  });
});
