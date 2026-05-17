import { useState, useMemo, useEffect, useRef } from "react";

const TABS = ["Personen", "Hütte", "Ausgaben", "Abrechnung"];
const COLORS = ["#e07b39", "#4a9b7f", "#6b7fd7", "#c95f8a", "#8b6fd7", "#4fa8c5"];
const defaultPersons = ["Anna", "Ben", "Clara", "David", "Eva"];
const STORAGE_KEY = "wochenende-state-v1";

function Avatar({ name, color, size = 36 }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: color, display: "flex", alignItems: "center",
      justifyContent: "center", color: "#fff", fontWeight: 700,
      fontSize: size * 0.38, flexShrink: 0, fontFamily: "'DM Mono', monospace",
      border: "2px solid rgba(255,255,255,0.25)"
    }}>
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

function Tag({ children, color }) {
  return (
    <span style={{
      background: color + "22", color: color, border: `1px solid ${color}44`,
      borderRadius: 4, padding: "2px 8px", fontSize: 12, fontWeight: 600,
      fontFamily: "'DM Mono', monospace"
    }}>{children}</span>
  );
}

const mkDefaultPresence = () => {
  const p = {};
  defaultPersons.forEach(n => { p[n] = { Fr: true, Sa: true, So: true }; });
  return p;
};

export default function App() {
  const [tab, setTab] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [copied, setCopied] = useState(false);

  const [persons, setPersons] = useState(defaultPersons);
  const [newPerson, setNewPerson] = useState("");
  const [days, setDays] = useState(["Fr", "Sa", "So"]);
  const [newDay, setNewDay] = useState("");
  const [hutteTotal, setHutteTotal] = useState(300);
  const [huttePaidBy, setHuttePaidBy] = useState("");
  const [presence, setPresence] = useState(mkDefaultPresence);
  const [expenses, setExpenses] = useState([]);
  const [expForm, setExpForm] = useState({ desc: "", amount: "", paidBy: "", beneficiaries: [] });

  // ── LOAD on mount ──────────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const s = JSON.parse(raw);
          if (Array.isArray(s.persons) && s.persons.length > 0) setPersons(s.persons);
          if (Array.isArray(s.days) && s.days.length > 0) setDays(s.days);
          if (s.hutteTotal !== undefined) setHutteTotal(s.hutteTotal);
          if (s.huttePaidBy !== undefined) setHuttePaidBy(s.huttePaidBy);
          if (s.presence && typeof s.presence === "object") setPresence(s.presence);
          if (Array.isArray(s.expenses)) setExpenses(s.expenses);
        }
      } catch (_) {}
      setLoaded(true);
    })();
  }, []);

  // ── SAVE on change ─────────────────────────────────────────────────────
  const saveTimer = useRef(null);
  const fileInputRef = useRef(null);
  useEffect(() => {
    if (!loaded) return;
    clearTimeout(saveTimer.current);
    setSaveStatus("saving");
    saveTimer.current = setTimeout(() => {
      try {
        const payload = JSON.stringify({ persons, days, hutteTotal, huttePaidBy, presence, expenses });
        localStorage.setItem(STORAGE_KEY, payload);
        setSaveStatus("saved");
        setTimeout(() => setSaveStatus(""), 2000);
      } catch (err) {
        console.error("Storage save failed:", err);
        setSaveStatus("error");
        setTimeout(() => setSaveStatus(""), 4000);
      }
    }, 400);
    return () => clearTimeout(saveTimer.current);
  }, [persons, days, hutteTotal, huttePaidBy, presence, expenses, loaded]);

  const colorOf = (name) => COLORS[persons.indexOf(name) % COLORS.length];

  // ── Persons ───────────────────────────────────────────────────────────
  const addPerson = () => {
    const n = newPerson.trim();
    if (n && !persons.includes(n)) {
      setPersons([...persons, n]);
      setPresence(p => {
        const np = { ...p, [n]: {} };
        days.forEach(d => { np[n][d] = true; });
        return np;
      });
    }
    setNewPerson("");
  };

  const removePerson = (name) => {
    setPersons(persons.filter(p => p !== name));
    setPresence(p => { const np = { ...p }; delete np[name]; return np; });
    setExpenses(expenses.filter(e => e.paidBy !== name));
    if (huttePaidBy === name) setHuttePaidBy("");
  };

  // ── Days ──────────────────────────────────────────────────────────────
  const addDay = () => {
    const d = newDay.trim();
    if (d && !days.includes(d)) {
      setDays([...days, d]);
      setPresence(p => {
        const np = { ...p };
        persons.forEach(n => { np[n] = { ...np[n], [d]: true }; });
        return np;
      });
    }
    setNewDay("");
  };

  const removeDay = (day) => {
    setDays(days.filter(d => d !== day));
    setPresence(p => {
      const np = { ...p };
      persons.forEach(n => { const pd = { ...np[n] }; delete pd[day]; np[n] = pd; });
      return np;
    });
  };

  const togglePresence = (person, day) => {
    setPresence(p => ({
      ...p,
      [person]: { ...p[person], [day]: !p[person]?.[day] }
    }));
  };

  // ── Settlement ────────────────────────────────────────────────────────
  const settlement = useMemo(() => {
    const balances = {};
    persons.forEach(p => { balances[p] = 0; });

    // Hütte: jeder zahlt seinen gewichteten Anteil
    const dayWeights = {};
    days.forEach(d => {
      const presentCount = persons.filter(p => presence[p]?.[d]).length;
      persons.forEach(p => {
        if (presence[p]?.[d]) {
          dayWeights[p] = (dayWeights[p] || 0) + (presentCount > 0 ? 1 / presentCount : 0);
        }
      });
    });
    const totalWeight = Object.values(dayWeights).reduce((a, b) => a + b, 0);
    const hutteNum = parseFloat(hutteTotal) || 0;
    if (totalWeight > 0) {
      persons.forEach(p => {
        balances[p] -= hutteNum * ((dayWeights[p] || 0) / totalWeight);
      });
    }
    // Wer die Miete vorab bezahlt hat, bekommt den vollen Betrag gutgeschrieben
    if (huttePaidBy && balances[huttePaidBy] !== undefined) {
      balances[huttePaidBy] += hutteNum;
    }

    // Sonstige Ausgaben
    expenses.forEach(e => {
      const amt = parseFloat(e.amount) || 0;
      const bens = e.beneficiaries.length > 0 ? e.beneficiaries : persons;
      balances[e.paidBy] += amt;
      const share = amt / bens.length;
      bens.forEach(b => { balances[b] -= share; });
    });

    // Minimale Überweisungen (greedy)
    const transactions = [];
    const bal = { ...balances };
    for (let i = 0; i < 50; i++) {
      const maxCred = Object.entries(bal).sort((a, b) => b[1] - a[1])[0];
      const maxDeb = Object.entries(bal).sort((a, b) => a[1] - b[1])[0];
      if (!maxCred || !maxDeb || maxCred[1] < 0.01 || maxDeb[1] > -0.01) break;
      const amount = Math.min(maxCred[1], -maxDeb[1]);
      transactions.push({ from: maxDeb[0], to: maxCred[0], amount });
      bal[maxCred[0]] -= amount;
      bal[maxDeb[0]] += amount;
    }

    return {
      balances, transactions, dayWeights,
      hutteShares: hutteNum > 0
        ? Object.fromEntries(persons.map(p => [p, hutteNum * ((dayWeights[p] || 0) / (totalWeight || 1))]))
        : {}
    };
  }, [persons, days, presence, hutteTotal, huttePaidBy, expenses]);


  // ── Export / Import ───────────────────────────────────────────────────
  const exportData = () => {
    const payload = JSON.stringify({ persons, days, hutteTotal, huttePaidBy, presence, expenses }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "wochenend-kasse.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const importData = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const s = JSON.parse(ev.target.result);
        if (Array.isArray(s.persons) && s.persons.length > 0) setPersons(s.persons);
        if (Array.isArray(s.days) && s.days.length > 0) setDays(s.days);
        if (s.hutteTotal !== undefined) setHutteTotal(s.hutteTotal);
        if (s.huttePaidBy !== undefined) setHuttePaidBy(s.huttePaidBy);
        if (s.presence && typeof s.presence === "object") setPresence(s.presence);
        if (Array.isArray(s.expenses)) setExpenses(s.expenses);
      } catch (_) {
        alert("Datei konnte nicht gelesen werden.");
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  };


  const copyResult = () => {
    const total = (parseFloat(hutteTotal || 0) + expenses.reduce((s, e) => s + parseFloat(e.amount || 0), 0));
    let lines = [];
    lines.push("🏕️ Wochenend-Abrechnung");
    lines.push("─────────────────────");
    lines.push("");
    lines.push(`Gesamtkosten: ${total.toFixed(2)} €`);
    if (huttePaidBy) lines.push(`Hüttenmiete (${parseFloat(hutteTotal||0).toFixed(2)} €) vorgestreckt von: ${huttePaidBy}`);
    lines.push("");
    lines.push("📊 Kontostand:");
    persons.forEach(p => {
      const bal = settlement.balances[p];
      const sign = bal >= 0 ? "+" : "";
      lines.push(`  ${p}: ${sign}${bal.toFixed(2)} €`);
    });
    lines.push("");
    if (settlement.transactions.length === 0) {
      lines.push("✅ Alles ausgeglichen!");
    } else {
      lines.push("💸 Überweisungen:");
      settlement.transactions.forEach(t => {
        lines.push(`  ${t.from} → ${t.to}: ${t.amount.toFixed(2)} €`);
      });
    }
    navigator.clipboard.writeText(lines.join("\n")).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  // ── Styles ────────────────────────────────────────────────────────────
  const inputStyle = {
    background: "#1e2028", border: "1px solid #383d4a", borderRadius: 8,
    color: "#e8eaf0", padding: "10px 14px", fontSize: 14, outline: "none",
    fontFamily: "'DM Mono', monospace", width: "100%", boxSizing: "border-box"
  };
  const btnStyle = (color = "#e07b39") => ({
    background: color, border: "none", borderRadius: 8, color: "#fff",
    padding: "10px 18px", fontSize: 14, cursor: "pointer", fontWeight: 700,
    fontFamily: "'DM Mono', monospace", whiteSpace: "nowrap"
  });
  const cardStyle = {
    background: "#1e2028", border: "1px solid #2d3140", borderRadius: 12,
    padding: "16px 20px", marginBottom: 12
  };

  const statusColor = saveStatus === "saved" ? "#4a9b7f" : saveStatus === "error" ? "#c95f8a" : "#8891a8";
  const statusLabel = { saving: "⏳ speichert…", saved: "✓ gespeichert", error: "✗ Fehler" }[saveStatus] || "";

  if (!loaded) {
    return (
      <div style={{ minHeight: "100vh", background: "#13141a", display: "flex", alignItems: "center", justifyContent: "center", color: "#8891a8", fontFamily: "sans-serif" }}>
        Lade…
      </div>
    );
  }

  return (
    <div style={{
      minHeight: "100vh", background: "#13141a", color: "#e8eaf0",
      fontFamily: "'DM Sans', sans-serif",
      backgroundImage: "radial-gradient(ellipse at 20% 10%, #1e2a1a 0%, transparent 50%), radial-gradient(ellipse at 80% 80%, #1a1e2a 0%, transparent 50%)"
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=DM+Mono:wght@400;600&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        ::-webkit-scrollbar { width: 6px; } ::-webkit-scrollbar-track { background: #1e2028; }
        ::-webkit-scrollbar-thumb { background: #383d4a; border-radius: 3px; }
        input::placeholder { color: #555b6e; }
        input:focus { border-color: #e07b39 !important; }
        select { appearance: none; }
        .tab-btn:hover { background: #2a2f3d !important; }
        .rm-btn:hover { opacity: 1 !important; }
        .day-cell { transition: all 0.15s; cursor: pointer; }
        .day-cell:hover { transform: scale(1.08); }
      `}</style>

      {/* Header */}
      <div style={{ padding: "24px 20px 0", maxWidth: 640, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
          <div style={{ width: 40, height: 40, background: "#e07b39", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20 }}>🏕️</div>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: -0.5 }}>Wochenend-Kasse</div>
            <div style={{ fontSize: 13, color: "#8891a8" }}>Kosten fair aufteilen</div>
          </div>
          <div style={{ marginLeft: "auto", textAlign: "right" }}>
            <div style={{ fontSize: 11, color: "#8891a8", fontFamily: "'DM Mono', monospace" }}>PERSONEN</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: "#e07b39" }}>{persons.length}</div>
            {saveStatus && (
              <div style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", marginTop: 2, color: statusColor }}>
                {statusLabel}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: "flex", gap: 4, background: "#1e2028", borderRadius: 10, padding: 4, marginTop: 16 }}>
          {TABS.map((t, i) => (
            <button key={t} className="tab-btn" onClick={() => setTab(i)} style={{
              flex: 1, padding: "9px 4px", borderRadius: 8, border: "none", cursor: "pointer",
              fontSize: 13, fontWeight: 600, fontFamily: "'DM Sans', sans-serif",
              background: tab === i ? "#e07b39" : "transparent",
              color: tab === i ? "#fff" : "#8891a8", transition: "all 0.2s"
            }}>{t}</button>
          ))}
        </div>

        {/* Export / Import bar */}
        <div style={{ display: "flex", gap: 8, marginTop: 12, justifyContent: "flex-end" }}>
          <input ref={fileInputRef} type="file" accept=".json" onChange={importData} style={{ display: "none" }} />
          <button onClick={() => fileInputRef.current?.click()} style={{
            background: "#1e2028", border: "1px solid #383d4a", borderRadius: 8,
            color: "#8891a8", padding: "7px 14px", fontSize: 12, cursor: "pointer",
            fontFamily: "'DM Mono', monospace", display: "flex", alignItems: "center", gap: 6
          }}>📂 Import</button>
          <button onClick={exportData} style={{
            background: "#1e2028", border: "1px solid #4a9b7f", borderRadius: 8,
            color: "#4a9b7f", padding: "7px 14px", fontSize: 12, cursor: "pointer",
            fontFamily: "'DM Mono', monospace", fontWeight: 700, display: "flex", alignItems: "center", gap: 6
          }}>⬇ Export</button>
        </div>

      </div>

      <div style={{ maxWidth: 640, margin: "0 auto", padding: "20px 20px 40px" }}>

        {/* ── PERSONEN ── */}
        {tab === 0 && (
          <div>
            <div style={{ color: "#8891a8", fontSize: 13, marginBottom: 16 }}>Wer ist dabei? Namen anpassen oder hinzufügen.</div>
            {persons.map(p => (
              <div key={p} style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 12 }}>
                <Avatar name={p} color={colorOf(p)} />
                <span style={{ flex: 1, fontWeight: 600 }}>{p}</span>
                <Tag color={colorOf(p)}>{days.filter(d => presence[p]?.[d]).length}/{days.length} Tage</Tag>
                <button className="rm-btn" onClick={() => removePerson(p)} style={{ background: "none", border: "none", color: "#555b6e", cursor: "pointer", fontSize: 18, opacity: 0.6, padding: "0 4px" }}>✕</button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input value={newPerson} onChange={e => setNewPerson(e.target.value)}
                onKeyDown={e => e.key === "Enter" && addPerson()}
                placeholder="Name eingeben..." style={inputStyle} />
              <button onClick={addPerson} style={btnStyle()}>＋ Add</button>
            </div>
          </div>
        )}

        {/* ── HÜTTE ── */}
        {tab === 1 && (
          <div>
            <div style={{ color: "#8891a8", fontSize: 13, marginBottom: 16 }}>Mietkosten, Zahler und Anwesenheit pro Tag eintragen.</div>

            {/* Miete + Zahler */}
            <div style={cardStyle}>
              <div style={{ fontSize: 12, color: "#8891a8", fontFamily: "'DM Mono', monospace", marginBottom: 12 }}>HÜTTENMIETE</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {/* Betrag */}
                <div style={{ flex: "1 1 140px" }}>
                  <div style={{ fontSize: 11, color: "#8891a8", fontFamily: "'DM Mono', monospace", marginBottom: 6 }}>GESAMTBETRAG</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="number" value={hutteTotal} onChange={e => setHutteTotal(e.target.value)}
                      style={{ ...inputStyle, fontSize: 22, fontWeight: 700 }} />
                    <span style={{ fontSize: 18, color: "#8891a8", flexShrink: 0 }}>€</span>
                  </div>
                </div>
                {/* Wer hat bezahlt */}
                <div style={{ flex: "1 1 160px" }}>
                  <div style={{ fontSize: 11, color: "#8891a8", fontFamily: "'DM Mono', monospace", marginBottom: 6 }}>BEZAHLT VON</div>
                  <div style={{ position: "relative" }}>
                    <select value={huttePaidBy} onChange={e => setHuttePaidBy(e.target.value)}
                      style={{ ...inputStyle, paddingRight: 36 }}>
                      <option value="">– niemand –</option>
                      {persons.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                    {huttePaidBy && (
                      <div style={{
                        position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)",
                        width: 22, height: 22, borderRadius: "50%", background: colorOf(huttePaidBy),
                        display: "flex", alignItems: "center", justifyContent: "center",
                        color: "#fff", fontWeight: 700, fontSize: 11, pointerEvents: "none",
                        fontFamily: "'DM Mono', monospace"
                      }}>
                        {huttePaidBy.charAt(0)}
                      </div>
                    )}
                  </div>
                  {huttePaidBy && (
                    <div style={{ fontSize: 12, color: "#8891a8", marginTop: 6 }}>
                      bekommt <span style={{ color: colorOf(huttePaidBy), fontWeight: 700, fontFamily: "'DM Mono', monospace" }}>
                        {(parseFloat(hutteTotal) || 0).toFixed(2)}€
                      </span> zurück (anteilig)
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Tage */}
            <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
              {days.map(d => (
                <div key={d} style={{ display: "flex", alignItems: "center", gap: 4, background: "#1e2028", border: "1px solid #2d3140", borderRadius: 8, padding: "6px 12px" }}>
                  <span style={{ fontWeight: 600, fontFamily: "'DM Mono', monospace" }}>{d}</span>
                  <button className="rm-btn" onClick={() => removeDay(d)} style={{ background: "none", border: "none", color: "#555b6e", cursor: "pointer", fontSize: 13, opacity: 0.6, marginLeft: 4 }}>✕</button>
                </div>
              ))}
              <div style={{ display: "flex", gap: 6 }}>
                <input value={newDay} onChange={e => setNewDay(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addDay()}
                  placeholder="Tag..." style={{ ...inputStyle, width: 80 }} />
                <button onClick={addDay} style={{ ...btnStyle("#4a9b7f"), padding: "10px 12px" }}>＋</button>
              </div>
            </div>

            {/* Anwesenheits-Grid */}
            <div style={cardStyle}>
              <div style={{ fontSize: 12, color: "#8891a8", fontFamily: "'DM Mono', monospace", marginBottom: 12 }}>ANWESENHEIT</div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "separate", borderSpacing: "6px 4px", width: "100%" }}>
                  <thead>
                    <tr>
                      <td style={{ width: 120 }}></td>
                      {days.map(d => (
                        <td key={d} style={{ textAlign: "center", fontSize: 13, fontWeight: 700, color: "#8891a8", fontFamily: "'DM Mono', monospace", paddingBottom: 4 }}>{d}</td>
                      ))}
                      <td style={{ textAlign: "center", fontSize: 11, color: "#555b6e", fontFamily: "'DM Mono', monospace" }}>ANTEIL</td>
                    </tr>
                  </thead>
                  <tbody>
                    {persons.map(p => {
                      const share = settlement.hutteShares[p] || 0;
                      return (
                        <tr key={p}>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <Avatar name={p} color={colorOf(p)} size={28} />
                              <span style={{ fontSize: 13, fontWeight: 600 }}>{p}</span>
                            </div>
                          </td>
                          {days.map(d => {
                            const present = presence[p]?.[d];
                            return (
                              <td key={d} style={{ textAlign: "center" }}>
                                <div className="day-cell" onClick={() => togglePresence(p, d)} style={{
                                  width: 32, height: 32, borderRadius: 8, margin: "0 auto",
                                  background: present ? colorOf(p) + "33" : "#2d3140",
                                  border: `2px solid ${present ? colorOf(p) : "transparent"}`,
                                  display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16
                                }}>
                                  {present ? "✓" : ""}
                                </div>
                              </td>
                            );
                          })}
                          <td style={{ textAlign: "center" }}>
                            <span style={{ fontFamily: "'DM Mono', monospace", fontSize: 13, fontWeight: 700, color: "#e07b39" }}>
                              {share.toFixed(2)}€
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ── AUSGABEN ── */}
        {tab === 2 && (
          <div>
            <div style={{ color: "#8891a8", fontSize: 13, marginBottom: 16 }}>Wer hat was bezahlt? Für wen gilt die Ausgabe?</div>
            <div style={{ ...cardStyle, border: "1px solid #e07b3944" }}>
              <div style={{ fontSize: 12, color: "#8891a8", fontFamily: "'DM Mono', monospace", marginBottom: 12 }}>NEUE AUSGABE</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <input placeholder="Beschreibung (z.B. Lebensmittel)"
                  value={expForm.desc} onChange={e => setExpForm(f => ({ ...f, desc: e.target.value }))}
                  style={inputStyle} />
                <div style={{ display: "flex", gap: 8 }}>
                  <input type="number" placeholder="Betrag €"
                    value={expForm.amount} onChange={e => setExpForm(f => ({ ...f, amount: e.target.value }))}
                    style={{ ...inputStyle, flex: 1 }} />
                  <select value={expForm.paidBy} onChange={e => setExpForm(f => ({ ...f, paidBy: e.target.value }))}
                    style={{ ...inputStyle, flex: 1 }}>
                    <option value="">Bezahlt von...</option>
                    {persons.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontSize: 12, color: "#8891a8", fontFamily: "'DM Mono', monospace", marginBottom: 8 }}>FÜR WEN? (leer = alle)</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {persons.map(p => {
                      const sel = expForm.beneficiaries.includes(p);
                      return (
                        <button key={p} onClick={() => setExpForm(f => ({
                          ...f,
                          beneficiaries: sel ? f.beneficiaries.filter(x => x !== p) : [...f.beneficiaries, p]
                        }))} style={{
                          background: sel ? colorOf(p) + "33" : "#2d3140",
                          border: `2px solid ${sel ? colorOf(p) : "transparent"}`,
                          borderRadius: 20, padding: "5px 14px", cursor: "pointer",
                          color: sel ? colorOf(p) : "#8891a8", fontWeight: 600, fontSize: 13,
                          fontFamily: "'DM Sans', sans-serif"
                        }}>{p}</button>
                      );
                    })}
                  </div>
                </div>
                <button onClick={() => {
                  if (!expForm.desc || !expForm.amount || !expForm.paidBy) return;
                  setExpenses(e => [...e, { ...expForm, id: Date.now() }]);
                  setExpForm({ desc: "", amount: "", paidBy: "", beneficiaries: [] });
                }} style={btnStyle()}>Ausgabe hinzufügen</button>
              </div>
            </div>
            {expenses.length === 0 && (
              <div style={{ textAlign: "center", color: "#555b6e", padding: "32px 0", fontSize: 14 }}>Noch keine Ausgaben eingetragen.</div>
            )}
            {expenses.map(e => (
              <div key={e.id} style={{ ...cardStyle, display: "flex", gap: 12, alignItems: "flex-start" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>{e.desc}</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <Avatar name={e.paidBy} color={colorOf(e.paidBy)} size={22} />
                    <span style={{ fontSize: 13, color: "#8891a8" }}>{e.paidBy} hat bezahlt</span>
                    {e.beneficiaries.length > 0 && (
                      <span style={{ fontSize: 13, color: "#555b6e" }}>· für {e.beneficiaries.join(", ")}</span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontFamily: "'DM Mono', monospace", fontWeight: 700, fontSize: 18, color: "#4a9b7f" }}>
                    {parseFloat(e.amount).toFixed(2)}€
                  </div>
                  <button className="rm-btn" onClick={() => setExpenses(ex => ex.filter(x => x.id !== e.id))}
                    style={{ background: "none", border: "none", color: "#555b6e", cursor: "pointer", fontSize: 12, opacity: 0.6 }}>
                    Entfernen
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── ABRECHNUNG ── */}
        {tab === 3 && (
          <div>
            {/* Teilen-Button */}
            <button onClick={copyResult} style={{
              width: "100%", marginBottom: 16, padding: "12px",
              background: copied ? "#4a9b7f" : "#1e2028",
              border: `1px solid ${copied ? "#4a9b7f" : "#383d4a"}`,
              borderRadius: 12, color: copied ? "#fff" : "#8891a8",
              fontSize: 14, fontWeight: 700, cursor: "pointer",
              fontFamily: "'DM Mono', monospace", transition: "all 0.3s",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8
            }}>
              {copied ? "✓ Kopiert!" : "📋 Ergebnis kopieren (WhatsApp / Signal)"}
            </button>
            {/* Warnung wenn Mietzahler fehlt */}
            {!huttePaidBy && parseFloat(hutteTotal) > 0 && (
              <div style={{ background: "#2a1f10", border: "1px solid #e07b3966", borderRadius: 12, padding: "12px 16px", marginBottom: 16, fontSize: 13, color: "#e07b39" }}>
                ⚠️ Kein Mietzahler hinterlegt — bitte im Hütte-Tab eintragen.
              </div>
            )}

            {/* Kontostand */}
            <div style={cardStyle}>
              <div style={{ fontSize: 12, color: "#8891a8", fontFamily: "'DM Mono', monospace", marginBottom: 14 }}>KONTOSTAND</div>
              {persons.map(p => {
                const bal = settlement.balances[p];
                const pos = bal >= 0;
                return (
                  <div key={p} style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                    <Avatar name={p} color={colorOf(p)} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, marginBottom: 2 }}>{p}</div>
                      <div style={{ height: 6, background: "#2d3140", borderRadius: 3, overflow: "hidden" }}>
                        <div style={{
                          height: "100%",
                          width: `${Math.min(100, Math.abs(bal) / Math.max(...persons.map(x => Math.abs(settlement.balances[x])), 1) * 100)}%`,
                          background: pos ? "#4a9b7f" : "#c95f8a", borderRadius: 3, transition: "width 0.5s"
                        }} />
                      </div>
                    </div>
                    <span style={{ fontFamily: "'DM Mono', monospace", fontWeight: 700, fontSize: 16, color: pos ? "#4a9b7f" : "#c95f8a", minWidth: 80, textAlign: "right" }}>
                      {pos ? "+" : ""}{bal.toFixed(2)}€
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Überweisungen */}
            <div style={{ fontSize: 12, color: "#8891a8", fontFamily: "'DM Mono', monospace", margin: "20px 0 12px" }}>
              ÜBERWEISUNGEN ({settlement.transactions.length})
            </div>
            {settlement.transactions.length === 0 ? (
              <div style={{ textAlign: "center", color: "#555b6e", padding: "24px 0" }}>🎉 Alles ausgeglichen!</div>
            ) : settlement.transactions.map((t, i) => (
              <div key={i} style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 12 }}>
                <Avatar name={t.from} color={colorOf(t.from)} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700 }}>{t.from}</div>
                  <div style={{ fontSize: 12, color: "#8891a8" }}>zahlt an {t.to}</div>
                </div>
                <div style={{ fontSize: 22, color: "#555b6e" }}>→</div>
                <Avatar name={t.to} color={colorOf(t.to)} />
                <div style={{ textAlign: "right", marginLeft: 8 }}>
                  <div style={{ fontFamily: "'DM Mono', monospace", fontWeight: 700, fontSize: 20, color: "#e07b39" }}>
                    {t.amount.toFixed(2)}€
                  </div>
                </div>
              </div>
            ))}

            {/* Zusammenfassung */}
            <div style={{ ...cardStyle, marginTop: 20, background: "#1a1f28", border: "1px solid #2d3140" }}>
              <div style={{ fontSize: 12, color: "#8891a8", fontFamily: "'DM Mono', monospace", marginBottom: 10 }}>ZUSAMMENFASSUNG</div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ color: "#8891a8" }}>
                  Hüttenmiete
                  {huttePaidBy && <span style={{ color: colorOf(huttePaidBy), marginLeft: 8, fontSize: 12 }}>bezahlt von {huttePaidBy}</span>}
                </span>
                <span style={{ fontFamily: "'DM Mono', monospace", fontWeight: 600 }}>{parseFloat(hutteTotal || 0).toFixed(2)}€</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ color: "#8891a8" }}>Sonstige Ausgaben</span>
                <span style={{ fontFamily: "'DM Mono', monospace", fontWeight: 600 }}>
                  {expenses.reduce((s, e) => s + parseFloat(e.amount || 0), 0).toFixed(2)}€
                </span>
              </div>
              <div style={{ height: 1, background: "#2d3140", margin: "10px 0" }} />
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontWeight: 700 }}>Gesamt</span>
                <span style={{ fontFamily: "'DM Mono', monospace", fontWeight: 700, fontSize: 18, color: "#e07b39" }}>
                  {(parseFloat(hutteTotal || 0) + expenses.reduce((s, e) => s + parseFloat(e.amount || 0), 0)).toFixed(2)}€
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

