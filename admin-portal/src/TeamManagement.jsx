import { useCallback, useEffect, useState } from "react";
import { Building2, Gift, Pencil, Plus, ShieldCheck, UserRound, X } from "lucide-react";
import { apiRequest, formatDate } from "./api.js";
import { ADMIN_ROLE_DETAILS } from "./roles.js";

const ROLES = Object.keys(ADMIN_ROLE_DETAILS);
const EMPTY_FORM = {
  name: "",
  email: "",
  phone: "",
  role: "Sales Executive",
  password: "",
  departmentId: "",
};
const EMPTY_DEPARTMENT = { name: "", description: "" };

export default function TeamManagement({ token, canManage = false, onOpenAffiliates }) {
  const [members, setMembers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingDepartment, setSavingDepartment] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [departmentForm, setDepartmentForm] = useState(EMPTY_DEPARTMENT);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTeam = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [teamResult, departmentResult] = await Promise.all([
        apiRequest("/api/super-admin/team", { token }),
        apiRequest("/api/super-admin/departments", { token }),
      ]);
      setMembers(teamResult.data);
      setDepartments(departmentResult.data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const resetMemberForm = () => {
    setForm(EMPTY_FORM);
    setEditingId("");
    setFormOpen(false);
  };

  const submitMember = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const body = { ...form, email: form.email.trim().toLowerCase() };
      if (editingId && !body.password) delete body.password;
      const result = await apiRequest(
        editingId ? `/api/super-admin/team/${editingId}` : "/api/super-admin/team",
        {
          token,
          method: editingId ? "PATCH" : "POST",
          body: JSON.stringify(body),
        },
      );
      if (editingId) {
        setMembers((current) => current.map((member) => member.id === editingId ? result.data : member));
        setNotice(`${result.data.name}'s team profile was updated.`);
      } else {
        setMembers((current) => [result.data, ...current]);
        setNotice(`${result.data.name} was added to the team.`);
      }
      resetMemberForm();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const editMember = (member) => {
    setEditingId(member.id);
    setForm({
      name: member.name,
      email: member.email,
      phone: member.phone || "",
      role: member.role,
      password: "",
      departmentId: member.departmentId || "",
    });
    setFormOpen(true);
    setError("");
  };

  const toggleMember = async (member) => {
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(`/api/super-admin/team/${member.id}`, {
        token,
        method: "PATCH",
        body: JSON.stringify({ active: !member.active }),
      });
      setMembers((current) => current.map((item) => item.id === member.id ? result.data : item));
      setNotice(`${member.name}'s admin access was ${result.data.active ? "enabled" : "disabled"}.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const createDepartment = async (event) => {
    event.preventDefault();
    setSavingDepartment(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/api/super-admin/departments", {
        token,
        method: "POST",
        body: JSON.stringify(departmentForm),
      });
      setDepartments((current) => [...current, result.data].sort((a, b) => a.name.localeCompare(b.name)));
      setDepartmentForm(EMPTY_DEPARTMENT);
      setNotice(`${result.data.name} department was created.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingDepartment(false);
    }
  };

  const toggleDepartment = async (department) => {
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(`/api/super-admin/departments/${department.id}`, {
        token,
        method: "PATCH",
        body: JSON.stringify({ active: !department.active }),
      });
      setDepartments((current) => current.map((item) => item.id === department.id ? result.data : item));
      setNotice(`${department.name} department was ${result.data.active ? "enabled" : "disabled"}.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <section className="admin-module-page">
      <div className="page-title-row">
        <div>
          <h1>Team &amp; roles</h1>
          <p>Manage employees, departments, and secure portal permissions.</p>
        </div>
        <div className="admin-page-actions">
          {onOpenAffiliates && <button className="button secondary" onClick={onOpenAffiliates}><Gift size={15} />Affiliate department</button>}
          {canManage && <button
            className="button primary"
            onClick={() => {
              if (formOpen) resetMemberForm();
              else { setEditingId(""); setForm(EMPTY_FORM); setFormOpen(true); setError(""); }
            }}
          >
            {formOpen ? <X size={15} /> : <Plus size={15} />}
            {formOpen ? "Close form" : "Add team member"}
          </button>}
        </div>
      </div>

      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      {formOpen && canManage && (
        <form className="directory-card admin-form-card" onSubmit={submitMember}>
          <div className="directory-heading">
            <div>
              <h2>{editingId ? "Edit team member" : "New team member"}</h2>
              <p>{editingId ? "Leave password blank to keep the current password." : "The password is securely hashed and never shown again."}</p>
            </div>
          </div>
          <div className="admin-form-grid">
            <label>Name<input autoComplete="name" required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
            <label>Email<input autoComplete="email" type="email" required maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
            <label>Phone<input autoComplete="tel" type="tel" maxLength={40} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
            <label>Role<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>{ROLES.map((role) => <option key={role}>{role}</option>)}</select>{form.role === "Affiliate Marketer" && <small>Affiliate Marketing department and a unique referral code are assigned automatically.</small>}</label>
            <label>Department<select value={form.departmentId} onChange={(event) => setForm({ ...form, departmentId: event.target.value })}><option value="">Unassigned</option>{departments.filter((department) => department.active).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
            <label>Password<input autoComplete="new-password" type="password" required={!editingId} minLength={8} maxLength={256} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
          </div>
          <div className="dialog-actions">
            <button type="button" className="button secondary" onClick={resetMemberForm}>Cancel</button>
            <button className="button primary" disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : "Create team account"}</button>
          </div>
        </form>
      )}

      <section className="directory-card">
        <div className="directory-heading">
          <div><h2>Team members</h2><p>{members.length} member{members.length === 1 ? "" : "s"}</p></div>
          <ShieldCheck size={19} aria-hidden="true" />
        </div>
        {loading ? <div className="empty-state">Loading team members…</div> : !members.length ? (
          <div className="empty-state">No team members yet</div>
        ) : (
          <div className="table-scroll">
            <table className="admin-team-table">
              <thead><tr><th>Employee</th><th>Phone</th><th>Department</th><th>Role</th><th>Referral code</th><th>Last sign-in</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.id}>
                    <td><strong>{member.name}</strong><small>{member.email}</small></td>
                    <td>{member.phone || "—"}</td>
                    <td>{member.department || "Unassigned"}</td>
                    <td><span className="status-tag">{member.role}</span></td>
                    <td>{member.referralCode || "—"}</td>
                    <td>{formatDate(member.lastLoginAt)}</td>
                    <td><span className={`status-tag ${member.active ? "active" : "inactive"}`}>{member.active ? "Active" : "Disabled"}</span></td>
                    <td>
                      {canManage && <div className="team-actions">
                        <button className="button secondary small" onClick={() => editMember(member)} aria-label={`Edit ${member.name}`}><Pencil size={14} />Edit</button>
                        <button className={`button secondary small ${member.active ? "danger" : ""}`} onClick={() => void toggleMember(member)}>{member.active ? "Disable" : "Enable"}</button>
                      </div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canManage && (
        <section className="directory-card">
          <div className="directory-heading">
            <div><h2>Departments</h2><p>Create departments and assign employees to them.</p></div>
            <Building2 size={19} aria-hidden="true" />
          </div>
          <form className="admin-form-grid department-form" onSubmit={createDepartment}>
            <label>Department name<input required maxLength={100} value={departmentForm.name} onChange={(event) => setDepartmentForm({ ...departmentForm, name: event.target.value })} /></label>
            <label>Description<input maxLength={500} value={departmentForm.description} onChange={(event) => setDepartmentForm({ ...departmentForm, description: event.target.value })} /></label>
            <button className="button primary" disabled={savingDepartment}>{savingDepartment ? "Creating…" : "Create department"}</button>
          </form>
          {loading ? <div className="empty-state">Loading departments…</div> : !departments.length ? (
            <div className="empty-state">No departments yet</div>
          ) : (
            <div className="department-list">
              {departments.map((department) => (
                <div className="department-row" key={department.id}>
                  <div><strong>{department.name}</strong><small>{department.description || "No description"}</small></div>
                  <span className={`status-tag ${department.active ? "active" : "inactive"}`}>{department.active ? "Active" : "Disabled"}</span>
                  <button className="button secondary small" onClick={() => void toggleDepartment(department)}>{department.active ? "Disable" : "Enable"}</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="admin-role-grid" aria-label="Role permissions">
        {ROLES.map((role) => (
          <article className="users-card" key={role}>
            <div className="users-card-heading"><div><h2>{role}</h2><p>{ADMIN_ROLE_DETAILS[role].description}</p></div><UserRound size={17} /></div>
            <ul className="users-permissions">{ADMIN_ROLE_DETAILS[role].permissions.map((permission) => <li key={permission}><span aria-hidden="true">✓</span>{permission}</li>)}</ul>
          </article>
        ))}
      </section>
    </section>
  );
}
