import { useCallback, useEffect, useState } from "react";
import { MessageSquareText, Plus, Send, X } from "lucide-react";
import { apiRequest, formatDate } from "./api.js";

const EMPTY_FORM = {
  subject: "",
  description: "",
  priority: "Medium",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
};

export default function SupportTickets({ token, canManage }) {
  const [tickets, setTickets] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [selected, setSelected] = useState(null);
  const [reply, setReply] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (statusFilter) params.set("status", statusFilter);
    try {
      const result = await apiRequest(`/api/super-admin/support/tickets?${params}`, { token });
      setTickets(result.data);
      setPagination(result.pagination);
      setSelected((current) => current ? result.data.find((item) => item._id === current._id) || current : null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, token]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const createTicket = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/api/super-admin/support/tickets", {
        token,
        method: "POST",
        body: JSON.stringify(form),
      });
      setTickets((current) => [result.data, ...current]);
      setForm(EMPTY_FORM);
      setFormOpen(false);
      setNotice(`${result.data.ticketId} was recorded.`);
      await loadTickets();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const updateTicket = async (changes) => {
    if (!selected) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(`/api/super-admin/support/tickets/${selected._id}`, {
        token,
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      setTickets((current) => current.map((ticket) => ticket._id === result.data._id ? result.data : ticket));
      setSelected(result.data);
      setReply("");
      setNotice("Support ticket updated.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="admin-module-page">
      <div className="page-title-row">
        <div><h1>Support &amp; complaints</h1><p>Track cases, update priority, and maintain a reply history.</p></div>
        {canManage && <button className="button primary" onClick={() => setFormOpen((open) => !open)}><Plus size={15} />{formOpen ? "Close form" : "Record ticket"}</button>}
      </div>
      <div className="admin-module-note"><MessageSquareText size={16} /> No customer support intake is connected yet; tickets recorded here are admin-entered cases.</div>
      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      {canManage && formOpen && (
        <form className="directory-card admin-form-card" onSubmit={createTicket}>
          <div className="directory-heading"><div><h2>Record a support case</h2><p>Enter details from the support request you received.</p></div></div>
          <div className="admin-form-grid">
            <label>Subject<input required maxLength={160} value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} /></label>
            <label>Priority<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{["Low", "Medium", "High", "Urgent"].map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Contact name<input maxLength={120} value={form.contactName} onChange={(event) => setForm({ ...form, contactName: event.target.value })} /></label>
            <label>Contact email<input type="email" maxLength={254} value={form.contactEmail} onChange={(event) => setForm({ ...form, contactEmail: event.target.value })} /></label>
            <label>Contact phone<input type="tel" maxLength={30} value={form.contactPhone} onChange={(event) => setForm({ ...form, contactPhone: event.target.value })} /></label>
            <label className="field-wide">Issue description<textarea required rows={4} maxLength={10000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
          </div>
          <div className="dialog-actions"><button type="button" className="button secondary" onClick={() => { setFormOpen(false); setForm(EMPTY_FORM); }}>Cancel</button><button className="button primary" disabled={saving}>{saving ? "Saving…" : "Save ticket"}</button></div>
        </form>
      )}

      <section className="directory-card">
        <div className="directory-heading">
          <div><h2>Ticket directory</h2><p>{pagination?.total ?? 0} tickets</p></div>
          <select aria-label="Filter tickets by status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
            <option value="">All statuses</option><option>Pending</option><option>In Progress</option><option>Resolved</option>
          </select>
        </div>
        {loading ? <div className="empty-state">Loading support tickets…</div> : !tickets.length ? (
          <div className="empty-state">No support tickets recorded.</div>
        ) : (
          <div className="table-scroll">
            <table className="admin-support-table">
              <thead><tr><th>Ticket</th><th>User</th><th>Issue</th><th>Priority</th><th>Status</th><th>Opened</th><th /></tr></thead>
              <tbody>
                {tickets.map((ticket) => (
                  <tr key={ticket._id}>
                    <td><strong>{ticket.ticketId}</strong></td>
                    <td><strong>{ticket.user?.name || ticket.contactName || "—"}</strong><small>{ticket.user?.email || ticket.contactEmail || ticket.contactPhone || "No contact details"}</small></td>
                    <td>{ticket.subject}</td>
                    <td><span className={`status-tag priority-${ticket.priority.toLowerCase()}`}>{ticket.priority}</span></td>
                    <td><span className={`status-tag ${ticket.status === "Resolved" ? "active" : ticket.status === "Pending" ? "unpaid" : ""}`}>{ticket.status}</span></td>
                    <td>{formatDate(ticket.createdAt)}</td>
                    <td><button className="button secondary small" onClick={() => setSelected(ticket)}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pagination?.pages > 1 && <div className="pagination"><span>Page {pagination.page} of {pagination.pages} · {pagination.total} tickets</span><div><button className="button secondary small" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><button className="button secondary small" disabled={page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Next</button></div></div>}

      {selected && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
          <section className="detail-panel support-detail" role="dialog" aria-modal="true" aria-labelledby="ticket-detail-title">
            <div className="panel-header"><div><p className="eyebrow">{selected.ticketId}</p><h2 id="ticket-detail-title">{selected.subject}</h2></div><button className="icon-button" aria-label="Close ticket" onClick={() => setSelected(null)}><X size={18} /></button></div>
            <p className="muted">{selected.description}</p>
            <div className="detail-section">
              <div className="detail-line"><span>Contact</span><strong>{selected.user?.name || selected.contactName || "—"}</strong></div>
              <div className="detail-line"><span>Email / phone</span><strong>{selected.user?.email || selected.contactEmail || selected.contactPhone || "—"}</strong></div>
              <div className="detail-line"><span>Priority</span><strong>{selected.priority}</strong></div>
              {canManage && <label className="admin-inline-label">Status<select value={selected.status} disabled={saving} onChange={(event) => void updateTicket({ status: event.target.value })}>{["Pending", "In Progress", "Resolved"].map((item) => <option key={item}>{item}</option>)}</select></label>}
            </div>
            <div className="detail-section">
              <h3>Reply history <span className="count-pill">{selected.replies?.length || 0}</span></h3>
              {!selected.replies?.length ? <p className="muted">No replies recorded.</p> : selected.replies.map((item) => (
                <article className="admin-reply" key={item._id || `${item.authorEmail}-${item.createdAt}`}><p>{item.message}</p><small>{item.authorEmail} · {formatDate(item.createdAt)}</small></article>
              ))}
              {canManage && <form className="admin-reply-form" onSubmit={(event) => { event.preventDefault(); if (reply.trim()) void updateTicket({ reply: reply.trim() }); }}>
                <textarea required rows={3} maxLength={5000} value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Write an internal reply or resolution note" />
                <button className="button primary small" disabled={saving || !reply.trim()}><Send size={14} />{saving ? "Saving…" : "Add reply"}</button>
              </form>}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
