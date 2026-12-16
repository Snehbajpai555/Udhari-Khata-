import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Gift, Users, Wallet } from "lucide-react";
import { apiRequest, formatDate } from "./api.js";

const EMPTY_TOTALS = {
  affiliates: 0,
  activeAffiliates: 0,
  referredCustomers: 0,
  activeCustomers: 0,
  inactiveCustomers: 0,
  totalCommissionPaise: 0,
  pendingCommissionPaise: 0,
  paidCommissionPaise: 0,
};

function money(paise) {
  return `₹${((paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function rateLabel(affiliate) {
  return affiliate.commissionType === "fixed"
    ? `${money(affiliate.commissionAmountPaise)} per successful payment`
    : `${((affiliate.commissionRateBps || 0) / 100).toFixed(2)}% of each successful payment`;
}

export default function AffiliateManagement({ token, canManage = false }) {
  const [affiliates, setAffiliates] = useState([]);
  const [totals, setTotals] = useState(EMPTY_TOTALS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [commissionType, setCommissionType] = useState("percentage");
  const [commissionValue, setCommissionValue] = useState("");
  const [savingId, setSavingId] = useState("");
  const [historyType, setHistoryType] = useState("referrals");
  const [historyPage, setHistoryPage] = useState(1);
  const [history, setHistory] = useState([]);
  const [historyPagination, setHistoryPagination] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [payingId, setPayingId] = useState("");
  const [payoutReferences, setPayoutReferences] = useState({});

  const loadAffiliates = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest("/api/super-admin/affiliates", { token });
      setAffiliates(result.data);
      setTotals(result.totals);
      setSelectedId((current) => current || result.data[0]?.id || "");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadAffiliates();
  }, [loadAffiliates]);

  useEffect(() => {
    if (!selectedId) {
      setHistory([]);
      setHistoryPagination(null);
      return undefined;
    }
    let active = true;
    setHistoryLoading(true);
    setHistoryError("");
    apiRequest(`/api/super-admin/affiliates/${selectedId}/history?type=${historyType}&page=${historyPage}&limit=10`, { token })
      .then((result) => {
        if (!active) return;
        setHistory(result.data);
        setHistoryPagination(result.pagination);
      })
      .catch((requestError) => {
        if (active) setHistoryError(requestError.message);
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => { active = false; };
  }, [historyPage, historyType, selectedId, token]);

  const selectedAffiliate = affiliates.find((affiliate) => affiliate.id === selectedId);

  const copyReferralLink = async (affiliate) => {
    setError("");
    setNotice("");
    try {
      await navigator.clipboard.writeText(affiliate.referralUrl);
      setNotice(`Referral link copied for ${affiliate.name}.`);
    } catch {
      setError("Could not copy the referral link. Check browser clipboard permissions.");
    }
  };

  const toggleAffiliate = async (affiliate) => {
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(`/api/super-admin/affiliates/${affiliate.id}`, {
        token,
        method: "PATCH",
        body: JSON.stringify({ active: !affiliate.active }),
      });
      setAffiliates((current) => current.map((item) => item.id === affiliate.id
        ? { ...item, active: result.data.active }
        : item));
      setNotice(`${affiliate.name}'s referral code is ${result.data.active ? "active" : "inactive"}.`);
      void loadAffiliates();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const startCommissionEdit = (affiliate) => {
    setEditingId(affiliate.id);
    setCommissionType(affiliate.commissionType);
    setCommissionValue(affiliate.commissionType === "fixed"
      ? String((affiliate.commissionAmountPaise || 0) / 100)
      : String((affiliate.commissionRateBps || 0) / 100));
    setError("");
    setNotice("");
  };

  const saveCommission = async (event, affiliate) => {
    event.preventDefault();
    const value = Number(commissionValue);
    if (!Number.isFinite(value) || value < 0 ||
      (commissionType === "percentage" && value > 100) ||
      (commissionType === "fixed" && value > Number.MAX_SAFE_INTEGER / 100)) {
      setError("Enter a valid commission rate or amount.");
      return;
    }
    setSavingId(affiliate.id);
    setError("");
    setNotice("");
    const body = commissionType === "percentage"
      ? { commissionType, commissionRateBps: Math.round(value * 100) }
      : { commissionType, commissionAmountPaise: Math.round(value * 100) };
    try {
      const result = await apiRequest(`/api/super-admin/affiliates/${affiliate.id}`, {
        token,
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setAffiliates((current) => current.map((item) => item.id === affiliate.id
        ? { ...item, ...result.data }
        : item));
      setEditingId("");
      setNotice(`${affiliate.name}'s commission rule was updated.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingId("");
    }
  };

  const markCommissionPaid = async (commission) => {
    setPayingId(commission.id);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/super-admin/affiliate-commissions/${commission.id}`, {
        token,
        method: "PATCH",
        body: JSON.stringify({ status: "Paid", payoutReference: payoutReferences[commission.id] || "" }),
      });
      setNotice("Commission marked as paid.");
      await loadAffiliates();
      const result = await apiRequest(`/api/super-admin/affiliates/${selectedId}/history?type=commissions&page=${historyPage}&limit=10`, { token });
      setHistory(result.data);
      setHistoryPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPayingId("");
    }
  };

  return (
    <section className="admin-module-page">
      <div className="page-title-row">
        <div>
          <h1>Affiliate Marketing</h1>
          <p>Manage affiliate members, referral performance, and commission payouts.</p>
        </div>
        <div className="range-pill"><Gift size={15} />{totals.affiliates} affiliate{totals.affiliates === 1 ? "" : "s"}</div>
      </div>

      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="affiliate-summary-grid">
        <article className="affiliate-summary-card"><Users size={18} /><span>Referred customers</span><strong>{totals.referredCustomers.toLocaleString("en-IN")}</strong><small>{totals.activeCustomers} active · {totals.inactiveCustomers} inactive</small></article>
        <article className="affiliate-summary-card"><Gift size={18} /><span>Active affiliates</span><strong>{totals.activeAffiliates.toLocaleString("en-IN")}</strong><small>of {totals.affiliates} total affiliate members</small></article>
        <article className="affiliate-summary-card"><Wallet size={18} /><span>Total commission earned</span><strong>{money(totals.totalCommissionPaise)}</strong><small>Pending and paid commissions</small></article>
        <article className="affiliate-summary-card"><Wallet size={18} /><span>Pending / paid</span><strong>{money(totals.pendingCommissionPaise)}</strong><small>{money(totals.paidCommissionPaise)} paid</small></article>
      </div>

      <section className="directory-card">
        <div className="directory-heading">
          <div><h2>Affiliate members</h2><p>Referral attribution is first-touch. Deactivation pauses new referrals; existing referrals remain eligible for commissions.</p></div>
          <button className="button secondary small" onClick={() => void loadAffiliates()}>Refresh</button>
        </div>
        {loading ? <div className="empty-state">Loading affiliate performance…</div> : !affiliates.length ? (
          <div className="empty-state">No affiliate members yet. Add an Affiliate Marketer from Team &amp; roles to generate a referral code.</div>
        ) : (
          <div className="table-scroll">
            <table className="affiliate-table">
              <thead><tr><th>Affiliate</th><th>Referral code</th><th>Customers</th><th>Commission earned</th><th>Pending / paid</th><th>Commission rule</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {affiliates.map((affiliate) => (
                  <tr key={affiliate.id} className={selectedId === affiliate.id ? "affiliate-selected-row" : ""}>
                    <td><strong>{affiliate.name}</strong><small>{affiliate.email}</small></td>
                    <td><span className="affiliate-code">{affiliate.referralCode || "—"}</span><small>{affiliate.department || "Affiliate Marketing"}</small></td>
                    <td><strong>{affiliate.referredCustomers}</strong><small>{affiliate.activeCustomers} active · {affiliate.inactiveCustomers} inactive</small></td>
                    <td><strong>{money(affiliate.totalCommissionPaise)}</strong></td>
                    <td><strong>{money(affiliate.pendingCommissionPaise)}</strong><small>{money(affiliate.paidCommissionPaise)} paid</small></td>
                    <td><strong>{rateLabel(affiliate)}</strong></td>
                    <td><span className={`status-tag ${affiliate.active ? "active" : "inactive"}`}><i />{affiliate.active ? "Active" : "Inactive"}</span></td>
                    <td>
                      <div className="affiliate-actions">
                        <button className="button secondary small" onClick={() => { setSelectedId(affiliate.id); setHistoryPage(1); }}>History</button>
                        {affiliate.referralUrl && affiliate.active && <button className="button secondary small" onClick={() => void copyReferralLink(affiliate)} aria-label={`Copy ${affiliate.name}'s referral link`}><Copy size={13} />Copy link</button>}
                        {canManage && <button className={`button secondary small ${affiliate.active ? "danger" : ""}`} onClick={() => void toggleAffiliate(affiliate)}>{affiliate.active ? "Deactivate" : "Activate"}</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedAffiliate && (
        <section className="affiliate-detail-grid">
          <article className="directory-card">
            <div className="directory-heading">
              <div><h2>{selectedAffiliate.name} · Referral history</h2><p>{selectedAffiliate.referralCode} · {selectedAffiliate.referredCustomers} referred customers</p></div>
              <ExternalLink size={17} />
            </div>
            <div className="affiliate-history-tabs">
              {["referrals", "commissions"].map((type) => (
                <button key={type} className={historyType === type ? "selected" : ""} onClick={() => { setHistoryType(type); setHistoryPage(1); }}>
                  {type === "referrals" ? "Referrals" : "Commissions"}
                </button>
              ))}
            </div>
            {historyError && <div className="alert error page-alert" role="alert">{historyError}</div>}
            {historyLoading ? <div className="empty-state">Loading {historyType}…</div> : !history.length ? (
              <div className="empty-state">No {historyType} recorded yet.</div>
            ) : historyType === "referrals" ? (
              <div className="table-scroll">
                <table className="affiliate-history-table">
                  <thead><tr><th>Customer / business</th><th>Email</th><th>Status</th><th>Referred</th></tr></thead>
                  <tbody>{history.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.name}</strong><small>{item.businessName}</small></td>
                      <td>{item.email}</td>
                      <td><span className={`status-tag ${item.status === "Active" ? "active" : "inactive"}`}><i />{item.status}</span></td>
                      <td>{formatDate(item.referredAt || item.registeredAt)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="affiliate-history-table">
                  <thead><tr><th>Referred customer</th><th>Platform payment</th><th>Commission</th><th>Status</th><th>Payout</th></tr></thead>
                  <tbody>{history.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.customer?.name || "Account unavailable"}</strong><small>{item.customer?.email || "—"}</small></td>
                      <td><strong>{item.payment?.transactionId || "—"}</strong><small>{money(item.paymentAmountPaise)} payment</small></td>
                      <td><strong>{money(item.amountPaise)}</strong><small>{item.commissionType === "fixed" ? `${money(item.commissionAmountPaise)} fixed` : `${((item.commissionRateBps || 0) / 100).toFixed(2)}%`}</small></td>
                      <td><span className={`status-tag ${item.status === "Paid" ? "active" : "inactive"}`}><i />{item.status}</span></td>
                      <td>{item.status === "Paid"
                        ? <span>{formatDate(item.paidAt)}<small>{item.payoutReference || ""}</small></span>
                        : canManage && <div className="affiliate-payout-actions"><input aria-label={`Payout reference for ${item.customer?.name || "commission"}`} maxLength={120} placeholder="Payout reference" value={payoutReferences[item.id] || ""} onChange={(event) => setPayoutReferences((current) => ({ ...current, [item.id]: event.target.value }))} /><button className="button primary small" disabled={payingId === item.id} onClick={() => void markCommissionPaid(item)}>{payingId === item.id ? "Saving…" : <><Check size={13} />Mark paid</>}</button></div>}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            {historyPagination?.pages > 1 && <div className="pagination">
              <span>Page {historyPagination.page} of {historyPagination.pages} · {historyPagination.total} records</span>
              <div>
                <button className="button secondary small" disabled={historyPage <= 1} onClick={() => setHistoryPage((page) => page - 1)}>Previous</button>
                <button className="button secondary small" disabled={historyPage >= historyPagination.pages} onClick={() => setHistoryPage((page) => page + 1)}>Next</button>
              </div>
            </div>}
          </article>

          {canManage && <article className="directory-card affiliate-config-card">
            <div className="directory-heading"><div><h2>Commission settings</h2><p>Applied automatically to each successful platform payment.</p></div><Wallet size={17} /></div>
            {editingId === selectedAffiliate.id ? (
              <form className="affiliate-config-form" onSubmit={(event) => void saveCommission(event, selectedAffiliate)}>
                <label>Commission type<select value={commissionType} onChange={(event) => setCommissionType(event.target.value)}><option value="percentage">Percentage of payment</option><option value="fixed">Fixed amount per payment</option></select></label>
                <label>{commissionType === "percentage" ? "Rate (%)" : "Amount (₹)"}<input type="number" min="0" max={commissionType === "percentage" ? "100" : undefined} step="0.01" required value={commissionValue} onChange={(event) => setCommissionValue(event.target.value)} /></label>
                <div className="dialog-actions">
                  <button type="button" className="button secondary" onClick={() => setEditingId("")}>Cancel</button>
                  <button className="button primary" disabled={savingId === selectedAffiliate.id}>{savingId === selectedAffiliate.id ? "Saving…" : "Save commission"}</button>
                </div>
              </form>
            ) : (
              <div className="affiliate-config-content">
                <p className="affiliate-rate-value">{rateLabel(selectedAffiliate)}</p>
                {canManage && <button className="button secondary" onClick={() => startCommissionEdit(selectedAffiliate)}>Configure commission</button>}
                <p className="muted">Successful platform payments are recorded in the Payments module. Each eligible payment creates one pending commission. Deactivating an affiliate stops new referrals but does not erase their existing history.</p>
              </div>
            )}
          </article>}
        </section>
      )}
    </section>
  );
}
