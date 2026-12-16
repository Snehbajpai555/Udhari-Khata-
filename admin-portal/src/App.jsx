import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Archive,
  BarChart3,
  BadgeCheck,
  BellRing,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock3,
  Crown,
  CreditCard,
  Filter,
  Gift,
  Headset,
  History,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  PauseCircle,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { apiRequest, formatDate } from "./api.js";
import UsersDirectory from "./Users.jsx";
import UserAccounts from "./UserAccounts.jsx";
import TeamManagement from "./TeamManagement.jsx";
import AffiliateManagement from "./AffiliateManagement.jsx";
import Payments from "./Payments.jsx";
import SupportTickets from "./SupportTickets.jsx";
import Reports from "./Reports.jsx";
import Announcements from "./Announcements.jsx";
import ActivityHistory from "./ActivityHistory.jsx";
import AdminSettings from "./AdminSettings.jsx";
import { hasAdminPermission } from "./roles.js";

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
          Secure access to the team, customers, finances, and platform operations.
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

function CompanyDialog({ company, onClose, onEditPlan, onAccountAction, canEditSubscription, canManageBusiness }) {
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
                className={`payment-tag ${details.paymentStatus === "Paid" ? "paid" : details.paymentStatus === "Not required" ? "not-required" : "unpaid"}`}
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
              <Detail
                label="Plan price"
                value={`₹${((details.subscriptionPricePaise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`}
              />
              {details.subscriptionDurationDays && (
                <Detail label="Plan duration" value={`${details.subscriptionDurationDays} days`} />
              )}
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
              {canEditSubscription && <button
                className="button primary full"
                disabled={details.accountStatus === "Archived"}
                onClick={() => onEditPlan(details)}
              >
                Manage subscription
              </button>}
            </section>
            {canManageBusiness && <section className="detail-section">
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
            </section>}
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
  const [plans, setPlans] = useState([]);
  const [plan, setPlan] = useState(
    company.subscriptionPlanId || `legacy:${company.subscriptionPlan || "Free"}`,
  );
  const [payment, setPayment] = useState(company.paymentStatus || "Unpaid");
  const [startedAt, setStartedAt] = useState(
    dateInput(company.subscriptionStartedAt),
  );
  const [expiresAt, setExpiresAt] = useState(
    dateInput(company.subscriptionExpiresAt),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest("/api/super-admin/plans", { token })
      .then((result) => {
        if (active) setPlans(result.data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const selectedPlan = plans.find((item) => item._id === plan);
      const result = await apiRequest(
        `/api/super-admin/companies/${company.id}/subscription`,
        {
          token,
          method: "PATCH",
          body: JSON.stringify({
            subscriptionPlan: selectedPlan?.name || plan.replace(/^legacy:/, ""),
            subscriptionPlanId: selectedPlan?._id || "",
            paymentStatus:
              selectedPlan?.pricePaise === 0 || plan === "legacy:Free"
              ? "Not required"
                : payment,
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
              const nextPlan = plans.find((item) => item._id === event.target.value);
              if (nextPlan?.pricePaise === 0 || event.target.value === "legacy:Free") {
                setPayment("Not required");
              } else if (payment === "Not required") {
                setPayment("Unpaid");
              }
            }}
          >
            <option value="legacy:Free">Free (legacy)</option>
            <option value="legacy:Premium">Premium (legacy)</option>
            {plans.map((item) => (
              <option key={item._id} value={item._id}>
                {item.name} · ₹{(item.pricePaise / 100).toLocaleString("en-IN")}
                {item.active ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Payment status
          <select
            value={payment}
            disabled={
              plan === "legacy:Free" ||
              plans.find((item) => item._id === plan)?.pricePaise === 0
            }
            onChange={(event) => setPayment(event.target.value)}
          >
            <option>Unpaid</option>
            <option>Paid</option>
            <option>Not required</option>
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
      "member.added": "Company member added",
      "member.updated": "Company member updated",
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
  if (entry.action === "member.added") {
    return `Added ${entry.after?.name || "user"} (${entry.after?.role || "member"}) to ${entry.after?.department || "General"}`;
  }
  if (entry.action === "member.updated") {
    const changes = [];
    if (entry.before?.role !== entry.after?.role) changes.push(`role ${entry.before?.role} → ${entry.after?.role}`);
    if (entry.before?.department !== entry.after?.department) changes.push(`department ${entry.before?.department} → ${entry.after?.department}`);
    if (entry.before?.active !== entry.after?.active) changes.push(entry.after?.active ? "membership reactivated" : "membership deactivated");
    if (JSON.stringify(entry.before?.permissions) !== JSON.stringify(entry.after?.permissions)) changes.push("permissions updated");
    return `${entry.after?.name || "Member"} · ${changes.join(" · ") || "membership updated"}`;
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
  canCreateCompany,
  canViewPayments,
  canViewFinance,
  canViewSubscriptions,
  canViewFollowUps,
  canViewTeam,
}) {
  return (
    <>
      <div className="page-title-row">
        <div>
          <h1>Udhari Khata Dashboard</h1>
          <p>Live customer, revenue, payment, and team overview</p>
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
            {canCreateCompany && <button className="button welcome-quiet" onClick={onCreateCompany}>
              <Plus size={15} />
              Add company
            </button>}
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
        {canViewSubscriptions && <Metric
          label="Paid subscriptions"
          value={summary?.paidCompanies}
          note={`${summary?.unpaidCompanies ?? 0} pending payments`}
          icon={Crown}
          tone="purple"
        />}
      </section>
      <section className="admin-summary-grid">
        <Metric label="Total customers" value={summary?.totalUsers} note="Registered platform accounts" icon={Users} tone="blue" />
        <Metric label="Active customers" value={summary?.activeUsers} note="Signed in within the last 60 days" icon={Activity} tone="green" />
        <Metric label="Inactive customers" value={summary?.inactiveUsers} note="No sign-in in the last 60 days" icon={PauseCircle} tone="red" />
        <Metric label="New registrations" value={summary?.newRegistrationsToday} note="Registered today" icon={Users} tone="purple" />
        {canViewFinance && <Metric label="Total revenue" value={`₹${((summary?.totalRevenuePaise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`} note="Successful recorded subscription payments" icon={Wallet} tone="green" />}
        {canViewPayments && <Metric label="Pending payments" value={summary?.pendingPayments} note={`${summary?.unpaidCompanies ?? 0} businesses marked unpaid`} icon={CreditCard} tone="red" />}
        {canViewFollowUps && <Metric label="Today's follow-ups" value={summary?.todayFollowUps} note="Scheduled for today" icon={CalendarDays} tone="blue" />}
        {canViewSubscriptions && <Metric label="Active subscriptions" value={summary?.activeSubscriptions} note={`${summary?.expiredSubscriptions ?? 0} expired`} icon={CreditCard} tone="purple" />}
      </section>
      <CompanyDirectory
        companies={companies}
        onOpen={onOpen}
        loading={loading}
        onViewAll={onViewAll}
        onExport={onExport}
        exporting={exporting}
        canCreateCompany={canCreateCompany}
        compact
      />
      <div className="admin-dashboard-grid">
        <section className="directory-card">
          <div className="directory-heading"><div><h2>Recent registrations</h2><p>Latest real platform user accounts</p></div></div>
          {!summary?.recentUsers?.length ? <div className="empty-state">No user registrations yet.</div> : <div className="table-scroll"><table><thead><tr><th>User</th><th>Status</th><th>Registered</th></tr></thead><tbody>{summary.recentUsers.map((user) => <tr key={user.id}><td><strong>{user.name}</strong><small>{user.email}</small></td><td>{user.accountStatus}</td><td>{formatDate(user.createdAt)}</td></tr>)}</tbody></table></div>}
        </section>
        <section className="directory-card">
          <div className="directory-heading"><div><h2>Monthly user growth</h2><p>Registrations grouped by month</p></div></div>
          {!summary?.userGrowth?.length ? <div className="empty-state">No user registrations in this period.</div> : <div className="table-scroll"><table><thead><tr><th>Month</th><th>New users</th></tr></thead><tbody>{summary.userGrowth.map((item) => <tr key={item._id}><td>{item._id}</td><td>{item.count}</td></tr>)}</tbody></table></div>}
        </section>
        {canViewTeam && <section className="directory-card">
          <div className="directory-heading"><div><h2>Team performance</h2><p>Follow-up activity by employee</p></div></div>
          {!summary?.teamPerformance?.length ? <div className="empty-state">No team members yet.</div> : <div className="table-scroll"><table><thead><tr><th>Employee</th><th>Role</th><th>Completed</th><th>Pending</th><th>Overdue</th></tr></thead><tbody>{summary.teamPerformance.map((member) => <tr key={member.id}><td><strong>{member.name}</strong><small>{member.active ? "Active" : "Disabled"}</small></td><td>{member.role}</td><td>{member.completedFollowUps}</td><td>{member.pendingFollowUps}</td><td>{member.overdueFollowUps}</td></tr>)}</tbody></table></div>}
        </section>}
      </div>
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
  canCreateCompany,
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
          {!compact && canCreateCompany && (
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

function SubscriptionPlans({ token, onPlansChanged, canManage }) {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState({
    name: "",
    description: "",
    price: "",
    durationDays: "30",
    features: "",
    active: true,
  });

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest("/api/super-admin/plans", { token });
      setPlans(result.data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const startNewPlan = () => {
    setEditingId("");
    setForm({ name: "", description: "", price: "", durationDays: "30", features: "", active: true });
    setError("");
    setFormOpen(true);
  };

  const editPlan = (item) => {
    setEditingId(item._id);
    setForm({
      name: item.name,
      description: item.description || "",
      price: (item.pricePaise / 100).toFixed(2),
      durationDays: String(item.durationDays),
      features: item.features.join("\n"),
      active: item.active,
    });
    setError("");
    setFormOpen(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    const pricePaise = Math.round(Number(form.price) * 100);
    const durationDays = Number(form.durationDays);
    if (!Number.isSafeInteger(pricePaise) || pricePaise < 0 ||
      !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3660) {
      setError("Enter a valid non-negative price and duration between 1 and 3660 days.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(
        editingId ? `/api/super-admin/plans/${editingId}` : "/api/super-admin/plans",
        {
          token,
          method: editingId ? "PATCH" : "POST",
          body: JSON.stringify({
            name: form.name,
            description: form.description,
            pricePaise,
            durationDays,
            features: form.features.split(/\r?\n/).map((feature) => feature.trim()).filter(Boolean),
            active: form.active,
          }),
        },
      );
      setFormOpen(false);
      setNotice(editingId ? "Plan updated." : "Plan created.");
      await loadPlans();
      await onPlansChanged();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-title-row">
        <div>
          <h1>Subscription plans</h1>
          <p>Configure the plans customers can view and activate in the business app.</p>
        </div>
        <span className="range-pill"><CreditCard size={15} /> {plans.length} plans</span>
      </div>
      <section className="directory-card">
        <div className="directory-heading">
          <div>
            <h2>Plan catalog</h2>
            <p>Activating a plan is immediate; payment stays unpaid until checkout is connected.</p>
          </div>
          {canManage && <button className="button primary small" onClick={startNewPlan}>
            <Plus size={15} /> Add plan
          </button>}
        </div>
        {error && <div className="alert error demo-alert"><AlertCircle size={17} />{error}</div>}
        {notice && <p className="demo-notice"><CheckCircle2 size={15} />{notice}</p>}
        {formOpen && (
          <form className="plan-editor" onSubmit={submit}>
            <div className="panel-header">
              <div>
                <p className="eyebrow">{editingId ? "Edit plan" : "New plan"}</p>
                <h2>{editingId ? form.name : "Plan details"}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setFormOpen(false)} aria-label="Close plan form"><X size={18} /></button>
            </div>
            <div className="plan-form-grid">
              <label>Plan name<input required maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
              <label>Price (₹)<input required type="number" min="0" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
              <label>Duration (days)<input required type="number" min="1" max="3660" step="1" value={form.durationDays} onChange={(event) => setForm({ ...form, durationDays: event.target.value })} /></label>
              <label className="plan-wide">Description<input maxLength={500} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
              <label className="plan-wide">Features (one per line)<textarea rows={4} value={form.features} onChange={(event) => setForm({ ...form, features: event.target.value })} /></label>
              <label className="plan-active"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> Available to customers</label>
            </div>
            <div className="dialog-actions">
              <button type="button" className="button secondary" onClick={() => setFormOpen(false)}>Cancel</button>
              <button className="button primary" disabled={busy}>{busy ? "Saving…" : editingId ? "Save changes" : "Create plan"}</button>
            </div>
          </form>
        )}
        {loading ? <div className="empty-state">Loading plan catalog…</div> : !plans.length ? (
          <div className="empty-state">No plans configured yet. Add a plan to make it available in the business app.</div>
        ) : (
          <div className="table-scroll">
            <table className="plan-table">
              <thead><tr><th>Plan</th><th>Price</th><th>Duration</th><th>Features</th><th>Status</th><th /></tr></thead>
              <tbody>{plans.map((item) => (
                <tr key={item._id}>
                  <td><strong>{item.name}</strong><small>{item.description || "No description"}</small></td>
                  <td>₹{(item.pricePaise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                  <td>{item.durationDays} days</td>
                  <td>{item.features.join(" · ") || "—"}</td>
                  <td>{item.active ? "Available" : "Hidden"}</td>
                  <td>{canManage && <button className="button secondary small" onClick={() => editPlan(item)}>Edit</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY));
  const [adminEmail, setAdminEmail] = useState(
    () => sessionStorage.getItem("udhari-super-admin-email") || "",
  );
  const [admin, setAdmin] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("udhari-super-admin-profile") || "null");
    } catch {
      return null;
    }
  });
  const [view, setView] = useState("dashboard");
  const [summary, setSummary] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [planOptions, setPlanOptions] = useState([]);
  const [planOptionsError, setPlanOptionsError] = useState("");
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [activity, setActivity] = useState("");
  const [plan, setPlan] = useState("");
  const [payment, setPayment] = useState("");
  const [accountStatus, setAccountStatus] = useState("");
  const [subscriptionStatus, setSubscriptionStatus] = useState("");
  const [businessTypeFilter, setBusinessTypeFilter] = useState("");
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
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 760);
  const can = (permission) => hasAdminPermission(admin, permission);

  useEffect(() => {
    const updateSidebarForViewport = () => setSidebarOpen(window.innerWidth > 760);
    window.addEventListener("resize", updateSidebarForViewport);
    return () => window.removeEventListener("resize", updateSidebarForViewport);
  }, []);

  useEffect(() => {
    if (!token) {
      setAdmin(null);
      return undefined;
    }
    let active = true;
    apiRequest("/api/super-admin/me", { token })
      .then((result) => {
        if (!active) return;
        setAdmin(result.admin);
        setAdminEmail(result.admin.email);
        sessionStorage.setItem("udhari-super-admin-email", result.admin.email);
        sessionStorage.setItem("udhari-super-admin-profile", JSON.stringify(result.admin));
      })
      .catch(() => {
        if (!active) return;
        sessionStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem("udhari-super-admin-email");
        sessionStorage.removeItem("udhari-super-admin-profile");
        setToken(null);
        setAdmin(null);
      });
    return () => { active = false; };
  }, [token]);

  const query = useMemo(
    () =>
      new URLSearchParams({
        page: String(page),
        limit: view === "dashboard" ? "8" : "20",
        ...(search ? { search } : {}),
        ...(activity ? { activity } : {}),
        ...(plan ? { plan } : {}),
        ...(businessTypeFilter ? { businessType: businessTypeFilter } : {}),
        ...(payment ? { payment } : {}),
        ...(accountStatus ? { status: accountStatus } : {}),
        ...(view === "subscriptions" && subscriptionStatus ? { subscriptionStatus } : {}),
      }).toString(),
    [accountStatus, activity, businessTypeFilter, page, payment, plan, search, subscriptionStatus, view],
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

  const loadPlanOptions = useCallback(async () => {
    if (!token || !hasAdminPermission(admin, "plans:read")) return;
    setPlanOptionsError("");
    try {
      const result = await apiRequest("/api/super-admin/plans", { token });
      setPlanOptions(result.data);
    } catch (requestError) {
      setPlanOptionsError(requestError.message);
    }
  }, [admin, token]);

  useEffect(() => {
    void loadPlanOptions();
  }, [loadPlanOptions]);

  const loadAudit = useCallback(async () => {
    if (!token || !hasAdminPermission(admin, "activity:read")) return;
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
  }, [admin, auditPage, token]);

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
    sessionStorage.setItem("udhari-super-admin-profile", JSON.stringify(result.admin));
    setAdminEmail(result.admin.email);
    setAdmin(result.admin);
    setToken(result.accessToken);
  };

  const logout = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem("udhari-super-admin-email");
    sessionStorage.removeItem("udhari-super-admin-profile");
    setToken(null);
    setAdmin(null);
    setSummary(null);
    setCompanies([]);
    setAuditEntries([]);
  };

  const navTo = (nextView) => {
    setView(nextView);
    setPage(1);
    setAuditPage(1);
    if (window.innerWidth <= 760) setSidebarOpen(false);
    setSearch("");
    setActivity("");
    setAccountStatus("");
    setPlan("");
    setPayment("");
    setSubscriptionStatus("");
    setBusinessTypeFilter("");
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
        ...(businessTypeFilter ? { businessType: businessTypeFilter } : {}),
        ...(payment ? { payment } : {}),
        ...(accountStatus ? { status: accountStatus } : {}),
        ...(view === "subscriptions" && subscriptionStatus ? { subscriptionStatus } : {}),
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
    setSubscriptionStatus("");
    setBusinessTypeFilter("");
    if (view === "companies") void loadData();
  };

  if (!token) return <Login onLogin={login} />;
  if (!admin) return <main className="admin-session-loading">Verifying admin session…</main>;

  const menu = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "dashboard:read" },
    { id: "accounts", label: "User accounts", icon: Users, permission: "users:read" },
    { id: "users", label: "Company members", icon: UserCog, permission: "users:read" },
    { id: "companies", label: "Businesses", icon: Building2, permission: "companies:read" },
    { id: "subscriptions", label: "Subscriptions", icon: CreditCard, permission: "subscriptions:read" },
    { id: "plans", label: "Plan catalog", icon: CreditCard, permission: "plans:read" },
    { id: "payments", label: "Payments", icon: Wallet, permission: "payments:read" },
    { id: "affiliates", label: "Affiliates", icon: Gift, permission: "affiliate:read" },
    { id: "support", label: "Support", icon: Headset, permission: "support:read" },
    { id: "reports", label: "Reports", icon: BarChart3, permission: "reports:read" },
    { id: "announcements", label: "Notifications", icon: BellRing, permission: "announcements:read" },
    { id: "audit", label: "Company audit", icon: ClipboardList, permission: "activity:read" },
    { id: "activity", label: "Admin activity", icon: History, permission: "activity:read" },
    { id: "team", label: "Team & roles", icon: UserCog, permission: "team:read" },
    { id: "settings", label: "Settings", icon: Settings, permission: "settings:read" },
  ].filter((item) => can(item.permission));

  return (
    <div className={`admin-app ${sidebarOpen ? "sidebar-open" : ""}`}>
      <aside id="admin-sidebar" className={`sidebar ${sidebarOpen ? "open" : "closed"}`}>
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
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
        <div className="admin-label">{admin.role.toUpperCase()}</div>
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
          {can("subscriptions:read") && <div className="nav-subitem">
            <button
              onClick={() => {
                navTo("subscriptions");
                setPayment("Paid");
              }}
            >
              <BadgeCheck size={15} /> Paid plans
            </button>
            <button
              onClick={() => {
                navTo("subscriptions");
                setPayment("Unpaid");
              }}
            >
              <AlertCircle size={15} /> Payment pending
            </button>
          </div>}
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
              <strong>{admin.name}</strong>
              <small>{adminEmail || "Super Admin"}</small>
            </div>
            <button className="icon-button" title="Sign out" onClick={logout}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
      {sidebarOpen && (
        <button
          className="mobile-shade"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close menu"
        />
      )}
      <main className="main-area">
        <header className="topbar">
          <button
            className="menu-toggle"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={sidebarOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={sidebarOpen}
            aria-controls="admin-sidebar"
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
            <strong>{admin.name}</strong>
          </div>
        </header>
        <div className="content">
          {planOptionsError && (
            <div className="alert error page-alert">
              <AlertCircle size={17} />
              <span>{planOptionsError}</span>
              <button className="button secondary small" onClick={() => void loadPlanOptions()}>
                Retry plans
              </button>
            </div>
          )}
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
          {view === "users" ? (
            <UsersDirectory token={token} onDashboard={() => navTo("dashboard")} canManage={can("users:write")} />
          ) : view === "accounts" ? (
            <UserAccounts token={token} canManage={can("users:write")} />
          ) : view === "team" ? (
            <TeamManagement token={token} canManage={can("team:write")} onOpenAffiliates={() => navTo("affiliates")} />
          ) : view === "affiliates" ? (
            <AffiliateManagement token={token} canManage={can("affiliate:write")} />
          ) : view === "payments" ? (
            <Payments token={token} canRecord={can("payments:write")} />
          ) : view === "support" ? (
            <SupportTickets token={token} canManage={can("support:write")} />
          ) : view === "reports" ? (
            <Reports token={token} canViewFinance={can("finance:read")} canViewSubscriptions={can("subscriptions:read")} />
          ) : view === "announcements" ? (
            <Announcements token={token} canManage={can("announcements:write")} />
          ) : view === "activity" ? (
            <ActivityHistory token={token} />
          ) : view === "settings" ? (
            <AdminSettings admin={admin} />
          ) : view === "plans" ? (
            <SubscriptionPlans token={token} onPlansChanged={loadPlanOptions} canManage={can("plans:write")} />
          ) : view === "dashboard" ? (
            <Dashboard
              summary={summary}
              companies={companies}
              onViewAll={() => navTo("companies")}
              onOpen={setSelectedCompany}
              onCreateCompany={() => setCreatingCompany(true)}
              onExport={exportCompanies}
              exporting={exporting}
              loading={loading}
              canCreateCompany={can("companies:write")}
              canViewPayments={can("payments:read")}
              canViewFinance={can("finance:read")}
              canViewSubscriptions={can("subscriptions:read")}
              canViewFollowUps={can("followups:read")}
              canViewTeam={can("team:read")}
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
                      : "Businesses"}
                  </h1>
                  <p>
                    {view === "subscriptions"
                      ? "Review company plans, payment status, and renewal dates"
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
                  {planOptions
                    .filter((item) => !["Free", "Premium"].includes(item.name))
                    .map((item) => <option key={item._id}>{item.name}</option>)}
                </select>
                <select
                aria-label="Filter by business type"
                value={businessTypeFilter}
                onChange={(event) => {
                  setBusinessTypeFilter(event.target.value);
                  setPage(1);
                }}
                >
                <option value="">All business types</option>
                {Object.entries(BUSINESS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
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
                  <option>Not required</option>
                </select>
                {view === "subscriptions" && <select aria-label="Filter by subscription status" value={subscriptionStatus} onChange={(event) => { setSubscriptionStatus(event.target.value); setPage(1); }}>
                  <option value="">All subscription dates</option><option value="active">Active</option><option value="expired">Expired</option><option value="upcoming">Expires within 30 days</option>
                </select>}
                {(search || activity || plan || businessTypeFilter || payment || accountStatus || subscriptionStatus) && (
                  <button
                    className="button secondary small"
                    onClick={() => {
                      setSearch("");
                      setActivity("");
                      setPlan("");
                      setBusinessTypeFilter("");
                      setPayment("");
                      setAccountStatus("");
                      setSubscriptionStatus("");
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
                canCreateCompany={can("companies:write")}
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
          canEditSubscription={can("subscriptions:write")}
          canManageBusiness={can("companies:write")}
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
      {!can("subscriptions:read") && view === "subscriptions" && (
        <div className="empty-state">You do not have permission to view subscriptions.</div>
      )}
    </div>
  );
}

export default App;
