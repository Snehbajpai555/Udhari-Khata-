import { useCallback, useEffect, useState } from "react";
import { BellRing, Plus } from "lucide-react";
import { apiRequest, formatDate } from "./api.js";

const EMPTY_FORM = { title: "", message: "", audience: "All users", status: "Draft" };

export default function Announcements({ token, canManage }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadAnnouncements = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest("/api/super-admin/announcements", { token });
      setItems(result.data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/api/super-admin/announcements", {
        token,
        method: "POST",
        body: JSON.stringify(form),
      });
      setNotice(result.delivery);
      setForm(EMPTY_FORM);
      setFormOpen(false);
      await loadAnnouncements();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (item) => {
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(`/api/super-admin/announcements/${item._id}`, {
        token,
        method: "PATCH",
        body: JSON.stringify({ status: item.status === "Published" ? "Draft" : "Published" }),
      });
      setItems((current) => current.map((entry) => entry._id === item._id ? result.data : entry));
      setNotice(result.delivery);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <section className="admin-module-page">
      <div className="page-title-row">
        <div><h1>Notifications &amp; announcements</h1><p>Create and track announcement records for intended audiences.</p></div>
        {canManage && <button className="button primary" onClick={() => setFormOpen((open) => !open)}><Plus size={15} />{formOpen ? "Close form" : "Create announcement"}</button>}
      </div>
      <div className="admin-module-note"><BellRing size={16} /> No email, SMS, push, or customer-facing inbox delivery is configured. Publishing records the announcement here only; it does not send it to customers.</div>
      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      {canManage && formOpen && (
        <form className="directory-card admin-form-card" onSubmit={save}>
          <div className="directory-heading"><div><h2>New announcement</h2><p>Drafts are saved to platform history. Publishing does not send a notification.</p></div></div>
          <div className="admin-form-grid">
            <label>Title<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <label>Audience<select value={form.audience} onChange={(event) => setForm({ ...form, audience: event.target.value })}><option>All users</option><option>Business owners</option></select></label>
            <label>Initial status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option>Draft</option><option>Published</option></select></label>
            <label className="field-wide">Message<textarea required rows={5} maxLength={10000} value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} /></label>
          </div>
          <div className="dialog-actions"><button type="button" className="button secondary" onClick={() => { setFormOpen(false); setForm(EMPTY_FORM); }}>Cancel</button><button className="button primary" disabled={saving}>{saving ? "Saving…" : "Save announcement"}</button></div>
        </form>
      )}

      <section className="directory-card">
        <div className="directory-heading"><div><h2>Announcement history</h2><p>{items.length} records</p></div></div>
        {loading ? <div className="empty-state">Loading announcements…</div> : !items.length ? (
          <div className="empty-state">No announcements recorded.</div>
        ) : (
          <div className="admin-announcement-list">
            {items.map((item) => (
              <article className="admin-announcement" key={item._id}>
                <div className="admin-announcement-main">
                  <div className="admin-announcement-heading"><h3>{item.title}</h3><span className={`status-tag ${item.status === "Published" ? "active" : ""}`}>{item.status}</span></div>
                  <p>{item.message}</p>
                  <small>{item.audience} · Created {formatDate(item.createdAt)} · {item.createdByEmail}</small>
                  {item.publishedAt && <small>Recorded as published {formatDate(item.publishedAt)}</small>}
                </div>
                {canManage && <button className="button secondary small" onClick={() => void togglePublish(item)}>{item.status === "Published" ? "Move to draft" : "Publish"}</button>}
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
