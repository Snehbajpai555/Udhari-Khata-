import { KeyRound, ShieldCheck } from "lucide-react";
import { ADMIN_ROLE_DETAILS } from "./roles.js";

export default function AdminSettings({ admin }) {
  const role = ADMIN_ROLE_DETAILS[admin?.role];
  return (
    <section className="admin-module-page">
      <div className="page-title-row"><div><h1>Admin settings</h1><p>Review your admin account and security access.</p></div></div>
      <div className="admin-settings-grid">
        <section className="users-card">
          <div className="users-card-heading"><div><h2>Signed-in account</h2><p>Separate from customer and business accounts</p></div><ShieldCheck size={18} /></div>
          <div className="detail-line"><span>Name</span><strong>{admin?.name || "—"}</strong></div>
          <div className="detail-line"><span>Email</span><strong>{admin?.email || "—"}</strong></div>
          <div className="detail-line"><span>Role</span><strong>{admin?.role || "—"}</strong></div>
          <div className="detail-line"><span>Access</span><strong>{role?.description || "—"}</strong></div>
        </section>
        <section className="users-card">
          <div className="users-card-heading"><div><h2>Credential security</h2><p>Admin passwords are not readable in this portal</p></div><KeyRound size={18} /></div>
          <p className="muted">The bootstrap Super Admin credentials and JWT signing key are configured on the API server. Team account passwords are stored as salted scrypt hashes.</p>
          <p className="admin-module-note">Password rotation for the bootstrap account must be performed in the server environment. A payment provider and customer notification channel are not currently configured.</p>
        </section>
      </div>
      {role && <section className="users-card admin-settings-permissions"><div className="users-card-heading"><div><h2>Role access</h2><p>Permissions active for this session</p></div></div><ul className="users-permissions">{role.permissions.map((permission) => <li key={permission}><span aria-hidden="true">✓</span>{permission}</li>)}</ul></section>}
    </section>
  );
}
