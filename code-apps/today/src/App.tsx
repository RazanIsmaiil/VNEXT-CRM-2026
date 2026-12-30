import { useEffect, useState, useMemo, useCallback } from 'react';
import { Vn_opportunitiesService } from './generated/services/Vn_opportunitiesService';
import { Vn_leadsService } from './generated/services/Vn_leadsService';
import { TasksService } from './generated/services/TasksService';
import { PhonecallsService } from './generated/services/PhonecallsService';
import type { Vn_opportunities } from './generated/models/Vn_opportunitiesModel';
import {
  Vn_opportunitiesvn_stage,
  Vn_opportunitiesvn_status,
} from './generated/models/Vn_opportunitiesModel';
import type { Vn_leads } from './generated/models/Vn_leadsModel';
import {
  Vn_leadsvn_leadstatus,
  Vn_leadsvn_rating,
} from './generated/models/Vn_leadsModel';
import type { Tasks } from './generated/models/TasksModel';
import type { Phonecalls } from './generated/models/PhonecallsModel';

type MainSection = 'opportunities' | 'leads' | 'activities';
type FilterTab = 'overdue' | 'today' | 'upcoming' | 'all';
type ErrorKind = 'access_denied' | 'validation' | 'transient' | null;

const PAGE_SIZE = 50;

const MODEL_DRIVEN_BASE_URL =
  'https://org74868b67.crm.dynamics.com/main.aspx?appid=65281805-14e8-f111-84e9-6045bd08d667';

const getUtcDateKey = (isoDate?: string): string | null => {
  if (!isoDate) return null;
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};

const formatCurrency = (amount?: number): string => {
  if (amount == null) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
};

const classifyError = (message: string): ErrorKind => {
  const lower = message.toLowerCase();
  if (
    lower.includes('403') ||
    lower.includes('forbidden') ||
    lower.includes('privilege') ||
    lower.includes('access denied') ||
    lower.includes('unauthorized')
  ) {
    return 'access_denied';
  }
  if (
    lower.includes('400') ||
    lower.includes('invalid') ||
    lower.includes('validation')
  ) {
    return 'validation';
  }
  return 'transient';
};

const getRiskReasons = (opp: Vn_opportunities, todayUtcKey: string): string[] => {
  const reasons: string[] = [];
  const key = getUtcDateKey(opp.vn_nextfollowupdate);
  if (!key) {
    reasons.push('Missing follow-up date');
  } else if (key < todayUtcKey) {
    reasons.push('Overdue follow-up');
  } else if (key === todayUtcKey) {
    reasons.push('Due today');
  }
  if (!opp.vn_nextstep?.trim()) {
    reasons.push('Missing next step');
  }
  return reasons;
};

const buildOppFilter = (tab: FilterTab, todayUtcKey: string): string => {
  const base = 'statecode eq 0 and vn_status eq 100000000';
  if (tab === 'overdue') {
    return `${base} and vn_nextfollowupdate lt ${todayUtcKey}T00:00:00Z`;
  }
  if (tab === 'today') {
    return `${base} and vn_nextfollowupdate ge ${todayUtcKey}T00:00:00Z and vn_nextfollowupdate le ${todayUtcKey}T23:59:59Z`;
  }
  if (tab === 'upcoming') {
    return `${base} and vn_nextfollowupdate gt ${todayUtcKey}T23:59:59Z`;
  }
  return base;
};

export function App() {
  const [section, setSection] = useState<MainSection>('opportunities');
  const [opportunities, setOpportunities] = useState<Vn_opportunities[]>([]);
  const [leads, setLeads] = useState<Vn_leads[]>([]);
  const [tasks, setTasks] = useState<Tasks[]>([]);
  const [calls, setCalls] = useState<Phonecalls[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<{ kind: ErrorKind; message: string } | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTab>('overdue');
  const [skipToken, setSkipToken] = useState<string | undefined>(undefined);
  const [hasMore, setHasMore] = useState(false);

  const todayUtcKey = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const fetchOpportunitiesPage = useCallback(
    async (tab: FilterTab, token?: string, append = false) => {
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setSkipToken(undefined);
        setHasMore(false);
      }
      setError(null);

      try {
        const result = await Vn_opportunitiesService.getAll({
          filter: buildOppFilter(tab, todayUtcKey),
          orderBy: ['vn_nextfollowupdate asc'],
          select: [
            'vn_opportunityid',
            'vn_topic',
            '_vn_accountid_value',
            'vn_stage',
            'vn_status',
            'vn_estimatedamount',
            'vn_nextfollowupdate',
            'vn_nextstep',
          ],
          top: PAGE_SIZE,
          ...(token ? { skipToken: token } : {}),
        });

        if (result.success && result.data) {
          setOpportunities((prev) => (append ? [...prev, ...result.data!] : result.data!));
          const nextToken = (result as { skipToken?: string }).skipToken;
          setSkipToken(nextToken);
          setHasMore(Boolean(nextToken));
        } else {
          const msg = result.error?.message || 'Failed to load opportunities.';
          setError({ kind: classifyError(msg), message: msg });
          if (!append) setOpportunities([]);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected error.';
        setError({ kind: classifyError(msg), message: msg });
        if (!append) setOpportunities([]);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [todayUtcKey]
  );

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await Vn_leadsService.getAll({
        filter: 'statecode eq 0 and (vn_leadstatus eq 100000000 or vn_leadstatus eq 100000001)',
        orderBy: ['createdon desc'],
        select: [
          'vn_leadid',
          'vn_topic',
          'vn_firstname',
          'vn_lastname',
          'vn_companyname',
          'vn_email',
          'vn_leadstatus',
          'vn_rating',
          'vn_estimatedbudget',
        ],
        top: PAGE_SIZE,
      });

      if (result.success && result.data) {
        setLeads(result.data);
      } else {
        const msg = result.error?.message || 'Failed to load open leads.';
        setError({ kind: classifyError(msg), message: msg });
        setLeads([]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error.';
      setError({ kind: classifyError(msg), message: msg });
      setLeads([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchActivities = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tasksRes, callsRes] = await Promise.all([
        TasksService.getAll({
          filter: 'statecode eq 0',
          orderBy: ['scheduledend asc'],
          select: ['activityid', 'subject', 'scheduledend', 'prioritycode'],
          top: PAGE_SIZE,
        }),
        PhonecallsService.getAll({
          filter: 'statecode eq 0',
          orderBy: ['scheduledend asc'],
          select: ['activityid', 'subject', 'scheduledend', 'prioritycode'],
          top: PAGE_SIZE,
        }),
      ]);

      if (tasksRes.success && tasksRes.data) setTasks(tasksRes.data);
      else setTasks([]);

      if (callsRes.success && callsRes.data) setCalls(callsRes.data);
      else setCalls([]);

      if (!tasksRes.success && !callsRes.success) {
        const msg = tasksRes.error?.message || callsRes.error?.message || 'Failed to load activities.';
        setError({ kind: classifyError(msg), message: msg });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error.';
      setError({ kind: classifyError(msg), message: msg });
      setTasks([]);
      setCalls([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (section === 'opportunities') {
        void fetchOpportunitiesPage(activeTab, undefined, false);
      } else if (section === 'leads') {
        void fetchLeads();
      } else {
        void fetchActivities();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [section, activeTab, fetchOpportunitiesPage, fetchLeads, fetchActivities]);

  const handleRefresh = () => {
    if (section === 'opportunities') void fetchOpportunitiesPage(activeTab, undefined, false);
    else if (section === 'leads') void fetchLeads();
    else void fetchActivities();
  };

  const badgeStyle = (dateStr?: string): React.CSSProperties => {
    const key = getUtcDateKey(dateStr);
    if (!key) return { background: '#eee', color: '#333' };
    if (key < todayUtcKey) return { background: '#fde7e9', color: '#a4262c' };
    if (key === todayUtcKey) return { background: '#fff4ce', color: '#8a5300' };
    return { background: '#dff6dd', color: '#107c10' };
  };

  const errorBannerStyle = (kind: ErrorKind): React.CSSProperties => {
    if (kind === 'access_denied') {
      return { background: '#fff4ce', color: '#8a5300', border: '1px solid #f2c94c' };
    }
    if (kind === 'validation') {
      return { background: '#fef0e6', color: '#8a3707', border: '1px solid #f2994a' };
    }
    return { background: '#fde7e9', color: '#a4262c', border: '1px solid #f1707b' };
  };

  const errorLabel = (kind: ErrorKind): string => {
    if (kind === 'access_denied') return 'Access Denied';
    if (kind === 'validation') return 'Validation Error';
    return 'Transient / Service Error';
  };

  return (
    <div style={{ fontFamily: 'Segoe UI, sans-serif', padding: '24px', maxWidth: '1200px', margin: '0 auto' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '24px' }}>VNEXT Today (CA01)</h1>
          <p style={{ margin: '4px 0 0', color: '#605e5c', fontSize: '14px' }}>
            Server-filtered CRM follow-ups (max {PAGE_SIZE} per page) — Reference UTC Date: <strong>{todayUtcKey}</strong>
          </p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={loading}
          style={{
            padding: '8px 16px',
            background: '#0078d4',
            color: '#fff',
            border: 'none',
            borderRadius: '4px',
            cursor: loading ? 'not-allowed' : 'pointer',
          }}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </header>

      {/* Main Section Tabs */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', borderBottom: '2px solid #edebe9', paddingBottom: '8px' }}>
        {[
          { key: 'opportunities' as MainSection, label: 'Open Opportunities' },
          { key: 'leads' as MainSection, label: 'Open Leads' },
          { key: 'activities' as MainSection, label: 'Tasks & Calls' },
        ].map((item) => (
          <button
            key={item.key}
            onClick={() => setSection(item.key)}
            style={{
              padding: '8px 18px',
              borderRadius: '4px',
              border: 'none',
              background: section === item.key ? '#0078d4' : '#f3f2f1',
              color: section === item.key ? '#fff' : '#323130',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div
          style={{
            ...errorBannerStyle(error.kind),
            padding: '12px',
            borderRadius: '4px',
            marginBottom: '16px',
          }}
        >
          <strong>{errorLabel(error.kind)}:</strong> {error.message}
        </div>
      )}

      {/* OPPORTUNITIES SECTION */}
      {section === 'opportunities' && (
        <>
          <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
            {[
              { key: 'overdue' as FilterTab, label: 'Overdue', color: '#a4262c' },
              { key: 'today' as FilterTab, label: 'Due Today', color: '#8a5300' },
              { key: 'upcoming' as FilterTab, label: 'Upcoming', color: '#107c10' },
              { key: 'all' as FilterTab, label: 'All Open', color: '#0078d4' },
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                style={{
                  padding: '10px 18px',
                  borderRadius: '6px',
                  border: activeTab === tab.key ? `2px solid ${tab.color}` : '1px solid #d2d0ce',
                  background: activeTab === tab.key ? '#f3f2f1' : '#fff',
                  cursor: 'pointer',
                  fontWeight: 600,
                  color: tab.color,
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {loading ? (
            <p>Loading opportunities from Dataverse...</p>
          ) : opportunities.length === 0 && !error ? (
            <div style={{ padding: '24px', border: '1px solid #edebe9', borderRadius: '6px', color: '#605e5c' }}>
              No open opportunities found for this filter.
            </div>
          ) : (
            <>
              <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
                <thead>
                  <tr style={{ background: '#f3f2f1', textAlign: 'left', borderBottom: '2px solid #e1dfdd' }}>
                    <th style={{ padding: '12px' }}>Topic</th>
                    <th style={{ padding: '12px' }}>Account</th>
                    <th style={{ padding: '12px' }}>Stage</th>
                    <th style={{ padding: '12px' }}>Status</th>
                    <th style={{ padding: '12px' }}>Est. Amount</th>
                    <th style={{ padding: '12px' }}>Next Follow-Up (UTC)</th>
                    <th style={{ padding: '12px' }}>Risk Reasons</th>
                    <th style={{ padding: '12px' }}>Next Step</th>
                    <th style={{ padding: '12px' }}>Record</th>
                  </tr>
                </thead>
                <tbody>
                  {opportunities.map((opp) => {
                    const risks = getRiskReasons(opp, todayUtcKey);
                    const recordUrl = `${MODEL_DRIVEN_BASE_URL}&pagetype=entityrecord&etn=vn_opportunity&id=${opp.vn_opportunityid}`;
                    return (
                      <tr key={opp.vn_opportunityid} style={{ borderBottom: '1px solid #edebe9' }}>
                        <td style={{ padding: '12px', fontWeight: 600 }}>{opp.vn_topic}</td>
                        <td style={{ padding: '12px' }}>{opp.vn_accountidname || '—'}</td>
                        <td style={{ padding: '12px' }}>{opp.vn_stagename || Vn_opportunitiesvn_stage[opp.vn_stage] || '—'}</td>
                        <td style={{ padding: '12px' }}>{opp.vn_statusname || Vn_opportunitiesvn_status[opp.vn_status] || '—'}</td>
                        <td style={{ padding: '12px' }}>{formatCurrency(opp.vn_estimatedamount)}</td>
                        <td style={{ padding: '12px' }}>
                          <span style={{ ...badgeStyle(opp.vn_nextfollowupdate), padding: '4px 8px', borderRadius: '4px', fontSize: '13px', fontWeight: 600 }}>
                            {getUtcDateKey(opp.vn_nextfollowupdate) || '—'}
                          </span>
                        </td>
                        <td style={{ padding: '12px', fontSize: '12px', color: '#a4262c' }}>
                          {risks.length > 0 ? risks.join(' • ') : '—'}
                        </td>
                        <td style={{ padding: '12px', color: '#605e5c' }}>{opp.vn_nextstep || '—'}</td>
                        <td style={{ padding: '12px' }}>
                          <a href={recordUrl} target="_blank" rel="noreferrer" style={{ color: '#0078d4', fontSize: '13px' }}>
                            Open
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {hasMore && (
                <div style={{ marginTop: '16px', textAlign: 'center' }}>
                  <button
                    onClick={() => void fetchOpportunitiesPage(activeTab, skipToken, true)}
                    disabled={loadingMore}
                    style={{
                      padding: '8px 24px',
                      background: '#fff',
                      color: '#0078d4',
                      border: '1px solid #0078d4',
                      borderRadius: '4px',
                      cursor: loadingMore ? 'not-allowed' : 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    {loadingMore ? 'Loading more...' : 'Load More'}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* LEADS SECTION */}
      {section === 'leads' && (
        loading ? (
          <p>Loading open leads from Dataverse...</p>
        ) : leads.length === 0 && !error ? (
          <div style={{ padding: '24px', border: '1px solid #edebe9', borderRadius: '6px', color: '#605e5c' }}>
            No open leads (New / Contacted) found.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
            <thead>
              <tr style={{ background: '#f3f2f1', textAlign: 'left', borderBottom: '2px solid #e1dfdd' }}>
                <th style={{ padding: '12px' }}>Topic</th>
                <th style={{ padding: '12px' }}>Name</th>
                <th style={{ padding: '12px' }}>Company</th>
                <th style={{ padding: '12px' }}>Status</th>
                <th style={{ padding: '12px' }}>Rating</th>
                <th style={{ padding: '12px' }}>Est. Budget</th>
                <th style={{ padding: '12px' }}>Record</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => {
                const recordUrl = `${MODEL_DRIVEN_BASE_URL}&pagetype=entityrecord&etn=vn_lead&id=${lead.vn_leadid}`;
                return (
                  <tr key={lead.vn_leadid} style={{ borderBottom: '1px solid #edebe9' }}>
                    <td style={{ padding: '12px', fontWeight: 600 }}>{lead.vn_topic}</td>
                    <td style={{ padding: '12px' }}>{`${lead.vn_firstname || ''} ${lead.vn_lastname || ''}`.trim() || '—'}</td>
                    <td style={{ padding: '12px' }}>{lead.vn_companyname || '—'}</td>
                    <td style={{ padding: '12px' }}>{lead.vn_leadstatusname || Vn_leadsvn_leadstatus[lead.vn_leadstatus] || '—'}</td>
                    <td style={{ padding: '12px' }}>{lead.vn_ratingname || (lead.vn_rating ? Vn_leadsvn_rating[lead.vn_rating] : '—')}</td>
                    <td style={{ padding: '12px' }}>{formatCurrency(lead.vn_estimatedbudget)}</td>
                    <td style={{ padding: '12px' }}>
                      <a href={recordUrl} target="_blank" rel="noreferrer" style={{ color: '#0078d4', fontSize: '13px' }}>
                        Open
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )
      )}

      {/* TASKS & CALLS SECTION */}
      {section === 'activities' && (
        loading ? (
          <p>Loading open tasks &amp; phone calls...</p>
        ) : (
          <div style={{ display: 'grid', gap: '24px' }}>
            <div>
              <h2 style={{ margin: '0 0 12px', fontSize: '18px' }}>Open Tasks ({tasks.length})</h2>
              {tasks.length === 0 ? (
                <div style={{ padding: '16px', border: '1px solid #edebe9', borderRadius: '6px', color: '#605e5c' }}>
                  No open tasks found.
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
                  <thead>
                    <tr style={{ background: '#f3f2f1', textAlign: 'left', borderBottom: '2px solid #e1dfdd' }}>
                      <th style={{ padding: '12px' }}>Subject</th>
                      <th style={{ padding: '12px' }}>Due Date (UTC)</th>
                      <th style={{ padding: '12px' }}>Record</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((task) => {
                      const due = getUtcDateKey(task.scheduledend);
                      const recordUrl = `${MODEL_DRIVEN_BASE_URL}&pagetype=entityrecord&etn=task&id=${task.activityid}`;
                      return (
                        <tr key={task.activityid} style={{ borderBottom: '1px solid #edebe9' }}>
                          <td style={{ padding: '12px', fontWeight: 600 }}>{task.subject || '—'}</td>
                          <td style={{ padding: '12px' }}>
                            <span style={{ ...badgeStyle(task.scheduledend), padding: '4px 8px', borderRadius: '4px', fontSize: '13px', fontWeight: 600 }}>
                              {due || '—'}
                            </span>
                          </td>
                          <td style={{ padding: '12px' }}>
                            <a href={recordUrl} target="_blank" rel="noreferrer" style={{ color: '#0078d4', fontSize: '13px' }}>
                              Open
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div>
              <h2 style={{ margin: '0 0 12px', fontSize: '18px' }}>Open Phone Calls ({calls.length})</h2>
              {calls.length === 0 ? (
                <div style={{ padding: '16px', border: '1px solid #edebe9', borderRadius: '6px', color: '#605e5c' }}>
                  No open phone calls found.
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
                  <thead>
                    <tr style={{ background: '#f3f2f1', textAlign: 'left', borderBottom: '2px solid #e1dfdd' }}>
                      <th style={{ padding: '12px' }}>Subject</th>
                      <th style={{ padding: '12px' }}>Due Date (UTC)</th>
                      <th style={{ padding: '12px' }}>Record</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calls.map((call) => {
                      const due = getUtcDateKey(call.scheduledend);
                      const recordUrl = `${MODEL_DRIVEN_BASE_URL}&pagetype=entityrecord&etn=phonecall&id=${call.activityid}`;
                      return (
                        <tr key={call.activityid} style={{ borderBottom: '1px solid #edebe9' }}>
                          <td style={{ padding: '12px', fontWeight: 600 }}>{call.subject || '—'}</td>
                          <td style={{ padding: '12px' }}>
                            <span style={{ ...badgeStyle(call.scheduledend), padding: '4px 8px', borderRadius: '4px', fontSize: '13px', fontWeight: 600 }}>
                              {due || '—'}
                            </span>
                          </td>
                          <td style={{ padding: '12px' }}>
                            <a href={recordUrl} target="_blank" rel="noreferrer" style={{ color: '#0078d4', fontSize: '13px' }}>
                              Open
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
}

export default App;