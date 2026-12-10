import { pendingNotifications } from "./notificationPresentation.js";
import { workflowReviewApprovals, workflowReviewTasks } from './workflowReview.js';

// Navigation follows the outcome: creative workflows review generated results;
// operational teams retain their domain queues and incoming records.
export const workspaceViews = [
  ['overview','Today','space_dashboard'],
  ['studio','Workflow','auto_awesome'],
  ['getting-started','Getting started','help_outline'],
  ['grants','Grant dossiers','account_balance'],
  ['tenders','Public tenders','gavel'],
  ['sales','Customers & sales','handshake'],
  ['command', 'Chat', 'chat_bubble'],
  ['issues', 'Backlog', 'checklist'], ['activity', 'Activity', 'graphic_eq'],
  ['approvals', 'Inbox', 'inbox'], ['deliverables', 'Results', 'folder_open'],
  ['org', 'Team', 'groups'], ['mission', 'Mission', 'flag'], ['register', 'Company register', 'menu_book'],
  ['connectors', 'Tools', 'extension'], ['charter', 'Team settings', 'settings'],
  ['billing', 'Billing', 'receipt_long'], ['purchasing', 'Purchasing', 'shopping_bag'],
].map(([value, label, icon]) => ({ key: value, value, label, icon }));

export const maintenanceViews = [
  ['today', 'today', 'Today', 'space_dashboard'],
  ['schedule', 'planning', 'Schedule', 'calendar_month'],
  ['work-orders', 'interventions', 'Work orders', 'assignment'],
  ['clients', 'clients', 'Clients', 'domain'],
  ['parts', 'purchasing', 'Parts requests', 'shopping_bag'],
  ['operations-settings', 'settings', 'Operations settings', 'settings'],
].map(([key, focus, label, icon]) => ({ key, value: 'gmao', focus, label, icon }));

const maintenanceAliases = {
  gmao: 'today', cockpit: 'today', 'maintenance-cockpit': 'today', 'sla-risk': 'today',
  preventive: 'planning', dispatch: 'interventions',
  assets: 'settings', compliance: 'settings',
};
const reviewAliases = ['ai', 'documents', 'outbox', 'review'];
const viewByValue = value => workspaceViews.find(view => view.value === value);
export function maintenanceDestination(focus = 'today') {
  if (['finance', 'billing'].includes(focus)) return viewByValue('billing');
  if (reviewAliases.includes(focus)) return viewByValue('approvals');
  const normalized = maintenanceAliases[focus] || focus;
  return maintenanceViews.find(view => view.key === normalized || view.focus === normalized) || maintenanceViews[0];
}

// Domain queues retain their identity instead of collapsing into the team backlog.
export function domainWorkspaceViews(channels = []) {
  return channels.filter(item => !['pipeline'].includes(item.key) && (item.view || item.value) === 'issues' && !['work', 'issues', 'receivables'].includes(item.key))
    .map(item => ({ ...item, value: 'issues', section: item.key, domain: true }));
}
export function supportsBilling(channels = []) {
  return channels.some(item => (item.view || item.value) === 'gmao' || item.key === 'receivables' || item.key === 'billing');
}
export function workInDomain(issue, key) {
  return issue?.labels?.includes(`workspace:${key}`);
}

export function workspaceSection(view, focus, maintenance = false) {
  if (view === 'gmao') {
    const destination = maintenanceDestination(focus);
    if (destination.key === 'operations-settings') return 'settings';
    return destination.key;
  }
  if (view === 'approvals') return 'approvals';
  if (view === 'treasury') return 'charter';
  if (view === 'team-exchanges') return 'command';
  return viewByValue(view)?.value || (maintenance ? 'today' : 'command');
}

// Resolve saved blueprint links and current UI destinations through one path.
export function resolveWorkspaceDestination(key, channels = [], maintenance = false) {
  if (key && typeof key === 'object') {
    const target = resolveWorkspaceDestination(key.view, channels, maintenance);
    return { ...target, ...(key.section ? { section: key.section } : {}) };
  }
  const workflow = channels.some(item => (item.view || item.value) === 'studio');
  const purchasing = channels.some(item => item.key === 'purchasing-room' || item.view === 'purchasing');
  const finance = channels.some(item => item.key === 'cash' || item.key === 'receivables');
  const grants = channels.some(item => (item.view || item.value) === 'grants');
  const tenders = channels.some(item => (item.view || item.value) === 'tenders');
  const fallback = workflow ? viewByValue('studio') : grants ? viewByValue('grants') : tenders ? viewByValue('tenders') : maintenance ? maintenanceViews[0] : purchasing ? viewByValue('purchasing') : domainWorkspaceViews(channels)[0] || viewByValue(finance && supportsBilling(channels) ? 'billing' : 'command');
  if (!key) return workflow ? viewByValue('studio') : maintenance ? maintenanceViews[0] : viewByValue('overview');
  // These legacy destinations create goals through CEO planning. Native
  // workflows instead collect their inputs and execute explicit tasks.
  if (workflow && ['mission', 'command', 'chat', 'requests', 'team-exchanges'].includes(key)) return viewByValue('studio');
  if (key === 'intake') return {...viewByValue('approvals'),key:'intake',focus:'intake'};
  if (['revenue','pipeline','sales'].includes(key) && channels.some(c=>['revenue','pipeline'].includes(c.key)||c.view==='sales')) return viewByValue('sales');
  if (['finance', 'billing', 'receivables'].includes(key)) return supportsBilling(channels) || maintenance ? viewByValue('billing') : fallback;
  const domain = domainWorkspaceViews(channels).find(item => item.key === key);
  if (domain) return domain;
  if (['purchasing-room', 'purchasing'].includes(key) && purchasing) return viewByValue('purchasing');
  if (['team-exchanges', 'chat', 'requests'].includes(key)) return viewByValue('command');
  if (key === 'backlog') return viewByValue('issues');
  if (key === 'team') return viewByValue('org');
  if (key === 'tools') return viewByValue('connectors');
  if (key === 'team-settings') return viewByValue('charter');
  if (key === 'settings') return maintenance ? maintenanceDestination('settings') : viewByValue('charter');
  if (maintenance && (reviewAliases.includes(key) || key in maintenanceAliases || maintenanceViews.some(view => view.key === key || view.focus === key))) return maintenanceDestination(key);
  const channel = channels.find(item => item.key === key || item.value === key || item.view === key);
  if (channel) {
    const value = channel.value || channel.view;
    if (workflow && ['mission', 'command', 'team-exchanges'].includes(value)) return viewByValue('studio');
    if (value === 'team-exchanges') return viewByValue('command');
    return value === 'gmao' ? maintenanceDestination(channel.focus || channel.domainView)
      : viewByValue(value) || fallback;
  }
  if (key === 'work') return maintenance ? maintenanceDestination('work-orders') : viewByValue('issues');
  return viewByValue(key) || fallback;
}

export const needsMessageReview = message => ['draft', 'unknown', 'failed'].includes(message.status);
export function reviewCount(state = {}) {
  const gmao = state.gmao || {};
  return (state.approvals || []).length
    + (state.intakeReviewCount || 0)
    + (gmao.documentIntake || []).filter(document => document.status === 'to_review').length
    + (gmao.outbox || []).filter(needsMessageReview).length
    + pendingNotifications(gmao.notifications).length;
}

/** The groups of the navigation, in order: three in the view row, the last in the team dock. */
export const NAVIGATION_GROUPS = Object.freeze([
  { key: 'work', label: 'Travail de l’équipe' },
  { key: 'owner', label: 'Ce qui vous attend' },
  { key: 'help', label: 'Aide et réglages' },
  { key: 'team', label: 'L’équipe' },
]);
export function workspaceNavigation(channels, state = {}, charter = {}) {
  const workflow = channels.some(item => (item.view || item.value) === 'studio');
  const maintenance = channels.some(item => (item.view || item.value) === 'gmao');
  const purchasing = channels.some(item => item.key === 'purchasing-room' || (item.view || item.value) === 'purchasing');
  const inbox = { ...viewByValue('approvals'), section: 'approvals',
    ...(workflow ? { label: 'Review', icon: 'fact_check' } : {}),
    badge: workflow ? workflowReviewApprovals(state, charter).length + workflowReviewTasks(state, charter).length : reviewCount(state) + workflowReviewTasks(state, charter).length };
  // The register is the company's, not the team's work: every team reads it, from the dock behind the work.
  const teamViews = (workflow ? ['org', 'issues', 'activity', 'register', 'connectors', 'charter'] : ['org', 'mission', 'issues', 'command', 'activity', 'register', 'connectors', 'charter']).map(value => ({
    ...viewByValue(value), section: value, utility: true,
  }));
  const settings = { ...(maintenance ? maintenanceDestination('settings') : viewByValue('charter')), key: 'settings', label: 'Operations settings', section: 'settings' };
  const deliverables = { ...viewByValue('deliverables'), section: 'deliverables' };
  // The order of a working day, in groups a person can see: the team's work, then what waits for
  // the owner, then help and settings; the dock holds the team behind the work. Every item has an
  // icon and a label, and no destination appears twice.
  const work = [
    ...(!maintenance && !channels.some(c => (c.view || c.value) === 'studio') ? [{...viewByValue('overview'),section:'overview'}] : []),
    ...(workflow ? [{ ...viewByValue('studio'), section: 'studio' }] : []),
    ...(channels.some(c=>['revenue','pipeline'].includes(c.key)||c.view==='sales') ? [{...viewByValue('sales'),section:'sales'}] : []),
    ...(channels.some(item => (item.view || item.value) === 'grants') ? [{...viewByValue('grants'),section:'grants'}] : []),
    ...(channels.some(item => (item.view || item.value) === 'tenders') ? [{...viewByValue('tenders'),section:'tenders'}] : []),
    ...(maintenance ? maintenanceViews.slice(0, 5).map(view => ({ ...view, section: view.key })) : []),
    ...(purchasing ? [{ ...viewByValue('purchasing'), section: 'purchasing' }] : []),
    ...(!maintenance && !purchasing ? domainWorkspaceViews(channels).map(view => ({ ...view, badge: (state.issues || []).filter(issue => workInDomain(issue, view.key) && !['done', 'cancelled'].includes(issue.status)).length || null })) : []),
    ...(supportsBilling(channels) ? [{ ...viewByValue('billing'), section: 'billing' }] : []),
  ];
  const help = [{ ...viewByValue('getting-started'), section: 'getting-started' }, ...(maintenance ? [settings] : [])];
  const grouped = (group, views) => views.map(view => ({ ...view, group }));
  return [...grouped('work', work), ...grouped('owner', [inbox, deliverables]), ...grouped('help', help), ...grouped('team', teamViews)];
}

/**
 * The order in which the tabs of the view row leave it for the "More" menu when the row is too
 * narrow: help and settings first, then Results, then the work tabs from the last to the first.
 * The tab the owner is on and what waits for their decision leave last: as long as the row shows
 * anything, it shows where they are and what waits for them.
 */
export function rowLeavingOrder(views, currentSection) {
  const row = views.filter(view => view.group !== 'team');
  const kept = view => view.section === currentSection || view.section === 'approvals';
  const of = group => row.filter(view => view.group === group && !kept(view)).reverse();
  const last = [...row.filter(view => view.section === currentSection && view.section !== 'approvals'), ...row.filter(view => view.section === 'approvals')];
  return [...of('help'), ...of('owner'), ...of('work'), ...last].map(view => view.key);
}

/**
 * What gives way in the team toolbar when it is too narrow, in order. Labels of what is not a
 * team go first, since an icon with its tooltip still says what it is: the state's sentence (its
 * dot stays), then the labels of "Import a workflow", "Workflows home" and "New workflow". Only
 * then do teams leave for the "Other teams" menu, from the last to the first; then the label of
 * "My workflows"; the team that is open leaves last. The buttons themselves never leave.
 */
export function toolbarGivingWay(teamIds, activeId) {
  const others = teamIds.filter(id => id !== activeId).reverse();
  return ['state', 'import', 'home', 'new', ...others.map(id => `team:${id}`), 'all', ...(teamIds.includes(activeId) ? [`team:${activeId}`] : [])];
}
