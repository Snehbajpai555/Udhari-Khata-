import { useState } from "react";

const ROLES = [
  { name: "Super Admin", desc: "Full access - sab kuch kar sakta hai", perms: ["Companies", "Users", "Plans", "Team", "Audit"] },
  { name: "Admin", desc: "Companies + Users manage kar sakta hai", perms: ["Companies", "Users", "Plans"] },
  { name: "Support", desc: "Sirf dekh sakta hai + follow-up kar sakta hai", perms: ["Companies", "Users"] },
  { name: "Sales", desc: "Follow-ups + Payment pending dekh sakta hai", perms: ["Companies"] },
  { name: "Viewer", desc: "Sirf dekh sakta hai, kuch change nahi", perms: [] },
];

export default function TeamRoles() {
  const [tab, setTab] = useState("members");
  const [members, setMembers] = useState([
    { name: "Udhari Admin", email: "admin@udhari.com", role: "Super Admin", status: "Active" },
    { name: "Support Guy", email: "support@udhari.com", role: "Support", status: "Active" },
  ]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("Support");
  const [followups, setFollowups] = useState([
    { company: "Sharma Traders", note: "Payment pending - call karna hai", date: "16 Dec", by: "Support Guy", done: false },
  ]);
  const [fCompany, setFCompany] = useState("");
  const [fNote, setFNote] = useState("");

  const addMember = (e) => {
    e.preventDefault();
    if (!name || !email) return;
    setMembers([...members, { name, email, role, status: "Invited" }]);
    setName(""); setEmail(""); setRole("Support");
  };

  const addFollowup = (e) => {
    e.preventDefault();
    if (!fCompany || !fNote) return;
    setFollowups([...followups, { company: fCompany, note: fNote, date: "Today", by: "You", done: false }]);
    setFCompany(""); setFNote("");
  };

  return (
    <div>
      <div className="page-title-row">
        <div><h1>Team & Roles</h1><p>Kaun kya kar sakta hai - ye yaha se control hoga</p></div>
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {["members", "roles", "followups"].map(t => (
          <button key={t} className={`button ${tab === t ? "" : "secondary"}`} onClick={() => setTab(t)}>
            {t === "members" ? "Team Members" : t === "roles" ? "Roles & Permissions" : "Follow-ups"}
          </button>
        ))}
      </div>
      {tab === "members" && (
        <>
          <form onSubmit={addMember} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            <input placeholder="Name" value={name} onChange={e => setName(e.target.value)} />
            <input placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
            <select value={role} onChange={e => setRole(e.target.value)}>
              {ROLES.map(r => <option key={r.name}>{r.name}</option>)}
            </select>
            <button className="button" type="submit">+ Invite Member</button>
          </form>
          <div className="table-scroll"><table>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
            <tbody>{members.map((m, i) => (
              <tr key={i}><td>{m.name}</td><td>{m.email}</td><td>{m.role}</td><td>{m.status}</td></tr>
            ))}</tbody>
          </table></div>
        </>
      )}
      {tab === "roles" && (
        <div className="table-scroll"><table>
          <thead><tr><th>Role</th><th>Kya kar sakta hai</th><th>Permissions</th></tr></thead>
          <tbody>{ROLES.map(r => (
            <tr key={r.name}><td><b>{r.name}</b></td><td>{r.desc}</td><td>{r.perms.join(", ") || "Only View"}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {tab === "followups" && (
        <>
          <form onSubmit={addFollowup} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            <input placeholder="Company name" value={fCompany} onChange={e => setFCompany(e.target.value)} />
            <input placeholder="Kya follow-up karna hai?" value={fNote} onChange={e => setFNote(e.target.value)} style={{ flex: 1 }} />
            <button className="button" type="submit">+ Add Follow-up</button>
          </form>
          <div className="table-scroll"><table>
            <thead><tr><th>Company</th><th>Note</th><th>Date</th><th>By</th><th>Status</th></tr></thead>
            <tbody>{followups.map((f, i) => (
              <tr key={i}><td>{f.company}</td><td>{f.note}</td><td>{f.date}</td><td>{f.by}</td>
              <td><button className="button secondary small" onClick={() => {
                const copy = [...followups]; copy[i].done = !copy[i].done; setFollowups(copy);
              }}>{f.done ? "Done" : "Mark Done"}</button></td></tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </div>
  );
}
