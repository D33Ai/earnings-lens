'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, Building2, Check, CheckCircle2, ClipboardList, Copy, Download, FileCheck2, Fingerprint, History, Lock, RefreshCw, ShieldCheck, Users, X } from 'lucide-react';
import type { WorkspaceSession } from '../hooks/use-research-workspaces.ts';
import type { WorkspaceAccess } from '../src/domain/access.ts';
import type { AuditEvent, GovernanceRecord, ResearchAction, ResearchSummary, StoredResearch, WorkspaceMember } from '../src/domain/research.ts';
import type { ExecutionDetails, ExecutionJob, ExecutionPage } from '../src/domain/execution.ts';
import { ApiRequestError, describeApiError } from '../src/client/api.ts';

type ConsoleTab = 'research' | 'executions' | 'audit' | 'access';
type RunsPage = { runs: ResearchSummary[]; nextCursor: string | null };
type AuditPage = { events: AuditEvent[]; nextCursor: string | null };
type MemberRole = 'analyst' | 'reviewer' | 'viewer';
const assumptionLabels: Record<string, string> = {
  revenueGrowth: 'Revenue growth by year', operatingMargin: 'Operating margin', taxRate: 'Cash tax rate',
  daToRevenue: 'D&A / revenue', capexToRevenue: 'Capex / revenue', nwcToRevenue: 'Working capital / revenue',
  wacc: 'WACC', terminalGrowth: 'Terminal growth', terminalRoic: 'Terminal ROIC',
  evEbitdaMultiple: 'EV / EBITDA multiple', peMultiple: 'P/E multiple',
};
const stateLabels: Record<string, string> = {
  draft: 'Draft', in_review: 'In review', approved: 'Approved', rejected: 'Rejected', released: 'Released',
  running: 'Running', succeeded: 'Completed', failed: 'Failed', indeterminate: 'Outcome uncertain',
};

function Status({ value }: { value: string }) {
  const tone = ['approved', 'released', 'succeeded'].includes(value) ? 'green' : ['in_review', 'running', 'indeterminate'].includes(value) ? 'amber' : '';
  return <span className={`badge ${tone}`}>{stateLabels[value] || value}</span>;
}
function time(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : value;
}
function object(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function text(value: unknown): string { return typeof value === 'string' || typeof value === 'number' ? String(value) : 'Not supplied'; }
function money(value: unknown): string {
  const number = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
  return Number.isFinite(number) ? number.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'Not supplied';
}
function download(filename: string, data: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function merge<T extends { id: string }>(current: T[], next: T[]): T[] {
  const known = new Set(current.map(item => item.id));
  return [...current, ...next.filter(item => !known.has(item.id))];
}
function pageUrl(route: string, cursor: string): string { return `${route}?limit=20&cursor=${encodeURIComponent(cursor)}`; }

export function WorkspaceSelector({ session }: { session: WorkspaceSession }) {
  return <div className="workspace-label enterprise-workspace-selector">
    <Building2 size={19} aria-hidden="true" />
    <div className="enterprise-workspace-control">
      <label htmlFor="research-workspace-select">Research workspace</label>
      {session.enabled ? <>
        <select id="research-workspace-select" value={session.current?.id || ''} disabled={session.loading || session.workspaces.length === 0}
          onChange={event => { void session.select(event.target.value); }} aria-label="Research workspace">
          {!session.current && <option value="">{session.loading ? 'Loading workspaces…' : 'Workspace unavailable'}</option>}
          {session.workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
        </select>
        <small>{session.current ? `${session.current.role} · ${session.current.personal ? 'personal' : 'shared'}` : 'Authenticated access required'}</small>
      </> : <><strong>Research demo</strong><small>Deterministic local analysis</small></>}
      {session.error && <button type="button" className="enterprise-sidebar-retry" onClick={() => { void session.refresh(); }}>Retry workspace connection</button>}
    </div>
  </div>;
}

export function EnterpriseConsole({ session, refreshToken, onNotice, onError }: {
  session: WorkspaceSession; refreshToken: number; onNotice?: (message: string) => void; onError?: (message: string) => void;
}) {
  const [tab, setTab] = useState<ConsoleTab>('research');
  const [runs, setRuns] = useState<ResearchSummary[]>([]);
  const [jobs, setJobs] = useState<ExecutionJob[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [cursors, setCursors] = useState<{ research: string | null; executions: string | null; audit: string | null }>({ research: null, executions: null, audit: null });
  const [record, setRecord] = useState<StoredResearch | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [memberId, setMemberId] = useState('');
  const [memberRole, setMemberRole] = useState<MemberRole>('analyst');
  const revision = useRef(0);
  const actionRevision = useRef(0);
  const currentId = session.current?.id;
  const owner = session.current?.role === 'owner';
  const callbacks = useRef({ onNotice, onError });
  const memberInput = useRef<HTMLInputElement>(null);
  callbacks.current = { onNotice, onError };

  const report = useCallback((failure: unknown) => {
    const message = describeApiError(failure); setError(message); callbacks.current.onError?.(message);
  }, []);
  const notice = useCallback((message: string) => { callbacks.current.onNotice?.(message); }, []);

  const refreshData = useCallback(async () => {
    if (!currentId) return;
    const token = ++revision.current;
    setLoading(true); setError(null);
    const results = await Promise.allSettled([
      session.request<RunsPage>('/api/runs?limit=20'),
      session.request<ExecutionPage>('/api/jobs?limit=20'),
      session.request<AuditPage>('/api/audit?limit=20'),
      owner ? session.request<{ members: WorkspaceMember[] }>('/api/members') : Promise.resolve({ members: [] }),
    ]);
    if (token !== revision.current) return;
    const [research, execution, audit, membership] = results;
    setRuns(research.status === 'fulfilled' ? research.value.runs : []);
    setJobs(execution.status === 'fulfilled' ? execution.value.jobs : []);
    setEvents(audit.status === 'fulfilled' ? audit.value.events : []);
    setMembers(membership.status === 'fulfilled' ? membership.value.members : []);
    setCursors({ research: research.status === 'fulfilled' ? research.value.nextCursor : null, executions: execution.status === 'fulfilled' ? execution.value.nextCursor : null, audit: audit.status === 'fulfilled' ? audit.value.nextCursor : null });
    const failed = results.find(item => item.status === 'rejected');
    if (failed?.status === 'rejected') setError(describeApiError(failed.reason));
    setLoading(false);
  }, [currentId, owner, session.request]);

  useEffect(() => {
    revision.current++; actionRevision.current++; setRecord(null); setReviewed(false); setNote(''); setError(null); setBusy('');
    setRuns([]); setJobs([]); setEvents([]); setMembers([]);
    setCursors({ research: null, executions: null, audit: null });
    if (currentId) void refreshData();
    else setLoading(false);
    return () => { revision.current++; actionRevision.current++; };
  }, [currentId, session.current?.memberVersion, refreshToken, refreshData]);

  async function loadMore(kind: 'research' | 'executions' | 'audit') {
    const cursor = cursors[kind]; if (!cursor || busy || loading) return;
    const token = revision.current; const actionToken = ++actionRevision.current; setBusy(`more:${kind}`); setError(null);
    try {
      if (kind === 'research') {
        const page = await session.request<RunsPage>(pageUrl('/api/runs', cursor));
        if (token !== revision.current) return;
        setRuns(old => merge(old, page.runs)); setCursors(old => ({ ...old, research: page.nextCursor }));
      } else if (kind === 'executions') {
        const page = await session.request<ExecutionPage>(pageUrl('/api/jobs', cursor));
        if (token !== revision.current) return;
        setJobs(old => merge(old, page.jobs)); setCursors(old => ({ ...old, executions: page.nextCursor }));
      } else {
        const page = await session.request<AuditPage>(pageUrl('/api/audit', cursor));
        if (token !== revision.current) return;
        setEvents(old => merge(old, page.events)); setCursors(old => ({ ...old, audit: page.nextCursor }));
      }
    } catch (failure) { if (token === revision.current) report(failure); }
    finally { if (actionToken === actionRevision.current) setBusy(''); }
  }

  async function inspect(id: string) {
    const token = revision.current; const actionToken = ++actionRevision.current; setBusy(`inspect:${id}`); setError(null); setReviewed(false); setNote('');
    try {
      const saved = await session.request<StoredResearch>(`/api/runs?id=${encodeURIComponent(id)}`);
      if (token !== revision.current) return;
      setRecord(saved);
    } catch (failure) { if (token === revision.current) report(failure); }
    finally { if (actionToken === actionRevision.current) setBusy(''); }
  }

  async function transition(action: ResearchAction) {
    if (!record || busy) return;
    if ((action === 'approve' || action === 'reject') && !reviewed) { report(new Error('Review the immutable snapshot and confirm the review checklist first.')); return; }
    if (action === 'reject' && !note.trim()) { report(new Error('Add a reason before rejecting this record.')); return; }
    const token = revision.current; const actionToken = ++actionRevision.current; setBusy(`transition:${action}`); setError(null);
    try {
      const next = await session.request<{ governance: GovernanceRecord }>('/api/governance', {
        method: 'POST', body: JSON.stringify({ runId: record.id, action, expectedVersion: record.governance.version, note }),
      });
      if (token !== revision.current) return;
      setRecord(old => old && old.id === next.governance.runId ? { ...old, governance: next.governance } : old);
      setRuns(old => old.map(run => run.id === next.governance.runId ? { ...run, governance: next.governance } : run));
      setReviewed(false); setNote('');
      notice({ submit: 'Research submitted for independent review.', approve: 'This exact research snapshot was approved.', reject: 'Research rejected. Save a revised snapshot to begin another review.', release: 'Approved research released within this workspace.' }[action]);
      await refreshData();
    } catch (failure) {
      if (token === revision.current) {
        report(failure);
        if (failure instanceof ApiRequestError && ['STALE_RESEARCH_VERSION', 'PERMISSION_DENIED'].includes(failure.code)) {
          setRecord(null); setReviewed(false);
        }
      }
    } finally { if (actionToken === actionRevision.current) setBusy(''); }
  }

  async function executionDetails(job: ExecutionJob, shouldDownload: boolean) {
    const token = revision.current; const actionToken = ++actionRevision.current; setBusy(`execution:${job.id}`); setError(null);
    try {
      const detail = await session.request<ExecutionDetails>(`/api/jobs?id=${encodeURIComponent(job.id)}`);
      if (token !== revision.current) return;
      setJobs(old => old.map(item => item.id === detail.job.id ? detail.job : item));
      if (shouldDownload && detail.integrityVerified) download(`${detail.job.id}.json`, detail);
      else notice(`Execution status: ${stateLabels[detail.job.status] || detail.job.status}. No provider request was repeated.`);
    } catch (failure) { if (token === revision.current) report(failure); }
    finally { if (actionToken === actionRevision.current) setBusy(''); }
  }

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!workspaceName.trim() || busy) return;
    const token = revision.current; const actionToken = ++actionRevision.current; setBusy('create-workspace'); setError(null);
    try {
      const created = await session.request<{ workspace: WorkspaceAccess }>('/api/workspaces', { method: 'POST', body: JSON.stringify({ name: workspaceName.trim() }) });
      if (token !== revision.current) return;
      setWorkspaceName(''); await session.refresh(); await session.select(created.workspace.id);
      notice(`Created ${created.workspace.name}. You are its workspace owner.`);
    } catch (failure) { report(failure); }
    finally { if (actionToken === actionRevision.current) setBusy(''); }
  }

  async function changeMember(userId: string, role: MemberRole | null) {
    if (!userId.trim() || busy) return;
    const token = revision.current; const actionToken = ++actionRevision.current; setBusy(`member:${userId}`); setError(null);
    try {
      await session.request('/api/members', { method: 'POST', body: JSON.stringify({ userId: userId.trim(), role }) });
      if (token !== revision.current) return;
      setMemberId(''); notice(role ? `Workspace access updated to ${role}.` : 'Workspace membership revoked.');
      await refreshData();
    } catch (failure) { if (token === revision.current) report(failure); }
    finally { if (actionToken === actionRevision.current) setBusy(''); }
  }

  async function copyIdentity() {
    if (!session.userId) return;
    try { await navigator.clipboard.writeText(session.userId); notice('Your authenticated user ID was copied.'); }
    catch { report(new Error('Clipboard access is unavailable. Select and copy your user ID below.')); }
  }

  if (!session.enabled) return <section className="panel enterprise-console enterprise-unavailable">
    <div className="panel-heading"><div><h3>Research governance</h3><p>Durable controls for shared investment research</p></div><Lock size={21} /></div>
    <div className="enterprise-body"><p>Sign in to use durable workspace controls. The hosted backend supports workspace roles, immutable snapshots, independent approval, execution recovery, and an audit history.</p><p className="enterprise-muted">The current financial model and downloadable research bundle remain available in this browser.</p></div>
  </section>;

  if (!session.current) return <section className="panel enterprise-console">
    <div className="panel-heading"><div><h3>Research governance</h3><p>{session.loading ? 'Loading your authenticated workspace…' : 'Workspace connection required'}</p></div><ShieldCheck size={21} /></div>
    <div className="enterprise-body">{session.error && <p role="alert">{session.error}</p>}<button className="button secondary" type="button" disabled={session.loading} onClick={() => { void session.refresh(); }}><RefreshCw size={15} />Reconnect workspace</button></div>
  </section>;

  const current = session.current;
  const governance = record?.governance;
  const maySubmit = governance?.state === 'draft' && current.permissions.includes('research:submit') && (current.role === 'owner' || governance.authorId === session.userId);
  const mayReview = governance?.state === 'in_review' && current.permissions.includes('research:review') && governance.authorId !== session.userId;
  const mayRelease = governance?.state === 'approved' && current.permissions.includes('research:release');
  const financials = object(record?.snapshot.financials);
  const assumptions = object(record?.snapshot.assumptions);
  const valuation = object(record?.snapshot.valuation);
  const quantitativeFields = [
    ['revenue', 'Revenue'], ['ebit', 'Operating income'], ['netIncome', 'Net income'], ['operatingCashFlow', 'Operating cash flow'],
    ['capitalExpenditures', 'Capital expenditure'], ['depreciationAmortization', 'D&A'], ['cashAndInvestments', 'Cash and investments'], ['totalDebt', 'Total debt'], ['dilutedShares', 'Diluted shares (millions)'],
  ];

  return <section className="panel enterprise-console" aria-label="Research governance console">
    <div className="panel-heading"><div><h3>Research governance</h3><p>{current.name} · Your role: {current.role}</p></div><div className="button-row"><span className="badge green"><ShieldCheck size={12} />Workspace controls</span><button className="button secondary" type="button" disabled={loading || Boolean(busy)} onClick={() => { void refreshData(); }}><RefreshCw size={15} />{loading ? 'Refreshing…' : 'Refresh'}</button></div></div>
    <div className="enterprise-tabs" role="tablist" aria-label="Workspace records">
      {([{ id: 'research', label: 'Research', icon: FileCheck2 }, { id: 'executions', label: 'AI executions', icon: ClipboardList }, { id: 'audit', label: 'Audit history', icon: History }, { id: 'access', label: 'Workspace access', icon: Users }] as const).map((item, index, all) => <button type="button" key={item.id} id={`enterprise-tab-${item.id}`} role="tab" aria-selected={tab === item.id} aria-controls={`enterprise-panel-${item.id}`} tabIndex={tab === item.id ? 0 : -1} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)} onKeyDown={event => {
        const next = event.key === 'ArrowRight' ? (index + 1) % all.length : event.key === 'ArrowLeft' ? (index + all.length - 1) % all.length : event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : -1;
        if (next >= 0) { event.preventDefault(); setTab(all[next].id); document.getElementById(`enterprise-tab-${all[next].id}`)?.focus(); }
      }}><item.icon size={15} />{item.label}</button>)}
    </div>
    {error && <div className="alert error enterprise-alert" role="alert"><AlertCircle size={18} /><p>{error}</p><button type="button" aria-label="Dismiss workspace error" onClick={() => setError(null)}><X size={15} /></button></div>}
    {loading && <p className="enterprise-loading" role="status">Checking durable records…</p>}

    {tab === 'research' && <div id="enterprise-panel-research" role="tabpanel" aria-labelledby="enterprise-tab-research" className="enterprise-body">
      <p className="enterprise-intro">Save a workspace snapshot, inspect its financial inputs and evidence, then submit it for independent review. Release preserves approval of the exact saved content.</p>
      {!runs.length && !loading ? <div className="enterprise-empty"><FileCheck2 size={25} /><h4>No saved research yet</h4><p>Use “Save workspace snapshot” above to create an immutable draft from the current analysis.</p></div> : <div className="enterprise-record-list">{runs.map(run => <article className={`enterprise-record-row ${record?.id === run.id ? 'selected' : ''}`} key={run.id}><div className="enterprise-record-main"><strong>{run.ticker} <span>{run.company}</span></strong><p>{time(run.createdAt)} · Version {run.governance.version}</p><code>{run.contentHash.slice(0, 20)}…</code></div><Status value={run.governance.state} /><button className="button secondary" type="button" disabled={Boolean(busy)} onClick={() => { void inspect(run.id); }}>{busy === `inspect:${run.id}` ? 'Opening…' : 'Inspect record'}</button></article>)}</div>}
      {cursors.research && <button className="button secondary enterprise-load-more" disabled={Boolean(busy) || loading} onClick={() => { void loadMore('research'); }}>Load more research</button>}

      {record && <article className="enterprise-inspection" aria-labelledby="enterprise-inspection-title">
        <div className="enterprise-inspection-heading"><div><p className="eyebrow">Immutable snapshot</p><h4 id="enterprise-inspection-title">{text(financials.ticker)} · {text(financials.company)}</h4></div><button type="button" className="icon-button" aria-label="Close record inspection" onClick={() => { setRecord(null); setReviewed(false); }}><X size={18} /></button></div>
        <div className="enterprise-inspection-metrics"><div><span>Saved DCF / share</span><strong>{money(valuation.fairValuePerShare)}</strong></div><div><span>Financial period</span><strong>{text(financials.periodEnd)}</strong></div><div><span>Workflow</span><Status value={record.governance.state} /></div></div>
        <p className="enterprise-integrity"><CheckCircle2 size={16} />Content integrity verified by the server. Approval applies to this saved input set.</p>
        <div className="enterprise-facts-grid"><div><h5>Financial inputs · USD millions</h5><dl>{quantitativeFields.map(([field, label]) => <div key={field}><dt>{label}</dt><dd>{text(financials[field])}</dd></div>)}</dl></div><div><h5>Explicit assumptions · rates as fractions</h5><dl>{Object.entries(assumptions).map(([field, value]) => <div key={field}><dt>{assumptionLabels[field] || field}</dt><dd>{Array.isArray(value) ? value.map(text).join(' · ') : text(value)}</dd></div>)}</dl></div></div>
        <div className="enterprise-identity-lines"><p><strong>Author</strong> <code>{record.governance.authorId}</code></p>{record.governance.reviewedBy && <p><strong>Reviewed by</strong> <code>{record.governance.reviewedBy}</code></p>}<p><Fingerprint size={14} /><code>{record.contentHash}</code></p></div>
        {typeof record.snapshot.notes === 'string' && record.snapshot.notes && <p className="enterprise-snapshot-note">{record.snapshot.notes}</p>}
        <details className="enterprise-json"><summary>Read the complete snapshot, source references, and qualitative evidence</summary><pre><code>{JSON.stringify(record.snapshot, null, 2)}</code></pre></details>
        <button type="button" className="button secondary" onClick={() => download(`${record.id}.json`, record)}><Download size={15} />Download immutable record</button>
        {(maySubmit || mayReview || mayRelease) && <div className="enterprise-review-controls">
          <label htmlFor="enterprise-review-note">Review or submission note{mayReview ? ' · required to reject' : ' · optional'}</label><textarea id="enterprise-review-note" maxLength={2000} value={note} onChange={event => setNote(event.target.value)} placeholder="Document the checks, concerns, or context for this decision." rows={3} />
          {mayReview && <label className="enterprise-review-check"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} /><span>I reviewed the financial inputs, assumptions, and source evidence in this immutable snapshot.</span></label>}
          <div className="button-row">
            {maySubmit && <button type="button" className="button primary" disabled={Boolean(busy)} onClick={() => { void transition('submit'); }}><FileCheck2 size={15} />Submit for review</button>}
            {mayReview && <><button type="button" className="button primary" disabled={Boolean(busy) || !reviewed} onClick={() => { void transition('approve'); }}><Check size={15} />Approve snapshot</button><button type="button" className="button secondary enterprise-danger" disabled={Boolean(busy) || !reviewed || !note.trim()} onClick={() => { void transition('reject'); }}>Reject with reason</button></>}
            {mayRelease && <button type="button" className="button primary" disabled={Boolean(busy)} onClick={() => { void transition('release'); }}><ShieldCheck size={15} />Release approved research</button>}
          </div>
        </div>}
        {record.governance.state === 'in_review' && record.governance.authorId === session.userId && <p className="enterprise-review-boundary"><Lock size={15} />A different reviewer must approve this record. Workspace owners cannot approve their own research.</p>}
        {record.governance.state === 'rejected' && <p className="enterprise-review-boundary">This snapshot remains immutable. Save revised inputs as a new snapshot before submitting again.</p>}
        {record.governance.state === 'released' && <p className="enterprise-review-boundary"><ShieldCheck size={15} />Released within this workspace with independent approval tied to the content hash.</p>}
      </article>}
    </div>}

    {tab === 'executions' && <div id="enterprise-panel-executions" role="tabpanel" aria-labelledby="enterprise-tab-executions" className="enterprise-body">
      <p className="enterprise-intro">Your AI execution records preserve accepted outputs and recoverable status. Checking a record never repeats a provider call. Investigate an uncertain outcome before intentionally starting another paid attempt.</p>
      {!jobs.length && !loading ? <div className="enterprise-empty"><ClipboardList size={25} /><h4>No AI executions recorded</h4><p>Live transcription or analysis appears here after it starts. Demo findings are authored examples and do not create live execution records.</p></div> : <div className="enterprise-record-list">{jobs.map(job => <article className="enterprise-record-row enterprise-job-row" key={job.id}><div className="enterprise-record-main"><strong>{job.operation === 'analysis' ? 'Qualitative analysis' : 'Audio transcription'}</strong><p>{time(job.createdAt)}</p><code>{job.id}</code>{job.failureCode && <p className="enterprise-job-failure">{job.failureCode}</p>}</div><Status value={job.status} /><div className="button-row">{job.status === 'succeeded' ? <button className="button secondary" disabled={Boolean(busy)} onClick={() => { void executionDetails(job, true); }}><Download size={14} />Verified result</button> : <button className="button secondary" disabled={Boolean(busy)} onClick={() => { void executionDetails(job, false); }}><RefreshCw size={14} />Check status</button>}</div></article>)}</div>}
      {cursors.executions && <button className="button secondary enterprise-load-more" disabled={Boolean(busy) || loading} onClick={() => { void loadMore('executions'); }}>Load more executions</button>}
      <p className="enterprise-muted">Only executions created by your authenticated user in this workspace are shown. Calls run within the originating request; this release does not schedule background retries.</p>
    </div>}

    {tab === 'audit' && <div id="enterprise-panel-audit" role="tabpanel" aria-labelledby="enterprise-tab-audit" className="enterprise-body">
      <p className="enterprise-intro">Workspace membership, immutable research creation, and approval decisions are recorded with the acting user and committed alongside the corresponding change.</p>
      {!events.length && !loading ? <div className="enterprise-empty"><History size={25} /><h4>No audit events available</h4><p>Durable workspace actions appear here after they are committed.</p></div> : <div className="enterprise-audit-list">{events.map(event => <article key={event.id} className="enterprise-audit-row"><div><strong>{event.action.replaceAll('_', ' ')}</strong><time dateTime={event.createdAt}>{time(event.createdAt)}</time></div><p>Actor <code>{event.actorId}</code></p><p>Record <code>{event.targetId}</code></p><details className="enterprise-audit-detail"><summary>Event details</summary><pre><code>{JSON.stringify(event.detail, null, 2)}</code></pre></details></article>)}</div>}
      {cursors.audit && <button className="button secondary enterprise-load-more" disabled={Boolean(busy) || loading} onClick={() => { void loadMore('audit'); }}>Load more audit events</button>}
    </div>}

    {tab === 'access' && <div id="enterprise-panel-access" role="tabpanel" aria-labelledby="enterprise-tab-access" className="enterprise-body">
      <div className="enterprise-access-summary"><div><span>Your workspace role</span><strong>{current.role}</strong></div><div><span>Authenticated user ID</span><code>{session.userId}</code><button type="button" className="button secondary" onClick={() => { void copyIdentity(); }}><Copy size={13} />Copy user ID</button></div></div>
      <p className="enterprise-intro">A workspace owner can grant access using the stable authenticated user ID shown here. The person also needs access to the hosted application; hosting permissions are managed separately.</p>
      <div className="enterprise-role-guide"><p><strong>Owner</strong> manages members and releases independently approved research.</p><p><strong>Analyst</strong> creates research, runs evidence workflows, and submits their drafts.</p><p><strong>Reviewer</strong> evaluates another author’s research and runs evidence workflows.</p><p><strong>Viewer</strong> reads research and audit records.</p></div>
      {owner ? <>
        <div className="enterprise-admin-grid">
          <form onSubmit={event => { event.preventDefault(); void changeMember(memberId, memberRole); }} className="enterprise-admin-form"><h4>Grant or change membership</h4><label htmlFor="enterprise-member-id">Authenticated user ID</label><input ref={memberInput} id="enterprise-member-id" value={memberId} onChange={event => setMemberId(event.target.value)} maxLength={250} required autoComplete="off" placeholder="Paste the member’s stable user ID" /><label htmlFor="enterprise-member-role">Workspace role</label><select id="enterprise-member-role" value={memberRole} onChange={event => setMemberRole(event.target.value as MemberRole)}><option value="analyst">Analyst</option><option value="reviewer">Reviewer</option><option value="viewer">Viewer</option></select><button className="button primary" disabled={Boolean(busy) || !memberId.trim() || memberId.trim() === session.userId} type="submit"><Users size={15} />Save membership</button></form>
          <form onSubmit={event => { void createWorkspace(event); }} className="enterprise-admin-form"><h4>Create a shared workspace</h4><p>Give a research team its own membership, records, review workflow, and audit history.</p><label htmlFor="enterprise-workspace-name">Workspace name</label><input id="enterprise-workspace-name" value={workspaceName} onChange={event => setWorkspaceName(event.target.value)} maxLength={80} required placeholder="Investment committee" /><button className="button secondary" disabled={Boolean(busy) || !workspaceName.trim()} type="submit"><Building2 size={15} />Create workspace</button></form>
        </div>
        <h4 className="enterprise-members-heading">Current members</h4><div className="enterprise-member-list">{members.map(member => <article className="enterprise-member-row" key={member.userId}><div><code>{member.userId}</code><small>Updated {time(member.updatedAt)}</small></div><span className="badge">{member.role}</span>{member.role !== 'owner' && <div className="button-row"><button type="button" className="button secondary" disabled={Boolean(busy)} onClick={() => { setMemberId(member.userId); setMemberRole(member.role as MemberRole); memberInput.current?.focus(); }}>Edit role</button><button type="button" className="button secondary enterprise-danger" disabled={Boolean(busy)} onClick={() => { void changeMember(member.userId, null); }}>Revoke</button></div>}</article>)}</div>
      </> : <p className="enterprise-review-boundary"><Lock size={15} />Ask the workspace owner to change membership. The server checks current access on each protected operation.</p>}
    </div>}
  </section>;
}
