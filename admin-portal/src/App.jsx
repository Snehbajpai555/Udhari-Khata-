import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Archive,
  BadgeCheck,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock3,
  Crown,
  CreditCard,
  Filter,
  History,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  PauseCircle,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { apiRequest, formatDate } from "./api.js";

const TOKEN_KEY = "udhari-super-admin-token";
const BUSINESS_LABELS = {
  wholesaler: "Wholesaler",
  retailer: "Retailer",
  manufacturer: "Manufacturer",
  service: "Service Provider",
  affiliate: "Affiliate",
  distributor: "Distributor",
  freelancer: "Freelancer",
  other: "Other Business",
};

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function downloadCompanies(companies) {
  const headings = [
    "Company",
    "Business type",
    "Owner",
    "Email",
    "Phone",
    "Invoices generated",
    "Account status",
    "Plan",
    "Payment",
    "Activity",
    "Registered",
    "Last login",
    "Plan expiry",
  ];
  const rows = companies.map((company) => [
    company.name,
    BUSINESS_LABELS[company.businessType] || company.businessType,
    company.owner?.name,
    company.email,
    company.phone,
    company.invoiceCount ?? 0,
    company.accountStatus,
    company.subscriptionPlan,
    company.paymentStatus,
    company.activityStatus,
    formatDate(company.createdAt),
    formatDate(company.lastLoginAt),
    formatDate(company.subscriptionExpiresAt),
  ]);
  const csv = [headings, ...rows]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "udhari-khata-companies.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function Login({ onLogin }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onLogin(email, password);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login-shell">
      <form className="login-card" onSubmit={submit}>
        <div className="brand-mark">
          <ShieldCheck size={23} />
        </div>
        <p className="eyebrow">Udhari Khata · Admin Control</p>
        <h1>Super Admin sign in</h1>
        <p className="muted">
          Manage companies, account activity, and subscription status.
        </p>
        {error && (
          <div className="alert error">
            <AlertCircle size={17} />
            {error}
          </div>
        )}
        <label>
          Email address
          <span className="input-wrap">
            <Mail size={17} />
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="admin@example.com"
            />
          </span>
        </label>
        <label>
          Password
          <span className="input-wrap">
            <LockKeyhole size={17} />
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your admin password"
            />
          </span>
        </label>
        <button className="button primary full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in securely"}
        </button>
        <p className="login-foot">
          <LockKeyhole size={13} /> Separate Super Admin credentials are
          required.
        </p>
      </form>
    </main>
  );
}

function Metric({ label, value, note, icon: Icon, tone = "blue" }) {
  return (
    <article className="metric-card">
      <div className={`metric-icon ${tone}`}>
        <Icon size={19} />
      </div>
      <p className="metric-label">{label}</p>
      <p className="metric-value">{value ?? "—"}</p>
      <p className="metric-note">{note}</p>
    </article>
  );
}

function CompanyTable({ companies, onOpen, loading }) {
  if (loading)
    return <div className="empty-state">Loading company records…</div>;
  if (!companies.length)
    return <div className="empty-state">No companies match these filters.</div>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Company</th>
            <th>Business model</th>
            <th>Owner contact</th>
            <th>Account</th>
            <th>Plan</th>
            <th>Activity</th>
            <th>Last login</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {companies.map((company) => (
            <tr
              key={company.id}
              onClick={() => onOpen(company)}
              className="click-row"
            >
              <td>
                <strong>{company.name}</strong>
                <small>
                  {(company.invoiceCount ?? 0).toLocaleString("en-IN")} invoices
                  generated ·{" "}
                  {company.owner?.name || "Owner details unavailable"} · Joined{" "}
                  {formatDate(company.createdAt)}
                </small>
              </td>
              <td>
                <span className="business-tag">
                  {BUSINESS_LABELS[company.businessType] ||
                    company.businessType}
                </span>
              </td>
              <td>
                <strong className="regular">{company.email || "—"}</strong>
                <small>{company.phone || "No phone number"}</small>
              </td>
              <td>
                <span
                  className={`status-tag ${company.accountStatus?.toLowerCase() || "active"}`}
                >
                  <i />
                  {company.accountStatus || "Active"}
                </span>
              </td>
              <td>
                <span
                  className={`plan-tag ${company.subscriptionPlan === "Premium" ? "premium" : ""}`}
                >
                  {company.subscriptionPlan === "Premium" && (
                    <Crown size={12} />
                  )}
                  {company.subscriptionPlan || "Free"}
                </span>
                <small>{company.paymentStatus || "Unpaid"}</small>
              </td>
              <td>
                <span
                  className={`status-tag ${company.activityStatus === "Active" ? "active" : "inactive"}`}
                >
                  <i />
                  {company.activityStatus}
                </span>
              </td>
              <td>{formatDate(company.lastLoginAt)}</td>
              <td>
                <button
                  className="icon-button"
                  aria-label={`View ${company.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpen(company);
                  }}
                >
                  <ArrowRight size={17} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CompanyDialog({ company, onClose, onEditPlan, onAccountAction }) {
  const [details, setDetails] = useState(company);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const token = sessionStorage.getItem(TOKEN_KEY);

  useEffect(() => {
    setDetails((current) => ({ ...current, ...company }));
  }, [company]);

  useEffect(() => {
    let active = true;
    apiRequest(`/api/super-admin/companies/${company.id}`, { token })
      .then((result) => {
        if (active) setDetails(result.data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [company.id, token]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className="detail-panel">
        <header className="panel-header">
          <div>
            <p className="eyebrow">Company profile</p>
            <h2>{company.name}</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close company details"
          >
            <X size={19} />
          </button>
        </header>
        {error && (
          <div className="alert error">
            <AlertCircle size={17} />
            {error}
          </div>
        )}
        {loading ? (
          <div className="empty-state">Loading company details…</div>
        ) : (
          <>
            <div className="detail-badges">
              <span
                className={`status-tag ${details.accountStatus?.toLowerCase() || "active"}`}
              >
                <i />
                Account {details.accountStatus || "Active"}
              </span>
              <span
                className={`status-tag ${details.activityStatus === "Active" ? "active" : "inactive"}`}
              >
                <i />
                {details.activityStatus} activity
              </span>
              <span
                className={`plan-tag ${details.subscriptionPlan === "Premium" ? "premium" : ""}`}
              >
                {details.subscriptionPlan}
              </span>
              <span
                className={`payment-tag ${details.paymentStatus === "Paid" ? "paid" : "unpaid"}`}
              >
                {details.paymentStatus}
              </span>
            </div>
            {details.accountStatus === "Suspended" && (
              <div className="notice warning">
                <PauseCircle size={16} />
                <span>
                  Company access is suspended. Members cannot use this account.
                </span>
              </div>
            )}
            {details.accountStatus === "Archived" && (
              <div className="notice">
                <Archive size={16} />
                <span>
                  This company is archived. Its business records have been
                  retained.
                </span>
              </div>
            )}
            <section className="detail-section">
              <h3>
                <Building2 size={16} /> Business details
              </h3>
              <Detail
                label="Business model"
                value={
                  BUSINESS_LABELS[details.businessType] || details.businessType
                }
              />
              <Detail
                label="Invoices generated"
                value={(details.invoiceCount ?? 0).toLocaleString("en-IN")}
              />
              <Detail
                label="Registered"
                value={formatDate(details.createdAt)}
              />
              <Detail
                label="Last company activity"
                value={formatDate(details.lastLoginAt)}
              />
              <Detail
                label="Business address"
                value={details.address || "Not provided"}
              />
            </section>
            <section className="detail-section">
              <h3>
                <Users size={16} /> Owner and members{" "}
                <span className="count-pill">{details.users?.length || 0}</span>
              </h3>
              {details.users?.length ? (
                details.users.map((user) => (
                  <div className="member-row" key={user.id}>
                    <div className="avatar">
                      {(user.name || "?").slice(0, 1).toUpperCase()}
                    </div>
                    <div className="member-info">
                      <strong>{user.name}</strong>
                      <small>
                        {user.role} · {user.email}
                      </small>
                      <small>
                        {user.phone} · Last login {formatDate(user.lastLoginAt)}
                      </small>
                    </div>
                  </div>
                ))
              ) : (
                <p className="muted">No active members found.</p>
              )}
            </section>
            <section className="detail-section">
              <h3>
                <CreditCard size={16} /> Subscription
              </h3>
              <Detail label="Current plan" value={details.subscriptionPlan} />
              <Detail label="Payment status" value={details.paymentStatus} />
              <Detail
                label="Started"
                value={formatDate(details.subscriptionStartedAt)}
              />
              <Detail
                label="Expires"
                value={formatDate(details.subscriptionExpiresAt)}
              />
              <p className="muted">
                Payment status is currently recorded manually. Razorpay sync can
                be connected after payment setup.
              </p>
              <button
                className="button primary full"
                disabled={details.accountStatus === "Archived"}
                onClick={() => onEditPlan(details)}
              >
                Manage subscription
              </button>
            </section>
            <section className="detail-section">
              <h3>
                <ShieldCheck size={16} /> Account controls
              </h3>
              <p className="muted">
                Suspending blocks company access. Archiving retains records and
                can be reversed.
              </p>
              {details.accountStatus === "Archived" ? (
                <button
                  className="button secondary full"
                  onClick={() => onAccountAction(details, "restore")}
                >
                  <RotateCcw size={15} />
                  Restore company
                </button>
              ) : (
                <>
                  {details.accountStatus === "Active" ? (
                    <button
                      className="button secondary full"
                      onClick={() => onAccountAction(details, "suspend")}
                    >
                      <PauseCircle size={15} />
                      Suspend access
                    </button>
                  ) : (
                    <button
                      className="button secondary full"
                      onClick={() => onAccountAction(details, "reactivate")}
                    >
                      <CheckCircle2 size={15} />
                      Reactivate access
                    </button>
                  )}
                  <button
                    className="button danger full"
                    onClick={() => onAccountAction(details, "archive")}
                  >
                    <Archive size={15} />
                    Archive company
                  </button>
                </>
              )}
            </section>
          </>
        )}
      </section>
    </div>
  );
}

function Detail({ label, value }) {
  return (
    <div className="detail-line">
      <span>{label}</span>
      <strong>{value || "—"}</strong>
    </div>
  );
}

function SubscriptionDialog({ company, token, onClose, onSaved }) {
  const dateInput = (date) =>
    date ? new Date(date).toISOString().slice(0, 10) : "";
  const [plan, setPlan] = useState(company.subscriptionPlan || "Free");
  const [payment, setPayment] = useState(company.paymentStatus || "Unpaid");
  const [startedAt, setStartedAt] = useState(
    dateInput(company.subscriptionStartedAt),
  );
  const [expiresAt, setExpiresAt] = useState(
    dateInput(company.subscriptionExpiresAt),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest(
        `/api/super-admin/companies/${company.id}/subscription`,
        {
          token,
          method: "PATCH",
          body: JSON.stringify({
            subscriptionPlan: plan,
            paymentStatus: plan === "Free" ? "Unpaid" : payment,
            subscriptionStartedAt: startedAt,
            subscriptionExpiresAt: expiresAt,
          }),
        },
      );
      onSaved(result.data);
      onClose();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop top-layer"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <form className="edit-dialog" onSubmit={submit}>
        <header className="panel-header">
          <div>
            <p className="eyebrow">Subscription settings</p>
            <h2>{company.name}</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </header>
        <p className="muted">
          Set the plan and payment status recorded for this company. Payments
          are currently managed manually; Razorpay sync can be connected after
          setup.
        </p>
        {error && (
          <div className="alert error">
            <AlertCircle size={17} />
            {error}
          </div>
        )}
        <label>
          Plan
          <select
            value={plan}
            onChange={(event) => {
              setPlan(event.target.value);
              if (event.target.value === "Free") setPayment("Unpaid");
            }}
          >
            <option>Free</option>
            <option>Premium</option>
          </select>
        </label>
        <label>
          Payment status
          <select
            value={payment}
            disabled={plan === "Free"}
            onChange={(event) => setPayment(event.target.value)}
          >
            <option>Unpaid</option>
            <option>Paid</option>
          </select>
        </label>
        <label>
          Subscription start date
          <input
            type="date"
            value={startedAt}
            onChange={(event) => setStartedAt(event.target.value)}
          />
        </label>
        <label>
          Subscription expiry date
          <input
            type="date"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
          />
        </label>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? "Saving…" : "Save subscription"}
          </button>
        </div>
      </form>
    </div>
  );
}

function CompanyCreationDialog({ token, onClose, onCreated }) {
  const [ownerSearch, setOwnerSearch] = useState("");
  const [owners, setOwners] = useState([]);
  const [selectedOwner, setSelectedOwner] = useState(null);
  const [ownersLoading, setOwnersLoading] = useState(false);
  const [name, setName] = useState("");
  const [businessType, setBusinessType] = useState("retailer");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setOwnersLoading(true);
      apiRequest(
        `/api/super-admin/owners?limit=20&search=${encodeURIComponent(ownerSearch)}`,
        { token },
      )
        .then((result) => {
          if (active) setOwners(result.data);
        })
        .catch((requestError) => {
          if (active) setError(requestError.message);
        })
        .finally(() => {
          if (active) setOwnersLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [ownerSearch, token]);

  const selectOwner = (owner) => {
    setSelectedOwner(owner);
    setOwnerSearch(`${owner.name} · ${owner.email}`);
    setName((current) => current || owner.businessName || "");
    setEmail((current) => current || owner.email || "");
    setPhone((current) => current || owner.phone || "");
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (!selectedOwner) {
      setError("Choose an existing company owner.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiRequest("/api/super-admin/companies", {
        method: "POST",
        body: JSON.stringify({
          ownerId: selectedOwner.id,
          name,
          businessType,
          email,
          phone,
          address,
        }),
      });
      onCreated(result.data);
      onClose();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop top-layer"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <form className="edit-dialog wide-dialog" onSubmit={submit}>
        <header className="panel-header">
          <div>
            <p className="eyebrow">Company onboarding</p>
            <h2>Add a company</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </header>
        <p className="muted">
          Create a company under an already registered owner. No user account or
          password will be created.
        </p>
        {error && (
          <div className="alert error">
            <AlertCircle size={17} />
            {error}
          </div>
        )}
        <label>
          Find existing owner
          <span className="input-wrap">
            <Search size={16} />
            <input
              value={ownerSearch}
              onChange={(event) => {
                setSelectedOwner(null);
                setOwnerSearch(event.target.value);
              }}
              placeholder="Search owner name, email or phone"
            />
          </span>
        </label>
        {selectedOwner ? (
          <div className="selected-owner">
            <div className="avatar">
              {selectedOwner.name.slice(0, 1).toUpperCase()}
            </div>
            <span>
              <strong>{selectedOwner.name}</strong>
              <small>{selectedOwner.email}</small>
            </span>
            <button
              type="button"
              className="button secondary small"
              onClick={() => {
                setSelectedOwner(null);
                setOwnerSearch("");
              }}
            >
              Change
            </button>
          </div>
        ) : (
          <div className="owner-results">
            {ownersLoading ? (
              <p className="muted">Searching owners…</p>
            ) : owners.length ? (
              owners.map((owner) => (
                <button
                  type="button"
                  key={owner.id}
                  className="owner-option"
                  onClick={() => selectOwner(owner)}
                >
                  <span className="avatar">
                    {owner.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span>
                    <strong>{owner.name}</strong>
                    <small>
                      {owner.email} · {owner.phone}
                    </small>
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))
            ) : (
              <p className="muted">
                No existing owners found. Register the owner in the business app
                first.
              </p>
            )}
          </div>
        )}
        <div className="form-grid">
          <label>
            Company name
            <input
              required
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            Business type
            <select
              value={businessType}
              onChange={(event) => setBusinessType(event.target.value)}
            >
              {Object.entries(BUSINESS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Company email
            <input
              type="email"
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            Company phone
            <input
              maxLength={20}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />
          </label>
          <label className="field-wide">
            Business address
            <input
              maxLength={300}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </label>
        </div>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={busy || !selectedOwner}>
            {busy ? "Creating…" : "Create company"}
          </button>
        </div>
      </form>
    </div>
  );
}

function CompanyActionDialog({ company, action, token, onClose, onSaved }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const actionDetails = {
    suspend: {
      title: "Suspend company access",
      button: "Suspend access",
      icon: PauseCircle,
      message:
        "Members will no longer be able to use this company account. Its data will remain unchanged.",
    },
    reactivate: {
      title: "Reactivate company access",
      button: "Reactivate access",
      icon: CheckCircle2,
      message: "Members will be able to use this company account again.",
    },
    archive: {
      title: "Archive company",
      button: "Archive company",
      icon: Archive,
      message:
        "The company will be removed from active lists and access will be blocked. Business records are retained and can be restored.",
    },
    restore: {
      title: "Restore company",
      button: "Restore company",
      icon: RotateCcw,
      message:
        "The company will return to active lists. Its previous access status will be restored.",
    },
  }[action];
  const Icon = actionDetails.icon;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const isStatusChange = action === "suspend" || action === "reactivate";
      const path = isStatusChange
        ? `/api/super-admin/companies/${company.id}/status`
        : `/api/super-admin/companies/${company.id}/${action}`;
      const result = await apiRequest(path, {
        token,
        method: isStatusChange ? "PATCH" : "POST",
        body: JSON.stringify({
          ...(isStatusChange
            ? { accountStatus: action === "suspend" ? "Suspended" : "Active" }
            : {}),
          reason: reason.trim(),
        }),
      });
      onSaved(result.data);
      onClose();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop top-layer"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <form className="edit-dialog" onSubmit={submit}>
        <header className="panel-header">
          <div>
            <p className="eyebrow">Company access</p>
            <h2>{actionDetails.title}</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </header>
        <div
          className={`notice ${action === "archive" || action === "suspend" ? "warning" : ""}`}
        >
          <Icon size={17} />
          <span>{actionDetails.message}</span>
        </div>
        <p className="muted action-company">{company.name}</p>
        {error && (
          <div className="alert error">
            <AlertCircle size={17} />
            {error}
          </div>
        )}
        <label>
          Reason for this action
          <textarea
            required
            minLength={5}
            maxLength={500}
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Add a short reason for the audit history"
          />
        </label>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            className={`button ${action === "archive" || action === "suspend" ? "danger" : "primary"}`}
            disabled={busy || reason.trim().length < 5}
          >
            {busy ? "Saving…" : actionDetails.button}
          </button>
        </div>
      </form>
    </div>
  );
}

function auditActionLabel(action) {
  return (
    {
      "company.created": "Company created",
      "company.suspended": "Access suspended",
      "company.active": "Access reactivated",
      "company.archived": "Company archived",
      "company.restored": "Company restored",
      "subscription.updated": "Subscription updated",
    }[action] || action
  );
}

function auditSummary(entry) {
  if (entry.action === "subscription.updated") {
    return `${entry.before?.subscriptionPlan || "Free"} → ${entry.after?.subscriptionPlan || "Free"} · ${entry.before?.paymentStatus || "Unpaid"} → ${entry.after?.paymentStatus || "Unpaid"}${entry.after?.paymentSource === "manual" ? " · Manually recorded" : ""}`;
  }
  if (entry.action === "company.created") {
    return `Added ${BUSINESS_LABELS[entry.after?.businessType] || entry.after?.businessType || "company"} for an existing owner`;
  }
  return entry.after?.reason || "Company record updated";
}

function AuditHistory({ entries, pagination, page, loading, onPageChange }) {
  return (
    <section className="directory-card">
      <div className="directory-heading">
        <div>
          <h2>Admin activity history</h2>
          <p>
            Trace company access, onboarding, archive, and subscription changes
          </p>
        </div>
        <span className="range-pill">
          <History size={15} />
          {pagination?.total ?? 0} events
        </span>
      </div>
      {loading ? (
        <div className="empty-state">Loading activity history…</div>
      ) : !entries.length ? (
        <div className="empty-state">
          No admin activity has been recorded yet.
        </div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Activity</th>
                  <th>Company</th>
                  <th>Change / reason</th>
                  <th>Admin</th>
                  <th>Date and time</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry._id}>
                    <td>
                      <strong>{auditActionLabel(entry.action)}</strong>
                      <small>{entry.action}</small>
                    </td>
                    <td>
                      <strong>{entry.companyName}</strong>
                    </td>
                    <td className="audit-change">{auditSummary(entry)}</td>
                    <td>{entry.actorEmail}</td>
                    <td>
                      {formatDate(entry.createdAt, {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pagination?.pages > 1 && (
            <div className="pagination">
              <span>
                Page {page} of {pagination.pages} · {pagination.total} events
              </span>
              <div>
                <button
                  className="button secondary small"
                  disabled={page <= 1}
                  onClick={() => onPageChange((current) => current - 1)}
                >
                  Previous
                </button>
                <button
                  className="button secondary small"
                  disabled={page >= pagination.pages}
                  onClick={() => onPageChange((current) => current + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Dashboard({
  summary,
  companies,
  onViewAll,
  onOpen,
  loading,
  onCreateCompany,
  onExport,
  exporting,
}) {
  return (
    <>
      <div className="page-title-row">
        <div>
          <h1>Udhari Khata Dashboard</h1>
          <p>Live operational and business subscription overview</p>
        </div>
        <div className="range-pill">
          <CalendarDays size={15} /> Updated {formatDate(new Date())}
        </div>
      </div>
      <section className="metric-grid">
        <article className="welcome-card">
          <p className="eyebrow">Platform operations</p>
          <h2>
            {summary?.newCompaniesToday || 0} new{" "}
            {summary?.newCompaniesToday === 1 ? "company" : "companies"} today
          </h2>
          <p>
            Review account health, subscription status, and company access in
            one place.
          </p>
          <div className="welcome-actions">
            <button className="button welcome-button" onClick={onViewAll}>
              View companies <ArrowRight size={16} />
            </button>
            <button className="button welcome-quiet" onClick={onCreateCompany}>
              <Plus size={15} />
              Add company
            </button>
          </div>
        </article>
        <Metric
          label="Total companies"
          value={summary?.totalCompanies}
          note="Registered business accounts"
          icon={Building2}
          tone="blue"
        />
        <Metric
          label="Active companies"
          value={summary?.activeCompanies}
          note={`${summary?.inactiveCompanies ?? 0} with no recent sign-in`}
          icon={Activity}
          tone="green"
        />
        <Metric
          label="Suspended"
          value={summary?.suspendedCompanies}
          note="Access currently blocked"
          icon={PauseCircle}
          tone="red"
        />
        <Metric
          label="Premium plans"
          value={summary?.premiumCompanies}
          note={`${summary?.paidCompanies ?? 0} paid accounts`}
          icon={Crown}
          tone="purple"
        />
      </section>
      <CompanyDirectory
        companies={companies}
        onOpen={onOpen}
        loading={loading}
        onViewAll={onViewAll}
        onExport={onExport}
        exporting={exporting}
        compact
      />
    </>
  );
}

function CompanyDirectory({
  companies,
  onOpen,
  loading,
  onViewAll,
  onCreateCompany,
  onExport,
  exporting,
  compact = false,
}) {
  return (
    <section className="directory-card">
      <div className="directory-heading">
        <div>
          <h2>{compact ? "Companies directory" : "Companies"}</h2>
          <p>Review company profiles, activity, and subscription access</p>
        </div>
        <div className="directory-actions">
          <button
            className="button secondary small"
            onClick={onExport}
            disabled={exporting}
          >
            <ArrowDownToLine size={15} />
            {exporting ? "Preparing…" : "Export CSV"}
          </button>
          {!compact && (
            <button className="button primary small" onClick={onCreateCompany}>
              <Plus size={15} />
              Add company
            </button>
          )}
          {compact && (
            <button className="button dark small" onClick={onViewAll}>
              View all <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
      <CompanyTable companies={companies} onOpen={onOpen} loading={loading} />
      {!compact && (
        <p className="table-footnote">
          Activity is active after a sign-in within 60 days. Suspension blocks
          access; archiving retains company records. Subscription payments are
          recorded manually until a payment provider is configured.
        </p>
      )}
    </section>
  );
}

function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY));
  const [adminEmail, setAdminEmail] = useState(
    () => sessionStorage.getItem("udhari-super-admin-email") || "",
  );
  const [view, setView] = useState("dashboard");
  const [summary, setSummary] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [activity, setActivity] = useState("");
  const [plan, setPlan] = useState("");
  const [payment, setPayment] = useState("");
  const [accountStatus, setAccountStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedCompany, setSelectedCompany] = useState(null);
  const [editingPlan, setEditingPlan] = useState(null);
  const [companyAction, setCompanyAction] = useState(null);
  const [creatingCompany, setCreatingCompany] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [auditEntries, setAuditEntries] = useState([]);
  const [auditPagination, setAuditPagination] = useState(null);
  const [auditPage, setAuditPage] = useState(1);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const query = useMemo(
    () =>
      new URLSearchParams({
        page: String(page),
        limit: view === "dashboard" ? "8" : "20",
        ...(search ? { search } : {}),
        ...(activity ? { activity } : {}),
        ...(plan ? { plan } : {}),
        ...(payment ? { payment } : {}),
        ...(accountStatus ? { status: accountStatus } : {}),
      }).toString(),
    [accountStatus, activity, page, payment, plan, search, view],
  );

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const [dashboard, companyList] = await Promise.all([
        apiRequest("/api/super-admin/dashboard", { token }),
        apiRequest(`/api/super-admin/companies?${query}`, { token }),
      ]);
      setSummary(dashboard.data);
      setCompanies(companyList.data);
      setPagination(companyList.pagination);
    } catch (requestError) {
      setError(requestError.message);
      if (/session|sign-in|unauthorized/i.test(requestError.message)) {
        sessionStorage.removeItem(TOKEN_KEY);
        setToken(null);
      }
    } finally {
      setLoading(false);
    }
  }, [query, token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadAudit = useCallback(async () => {
    if (!token) return;
    setAuditLoading(true);
    setAuditError("");
    try {
      const result = await apiRequest(
        `/api/super-admin/audit-logs?page=${auditPage}&limit=20`,
        { token },
      );
      setAuditEntries(result.data);
      setAuditPagination(result.pagination);
    } catch (requestError) {
      setAuditError(requestError.message);
    } finally {
      setAuditLoading(false);
    }
  }, [auditPage, token]);

  useEffect(() => {
    if (view === "audit") void loadAudit();
  }, [loadAudit, view]);

  const login = async (email, password) => {
    const result = await apiRequest("/api/super-admin/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    sessionStorage.setItem(TOKEN_KEY, result.accessToken);
    sessionStorage.setItem("udhari-super-admin-email", result.admin.email);
    setAdminEmail(result.admin.email);
    setToken(result.accessToken);
  };

  const logout = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem("udhari-super-admin-email");
    setToken(null);
    setSummary(null);
    setCompanies([]);
    setAuditEntries([]);
  };

  const navTo = (nextView) => {
    setView(nextView);
    setPage(1);
    setAuditPage(1);
    setMobileNavOpen(false);
    setSearch("");
    setActivity("");
    setAccountStatus("");
    if (nextView !== "subscriptions") {
      setPlan("");
      setPayment("");
    } else {
      setPlan("Premium");
    }
  };

  const handleCompanySaved = (updatedCompany) => {
    setCompanies((current) =>
      current.map((company) =>
        company.id === updatedCompany.id
          ? { ...company, ...updatedCompany }
          : company,
      ),
    );
    setSelectedCompany((current) =>
      current?.id === updatedCompany.id
        ? { ...current, ...updatedCompany }
        : current,
    );
    void loadData();
    void loadAudit();
  };

  const exportCompanies = async () => {
    setExporting(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: "1",
        limit: "100",
        ...(search ? { search } : {}),
        ...(activity ? { activity } : {}),
        ...(plan ? { plan } : {}),
        ...(payment ? { payment } : {}),
        ...(accountStatus ? { status: accountStatus } : {}),
      });
      const firstPage = await apiRequest(
        `/api/super-admin/companies?${params}`,
        { token },
      );
      const allCompanies = [...firstPage.data];
      for (let nextPage = 2; nextPage <= firstPage.pagination.pages; nextPage += 1) {
        params.set("page", String(nextPage));
        const result = await apiRequest(
          `/api/super-admin/companies?${params}`,
          { token },
        );
        allCompanies.push(...result.data);
      }
      downloadCompanies(allCompanies);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setExporting(false);
    }
  };

  const handleCompanyCreated = () => {
    setCreatingCompany(false);
    setView("companies");
    setPage(1);
    setSearch("");
    setAccountStatus("");
    setActivity("");
    setPlan("");
    setPayment("");
    if (view === "companies") void loadData();
  };

  if (!token) return <Login onLogin={login} />;

  const menu = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "companies", label: "Companies", icon: Building2 },
    { id: "subscriptions", label: "Subscriptions", icon: CreditCard },
    { id: "audit", label: "Activity history", icon: ClipboardList },
  ];

  return (
    <div className="admin-app">
      <aside className={`sidebar ${mobileNavOpen ? "open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <ShieldCheck size={20} />
          </div>
          <div>
            <strong>Udhari Khata</strong>
            <small>ADMIN CONTROL</small>
          </div>
          <button
            className="icon-button mobile-close"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
        <div className="admin-label">SUPER ADMIN</div>
        <nav>
          {menu.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-item ${view === id ? "selected" : ""}`}
              onClick={() => navTo(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
              {id === "subscriptions" && (
                <ChevronDown size={14} className="nav-chevron" />
              )}
            </button>
          ))}
          <div className="nav-subitem">
            <button
              onClick={() => {
                setView("subscriptions");
                setPlan("Premium");
                setPayment("Paid");
                setAccountStatus("");
                setPage(1);
                setMobileNavOpen(false);
              }}
            >
              <BadgeCheck size={15} /> Paid premium
            </button>
            <button
              onClick={() => {
                setView("subscriptions");
                setPlan("Premium");
                setPayment("Unpaid");
                setAccountStatus("");
                setPage(1);
                setMobileNavOpen(false);
              }}
            >
              <AlertCircle size={15} /> Payment pending
            </button>
          </div>
        </nav>
        <div className="sidebar-bottom">
          <div className="security-note">
            <ShieldCheck size={17} />
            <span>
              Protected admin access
              <br />
              <small>Separate secure sign-in</small>
            </span>
          </div>
          <button className="logout-button" onClick={logout}>
            <LogOut size={17} />
            Log out
          </button>
          <div className="admin-profile">
            <div className="avatar admin-avatar">UK</div>
            <div>
              <strong>Udhari Admin</strong>
              <small>{adminEmail || "Super Admin"}</small>
            </div>
            <button className="icon-button" title="Sign out" onClick={logout}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
      {mobileNavOpen && (
        <button
          className="mobile-shade"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close menu"
        />
      )}
      <main className="main-area">
        <header className="topbar">
          <button
            className="menu-toggle"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open menu"
          >
            <Filter size={18} />
          </button>
          <div className="breadcrumbs">
            <span>Home</span>
            <b>›</b>
            <span>Super Admin</span>
            <b>›</b>
            <strong>{menu.find((item) => item.id === view)?.label}</strong>
          </div>
          <div className="top-admin">
            <span className="admin-online">
              <i /> Secure session
            </span>
            <div className="avatar admin-avatar">UK</div>
            <strong>Udhari Admin</strong>
          </div>
        </header>
        <div className="content">
          {error && (
            <div className="alert error page-alert">
              <AlertCircle size={17} />
              <span>{error}</span>
              <button
                className="button secondary small"
                onClick={() => void loadData()}
              >
                Retry
              </button>
            </div>
          )}
          {view === "dashboard" ? (
            <Dashboard
              summary={summary}
              companies={companies}
              onViewAll={() => navTo("companies")}
              onOpen={setSelectedCompany}
              onCreateCompany={() => setCreatingCompany(true)}
              onExport={exportCompanies}
              exporting={exporting}
              loading={loading}
            />
          ) : view === "audit" ? (
            <>
              <div className="page-title-row">
                <div>
                  <h1>Activity history</h1>
                  <p>
                    A traceable record of administrative changes across company
                    accounts
                  </p>
                </div>
                <div className="range-pill">
                  <ClipboardList size={15} />
                  {auditPagination?.total ?? 0} events
                </div>
              </div>
              {auditError && (
                <div className="alert error page-alert">
                  <AlertCircle size={17} />
                  <span>{auditError}</span>
                  <button
                    className="button secondary small"
                    onClick={() => void loadAudit()}
                  >
                    Retry
                  </button>
                </div>
              )}
              <AuditHistory
                entries={auditEntries}
                pagination={auditPagination}
                page={auditPage}
                loading={auditLoading}
                onPageChange={setAuditPage}
              />
            </>
          ) : (
            <>
              <div className="page-title-row">
                <div>
                  <h1>
                    {view === "subscriptions"
                      ? "Subscriptions"
                      : "Companies"}
                  </h1>
                  <p>
                    {view === "subscriptions"
                      ? "Review premium accounts, payment status, and renewal dates"
                      : "Manage company records, access, and owner details"}
                  </p>
                </div>
                <div className="range-pill">
                  <Users size={15} />
                  {pagination?.total ?? 0} companies
                </div>
              </div>
              <section className="filter-bar">
                <label className="filter-search">
                  <Search size={16} />
                  <input
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setPage(1);
                    }}
                    placeholder="Search company, owner, email or phone"
                  />
                </label>
                <select
                  aria-label="Filter by account status"
                  value={accountStatus}
                  onChange={(event) => {
                    setAccountStatus(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All account statuses</option>
                  <option>Active</option>
                  <option>Suspended</option>
                  <option>Archived</option>
                </select>
                <select
                  aria-label="Filter by activity"
                  value={activity}
                  onChange={(event) => {
                    setActivity(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All activity</option>
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
                <select
                  aria-label="Filter by plan"
                  value={plan}
                  onChange={(event) => {
                    setPlan(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All plans</option>
                  <option>Free</option>
                  <option>Premium</option>
                </select>
                <select
                  aria-label="Filter by payment"
                  value={payment}
                  onChange={(event) => {
                    setPayment(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All payment statuses</option>
                  <option>Paid</option>
                  <option>Unpaid</option>
                </select>
                {(search || activity || plan || payment || accountStatus) && (
                  <button
                    className="button secondary small"
                    onClick={() => {
                      setSearch("");
                      setActivity("");
                      setPlan("");
                      setPayment("");
                      setAccountStatus("");
                      setPage(1);
                    }}
                  >
                    <X size={14} />
                    Clear filters
                  </button>
                )}
              </section>
              <CompanyDirectory
                companies={companies}
                onOpen={setSelectedCompany}
                loading={loading}
                onCreateCompany={() => setCreatingCompany(true)}
                onExport={exportCompanies}
                exporting={exporting}
              />
              {pagination?.pages > 1 && (
                <div className="pagination">
                  <span>
                    Page {pagination.page} of {pagination.pages} ·{" "}
                    {pagination.total} companies
                  </span>
                  <div>
                    <button
                      className="button secondary small"
                      disabled={page <= 1}
                      onClick={() => setPage((current) => current - 1)}
                    >
                      Previous
                    </button>
                    <button
                      className="button secondary small"
                      disabled={page >= pagination.pages}
                      onClick={() => setPage((current) => current + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          <footer className="page-footer">
            <span>Udhari Khata Super Admin</span>
            <span>
              Activity window: 60 days · Payments currently recorded manually
            </span>
          </footer>
        </div>
      </main>
      {selectedCompany && (
        <CompanyDialog
          company={selectedCompany}
          onClose={() => setSelectedCompany(null)}
          onEditPlan={(company) => setEditingPlan(company)}
          onAccountAction={(company, action) =>
            setCompanyAction({ company, action })
          }
        />
      )}
      {editingPlan && (
        <SubscriptionDialog
          company={editingPlan}
          token={token}
          onClose={() => setEditingPlan(null)}
          onSaved={handleCompanySaved}
        />
      )}
      {companyAction && (
        <CompanyActionDialog
          company={companyAction.company}
          action={companyAction.action}
          token={token}
          onClose={() => setCompanyAction(null)}
          onSaved={handleCompanySaved}
        />
      )}
      {creatingCompany && (
        <CompanyCreationDialog
          token={token}
          onClose={() => setCreatingCompany(false)}
          onCreated={handleCompanyCreated}
        />
      )}
    </div>
  );
}

export default App;
