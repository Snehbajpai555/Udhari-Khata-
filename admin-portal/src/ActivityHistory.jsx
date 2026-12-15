import { useCallback, useEffect, useState } from "react";
import { ClipboardList } from "lucide-react";
import { apiRequest, formatDate } from "./api.js";

export default function ActivityHistory({ token }) {
  const [kind, setKind] = useState("platform");
  const [page, setPage] = useState(1);
  const [entries, setEntries] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const path = kind === "platform" ? "audit-logs" : "admin-activity";
    try {
      const result = await apiRequest(`/api/super-admin/${path}?page=${page}&limit=25`, { token });
      setEntries(result.data);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [kind, page, token]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="admin-module-page">
      <div className="page-title-row"><div><h1>Activity history</h1><p>Review platform account changes and administrator actions.</p></div><span className="range-pill"><ClipboardList size={15} />{pagination?.total ?? 0} events</span></div>
      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      <div className="admin-tabs" role="tablist" aria-label="Activity history type">
        <button role="tab" aria-selected={kind === "platform"} className={kind === "platform" ? "selected" : ""} onClick={() => { setKind("platform"); setPage(1); }}>Company &amp; subscription changes</button>
        <button role="tab" aria-selected={kind === "admin"} className={kind === "admin" ? "selected" : ""} onClick={() => { setKind("admin"); setPage(1); }}>Admin activity</button>
      </div>
      <section className="directory-card">
        {loading ? <div className="empty-state">Loading activity history…</div> : !entries.length ? (
          <div className="empty-state">No activity recorded yet.</div>
        ) : kind === "platform" ? (
          <div className="table-scroll"><table><thead><tr><th>Action</th><th>Business</th><th>Admin</th><th>Recorded</th><th>Change summary</th></tr></thead><tbody>
            {entries.map((entry) => <tr key={entry._id}><td><strong>{entry.action}</strong></td><td>{entry.companyName}</td><td>{entry.actorEmail}</td><td>{formatDate(entry.createdAt)}</td><td className="audit-change">{JSON.stringify(entry.after || {})}</td></tr>)}
          </tbody></table></div>
        ) : (
          <div className="table-scroll"><table><thead><tr><th>Action</th><th>Resource</th><th>Admin</th><th>Recorded</th><th>Details</th></tr></thead><tbody>
            {entries.map((entry) => <tr key={entry._id}><td><strong>{entry.action}</strong></td><td>{entry.resource}{entry.resourceId ? ` · ${entry.resourceId}` : ""}</td><td>{entry.actorEmail}</td><td>{formatDate(entry.createdAt)}</td><td className="audit-change">{JSON.stringify(entry.details || {})}</td></tr>)}
          </tbody></table></div>
        )}
      </section>
      {pagination?.pages > 1 && <div className="pagination"><span>Page {pagination.page} of {pagination.pages} · {pagination.total} events</span><div><button className="button secondary small" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><button className="button secondary small" disabled={page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Next</button></div></div>}
    </section>
  );
}
