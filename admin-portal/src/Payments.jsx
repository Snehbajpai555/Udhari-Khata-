import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Plus, Wallet, X } from "lucide-react";
import { apiRequest, formatDate } from "./api.js";

const EMPTY_FORM = {
  userId: "",
  shopId: "",
  transactionId: "",
  amount: "",
  method: "UPI",
  status: "Successful",
  paidAt: "",
  notes: "",
};

function formatMoney(paise = 0) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
}

function downloadCsv(rows) {
  const headers = ["Transaction ID", "User", "Business", "Amount (INR)", "Method", "Status", "Payment date", "Notes"];
  const data = rows.map((item) => [
    item.transactionId,
    item.user?.name || "",
    item.shop?.name || "",
    (item.amountPaise / 100).toFixed(2),
    item.method,
    item.status,
    item.paidAt ? new Date(item.paidAt).toISOString() : "",
    item.notes || "",
  ]);
  const csv = [headers, ...data].map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "platform-payment-records.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export default function Payments({ token, canRecord }) {
  const [payments, setPayments] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [users, setUsers] = useState([]);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectedUser = users.find((user) => user.id === form.userId);
  const businesses = selectedUser?.businesses || [];
  const totalSuccessful = useMemo(() => payments.filter((item) => item.status === "Successful").reduce((sum, item) => sum + item.amountPaise, 0), [payments]);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (statusFilter) params.set("status", statusFilter);
    if (search.trim()) params.set("search", search.trim());
    try {
      const result = await apiRequest(`/api/super-admin/payments?${params}`, { token });
      setPayments(result.data);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, token]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  useEffect(() => {
    let active = true;
    const loadUsers = async () => {
      try {
        const first = await apiRequest("/api/super-admin/users?page=1&limit=100", { token });
        const allUsers = [...first.data];
        for (let nextPage = 2; nextPage <= first.pagination.pages; nextPage += 1) {
          const next = await apiRequest(`/api/super-admin/users?page=${nextPage}&limit=100`, { token });
          allUsers.push(...next.data);
        }
        if (active) setUsers(allUsers);
      } catch (requestError) {
        if (active) setError(requestError.message);
      }
    };
    void loadUsers();
    return () => { active = false; };
  }, [token]);

  const submit = async (event) => {
    event.preventDefault();
    const amountPaise = Math.round(Number(form.amount) * 100);
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 1) {
      setError("Enter a valid payment amount greater than zero.");
      return;
    }
    if (!form.userId || !form.shopId) {
      setError("Select the account and business associated with the external receipt.");
      return;
    }
    if (form.status === "Successful" && !form.paidAt) {
      setError("Enter the payment date for a successful payment.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/api/super-admin/payments", {
        token,
        method: "POST",
        body: JSON.stringify({
          transactionId: form.transactionId.trim(),
          userId: form.userId,
          shopId: form.shopId,
          amountPaise,
          method: form.method,
          status: form.status,
          paidAt: form.paidAt ? new Date(form.paidAt).toISOString() : null,
          notes: form.notes.trim(),
        }),
      });
      setNotice(`Payment record ${result.data.transactionId} was saved.`);
      setForm(EMPTY_FORM);
      setFormOpen(false);
      await loadPayments();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const exportFiltered = async () => {
    setError("");
    try {
      const params = new URLSearchParams({ page: "1", limit: "100" });
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      const first = await apiRequest(`/api/super-admin/payments?${params}`, { token });
      const all = [...first.data];
      for (let nextPage = 2; nextPage <= first.pagination.pages; nextPage += 1) {
        params.set("page", String(nextPage));
        const next = await apiRequest(`/api/super-admin/payments?${params}`, { token });
        all.push(...next.data);
      }
      downloadCsv(all);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <section className="admin-module-page">
      <div className="page-title-row">
        <div><h1>Payment management</h1><p>Review platform subscription payments recorded against verified receipts.</p></div>
        <div className="admin-page-actions"><button className="button secondary" onClick={() => void exportFiltered()}><Download size={15} />Export CSV</button>{canRecord && <button className="button primary" onClick={() => setFormOpen((open) => !open)}><Plus size={15} />{formOpen ? "Close form" : "Record payment"}</button>}</div>
      </div>
      <div className="admin-module-note"><Wallet size={16} /> This project has no payment gateway. Only verified external receipts can be entered here; refund actions are unavailable until a provider is integrated.</div>
      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className="admin-summary-row">
        <article className="metric-card"><p className="metric-label">Successful on this page</p><p className="metric-value">{formatMoney(totalSuccessful)}</p><p className="metric-note">A subset of the filtered results</p></article>
        <article className="metric-card"><p className="metric-label">Payment records</p><p className="metric-value">{pagination?.total ?? 0}</p><p className="metric-note">All statuses in the selected filter</p></article>
      </div>

      {canRecord && formOpen && (
        <form className="directory-card admin-form-card" onSubmit={submit}>
          <div className="directory-heading"><div><h2>Record an external payment</h2><p>Use transaction details from an actual receipt. This does not initiate a charge.</p></div><button type="button" className="icon-button" aria-label="Close form" onClick={() => { setFormOpen(false); setForm(EMPTY_FORM); }}><X size={18} /></button></div>
          <div className="admin-form-grid">
            <label>User<select required value={form.userId} onChange={(event) => setForm({ ...form, userId: event.target.value, shopId: "" })}><option value="">Select a user</option>{users.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.email}</option>)}</select></label>
            <label>Business<select required value={form.shopId} onChange={(event) => setForm({ ...form, shopId: event.target.value })} disabled={!businesses.length}><option value="">Select a business</option>{businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}</select></label>
            <label>Transaction ID<input required maxLength={120} value={form.transactionId} onChange={(event) => setForm({ ...form, transactionId: event.target.value })} /></label>
            <label>Amount (₹)<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
            <label>Payment method<select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}>{["Cash", "UPI", "Bank", "Card", "Other"].map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{["Successful", "Pending", "Failed"].map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Payment date<input type="datetime-local" value={form.paidAt} onChange={(event) => setForm({ ...form, paidAt: event.target.value })} /></label>
            <label>Receipt notes<input maxLength={500} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
          </div>
          <div className="dialog-actions"><button type="button" className="button secondary" onClick={() => { setFormOpen(false); setForm(EMPTY_FORM); }}>Cancel</button><button className="button primary" disabled={saving}>{saving ? "Saving…" : "Save verified receipt"}</button></div>
        </form>
      )}

      <section className="directory-card">
        <div className="directory-heading">
          <div><h2>Platform payment history</h2><p>{pagination?.total ?? 0} records</p></div>
          <div className="admin-page-actions">
            <input aria-label="Search payments" placeholder="Transaction ID or notes" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
            <select aria-label="Filter payments by status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="">All statuses</option><option>Successful</option><option>Pending</option><option>Failed</option></select>
          </div>
        </div>
        {loading ? <div className="empty-state">Loading payment records…</div> : !payments.length ? (
          <div className="empty-state">No platform payment records found.</div>
        ) : (
          <div className="table-scroll"><table><thead><tr><th>Transaction ID</th><th>User</th><th>Business</th><th>Amount</th><th>Method</th><th>Status</th><th>Payment date</th></tr></thead><tbody>
            {payments.map((item) => <tr key={item._id}><td><strong>{item.transactionId}</strong></td><td><strong>{item.user?.name || "—"}</strong><small>{item.user?.email || ""}</small></td><td>{item.shop?.name || "—"}</td><td>{formatMoney(item.amountPaise)}</td><td>{item.method}</td><td><span className={`status-tag ${item.status === "Successful" ? "active" : item.status === "Failed" ? "inactive" : "unpaid"}`}>{item.status}</span></td><td>{formatDate(item.paidAt)}</td></tr>)}
          </tbody></table></div>
        )}
      </section>
      {pagination?.pages > 1 && <div className="pagination"><span>Page {pagination.page} of {pagination.pages} · {pagination.total} payments</span><div><button className="button secondary small" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><button className="button secondary small" disabled={page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Next</button></div></div>}
    </section>
  );
}
