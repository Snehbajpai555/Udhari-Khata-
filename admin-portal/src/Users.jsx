import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Download,
  Mail,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserRound,
  Users as UsersIcon,
  X,
} from "lucide-react";
import { apiRequest, formatDate } from "./api.js";

const ROLES = ["Owner", "Manager", "Staff"];
const PERMISSIONS = [
  { key: "customers", label: "Access customer records" },
  { key: "transactions", label: "Access sales, payments, and cashbook" },
  { key: "inventory", label: "Access products and suppliers" },
  { key: "reports", label: "View financial reports" },
  { key: "settings", label: "Access shop settings (Owner only)" },
];
const EMPTY_PERMISSIONS = {
  customers: true,
  transactions: true,
  inventory: true,
  reports: false,
  settings: false,
};

const initials = (name = "") => name.split(/\s+/).map((part) => part[0] || "").join("").slice(0, 2).toUpperCase();
const departmentName = (member) => member.department || "General";
const activityLabel = (value) => {
  if (!value) return "Never";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return formatDate(value);
};

function MemberForm({ companyId, token, member, members, onClose, onSaved }) {
  const lastActiveOwner = member?.role === "Owner" && member.active &&
    members.filter((item) => item.role === "Owner" && item.active).length <= 1;
  const [person, setPerson] = useState(member || null);
  const [form, setForm] = useState({
    role: member?.role || "Staff",
    department: departmentName(member || {}),
    active: member?.active ?? true,
    permissions: member?.permissions || { ...EMPTY_PERMISSIONS },
  });
  const [search, setSearch] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const findCandidates = async (event) => {
    event.preventDefault();
    if (search.trim().length < 2) {
      setError("Enter at least two characters to search existing user accounts.");
      return;
    }
    setSearching(true);
    setError("");
    try {
      const result = await apiRequest(
        `/api/super-admin/companies/${companyId}/users/candidates?search=${encodeURIComponent(search.trim())}`,
        { token },
      );
      setCandidates(result.data);
      if (!result.data.length) setError("No matching existing accounts are available to add to this company.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSearching(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!person) {
      setError("Search for and select an existing user account first.");
      return;
    }
    if (!form.department.trim()) {
      setError("Enter a department for this membership.");
      return;
    }
    setSaving(true);
    setError("");
    const body = {
      role: form.role,
      department: form.department.trim(),
      permissions: form.permissions,
      ...(member ? { active: form.active } : { userId: person.id }),
    };
    try {
      const result = await apiRequest(
        member
          ? `/api/super-admin/companies/${companyId}/users/${member.id}`
          : `/api/super-admin/companies/${companyId}/users`,
        { token, method: member ? "PATCH" : "POST", body: JSON.stringify(body) },
      );
      onSaved(result.data, Boolean(member));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const changeRole = (role) => {
    setForm({
      ...form,
      role,
      permissions: role === "Manager"
        ? { ...form.permissions, reports: true }
        : role === "Staff"
          ? { ...form.permissions, settings: false }
          : form.permissions,
    });
  };

  return (
    <div className="top-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <form className="edit-dialog wide-dialog users-dialog" role="dialog" aria-modal="true" aria-labelledby="membership-form-title" onSubmit={submit}>
        <div className="panel-header">
          <div>
            <p className="eyebrow">{member ? "Company membership" : "Add existing account"}</p>
            <h2 id="membership-form-title">{member ? "Manage member" : "Add user to company"}</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close form" onClick={onClose}><X size={18} /></button>
        </div>

        {!member && !person && (
          <div className="users-candidate-search">
            <p className="users-form-note">Only existing platform accounts can be added. This does not create an account or change its password.</p>
            <div className="users-search-row">
              <label className="filter-search"><Search size={16} /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search existing users by name, email, or phone" /></label>
              <button type="button" className="button secondary small" disabled={searching} onClick={(event) => void findCandidates(event)}>{searching ? "Searching..." : "Search"}</button>
            </div>
            {candidates.length > 0 && (
              <div className="users-candidate-list">
                {candidates.map((candidate) => (
                  <button type="button" key={candidate.id} onClick={() => { setPerson(candidate); setError(""); }}>
                    <span className="avatar users-avatar">{initials(candidate.name)}</span>
                    <span><strong>{candidate.name}</strong><small>{candidate.email} · {candidate.phone}</small></span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {person && (
          <>
            <div className="users-selected-person"><span className="avatar users-avatar">{initials(person.name)}</span><span><strong>{person.name}</strong><small>{person.email}{person.phone ? ` · ${person.phone}` : ""}</small></span>{!member && <button type="button" onClick={() => setPerson(null)}>Change</button>}</div>
            <div className="form-grid">
              <label>Membership role<select value={form.role} disabled={lastActiveOwner} onChange={(event) => changeRole(event.target.value)}>{(member ? ROLES : ["Manager", "Staff"]).map((role) => <option key={role}>{role}</option>)}</select></label>
              <label>Department<input required maxLength={80} value={form.department} onChange={(event) => setForm({ ...form, department: event.target.value })} /></label>
              {member && <label className="field-wide users-active-toggle"><input type="checkbox" checked={form.active} disabled={lastActiveOwner && form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> Membership active</label>}
            </div>
            {lastActiveOwner && <p className="users-form-note">This is the company’s only active Owner. Add or activate another Owner before changing this membership’s role or status.</p>}
            <fieldset className="users-permission-editor">
              <legend>Membership permissions</legend>
              <p>These module access controls are enforced by the business app. The membership role also limits permitted actions.</p>
              <div>{PERMISSIONS.map(({ key, label }) => <label key={key}><input type="checkbox" checked={Boolean(form.permissions[key])} onChange={(event) => setForm({ ...form, permissions: { ...form.permissions, [key]: event.target.checked } })} />{label}</label>)}</div>
            </fieldset>
          </>
        )}

        {error && <div role="alert" className="alert error">{error}</div>}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="button primary" disabled={saving || (!member && !person)}>{saving ? "Saving..." : member ? "Save membership" : "Add to company"}</button>
        </div>
      </form>
    </div>
  );
}

function UserProfile({ member, members, company, onBack, onEdit, onToggle, busy, onDashboard, canManage }) {
  const activeOwners = members.filter((item) => item.role === "Owner" && item.active).length;
  const cannotDisable = member.role === "Owner" && member.active && activeOwners <= 1;
  const grantedPermissions = PERMISSIONS.filter(({ key }) => member.permissions?.[key]);
  return (
    <>
      <div className="users-breadcrumb"><button onClick={onDashboard}>Dashboard</button><span>/</span><button onClick={onBack}>Users</button><span>/</span><strong>{member.name}</strong></div>
      <div className="page-title-row users-title-row">
        <div><h1>{member.name}</h1><p>{member.email} · {company.name}</p></div>
        {canManage && <div className="users-actions">
          <button className="button secondary small" onClick={onEdit}><Pencil size={14} /> Edit membership</button>
          <button className={`button secondary ${member.active ? "danger" : ""} small`} disabled={busy || cannotDisable} onClick={() => onToggle(member)}>{member.active ? <><Trash2 size={14} /> Deactivate</> : "Reactivate"}</button>
        </div>}
      </div>
      {cannotDisable && <p className="users-notice">This is the only active Owner. Another Owner must be active before this membership can be changed or deactivated.</p>}
      <div className="users-profile-grid">
        <section className="users-card">
          <div className="users-card-heading"><div><h2>Profile</h2><p>Registered user account and company membership</p></div><UserRound size={18} /></div>
          <div className="users-person">
            <div className="avatar users-avatar">{initials(member.name)}</div>
            <div className="users-person-copy"><strong>{member.name}</strong><span><Mail size={13} />{member.email}</span><em className={`users-role role-${member.role.toLowerCase()}`}>{member.role}</em></div>
          </div>
          <div className="users-info-line"><span>Department</span><strong>{departmentName(member)}</strong></div>
        </section>
        <section className="users-card">
          <div className="users-card-heading"><div><h2>Account details</h2><p>Membership status and activity</p></div><ShieldCheck size={18} /></div>
          <dl className="users-details">
            <div><dt>Status</dt><dd><span className={`users-status ${member.active ? "active" : "inactive"}`}>{member.active ? "Active" : "Inactive"}</span></dd></div>
            <div><dt>Department</dt><dd>{departmentName(member)}</dd></div>
            <div><dt>Company</dt><dd>{company.name}</dd></div>
            <div><dt>Join date</dt><dd>{formatDate(member.joinedAt)}</dd></div>
            <div><dt>Last active</dt><dd>{activityLabel(member.lastLoginAt)}</dd></div>
          </dl>
        </section>
        <section className="users-card users-permissions-card">
          <div className="users-card-heading"><div><h2>Permissions</h2><p>Actual access configured for this shop membership</p></div><ShieldCheck size={18} /></div>
          <ul className="users-permissions">{grantedPermissions.map(({ key, label }) => <li key={key}><span aria-hidden="true">✓</span>{label}</li>)}</ul>
          {!grantedPermissions.length && <p className="muted">No optional membership permissions are currently enabled.</p>}
          <p className="users-form-note">A user account may have different memberships and permissions in other companies.</p>
        </section>
      </div>
      <button className="users-back-link" onClick={onBack}><ArrowLeft size={15} /> Back to users</button>
    </>
  );
}

export default function UsersDirectory({ token, onDashboard, canManage }) {
  const [companies, setCompanies] = useState([]);
  const [companyId, setCompanyId] = useState("");
  const [members, setMembers] = useState([]);
  const [loadingCompanies, setLoadingCompanies] = useState(true);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [companyRetry, setCompanyRetry] = useState(0);
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("All departments");
  const [status, setStatus] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const [editingMember, setEditingMember] = useState(null);
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    let active = true;
    const loadCompanies = async () => {
      setLoadingCompanies(true);
      setError("");
      try {
        const firstPage = await apiRequest("/api/super-admin/companies?page=1&limit=100", { token });
        const allCompanies = [...firstPage.data];
        for (let page = 2; page <= firstPage.pagination.pages; page += 1) {
          const nextPage = await apiRequest(`/api/super-admin/companies?page=${page}&limit=100`, { token });
          allCompanies.push(...nextPage.data);
        }
        if (active) {
          setCompanies(allCompanies);
          setCompanyId((current) => current && allCompanies.some((item) => item.id === current) ? current : allCompanies[0]?.id || "");
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoadingCompanies(false);
      }
    };
    void loadCompanies();
    return () => { active = false; };
  }, [companyRetry, token]);

  const company = companies.find((item) => item.id === companyId);

  const loadMembers = useCallback(async () => {
    if (!companyId) {
      setMembers([]);
      return;
    }
    setMembers([]);
    setSelectedId("");
    setLoadingMembers(true);
    setError("");
    try {
      const result = await apiRequest(`/api/super-admin/companies/${companyId}/users`, { token });
      setMembers(result.data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoadingMembers(false);
    }
  }, [companyId, token]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const departments = useMemo(() => [...new Set(members.map(departmentName))].sort(), [members]);
  const filteredMembers = useMemo(() => members.filter((member) =>
    (department === "All departments" || departmentName(member) === department) &&
    (status === "all" || (status === "active" ? member.active : !member.active)) &&
    `${member.name} ${member.email} ${member.role} ${departmentName(member)}`.toLowerCase().includes(search.trim().toLowerCase())
  ), [department, members, search, status]);
  const selectedMember = members.find((member) => member.id === selectedId);
  const activeOwners = members.filter((member) => member.role === "Owner" && member.active).length;
  const activeCount = members.filter((member) => member.active).length;

  const updateMember = async (member, changes) => {
    setBusyId(member.id);
    setError("");
    try {
      const result = await apiRequest(
        `/api/super-admin/companies/${companyId}/users/${member.id}`,
        { token, method: "PATCH", body: JSON.stringify(changes) },
      );
      setMembers((current) => current.map((item) => item.id === member.id ? result.data : item));
      setNotice(`${member.name}'s company membership was ${changes.active === undefined ? "updated" : changes.active ? "reactivated" : "deactivated"}.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyId("");
    }
  };

  const memberSaved = (savedMember, wasEdit) => {
    setMembers((current) => wasEdit
      ? current.map((item) => item.id === savedMember.id ? savedMember : item)
      : [...current, savedMember].sort((a, b) => a.name.localeCompare(b.name)));
    setSelectedId(savedMember.id);
    setEditingMember(null);
    setNotice(`${savedMember.name} was ${wasEdit ? "updated" : "added"} in ${company.name}.`);
    setError("");
  };

  const exportMembers = () => {
    const headings = ["Name", "Email", "Phone", "Role", "Department", "Membership status", "Joined", "Last active"];
    const rows = filteredMembers.map((member) => [
      member.name, member.email, member.phone, member.role, departmentName(member),
      member.active ? "Active" : "Inactive", formatDate(member.joinedAt), activityLabel(member.lastLoginAt),
    ]);
    const csv = [headings, ...rows]
      .map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${company?.name || "company"}-members.csv`.replace(/[^a-z0-9.-]+/gi, "-");
    link.click();
    URL.revokeObjectURL(url);
  };

  if (selectedMember && company) {
    return (
      <section className="users-page">
        {error && <div className="alert error" role="alert">{error}<button className="button secondary small" onClick={() => setError("")}>Dismiss</button></div>}
        {notice && <p className="users-notice" role="status">{notice}</p>}
        <UserProfile
          member={selectedMember}
          members={members}
          company={company}
          onBack={() => setSelectedId("")}
          onDashboard={onDashboard}
          onEdit={() => setEditingMember(selectedMember)}
          onToggle={(member) => void updateMember(member, { active: !member.active })}
          busy={busyId === selectedMember.id}
          canManage={canManage}
        />
        {canManage && editingMember && <MemberForm companyId={companyId} token={token} member={editingMember} members={members} onClose={() => setEditingMember(null)} onSaved={memberSaved} />}
      </section>
    );
  }

  return (
    <section className="users-page">
      <div className="page-title-row users-title-row">
        <div><h1>Users</h1><p>Manage real user memberships, departments, and access for a company.</p></div>
        <div className="users-actions">
          <button className="button secondary small" disabled={!company || !filteredMembers.length} onClick={exportMembers}><Download size={14} /> Export CSV</button>
          {canManage && <button className="button primary small" disabled={!company} onClick={() => setEditingMember({ mode: "add" })}><Plus size={15} /> Add existing user</button>}
        </div>
      </div>
      <div className="users-company-select">
        <Building2 size={17} />
        <label htmlFor="users-company">Company</label>
        <select id="users-company" value={companyId} disabled={loadingCompanies || !companies.length} onChange={(event) => { setCompanyId(event.target.value); setDepartment("All departments"); setSelectedId(""); setNotice(""); }}>
          {loadingCompanies && <option value="">Loading companies...</option>}
          {!loadingCompanies && !companies.length && <option value="">No companies found</option>}
          {companies.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.owner?.name || item.owner?.email || "No owner"}</option>)}
        </select>
        {company && <span className={`status-tag ${company.accountStatus?.toLowerCase() || "active"}`}><i />{company.accountStatus}</span>}
      </div>
      {error && <div className="alert error" role="alert"><span>{error}</span><button className="button secondary small" onClick={() => { setError(""); if (!companies.length) setCompanyRetry((current) => current + 1); else void loadMembers(); }}>Retry</button></div>}
      {notice && <p className="users-notice" role="status">{notice}</p>}
      {company && (
        <>
          {company.accountStatus !== "Active" && <p className="users-notice">This company is {company.accountStatus?.toLowerCase()}. Membership changes are saved, but company access remains controlled by the company status.</p>}
          <div className="users-summary">
            <article><span>Company members</span><strong>{members.length}</strong><small>{company.name}</small></article>
            <article><span>Active memberships</span><strong>{activeCount}</strong><small>{members.length - activeCount} inactive memberships</small></article>
            <article><span>Departments</span><strong>{departments.length}</strong><small>{activeOwners} active {activeOwners === 1 ? "Owner" : "Owners"}</small></article>
          </div>
          <div className="users-department-strip">
            {departments.map((name) => {
              const count = members.filter((member) => departmentName(member) === name).length;
              return <button key={name} className={department === name ? "selected" : ""} onClick={() => setDepartment(department === name ? "All departments" : name)}><span><Building2 size={15} />{name}</span><strong>{count}</strong></button>;
            })}
          </div>
          <section className="directory-card users-directory-card">
            <div className="directory-heading">
              <div><h2>{company.name} team</h2><p>Membership roles and access apply to this company only.</p></div>
              <div className="users-result-count"><UsersIcon size={15} />{filteredMembers.length} results</div>
            </div>
            <div className="users-filters">
              <label className="filter-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search members" aria-label="Search members" /></label>
              <select aria-label="Filter members by department" value={department} onChange={(event) => setDepartment(event.target.value)}><option>All departments</option>{departments.map((name) => <option key={name}>{name}</option>)}</select>
              <div className="users-status-filters" aria-label="Filter memberships by status">{[["all", "All"], ["active", "Active"], ["inactive", "Inactive"]].map(([value, label]) => <button key={value} className={status === value ? "selected" : ""} onClick={() => setStatus(value)}>{label}</button>)}</div>
            </div>
            <div className="table-scroll">
              <table className="users-table">
                <thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Membership</th><th>Last active</th>{canManage && <th>Actions</th>}</tr></thead>
                <tbody>{filteredMembers.map((member) => (
                  <tr key={member.id} className="click-row">
                    <td><div className="users-table-person"><span className="avatar users-avatar">{initials(member.name)}</span><span><button className="users-open-profile" onClick={() => setSelectedId(member.id)}>{member.name}</button><small>{member.email}</small></span></div></td>
                    <td><span className={`users-role role-${member.role.toLowerCase()}`}>{member.role}</span></td>
                    <td>{departmentName(member)}</td>
                    <td><span className={`users-status ${member.active ? "active" : "inactive"}`}>{member.active ? "Active" : "Inactive"}</span></td>
                    <td>{activityLabel(member.lastLoginAt)}</td>
                    {canManage && <td><div className="users-row-actions"><button className="button secondary small" aria-label={`Edit ${member.name}`} onClick={() => setEditingMember(member)}><Pencil size={13} /></button><button className={`button secondary ${member.active ? "danger" : ""} small`} disabled={busyId === member.id || (member.active && member.role === "Owner" && activeOwners <= 1)} aria-label={`${member.active ? "Deactivate" : "Reactivate"} ${member.name}`} onClick={() => void updateMember(member, { active: !member.active })}>{member.active ? <Trash2 size={13} /> : "Reactivate"}</button></div></td>}
                  </tr>
                ))}</tbody>
              </table>
              {loadingMembers && <div className="empty-state">Loading company members...</div>}
              {!loadingMembers && !filteredMembers.length && <div className="empty-state">{members.length ? "No members match these filters." : "This company has no registered members."}</div>}
            </div>
          </section>
        </>
      )}
      {!company && !loadingCompanies && !error && <div className="empty-state">Select a company to load its real members.</div>}
      {loadingCompanies && <div className="empty-state">Loading registered companies...</div>}
      {canManage && editingMember && company && <MemberForm companyId={companyId} token={token} member={editingMember.id ? editingMember : null} members={members} onClose={() => setEditingMember(null)} onSaved={memberSaved} />}
    </section>
  );
}
