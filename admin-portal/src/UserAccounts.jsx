import { useCallback, useEffect, useState } from "react";
import { Search, ShieldAlert, UserRound, X } from "lucide-react";
import { apiRequest, formatDate } from "./api.js";

export default function UserAccounts({ token, canManage }) {
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (search) params.set("search", search);
    if (status) params.set("status", status);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    try {
      const result = await apiRequest(`/api/super-admin/users?${params}`, { token });
      setUsers(result.data);
      setPagination(result.pagination);
      setSelected((current) => current ? result.data.find((item) => item.id === current.id) || current : null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [from, page, search, status, to, token]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const applyFilters = (event) => {
    event.preventDefault();
    if (from && to && from > to) {
      setError("Start date must be on or before end date.");
      return;
    }
    setSearch(searchInput.trim());
    setPage(1);
  };

  const changeStatus = async (target) => {
    setSaving(true);
    setError("");
    try {
      const result = await apiRequest(`/api/super-admin/users/${target.id}/status`, {
        token,
        method: "PATCH",
        body: JSON.stringify({
          accountStatus: target.accountStatus === "Blocked" ? "Active" : "Blocked",
          reason: target.accountStatus === "Blocked" ? "" : reason.trim(),
        }),
      });
      setSelected(result.data);
      setStatusTarget(null);
      setReason("");
      await loadUsers();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="admin-module-page">
      <div className="page-title-row">
        <div><h1>User accounts</h1><p>Search registered accounts, review their businesses, and control access.</p></div>
        <span className="range-pill"><UserRound size={15} /> {pagination?.total ?? 0} users</span>
      </div>
      {error && <div className="alert error page-alert" role="alert">{error}</div>}

      <form className="filter-bar admin-user-filters" onSubmit={applyFilters}>
        <label className="filter-search"><Search size={16} /><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search name, email, phone, or business" /></label>
        <select aria-label="Filter users by status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
          <option value="">All statuses</option><option>Active</option><option>Blocked</option>
        </select>
        <label className="admin-date-filter">From<input aria-label="Registration start date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="admin-date-filter">To<input aria-label="Registration end date" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <button className="button primary small">Apply</button>
      </form>

      <section className="directory-card">
        <div className="directory-heading"><div><h2>Registered users</h2><p>Account status, signup date, and associated businesses</p></div></div>
        {loading ? <div className="empty-state">Loading user accounts…</div> : !users.length ? (
          <div className="empty-state">No user accounts match these filters.</div>
        ) : (
          <div className="table-scroll">
            <table className="admin-user-table">
              <thead><tr><th>User</th><th>Phone</th><th>Businesses</th><th>Status</th><th>Registered</th><th>Last sign-in</th><th /></tr></thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td><button className="admin-table-link" onClick={() => setSelected(user)}><strong>{user.name}</strong><small>{user.email}</small></button></td>
                    <td>{user.phone}</td>
                    <td>{user.businesses.length}</td>
                    <td><span className={`status-tag ${user.accountStatus === "Blocked" ? "inactive" : "active"}`}>{user.accountStatus}</span></td>
                    <td>{formatDate(user.createdAt)}</td>
                    <td>{formatDate(user.lastLoginAt)}</td>
                    <td>{canManage && <button className={`button secondary small ${user.accountStatus !== "Blocked" ? "danger" : ""}`} onClick={() => user.accountStatus === "Blocked" ? void changeStatus(user) : setStatusTarget(user)}>{user.accountStatus === "Blocked" ? "Unblock" : "Block"}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pagination?.pages > 1 && (
        <div className="pagination">
          <span>Page {pagination.page} of {pagination.pages} · {pagination.total} users</span>
          <div>
            <button className="button secondary small" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
            <button className="button secondary small" disabled={page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Next</button>
          </div>
        </div>
      )}

      {selected && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
          <section className="detail-panel" role="dialog" aria-modal="true" aria-labelledby="admin-user-profile-title">
            <div className="panel-header">
              <div><p className="eyebrow">User account</p><h2 id="admin-user-profile-title">{selected.name}</h2></div>
              <button className="icon-button" aria-label="Close user profile" onClick={() => setSelected(null)}><X size={18} /></button>
            </div>
            <div className="detail-section">
              <div className="detail-line"><span>Email</span><strong>{selected.email}</strong></div>
              <div className="detail-line"><span>Phone</span><strong>{selected.phone}</strong></div>
              <div className="detail-line"><span>Business name</span><strong>{selected.businessName}</strong></div>
              <div className="detail-line"><span>Registered</span><strong>{formatDate(selected.createdAt)}</strong></div>
              <div className="detail-line"><span>Last sign-in</span><strong>{formatDate(selected.lastLoginAt)}</strong></div>
              <div className="detail-line"><span>Account status</span><strong>{selected.accountStatus}</strong></div>
              {selected.blockedReason && <div className="detail-line"><span>Block reason</span><strong>{selected.blockedReason}</strong></div>}
            </div>
            <div className="detail-section">
              <h3>Associated businesses <span className="count-pill">{selected.businesses.length}</span></h3>
              {!selected.businesses.length ? <p className="muted">No associated businesses.</p> : selected.businesses.map((business) => (
                <div className="member-row" key={business.id}>
                  <span className="avatar"><UserRound size={15} /></span>
                  <div className="member-info"><strong>{business.name}</strong><small>{business.businessType} · {business.accountStatus} · {business.subscriptionPlan} plan</small></div>
                </div>
              ))}
            </div>
            {canManage && <button className={`button secondary ${selected.accountStatus !== "Blocked" ? "danger" : ""}`} onClick={() => selected.accountStatus === "Blocked" ? void changeStatus(selected) : setStatusTarget(selected)}>
              <ShieldAlert size={15} /> {selected.accountStatus === "Blocked" ? "Unblock account" : "Block account"}
            </button>}
          </section>
        </div>
      )}

      {canManage && statusTarget && (
        <div className="top-layer" role="presentation">
          <form className="edit-dialog" role="dialog" aria-modal="true" onSubmit={(event) => { event.preventDefault(); void changeStatus(statusTarget); }}>
            <div className="panel-header"><div><p className="eyebrow">Access control</p><h2>Block {statusTarget.name}?</h2></div><button type="button" className="icon-button" aria-label="Cancel" onClick={() => { setStatusTarget(null); setReason(""); }}><X size={18} /></button></div>
            <p className="muted">This prevents new sign-ins and rejects requests from existing sessions.</p>
            <label>Reason (optional)<textarea rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
            <div className="dialog-actions">
              <button type="button" className="button secondary" onClick={() => { setStatusTarget(null); setReason(""); }}>Cancel</button>
              <button className="button danger" disabled={saving}>{saving ? "Updating…" : "Block account"}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
