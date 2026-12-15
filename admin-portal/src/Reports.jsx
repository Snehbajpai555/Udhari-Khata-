import { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, Printer } from "lucide-react";
import { apiRequest } from "./api.js";

function formatMoney(paise = 0) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
}

function exportCsv(data) {
  const rows = [
    ["Metric", "Value"],
    ["New user registrations", data.registrations],
    ["New business registrations", data.businesses],
  ];
  if (data.successfulPayments !== undefined) rows.push(["Successful platform payment records", data.successfulPayments]);
  if (data.revenuePaise !== undefined) rows.push(["Recorded platform revenue", (data.revenuePaise / 100).toFixed(2)]);
  if (data.revenueSource) rows.push(["Revenue source", data.revenueSource]);
  for (const point of data.userGrowth || []) rows.push([`Users ${point._id}`, point.count]);
  for (const point of data.businessGrowth || []) rows.push([`Businesses ${point._id}`, point.count]);
  for (const point of data.revenueByMonth || []) rows.push([`Revenue ${point._id}`, (point.amountPaise / 100).toFixed(2)]);
  const csv = rows.map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "platform-reports.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function Metric({ label, value, note }) {
  return <article className="metric-card"><BarChart3 size={18} /><p className="metric-label">{label}</p><p className="metric-value">{value}</p><p className="metric-note">{note}</p></article>;
}

export default function Reports({ token, canViewFinance, canViewSubscriptions }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    try {
      const result = await apiRequest(`/api/super-admin/reports/summary?${params}`, { token });
      setData(result.data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [from, to, token]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  return (
    <section className="admin-module-page">
      <div className="page-title-row">
        <div><h1>Reports &amp; analytics</h1><p>Registration, business, subscription, and recorded payment reports.</p></div>
        <div className="admin-page-actions"><button className="button secondary" disabled={!data} onClick={() => data && exportCsv(data)}><Download size={15} />Export CSV</button><button className="button secondary" onClick={() => window.print()}><Printer size={15} />Print / PDF</button></div>
      </div>
      <form className="filter-bar admin-report-filters" onSubmit={(event) => { event.preventDefault(); void loadReport(); }}>
        <label className="admin-date-filter">From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="admin-date-filter">To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <button className="button primary small">Apply dates</button>
        <span className="muted">Defaults to the latest 12 months.</span>
      </form>
      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {loading ? <div className="directory-card empty-state">Loading reports…</div> : !data ? <div className="directory-card empty-state">No report data available.</div> : (
        <>
          <div className="admin-summary-row">
            <Metric label="New user registrations" value={data.registrations} note="Accounts created in this period" />
            <Metric label="New businesses" value={data.businesses} note="Business records created in this period" />
            {canViewFinance && <>
              <Metric label="Successful payments" value={data.successfulPayments} note="Verified external payment receipts" />
              <Metric label="Recorded revenue" value={formatMoney(data.revenuePaise)} note={data.revenueSource} />
            </>}
          </div>
          <div className="admin-report-grid">
            <section className="directory-card"><div className="directory-heading"><div><h2>User registrations</h2><p>Monthly count from registered accounts</p></div></div>{data.userGrowth.length ? <div className="table-scroll"><table><thead><tr><th>Month</th><th>Registrations</th></tr></thead><tbody>{data.userGrowth.map((item) => <tr key={item._id}><td>{item._id}</td><td>{item.count}</td></tr>)}</tbody></table></div> : <div className="empty-state">No user registrations in this period.</div>}</section>
            <section className="directory-card"><div className="directory-heading"><div><h2>Business registrations</h2><p>Monthly count from business records</p></div></div>{data.businessGrowth.length ? <div className="table-scroll"><table><thead><tr><th>Month</th><th>Businesses</th></tr></thead><tbody>{data.businessGrowth.map((item) => <tr key={item._id}><td>{item._id}</td><td>{item.count}</td></tr>)}</tbody></table></div> : <div className="empty-state">No business registrations in this period.</div>}</section>
            {canViewFinance && <section className="directory-card"><div className="directory-heading"><div><h2>Payment revenue</h2><p>Successful manually recorded receipts only</p></div></div>{data.revenueByMonth?.length ? <div className="table-scroll"><table><thead><tr><th>Month</th><th>Transactions</th><th>Revenue</th></tr></thead><tbody>{data.revenueByMonth.map((item) => <tr key={item._id}><td>{item._id}</td><td>{item.count}</td><td>{formatMoney(item.amountPaise)}</td></tr>)}</tbody></table></div> : <div className="empty-state">No platform payment receipts recorded for this period.</div>}</section>}
            {canViewSubscriptions && <section className="directory-card"><div className="directory-heading"><div><h2>Subscription plans</h2><p>Current plan assignment among businesses registered in this period</p></div></div>{data.subscriptionsByPlan?.length ? <div className="table-scroll"><table><thead><tr><th>Plan</th><th>Businesses</th></tr></thead><tbody>{data.subscriptionsByPlan.map((item) => <tr key={item._id}><td>{item._id || "Not assigned"}</td><td>{item.count}</td></tr>)}</tbody></table></div> : <div className="empty-state">No businesses in this period.</div>}</section>}
          </div>
        </>
      )}
    </section>
  );
}
