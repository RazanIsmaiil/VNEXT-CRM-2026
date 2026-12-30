import { useEffect, useState, useRef } from 'react';
import { Vn_leadsService } from './generated/services/Vn_leadsService';
import { AccountsService } from './generated/services/AccountsService';
import { ContactsService } from './generated/services/ContactsService';
import {
  type Vn_leads,
  Vn_leadsvn_leadstatus,
} from './generated/models/Vn_leadsModel';
import type { Accounts } from './generated/models/AccountsModel';
import type { Contacts } from './generated/models/ContactsModel';
import {
  callQualifyLead,
  type QualifyPath,
  type QualifyLeadResponse,
} from './generated/services/qualifyLeadAction';

const QUALIFIED_STATUS = 100000002; // Qualified

export function App() {
  const [leads, setLeads] = useState<Vn_leads[]>([]);
  const [accounts, setAccounts] = useState<Accounts[]>([]);
  const [contacts, setContacts] = useState<Contacts[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<string>('');
  const [selectedLead, setSelectedLead] = useState<Vn_leads | null>(null);

  const [opportunityName, setOpportunityName] = useState('');
  const [expectedCloseDate, setExpectedCloseDate] = useState('');
  const [path, setPath] = useState<QualifyPath>('create_both');
  const [existingAccountId, setExistingAccountId] = useState('');
  const [existingContactId, setExistingContactId] = useState('');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultIds, setResultIds] = useState<QualifyLeadResponse | null>(null);

  const isSubmittingRef = useRef(false);

  useEffect(() => {
    async function loadInitialData() {
      setLoading(true);
      setError(null);
      try {
        const [leadsRes, accountsRes, contactsRes] = await Promise.all([
          Vn_leadsService.getAll({
            select: [
              'vn_leadid',
              'vn_topic',
              'vn_firstname',
              'vn_lastname',
              'vn_companyname',
              'vn_email',
              'vn_phone',
              'vn_jobtitle',
              'vn_estimatedbudget',
              'vn_leadsource',
              'vn_leadstatus',
              'vn_rating',
              'versionnumber',
              '_vn_qualifiedaccountid_value',
              '_vn_qualifiedcontactid_value',
              '_vn_qualifiedopportunityid_value',
            ],
            top: 100,
          }),
          AccountsService.getAll({ select: ['accountid', 'name'], top: 100 }),
          ContactsService.getAll({ select: ['contactid', 'fullname'], top: 100 }),
        ]);

        console.log('LEADS_RES:', leadsRes);
        console.log('ACCOUNTS_RES:', accountsRes);
        console.log('CONTACTS_RES:', contactsRes);

        if (!leadsRes.success) {
          setError(leadsRes.error?.message || 'فشل جلب قائمة العملاء المحتملين (Leads).');
        } else if (leadsRes.data) {
          setLeads(leadsRes.data);
        }

        if (accountsRes.success && accountsRes.data) {
          setAccounts(accountsRes.data);
        }
        if (contactsRes.success && contactsRes.data) {
          setContacts(contactsRes.data);
        }
      } catch (e) {
        console.error('LOAD_ERROR:', e);
        setError(e instanceof Error ? e.message : 'تعذر تحميل البيانات.');
      } finally {
        setLoading(false);
      }
    }

    loadInitialData();
  }, []);

  const handleSelectLead = async (leadId: string) => {
    setSelectedLeadId(leadId);
    setError(null);
    setResultIds(null);
    setConfirmOpen(false);

    if (!leadId) {
      setSelectedLead(null);
      return;
    }

    try {
      const res = await Vn_leadsService.get(leadId);
      if (res.success && res.data) {
        setSelectedLead(res.data);
        setOpportunityName(res.data.vn_topic || '');
      } else {
        setError('تعذر جلب تفاصيل العميل المحتمل.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطأ أثناء جلب العميل المحتمل.');
    }
  };

  const isAlreadyQualified =
    selectedLead?.vn_leadstatus === QUALIFIED_STATUS ||
    Boolean(selectedLead?._vn_qualifiedopportunityid_value);

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedLead) {
      setError('يرجى اختيار عميل محتمل أولاً.');
      return;
    }
    if (isAlreadyQualified) {
      setError('هذا العميل المحتمل مؤهّل مسبقاً.');
      return;
    }
    if (!opportunityName.trim()) {
      setError('يرجى إدخال اسم الفرصة (Opportunity Name).');
      return;
    }
    if (path === 'reuse_both' && (!existingAccountId || !existingContactId)) {
      setError('في مسار إعادة استخدام Account + Contact يرجى اختيار كلا السجلين.');
      return;
    }
    if (path === 'reuse_account_create_contact' && !existingAccountId) {
      setError('يرجى اختيار Account موجود أولاً.');
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (!selectedLead || isSubmittingRef.current) return;

    isSubmittingRef.current = true;
    setSubmitting(true);
    setConfirmOpen(false);
    setError(null);

    const createAccount = path === 'create_both';
    const createContact = path === 'create_both' || path === 'reuse_account_create_contact';

    const res = await callQualifyLead({
      LeadId: selectedLead.vn_leadid,
      CreateAccount: createAccount,
      CreateContact: createContact,
      CreateOpportunity: true,
    });

    if (res.success && res.data) {
      setResultIds(res.data);
      const refreshed = await Vn_leadsService.get(selectedLead.vn_leadid);
      if (refreshed.success && refreshed.data) {
        setSelectedLead(refreshed.data);
      }
    } else {
      setError(res.error || 'فشلت عملية التأهيل.');
    }

    setSubmitting(false);
    isSubmittingRef.current = false;
  };

  if (loading) {
    return <div style={{ padding: 24, fontFamily: 'sans-serif' }}>جاري تحميل البيانات...</div>;
  }

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: 24, fontFamily: 'sans-serif' }}>
      <h1>VNEXT Qualify (CA02)</h1>
      <p style={{ color: '#555' }}>
        تأهيل العملاء المحتملين عبر إجراء الخادم <code>vn_QualifyLead</code> (بدون CRUD مباشر من المتصفح).
      </p>

      {/* اختيار الـ Lead */}
      <div style={{ marginBottom: 20 }}>
        <label style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>
          اختر العميل المحتمل (Lead):
        </label>
        <select
          value={selectedLeadId}
          onChange={(e) => handleSelectLead(e.target.value)}
          disabled={submitting}
          style={{ width: '100%', padding: 8 }}
        >
          <option value="">-- اختر Lead --</option>
          {leads.map((l) => (
            <option key={l.vn_leadid} value={l.vn_leadid}>
              {l.vn_topic} — {l.vn_companyname} ({l.vn_leadstatusname ?? Vn_leadsvn_leadstatus[l.vn_leadstatus]})
            </option>
          ))}
        </select>
      </div>

      {/* عرض تقييم الـ Lead للقراءة فقط */}
      {selectedLead && (
        <div
          style={{
            background: '#f7f9fc',
            border: '1px solid #d9e2ec',
            borderRadius: 6,
            padding: 16,
            marginBottom: 20,
          }}
        >
          <h3 style={{ marginTop: 0 }}>تقييم العميل المحتمل (للقراءة فقط)</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 14 }}>
            <div><strong>الاسم:</strong> {selectedLead.vn_firstname} {selectedLead.vn_lastname}</div>
            <div><strong>الشركة:</strong> {selectedLead.vn_companyname}</div>
            <div><strong>البريد:</strong> {selectedLead.vn_email}</div>
            <div><strong>الميزانية التقديرية:</strong> {selectedLead.vn_estimatedbudget ?? '—'}</div>
            <div><strong>التقييم (Rating):</strong> {selectedLead.vn_ratingname ?? '—'}</div>
            <div><strong>الحالة:</strong> {selectedLead.vn_leadstatusname ?? Vn_leadsvn_leadstatus[selectedLead.vn_leadstatus]}</div>
            <div><strong>RowVersion:</strong> <code>{selectedLead.versionnumber ?? 'N/A'}</code></div>
          </div>

          {isAlreadyQualified && (
            <div style={{ marginTop: 12, padding: 10, background: '#fff4e5', border: '1px solid #f5c26b', borderRadius: 4 }}>
              <strong>تنبيه:</strong> هذا العميل المحتمل مؤهّل مسبقاً.
              <div style={{ fontSize: 13, marginTop: 4 }}>
                Account ID: <code>{selectedLead._vn_qualifiedaccountid_value ?? '—'}</code> |{' '}
                Contact ID: <code>{selectedLead._vn_qualifiedcontactid_value ?? '—'}</code> |{' '}
                Opportunity ID: <code>{selectedLead._vn_qualifiedopportunityid_value ?? '—'}</code>
              </div>
            </div>
          )}
        </div>
      )}

      {/* نموذج التأهيل */}
      {selectedLead && !isAlreadyQualified && (
        <form onSubmit={handleOpenConfirm} style={{ border: '1px solid #ddd', borderRadius: 6, padding: 16 }}>
          <h3 style={{ marginTop: 0 }}>بيانات التأهيل</h3>

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>
              اسم الفرصة (Opportunity Name) *
            </label>
            <input
              type="text"
              value={opportunityName}
              onChange={(e) => setOpportunityName(e.target.value)}
              disabled={submitting}
              required
              style={{ width: '100%', padding: 8, boxSizing: 'border-box' }}
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>
              تاريخ الإغلاق المتوقع (Expected Close Date)
            </label>
            <input
              type="date"
              value={expectedCloseDate}
              onChange={(e) => setExpectedCloseDate(e.target.value)}
              disabled={submitting}
              style={{ padding: 8 }}
            />
          </div>

          <fieldset style={{ border: '1px solid #e0e0e0', borderRadius: 4, padding: 12, marginBottom: 16 }}>
            <legend style={{ fontWeight: 600 }}>مسار التأهيل (اختر مساراً واحداً)</legend>

            <label style={{ display: 'block', marginBottom: 6 }}>
              <input
                type="radio"
                name="qualifyPath"
                checked={path === 'reuse_both'}
                onChange={() => setPath('reuse_both')}
                disabled={submitting}
              />{' '}
              إعادة استخدام Account موجود + Contact موجود
            </label>

            <label style={{ display: 'block', marginBottom: 6 }}>
              <input
                type="radio"
                name="qualifyPath"
                checked={path === 'reuse_account_create_contact'}
                onChange={() => {
                  setPath('reuse_account_create_contact');
                  setExistingContactId('');
                }}
                disabled={submitting}
              />{' '}
              إعادة استخدام Account موجود + إنشاء Contact جديد
            </label>

            <label style={{ display: 'block' }}>
              <input
                type="radio"
                name="qualifyPath"
                checked={path === 'create_both'}
                onChange={() => {
                  setPath('create_both');
                  setExistingAccountId('');
                  setExistingContactId('');
                }}
                disabled={submitting}
              />{' '}
              إنشاء Account جديد + Contact جديد
            </label>
          </fieldset>

          {path !== 'create_both' && (
            <div style={{ marginBottom: 12 }}>
              <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>
                اختيار Account موجود *
              </label>
              <select
                value={existingAccountId}
                onChange={(e) => setExistingAccountId(e.target.value)}
                disabled={submitting}
                style={{ width: '100%', padding: 8 }}
              >
                <option value="">-- اختر Account --</option>
                {accounts.map((a) => (
                  <option key={a.accountid} value={a.accountid}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {path === 'reuse_both' && (
            <div style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>
                اختيار Contact موجود *
              </label>
              <select
                value={existingContactId}
                onChange={(e) => setExistingContactId(e.target.value)}
                disabled={submitting}
                style={{ width: '100%', padding: 8 }}
              >
                <option value="">-- اختر Contact --</option>
                {contacts.map((c) => (
                  <option key={c.contactid} value={c.contactid}>
                    {c.fullname}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: '10px 20px',
              background: '#005a9e',
              color: '#fff',
              border: 'none',
              borderRadius: 4,
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting ? 'جاري التنفيذ...' : 'تأهيل العميل المحتمل (Qualify)'}
          </button>
        </form>
      )}

      {/* تأكيد قبل الإنشاء */}
      {confirmOpen && (
        <div
          style={{
            marginTop: 16,
            padding: 16,
            background: '#eef6fc',
            border: '1px solid #005a9e',
            borderRadius: 6,
          }}
        >
          <h4 style={{ marginTop: 0 }}>تأكيد العملية</h4>
          <p>
            هل أنتِ متأكدة من تنفيذ تأهيل <strong>{selectedLead?.vn_topic}</strong> بالمسار المختار؟
          </p>
          <button
            onClick={handleConfirmSubmit}
            disabled={submitting}
            style={{ marginRight: 8, padding: '8px 16px', background: '#107c10', color: '#fff', border: 'none', borderRadius: 4 }}
          >
            نعم، نفّذ التأهيل
          </button>
          <button
            onClick={() => setConfirmOpen(false)}
            disabled={submitting}
            style={{ padding: '8px 16px', background: '#e1e1e1', border: 'none', borderRadius: 4 }}
          >
            إلغاء
          </button>
        </div>
      )}

      {/* عرض الأخطاء */}
      {error && (
        <div
          role="alert"
          style={{
            marginTop: 16,
            padding: 12,
            background: '#fde7e9',
            border: '1px solid #a80000',
            color: '#a80000',
            borderRadius: 4,
          }}
        >
          <strong>خطأ:</strong> {error}
        </div>
      )}

      {/* عرض المعرّفات الناتجة */}
      {resultIds && (
        <div
          style={{
            marginTop: 16,
            padding: 14,
            background: '#dff6dd',
            border: '1px solid #107c10',
            borderRadius: 4,
          }}
        >
          <h4 style={{ marginTop: 0 }}>تم التأهيل بنجاح</h4>
          <ul style={{ marginBottom: 0 }}>
            <li><strong>AccountId:</strong> <code>{resultIds.AccountId ?? '—'}</code></li>
            <li><strong>ContactId:</strong> <code>{resultIds.ContactId ?? '—'}</code></li>
            <li><strong>OpportunityId:</strong> <code>{resultIds.OpportunityId ?? '—'}</code></li>
          </ul>
        </div>
      )}
    </div>
  );
}

export default App;