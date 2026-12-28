import { h, toast, stat, card, pageHead, empty, segmented, field, lineChart, barList, columns, dataTable, loadJson, download, toCsv, createApp } from "./kit.js";
import { METRICS, fmt, sum } from "./data.js";
import { punjabStage } from "./scenes.js";
import { api } from "./api.js";

const data = await loadJson("data.json");
const D = data.districts;
const byName = (n) => D.find((d) => d.name === n);
const n = (v) => fmt(v);
const TYPES = ["Road damage", "Street light", "Water supply", "Sewerage", "Garbage collection", "Traffic signal", "Other"];
const STATUSES = ["open", "in progress", "resolved", "closed"];
let me = null, offline = "";
try {
  me = (await api("session")).user;
} catch (e) {
  offline = e.message;
}
const staff = () => me && me.role !== "resident";

let live = [];
const keep = (c) => (live.push(c), c);
const done = () => () => (live.forEach((c) => c.dispose()), (live = []));
const table = (head, rows) => h("div", { class: "scroll" }, h("table", null, h("thead", null, h("tr", null, head.map((c, i) => h("th", { class: i ? "num" : null }, c)))), h("tbody", null, rows.map((r, k) => h("tr", { style: `--i:${k}` }, r.map((c, i) => h("td", { class: i ? "num" : null }, c)))))));
const options = (list) => list.map((v) => (Array.isArray(v) ? h("option", { value: v[0] }, v[1]) : h("option", { value: v }, v)));
const when = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const tag = (status) => h("span", { class: "tag " + (status === "in progress" ? "progress" : status) }, status);
const districtLink = (name) => h("a", { href: "#/district/" + encodeURIComponent(name) }, name);
const go = (path) => (location.hash = "#/" + path);
const reload = () => dispatchEvent(new HashChangeEvent("hashchange"));
// run a form action with the button disabled and errors shown next to it
function form(fields, label, action) {
  const error = h("p", { class: "neg", role: "alert" }), button = h("button", { type: "submit", class: "primary" }, label);
  return h("form", { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = "";
    button.disabled = true;
    try {
      await action();
    } catch (err) {
      error.textContent = err.message;
    }
    button.disabled = false;
  } }, fields, h("div", { class: "row", style: "margin-top:12px" }, button), error);
}

function authPanel(after) {
  let mode = "login";
  const box = h("div", null);
  const draw = () => {
    const name = h("input", { type: "text", autocomplete: "name", maxlength: 60 }), email = h("input", { type: "email", autocomplete: "email", maxlength: 120 });
    const password = h("input", { type: "password", autocomplete: mode === "login" ? "current-password" : "new-password", maxlength: 200 }), code = h("input", { type: "text", maxlength: 200 });
    box.replaceChildren(
      segmented([["login", "Sign in"], ["register", "Create account"]], mode, (v) => ((mode = v), draw()), "Account"),
      form([mode === "register" && field("Full name", name), field("Email", email), field(mode === "register" ? "Password (10 characters or more)" : "Password", password), mode === "register" && field("Staff code (city staff only)", code)].filter(Boolean), mode === "login" ? "Sign in" : "Create account", async () => {
        const body = { email: email.value, password: password.value };
        if (mode === "register") Object.assign(body, { name: name.value, code: code.value.trim() || undefined });
        me = (await api(mode, "POST", body)).user;
        toast(`Signed in as ${me.name}`);
        after();
      }));
  };
  draw();
  return card("Sign in to the request desk", box);
}
function gate(root, title, sub) {
  root.append(pageHead(title, sub));
  if (offline) return void root.append(empty("The request desk is not available", offline, h("a", { class: "btn primary", href: "#/overview" }, "Back to overview")));
  if (!me) return void root.append(h("div", { style: "max-width:440px" }, authPanel(reload)));
  return true;
}
// api errors inside a page: expired sessions go back to sign-in
function failed(holder, e) {
  if (e.status === 401) return (me = null), reload();
  holder.replaceChildren(empty("Could not load this", e.message, h("button", { type: "button", onclick: reload }, "Try again")));
}
const loading = () => h("p", { class: "muted", role: "status" }, "Loading…");

function overview(root) {
  const el = h("div", null), mine = h("div", null);
  root.append(
    pageHead("Overview", "Punjab at a glance, and the work in front of you.", h("a", { class: "btn primary", href: "#/report" }, "Report a problem")),
    h("div", { class: "stats" }, stat("Registered vehicles", sum(D, (d) => d.vehicles)), stat("Accidents, 2019", sum(D, (d) => d.years[2019]?.accidents)), stat("Killed, 2019", sum(D, (d) => d.years[2019]?.killed)), stat("Districts", D.length)),
    h("div", { class: "g-side" },
      card("Vehicles by district", h("p", { class: "muted" }, "Click a column to open the district."), el),
      card(me ? (staff() ? "Open requests" : "Your requests") : "Request desk", mine)),
    h("div", { class: "g2" },
      card("Most vehicles", barList([...D].sort((a, b) => b.vehicles - a.vehicles).slice(0, 6).map((d) => ({ name: d.name, value: d.vehicles })), { format: n, onClick: (r) => go("district/" + encodeURIComponent(r.name)) })),
      card("Most road deaths, 2019", barList([...D].sort((a, b) => (b.years[2019]?.killed || 0) - (a.years[2019]?.killed || 0)).slice(0, 6).map((d) => ({ name: d.name, value: d.years[2019]?.killed || 0, color: "var(--neg)" })), { format: n, onClick: (r) => go("district/" + encodeURIComponent(r.name)) }))));
  keep(punjabStage(el, D, { onPick: (d) => go("district/" + encodeURIComponent(d.name)) }));
  if (!me) mine.append(h("p", null, offline || "Sign in to report a problem and follow its progress."), !offline && h("a", { class: "btn", href: "#/account" }, "Sign in"));
  else {
    mine.append(loading());
    api("requests").then(({ requests }) => {
      const open = requests.filter((r) => r.status === "open" || r.status === "in progress");
      mine.replaceChildren(open.length ? h("ul", { class: "list" }, open.slice(0, 7).map((r) => h("li", null, h("a", { href: "#/request/" + r.id }, r.title), tag(r.status)))) : empty("Nothing open", staff() ? "New reports appear here." : "Your reports appear here."));
    }).catch((e) => failed(mine, e));
  }
  return done();
}

function mapView(root) {
  const el = h("div", null), rank = h("div", null);
  let metric = "vehicles", ctl;
  const draw = () => {
    ctl?.set(metric);
    const rows = D.map((d) => ({ name: d.name, value: METRICS[metric].value(d) })).filter((r) => r.value != null).sort((a, b) => b.value - a.value);
    rank.replaceChildren(barList(rows.slice(0, 12), { format: (v) => fmt(v, metric), onClick: (r) => go("district/" + encodeURIComponent(r.name)) }));
  };
  root.append(pageHead("Province map", "Drag to turn, hover for values, click a column for the district."),
    segmented(Object.entries(METRICS).map(([k, m]) => [k, m.label]), metric, (v) => ((metric = v), draw()), "Measure"),
    h("div", { class: "g-side", style: "margin-top:12px" }, card(null, el), card("Top twelve", rank)));
  ctl = keep(punjabStage(el, D, { onPick: (d) => go("district/" + encodeURIComponent(d.name)) }));
  draw();
  return done();
}

function districts(root) {
  const rows = D.map((d) => ({ ...d, a: d.years[2019]?.accidents, k: d.years[2019]?.killed, r: METRICS.rate.value(d) }));
  const num = (label, key, f = n) => ({ label, num: true, get: (d) => d[key] ?? -1, render: (d) => f(d[key]) });
  root.append(pageHead("Districts", "Sort any column, or open a district."), card(null, dataTable({
    cols: [{ label: "District", get: (d) => d.name, render: (d) => districtLink(d.name) }, num("Vehicles", "vehicles"), num("Accidents 2019", "a"), num("Killed 2019", "k"), num("Deaths per 100k vehicles", "r", (v) => fmt(v, "rate"))],
    rows, pageSize: 12, csvName: "punjab-districts.csv", searchLabel: "Search districts", onRow: (d) => go("district/" + encodeURIComponent(d.name)),
  })));
}

function district(root, [raw]) {
  const d = byName(decodeURIComponent(raw || ""));
  if (!d) return void root.append(empty("District not found", "Pick one from the list.", h("a", { class: "btn primary", href: "#/districts" }, "All districts")));
  const el = h("div", null);
  const rank = (key) => [...D].sort((a, b) => (METRICS[key].value(b) ?? -1) - (METRICS[key].value(a) ?? -1)).indexOf(d) + 1;
  const other = h("select", { "aria-label": "Compare with" }, options(D.filter((x) => x !== d).map((x) => x.name)));
  const compare = h("div", null);
  other.value = d.name === "Lahore" ? "Faisalabad" : "Lahore";
  const draw = () => {
    const o = byName(other.value);
    compare.replaceChildren(table(["Measure", d.name, o.name], Object.entries(METRICS).map(([k, m]) => [m.label, fmt(m.value(d), k), fmt(m.value(o), k)])));
  };
  other.onchange = draw;
  draw();
  root.append(
    pageHead(d.name, "District profile", h("a", { class: "btn", href: "#/districts" }, "All districts")),
    h("div", { class: "stats" }, stat("Vehicles", d.vehicles, "int", `rank ${rank("vehicles")} of ${D.length}`), stat("Accidents, 2019", d.years[2019]?.accidents ?? 0, "int", `2011: ${n(d.years[2011]?.accidents)}`), stat("Killed, 2019", d.years[2019]?.killed ?? 0, "int", `2011: ${n(d.years[2011]?.killed)}`), stat("Injured, 2019", d.years[2019]?.injured ?? 0, "int", `2011: ${n(d.years[2011]?.injured)}`)),
    h("div", { class: "g2" },
      card("Vehicle mix", barList(data.kinds.map((name, i) => ({ name, value: d.kinds[i] })).sort((a, b) => b.value - a.value), { format: n })),
      card("Where it is", el)),
    card("Compare", h("div", { class: "row", style: "margin-bottom:12px" }, h("label", null, "With ", other)), compare));
  const ctl = keep(punjabStage(el, D, { selected: d.name, dist: 14 }));
  ctl.flyTo({ target: ctl.place(d) });
  return done();
}

function safety(root) {
  const t = (y, k) => sum(D, (d) => d.years[y]?.[k]);
  const movers = D.map((d) => ({ name: d.name, value: (d.years[2019]?.killed ?? 0) - (d.years[2011]?.killed ?? 0) })).sort((a, b) => b.value - a.value);
  root.append(pageHead("Road safety", "The source tables cover two years, 2011 and 2019, so this is a comparison and not a trend."),
    h("div", { class: "g3" }, ["accidents", "killed", "injured"].map((k) => card(k === "killed" ? "People killed" : k === "injured" ? "People injured" : "Accidents", columns([2011, 2019].map((y) => ({ name: String(y), value: t(y, k), color: y === 2019 ? "var(--neg)" : "var(--line-2)" })), { height: 160, format: n }), h("p", { class: "muted" }, `${n(t(2011, k))} to ${n(t(2019, k))}, ${t(2019, k) >= t(2011, k) ? "up" : "down"} ${Math.abs((100 * (t(2019, k) - t(2011, k))) / t(2011, k)).toFixed(0)}%.`)))),
    h("div", { class: "g2" },
      card("Largest rise in deaths", barList(movers.slice(0, 8).map((r) => ({ ...r, value: Math.max(0, r.value), color: "var(--neg)" })), { format: (v) => "+" + n(v) })),
      card("Largest fall in deaths", barList(movers.slice(-8).reverse().map((r) => ({ name: r.name, value: Math.max(0, -r.value), color: "var(--pos)" })), { format: (v) => "−" + n(v) }))));
}

function health(root) {
  const rows = data.healthcare;
  const series = (name, key, color) => ({ name, color, values: rows.map((r) => r[key]) });
  root.append(pageHead("Health services", "National totals for Pakistan by year, from the published table."),
    card("Hospitals", lineChart({ labels: rows.map((r) => r.year), format: n, series: [series("Hospitals", "hospitals", "var(--accent)")] })),
    h("div", { class: "g2" }, card("Dispensaries", lineChart({ labels: rows.map((r) => r.year), format: n, series: [series("Dispensaries", "dispensaries", "var(--ink)")] })), card("Beds", lineChart({ labels: rows.map((r) => r.year), format: n, series: [series("Beds", "beds", "var(--pos)")] }), h("p", { class: "muted" }, "The 2014 bed count is malformed in the source file and is left blank."))),
    card("Figures", table(["Year", "Hospitals", "Dispensaries", "Beds"], rows.map((r) => [r.year, n(r.hospitals), n(r.dispensaries), n(r.beds)]))));
}

function models(root) {
  const s = data.synthetic;
  root.append(pageHead("Modelled demand", "Electricity load and service calls generated by the project's model for Lahore."),
    h("p", { class: "notice" }, "These series are produced by a random generator with assumed daily patterns. They are not measurements and should not be used for planning."),
    card("Average load by hour, megawatts", columns(s.energy_by_hour.map((v, i) => ({ name: i % 3 ? "" : String(i), value: v, color: "var(--accent)" })), { height: 220, format: n })),
    card("Modelled service calls by type", barList(s.by_type.map(([name, value]) => ({ name, value })), { format: n }), h("p", { class: "muted" }, `${n(s.requests)} generated calls in total. Real reports are on the request desk.`)));
}

function weather(root) {
  const pick = h("select", { "aria-label": "District" }, options(D.map((d) => d.name))), out = h("div", { "aria-live": "polite" });
  pick.value = "Lahore";
  let turn = 0;
  const load = async () => {
    const d = byName(pick.value), mine = ++turn;
    out.replaceChildren(loading());
    const at = `latitude=${d.lat}&longitude=${d.lon}&timezone=Asia%2FKarachi`;
    try {
      const get = async (url) => {
        const r = await fetch(url);
        if (!r.ok) throw new Error(r.status);
        return r.json();
      };
      const [w, a] = await Promise.all([get(`https://api.open-meteo.com/v1/forecast?${at}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min`), get(`https://air-quality-api.open-meteo.com/v1/air-quality?${at}&current=pm2_5,pm10,us_aqi`)]);
      if (mine !== turn) return;
      const c = w.current, q = a.current, aqi = q.us_aqi;
      out.replaceChildren(
        h("div", { class: "stats" }, stat("Temperature, °C", c.temperature_2m, "dec2"), stat("Humidity, %", c.relative_humidity_2m), stat("Wind, km/h", c.wind_speed_10m, "dec2"), stat("Air quality index (US)", aqi, "int", aqi <= 50 ? "good" : aqi <= 100 ? "moderate" : aqi <= 150 ? "unhealthy for some" : "unhealthy")),
        h("div", { class: "g2" },
          card("Next seven days, °C", lineChart({ labels: w.daily.time.map((t) => t.slice(5)), format: (v) => v.toFixed(0), series: [{ name: "High", color: "var(--neg)", values: w.daily.temperature_2m_max }, { name: "Low", color: "var(--accent)", values: w.daily.temperature_2m_min }] })),
          card("Particles now", barList([{ name: "PM2.5", value: q.pm2_5 }, { name: "PM10", value: q.pm10 }], { format: (v) => `${v} µg/m³` }), h("p", { class: "muted" }, "Model estimates from Open-Meteo.com (CC BY 4.0), not station readings."))));
    } catch {
      if (mine === turn) out.replaceChildren(empty("Weather is unavailable", "The weather service did not answer.", h("button", { type: "button", onclick: load }, "Try again")));
    }
  };
  pick.onchange = load;
  const s = data.weather;
  root.append(pageHead("Weather and air", "Current conditions by district.", h("label", null, "District ", pick)), out,
    card("Pipeline snapshot", h("p", null, `Lahore, ${s.recorded}: ${s.temp} °C, ${s.humidity}% humidity, ${s.sky}${s.aqi ? `, air quality band ${s.aqi} of 5` : ""}.`), h("p", { class: "muted" }, "The reading saved by the data pipeline when it last ran.")));
  load();
}

function report(root) {
  if (!gate(root, "Report a problem", "Tell the city what needs fixing.")) return;
  const type = h("select", null, options(TYPES)), where = h("select", null, options(D.map((d) => d.name))), title = h("input", { type: "text", maxlength: 120, placeholder: "Short summary" });
  const description = h("textarea", { rows: 6, maxlength: 2000, placeholder: "What is wrong, and where exactly?" }), priority = h("select", null, options([["normal", "Normal"], ["low", "Low"], ["high", "High, someone could get hurt"]]));
  where.value = "Lahore";
  root.append(h("div", { style: "max-width:640px" }, card(null, form([h("div", { class: "fields" }, field("Type", type), field("District", where), field("Priority", priority)), field("Title", title), field("Details", description)], "Send report", async () => {
    const { id } = await api("requests", "POST", { type: type.value, district: where.value, title: title.value, description: description.value, priority: priority.value });
    toast("Report filed");
    go("request/" + id);
  }))));
}

function requestTable(list) {
  return dataTable({
    cols: [{ label: "#", get: (r) => r.id, num: true }, { label: "Title", get: (r) => r.title, render: (r) => h("a", { href: "#/request/" + r.id }, r.title) }, { label: "Type", get: (r) => r.type }, { label: "District", get: (r) => r.district }, { label: "Status", get: (r) => r.status, render: (r) => tag(r.status) }, { label: "Filed", get: (r) => r.created_at, render: (r) => when(r.created_at) }],
    rows: list, pageSize: 12, csvName: "requests.csv", searchLabel: "Search requests", onRow: (r) => go("request/" + r.id),
  });
}
function mine(root) {
  if (!gate(root, "My reports", "Everything you have filed.")) return;
  const out = h("div", null, loading());
  root.append(out);
  api("requests").then(({ requests }) => {
    const list = requests.filter((r) => r.author_id === me.id);
    out.replaceChildren(list.length ? card(null, requestTable(list)) : empty("No reports yet", "When you report a problem it is listed here with its status.", h("a", { class: "btn primary", href: "#/report" }, "Report a problem")));
  }).catch((e) => failed(out, e));
}

function desk(root) {
  if (!gate(root, "Staff desk", "Open work across the province.")) return;
  if (!staff()) return void root.append(empty("Staff only", "This board is for city staff. Your own reports are under My reports.", h("a", { class: "btn primary", href: "#/mine" }, "My reports")));
  const out = h("div", null, loading());
  let view = "board", list = [];
  const draw = () => {
    if (!list.length) return out.replaceChildren(empty("No requests yet", "Reports from residents land here."));
    out.replaceChildren(view === "table" ? card(null, requestTable(list)) : h("div", { class: "board" }, STATUSES.map((s) => {
      const items = list.filter((r) => r.status === s);
      return h("section", { "aria-label": s }, h("h3", null, `${s} (${items.length})`), items.slice(0, 30).map((r) => h("a", { class: "ticket", href: "#/request/" + r.id }, h("strong", null, r.title), h("br"), h("span", { class: "muted" }, `${r.type}, ${r.district}${r.priority === "high" ? ", high priority" : ""}`), h("br"), h("span", { class: "muted" }, r.assignee ? "Owner: " + r.assignee : "No owner"))));
    })));
  };
  root.append(segmented([["board", "Board"], ["table", "Table"]], view, (v) => ((view = v), draw()), "View"), out);
  api("requests").then((r) => ((list = r.requests), draw())).catch((e) => failed(out, e));
}

function request(root, [id]) {
  if (!gate(root, "Request", "")) return;
  const out = h("div", null, loading());
  root.replaceChildren(out);
  const load = () => api("requests/" + Number(id)).then(({ request: r, events }) => {
    const change = async (patch) => {
      try {
        await api("requests/" + r.id, "PATCH", patch);
        toast("Updated");
        load();
      } catch (e) {
        toast(e.message);
      }
    };
    const status = h("select", { onchange: () => change({ status: status.value }) }, options(STATUSES)), priority = h("select", { onchange: () => change({ priority: priority.value }) }, options(["low", "normal", "high"]));
    status.value = r.status;
    priority.value = r.priority;
    const note = h("textarea", { rows: 3, maxlength: 1000, "aria-label": "Comment", placeholder: "Add a comment" });
    out.replaceChildren(
      pageHead(r.title, `#${r.id}, filed by ${r.author} on ${when(r.created_at)}`, h("a", { class: "btn", href: staff() ? "#/desk" : "#/mine" }, "Back")),
      h("div", { class: "g-side" },
        card("History", h("ol", { class: "thread" }, events.map((e) => h("li", { class: e.kind }, h("strong", null, e.who || "Removed user"), h("span", { class: "muted" }, ` ${e.role && e.role !== "resident" ? "(staff) " : ""}${when(e.created_at)}`), h("br"), e.body))),
          form([note], "Post comment", async () => (await api("requests/" + r.id, "POST", { body: note.value }), load()))),
        card("Details", h("p", null, tag(r.status)), h("p", null, r.description), h("p", { class: "muted" }, `${r.type} in `, districtLink(r.district), `. ${r.assignee ? "Handled by " + r.assignee + "." : "Not yet assigned."}`),
          staff() ? h("div", null, field("Status", status), field("Priority", priority), h("button", { type: "button", onclick: () => change({ assign: r.assignee_id !== me.id }) }, r.assignee_id === me.id ? "Release" : "Take ownership"))
            : r.status !== "closed" && h("button", { type: "button", onclick: () => change({ status: "closed" }) }, "Close my report"))));
  }).catch((e) => failed(out, e));
  load();
}

function account(root) {
  if (!gate(root, "Account", "Your sign-in and role.")) return;
  root.append(card(null, table(["Field", "Value"], [["Name", me.name], ["Email", me.email], ["Role", me.role]]), h("button", { type: "button", onclick: async () => {
    await api("logout", "POST", {}).catch(() => {});
    me = null;
    toast("Signed out");
    reload();
  } }, "Sign out")));
  if (me.role !== "admin") return;
  const out = h("div", null, loading());
  root.append(card("People", out));
  api("users").then(({ users }) => out.replaceChildren(table(["Name", "Email", "Role"], users.map((u) => {
    const role = h("select", { "aria-label": "Role of " + u.name, disabled: u.id === me.id, onchange: () => api("users", "PATCH", { id: u.id, role: role.value }).then(() => toast("Role updated"), (e) => toast(e.message)) }, options(["resident", "staff", "admin"]));
    role.value = u.role;
    return [u.name, u.email, role];
  })))).catch((e) => failed(out, e));
}

function method(root) {
  root.append(pageHead("Sources and method", "What each number is."),
    h("div", { class: "g2" },
      card("Government tables", h("ul", null, ["Motor vehicles registered by type and district, Punjab, up to 2021.", "District road accidents and casualties, 2011 and 2019.", "Hospitals, dispensaries and beds in Pakistan by year."].map((t) => h("li", null, t)))),
      card("Other sources", h("ul", null, ["Current weather and air quality: Open-Meteo.com.", "Modelled load and service calls: generated by the project code.", "Request desk: reports filed by people using this site."].map((t) => h("li", null, t)))),
      card("Corrected errors", h("ul", null, ["Lahore's vehicles were counted twice, giving 13.5 million instead of 6.7 million.", "The accident loader failed on a column name.", "A weather API key was written into the code.", "The success summary printed fixed claims."].map((t) => h("li", null, t))))));
}

createApp({
  name: "CityDesk Punjab",
  prefix: "citydesk",
  mark: () => h("svg", { viewBox: "0 0 32 32" }, h("rect", { width: 32, height: 32, rx: 4, fill: "#1747a6" }), h("path", { d: "M6 26V15h5v11M13 26V7h5v19M21 26V12h5v14", fill: "#fff" })),
  nav: [
    { path: "overview", label: "Overview", icon: "home" },
    { group: "Request desk" },
    { path: "report", label: "Report a problem", icon: "edit" },
    { path: "mine", label: "My reports", icon: "list" },
    { path: "desk", label: "Staff desk", icon: "grid" },
    { group: "City data" },
    { path: "map", label: "Province map", icon: "cube" },
    { path: "districts", label: "Districts", icon: "pin" },
    { path: "safety", label: "Road safety", icon: "chart" },
    { path: "health", label: "Health services", icon: "plus" },
    { path: "weather", label: "Weather and air", icon: "layers" },
    { path: "models", label: "Modelled demand", icon: "chart" },
    { group: "You" },
    { path: "account", label: "Account", icon: "user" },
    { path: "method", label: "Sources", icon: "info" },
  ],
  routes: { overview, report, mine, desk, request, map: mapView, districts, district, safety, health, weather, models, account, method },
  search: () => D.map((d) => ({ label: d.name, hint: "District", run: () => go("district/" + encodeURIComponent(d.name)) })),
  notes: [
    { title: "Two years of accident data", text: "2011 and 2019 only.", path: "safety" },
    { title: "Demand figures are modelled", text: "They are generated, not measured.", path: "models" },
  ],
});
