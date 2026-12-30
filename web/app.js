import { h, toast, stat, card, pageHead, empty, segmented, field, lineChart, barList, columns, dataTable, loadJson, download, toCsv, createApp } from "./kit.js";
import { METRICS, fmt, sum, TYPES, TARGET_DAYS } from "./data.js";
import { punjabStage } from "./scenes.js";
import { streetStage, SPOTS } from "./street.js";
import { api } from "./api.js";

const data = await loadJson("data.json");
const D = data.districts;
const byName = (n) => D.find((d) => d.name === n);
const n = (v) => fmt(v);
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
const active = (r) => r.status === "open" || r.status === "in progress";
const late = (r) => active(r) && new Date(r.due_at) < new Date();
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const lateTag = (r) => late(r) && h("span", { class: "tag late" }, "past target");
const openCounts = () => api("city").then((r) => Object.fromEntries(r.districts.map((d) => [d.district, d.open])), () => ({}));
const districtLink = (name) => h("a", { href: "#/district/" + encodeURIComponent(name) }, name);
const go = (path) => (location.hash = "#/" + path);
const reload = () => dispatchEvent(new HashChangeEvent("hashchange"));
// run a form action with the button disabled and errors shown next to it
function form(fields, label, action) {
  const error = h("p", { class: "neg", role: "alert", style: "margin-top:8px" }), button = h("button", { type: "submit", class: "primary" }, label);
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
  const link = (label, to) => h("p", { style: "margin-top:10px" }, h("button", { type: "button", onclick: () => ((mode = to), draw()) }, label));
  const recover = () => {
    const email = h("input", { type: "email", autocomplete: "email", maxlength: 120 }), code = h("input", { type: "text", maxlength: 64, autocomplete: "off" }), next = h("input", { type: "password", autocomplete: "new-password", maxlength: 200 });
    box.replaceChildren(
      h("p", { class: "muted", style: "margin-bottom:10px" }, "Use the recovery code you saved from your Account page. It works once. Without one the password cannot be reset."),
      form([field("Email", email), field("Recovery code", code), field("New password (10 characters or more)", next)], "Set new password", async () => {
        me = (await api("recover", "POST", { email: email.value, code: code.value, next: next.value })).user;
        toast("Password changed. That code is now used up.");
        after();
      }), link("Back to sign in", "login"));
  };
  const draw = () => {
    if (mode === "recover") return recover();
    const name = h("input", { type: "text", autocomplete: "name", maxlength: 60 }), email = h("input", { type: "email", autocomplete: "email", maxlength: 120 });
    const password = h("input", { type: "password", autocomplete: mode === "login" ? "current-password" : "new-password", maxlength: 200 }), code = h("input", { type: "text", maxlength: 200 });
    box.replaceChildren(
      segmented([["login", "Sign in"], ["register", "Create account"]], mode, (v) => ((mode = v), draw()), "Account"),
      form([mode === "register" && field("Full name", name), field("Email", email), field(mode === "register" ? "Password (10 characters or more)" : "Password", password), mode === "register" && field("Invite code (city staff only)", code)].filter(Boolean), mode === "login" ? "Sign in" : "Create account", async () => {
        const body = { email: email.value, password: password.value };
        if (mode === "register") Object.assign(body, { name: name.value, code: code.value.trim() || undefined });
        me = (await api(mode, "POST", body)).user;
        toast(`Signed in as ${me.name}`);
        after();
      }), ...(mode === "login" ? [link("Forgot password?", "recover")] : []));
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
  const el = h("div", null), corner = h("div", null), mine = h("div", null);
  root.append(
    pageHead("Overview", "Punjab at a glance, and the work in front of you.", h("a", { class: "btn primary", href: "#/report" }, "Report a problem")),
    h("div", { class: "stats" }, stat("Registered vehicles", sum(D, (d) => d.vehicles)), stat("Accidents, 2019", sum(D, (d) => d.years[2019]?.accidents)), stat("Killed, 2019", sum(D, (d) => d.years[2019]?.killed)), stat("Districts", D.length)),
    h("div", { class: "g-side" },
      card("Report from the street", h("p", { class: "muted" }, "Pick the fault you can see."), corner),
      card(me ? (staff() ? "Open requests" : "Your requests") : "Request desk", mine)),
    card("Vehicles by district", h("p", { class: "muted" }, "Teal pins mark districts with open reports. Click a tower to open the district."), el),
    h("div", { class: "g2" },
      card("Most vehicles", barList([...D].sort((a, b) => b.vehicles - a.vehicles).slice(0, 6).map((d) => ({ name: d.name, value: d.vehicles })), { format: n, onClick: (r) => go("district/" + encodeURIComponent(r.name)) })),
      card("Most road deaths, 2019", barList([...D].sort((a, b) => (b.years[2019]?.killed || 0) - (a.years[2019]?.killed || 0)).slice(0, 6).map((d) => ({ name: d.name, value: d.years[2019]?.killed || 0, color: "var(--neg)" })), { format: n, onClick: (r) => go("district/" + encodeURIComponent(r.name)) }))));
  keep(streetStage(corner, { onPick: (type) => go("report/" + encodeURIComponent(type)) }));
  const map = keep(punjabStage(el, D, { onPick: (d) => go("district/" + encodeURIComponent(d.name)) }));
  openCounts().then((reports) => map.set("vehicles", null, reports));
  if (!me) mine.append(h("p", { style: "margin-bottom:12px" }, offline || "Sign in to report a problem and follow its progress."), !offline && h("a", { class: "btn", href: "#/account" }, "Sign in"));
  else {
    mine.append(loading());
    api("requests").then(({ requests }) => {
      const open = requests.filter(active);
      mine.replaceChildren(open.length ? h("ul", { class: "list" }, open.slice(0, 9).map((r) => h("li", null, h("a", { href: "#/request/" + r.id }, r.title), h("span", { class: "row" }, lateTag(r), tag(r.status))))) : empty("Nothing open", staff() ? "New reports appear here." : "Your reports appear here."));
    }).catch((e) => failed(mine, e));
  }
  return done();
}

function mapView(root) {
  const el = h("div", null), rank = h("div", null);
  let metric = "vehicles", ctl, reports = {};
  const draw = () => {
    ctl?.set(metric, null, reports);
    const rows = D.map((d) => ({ name: d.name, value: METRICS[metric].value(d, reports) })).filter((r) => r.value != null && (metric !== "reports" || r.value)).sort((a, b) => b.value - a.value);
    rank.replaceChildren(rows.length ? barList(rows.slice(0, 12), { format: (v) => fmt(v, metric), onClick: (r) => go("district/" + encodeURIComponent(r.name)) }) : empty("No open reports", "When a report is open, its district is listed here."));
  };
  root.append(pageHead("Province map", "Drag to turn, hover for values, click a tower for the district."),
    segmented(Object.entries(METRICS).map(([k, m]) => [k, m.label]), metric, (v) => ((metric = v), draw()), "Measure"),
    h("div", { class: "g-side", style: "margin-top:12px" }, card(null, el), card("Top twelve", rank)));
  ctl = keep(punjabStage(el, D, { onPick: (d) => go("district/" + encodeURIComponent(d.name)) }));
  draw();
  openCounts().then((r) => ((reports = r), draw()));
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
  const figure = (label, key) => d.years[2019]?.[key] != null ? stat(label, d.years[2019][key], "int", `2011: ${n(d.years[2011]?.[key])}`) : h("div", { class: "stat" }, h("span", { class: "stat-label" }, label), h("strong", null, "no data"), h("span", { class: "stat-note" }, "not in the source table"));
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
    h("div", { class: "stats" }, stat("Vehicles", d.vehicles, "int", `rank ${rank("vehicles")} of ${D.length}`), figure("Accidents, 2019", "accidents"), figure("Killed, 2019", "killed"), figure("Injured, 2019", "injured")),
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
  const movers = D.filter((d) => d.years[2011]?.killed != null && d.years[2019]?.killed != null).map((d) => ({ name: d.name, value: d.years[2019].killed - d.years[2011].killed })).sort((a, b) => b.value - a.value);
  root.append(pageHead("Road safety", "The source tables cover two years, 2011 and 2019, so this is a comparison and not a trend."),
    h("div", { class: "g3" }, ["accidents", "killed", "injured"].map((k) => card(k === "killed" ? "People killed" : k === "injured" ? "People injured" : "Accidents", columns([2011, 2019].map((y) => ({ name: String(y), value: t(y, k), color: y === 2019 ? "var(--neg)" : "var(--line-2)" })), { height: 160, format: n }), h("p", { class: "muted" }, `${n(t(2011, k))} to ${n(t(2019, k))}, ${t(2019, k) >= t(2011, k) ? "up" : "down"} ${Math.abs((100 * (t(2019, k) - t(2011, k))) / t(2011, k)).toFixed(0)}%.`)))),
    h("div", { class: "g2" },
      card("Largest rise in deaths", barList(movers.filter((r) => r.value > 0).slice(0, 8).map((r) => ({ ...r, color: "var(--neg)" })), { format: (v) => "+" + n(v) })),
      card("Largest fall in deaths", barList(movers.filter((r) => r.value < 0).slice(-8).reverse().map((r) => ({ name: r.name, value: -r.value, color: "var(--pos)" })), { format: (v) => "−" + n(v) }))));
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

// shrink a chosen picture to a JPEG small enough to send
async function photoFrom(file) {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("That file is not a picture this browser can read.");
  for (const [side, quality] of [[1280, 0.75], [1100, 0.65], [900, 0.6], [700, 0.55]]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = h("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", quality);
    if (data.length <= 270000) return data;
  }
  throw new Error("That picture is too detailed to send. Try a smaller one.");
}

function report(root, [wanted]) {
  if (!gate(root, "Report a problem", "Tell the city what needs fixing.")) return;
  let kind = TYPES.includes(wanted) ? wanted : "Road damage", photo = null, street;
  const corner = h("div", null);
  const buttons = TYPES.map((t) => h("button", { type: "button", "aria-pressed": String(t === kind), onclick: () => choose(t) }, t));
  const choose = (t) => {
    kind = t;
    buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(TYPES[i] === t)));
    street?.select(SPOTS[t] ? t : null);
  };
  const where = h("select", null, options(D.map((d) => d.name))), title = h("input", { type: "text", maxlength: 120, placeholder: "Short summary" });
  const landmark = h("input", { type: "text", maxlength: 120, placeholder: "Nearest shop, school or crossing" });
  const description = h("textarea", { rows: 5, maxlength: 2000, placeholder: "What is wrong, and since when?" });
  const priority = h("select", null, options([["normal", `Normal, target ${TARGET_DAYS.normal} days`], ["low", `Low, target ${TARGET_DAYS.low} days`], ["high", `High, someone could get hurt, target ${TARGET_DAYS.high} days`]]));
  const shared = h("input", { type: "checkbox", checked: true });
  const preview = h("div", null);
  const file = h("input", { type: "file", accept: "image/*", onchange: async () => {
    photo = null;
    preview.replaceChildren();
    if (!file.files[0]) return;
    try {
      photo = await photoFrom(file.files[0]);
      preview.replaceChildren(h("img", { class: "photo", src: photo, alt: "Photo to be attached" }), h("button", { type: "button", onclick: () => ((photo = null), (file.value = ""), preview.replaceChildren()) }, "Remove photo"));
    } catch (e) {
      file.value = "";
      preview.replaceChildren(h("p", { class: "neg", role: "alert" }, e.message));
    }
  } });
  where.value = "Lahore";
  root.append(h("div", { class: "g2" },
    card("What is broken", h("div", { class: "types", role: "group", "aria-label": "Type" }, buttons), corner, h("p", { class: "hint" }, "Choose a button, or click the fault in the street.")),
    card("Where and what", form([h("div", { class: "fields" }, field("District", where), field("Priority", priority)), field("Landmark", landmark), field("Title", title), field("Details", description),
      field("Photo (optional)", file), preview, h("p", { class: "hint" }, "Only you and city staff see the photo and details. Avoid faces and number plates."),
      h("label", { class: "check" }, shared, h("span", null, "Let other signed-in residents see the title, landmark and type, so they can back it. Your name is not shown."))], "Send report", async () => {
      const { id } = await api("requests", "POST", { type: kind, district: where.value, title: title.value, description: description.value, priority: priority.value, landmark: landmark.value, shared: shared.checked, photo: photo || undefined });
      toast("Report filed");
      go("request/" + id);
    }))));
  street = keep(streetStage(corner, { selected: SPOTS[kind] ? kind : null, onPick: (t) => choose(t) }));
  return done();
}

function nearby(root) {
  if (!gate(root, "Nearby reports", "Open reports that residents chose to share. Back one instead of filing it again.")) return;
  const where = h("select", { "aria-label": "District" }, options([["", "All districts"], ...D.map((d) => [d.name, d.name])]));
  const out = h("div", { class: "card" }, loading());
  let list = [];
  const draw = () => {
    const rows = list.filter((r) => !where.value || r.district === where.value).sort((a, b) => b.supporters - a.supporters);
    out.replaceChildren(rows.length ? h("div", null, rows.map((r) => {
      const back = h("button", { type: "button", "aria-pressed": String(r.supported), onclick: async () => {
        back.disabled = true;
        try {
          await api("community/" + r.id, "POST", { support: !r.supported });
          r.supported = !r.supported;
          r.supporters += r.supported ? 1 : -1;
        } catch (e) {
          toast(e.message);
        }
        draw();
      } }, r.supported ? "Backed by you" : "This affects me too");
      return h("article", { class: "neighbour" }, h("div", null, h("h3", null, r.title), h("p", { class: "muted" }, `${r.type}, ${r.district}${r.landmark ? ", " + r.landmark : ""}. Filed ${day(r.created_at)}.`),
        h("p", { class: "row" }, tag(r.status), h("span", null, `${r.supporters} ${r.supporters === 1 ? "neighbour" : "neighbours"} backing`))),
        r.mine ? h("a", { class: "btn", href: "#/request/" + r.id }, "Your report") : back);
    })) : empty("Nothing shared here", "There are no open shared reports for this choice.", h("a", { class: "btn primary", href: "#/report" }, "Report a problem")));
  };
  where.onchange = draw;
  root.append(h("div", { class: "toolbar" }, h("label", null, "District ", where)), out);
  api("community").then((r) => ((list = r.requests), draw())).catch((e) => failed(out, e));
}

function requestTable(list) {
  return dataTable({
    cols: [{ label: "#", get: (r) => r.id, num: true }, { label: "Title", get: (r) => r.title, render: (r) => h("a", { href: "#/request/" + r.id }, r.title) }, { label: "Type", get: (r) => r.type }, { label: "District", get: (r) => r.district }, { label: "Priority", get: (r) => r.priority }, { label: "Status", get: (r) => r.status, render: (r) => tag(r.status) }, { label: "Filed", get: (r) => r.created_at, render: (r) => when(r.created_at) }, { label: "Target", get: (r) => r.due_at, render: (r) => h("span", { class: late(r) ? "neg" : null }, day(r.due_at)) }],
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
  const out = h("div", null, loading()), summary = h("div", null);
  let view = "board", list = [];
  const where = h("select", { "aria-label": "District" }, options([["", "All districts"], ...D.map((d) => [d.name, d.name])]));
  const kind = h("select", { "aria-label": "Type" }, options([["", "All types"], ...TYPES.map((t) => [t, t])]));
  const only = h("select", { "aria-label": "Show" }, options([["", "Everything"], ["late", "Past target"], ["mine", "Mine"], ["none", "No owner"]]));
  const tests = { "": () => true, late, mine: (r) => r.assignee_id === me.id, none: (r) => active(r) && !r.assignee_id };
  const draw = () => {
    const rows = list.filter((r) => (!where.value || r.district === where.value) && (!kind.value || r.type === kind.value) && tests[only.value](r));
    const finished = rows.filter((r) => r.resolved_at), rated = rows.filter((r) => r.rating);
    const days = finished.length ? sum(finished, (r) => (new Date(r.resolved_at) - new Date(r.created_at)) / 864e5) / finished.length : null;
    const tile = (label, value, note) => h("div", { class: "stat" }, h("span", { class: "stat-label" }, label), h("strong", null, value), note && h("span", { class: "stat-note" }, note));
    summary.replaceChildren(h("div", { class: "stats" },
      tile("Open or in progress", rows.filter(active).length),
      tile("Past target", rows.filter(late).length),
      tile("Without an owner", rows.filter(tests.none).length),
      tile("Average days to resolve", days == null ? "none yet" : days.toFixed(1), finished.length ? `${finished.length} resolved` : null),
      tile("Resident rating", rated.length ? (sum(rated, (r) => r.rating) / rated.length).toFixed(1) + " / 5" : "none yet", rated.length ? `${rated.length} rated` : null)));
    if (!rows.length) return out.replaceChildren(empty(list.length ? "Nothing matches" : "No requests yet", list.length ? "Change the filters to see more." : "Reports from residents land here."));
    out.replaceChildren(view === "table" ? card(null, requestTable(rows)) : h("div", { class: "board" }, STATUSES.map((s) => {
      const items = rows.filter((r) => r.status === s).sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
      return h("section", { "aria-label": s }, h("h3", null, `${s} (${items.length})`), items.slice(0, 30).map((r) => h("a", { class: "ticket" + (late(r) ? " late" : r.priority === "high" ? " high" : ""), href: "#/request/" + r.id },
        h("strong", null, r.title), h("br"), h("span", { class: "muted" }, `${r.type}, ${r.district}${r.priority === "high" ? ", high priority" : ""}`), h("br"),
        h("span", { class: "muted" }, `${r.assignee ? "Owner: " + r.assignee : "No owner"}${r.supporters ? `, ${r.supporters} backing` : ""}${active(r) ? `, target ${day(r.due_at)}` : ""}`))));
    })));
  };
  where.onchange = kind.onchange = only.onchange = draw;
  root.append(summary, h("div", { class: "toolbar" }, segmented([["board", "Board"], ["table", "Table"]], view, (v) => ((view = v), draw()), "View"), where, kind, only), out);
  api("requests").then((r) => ((list = r.requests), draw())).catch((e) => failed(out, e));
}

function request(root, [id]) {
  if (!gate(root, "Request", "")) return;
  const out = h("div", null, loading()), side = h("div", null);
  root.replaceChildren(out);
  let ctl;
  const load = () => api("requests/" + Number(id)).then(({ request: r, events, photo }) => {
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
    const internal = h("input", { type: "checkbox" });
    const mine = r.author_id === me.id, finished = r.status === "resolved" || r.status === "closed";
    const reached = STATUSES.indexOf(r.status);
    const d = byName(r.district);
    ctl?.dispose();
    const map = h("div", null);
    side.replaceChildren(map);
    out.replaceChildren(
      pageHead(r.title, `#${r.id}, filed by ${r.author} on ${when(r.created_at)}`, staff() && h("button", { type: "button", onclick: () => print() }, "Print work order"), h("a", { class: "btn", href: staff() ? "#/desk" : "#/mine" }, "Back")),
      h("ol", { class: "track", "aria-label": "Progress" }, STATUSES.map((s, i) => h("li", { class: i < reached ? "done" : i === reached ? "now" : null, "aria-current": i === reached ? "step" : null }, s))),
      h("div", { class: "g-side" },
        h("div", null,
          card("Details", h("p", { class: "row", style: "margin-bottom:10px" }, tag(r.status), lateTag(r), h("span", null, `${r.priority} priority, target ${day(r.due_at)}`)), h("p", null, r.description),
            h("p", { class: "muted", style: "margin-top:8px" }, `${r.type} in `, districtLink(r.district), `${r.landmark ? ", " + r.landmark : ""}. ${r.assignee ? "Handled by " + r.assignee + "." : "Not yet assigned."} ${r.shared ? `Shared with residents, ${r.supporters} backing.` : "Not shared with other residents."}`),
            photo && h("img", { class: "photo", src: photo, alt: "Photo sent with the report" })),
          card("History", h("ol", { class: "thread" }, events.map((e) => h("li", { class: e.kind }, h("strong", null, e.who || "Removed user"), h("span", { class: "muted" }, ` ${e.role && e.role !== "resident" ? "(staff) " : ""}${when(e.created_at)}${e.internal ? ", staff only" : ""}`), h("br"), e.body))),
            form([note, staff() && h("label", { class: "check" }, internal, h("span", null, "Staff note, hidden from the resident"))].filter(Boolean), "Post", async () => (await api("requests/" + r.id, "POST", { body: note.value, internal: internal.checked }), load())))),
        h("div", { class: "no-print" },
          staff() && card("Work it", field("Status", status), field("Priority", priority), h("div", { class: "row", style: "margin-top:14px" }, h("button", { type: "button", onclick: () => change({ assign: r.assignee_id !== me.id }) }, r.assignee_id === me.id ? "Release" : "Take ownership"))),
          mine && !staff() && finished && card("Was it fixed?", h("p", { class: "muted", style: "margin-bottom:10px" }, "Rate the work from 1 (poor) to 5 (good)."),
            h("div", { class: "stars" }, [1, 2, 3, 4, 5].map((v) => h("button", { type: "button", "aria-pressed": String(r.rating === v), "aria-label": `Rate ${v} of 5`, onclick: () => change({ rating: v }) }, String(v)))),
            h("div", { class: "row", style: "margin-top:14px" }, h("button", { type: "button", onclick: () => change({ status: "open" }) }, "Still broken, reopen"))),
          mine && !staff() && r.status !== "closed" && card("Your report", h("button", { type: "button", onclick: () => change({ status: "closed" }) }, "Close my report")),
          card(r.district, side))));
    ctl = punjabStage(map, D, { selected: r.district, dist: 14, fallback: "This device cannot show 3D." });
    ctl.flyTo({ target: ctl.place(d) });
  }).catch((e) => failed(out, e));
  load();
  return () => ctl?.dispose();
}

function account(root) {
  if (!gate(root, "Account", "Your sign-in and role.")) return;
  root.append(card(null, table(["Field", "Value"], [["Name", me.name], ["Email", me.email], ["Role", me.role]]), h("button", { type: "button", onclick: async () => {
    await api("logout", "POST", {}).catch(() => {});
    me = null;
    toast("Signed out");
    reload();
  } }, "Sign out")));
  const current = h("input", { type: "password", autocomplete: "current-password", maxlength: 200 }), next = h("input", { type: "password", autocomplete: "new-password", maxlength: 200 });
  root.append(h("div", { style: "max-width:440px" }, card("Change password", form([field("Current password", current), field("New password (10 characters or more)", next)], "Change password", async () => {
    await api("password", "POST", { current: current.value, next: next.value });
    current.value = next.value = "";
    toast("Password changed. Other devices are signed out.");
  }))));
  const proof = h("input", { type: "password", autocomplete: "current-password", maxlength: 200 }), shown = h("div", { "aria-live": "polite" });
  root.append(h("div", { style: "max-width:440px" }, card("Recovery code",
    h("p", { class: "muted", style: "margin-bottom:10px" }, "This site sends no email. A recovery code is the only way back in if you forget your password. Making a new one cancels the old one."),
    form([field("Current password", proof)], "Make a recovery code", async () => {
      const { code } = await api("recovery-code", "POST", { current: proof.value });
      proof.value = "";
      shown.replaceChildren(h("p", { class: "notice" }, "Save this now, it is shown once: ", h("strong", null, code)));
    }), shown)));
  if (me.role !== "admin") return;
  const kind = h("select", { "aria-label": "Invite role" }, options(["staff", "admin"])), invite = h("div", { "aria-live": "polite" });
  root.append(h("div", { style: "max-width:440px" }, card("Invite staff",
    h("p", { class: "muted", style: "margin-bottom:10px" }, "Each code creates one account and expires after 7 days."),
    form([field("Role", kind)], "Make an invite code", async () => {
      const made = await api("invites", "POST", { role: kind.value });
      invite.replaceChildren(h("p", { class: "notice" }, `One ${made.role} account, valid ${made.days} days: `, h("strong", null, made.code)));
    }), invite)));
  const out = h("div", null, loading());
  root.append(card("People", out));
  const masked = (email) => email.replace(/^(.).*(@.).*(\.[^.]+)$/, "$1***$2***$3");
  const load = (page) => api("users/" + page).then(({ users, total, pages, page: at }) => out.replaceChildren(
    table(["Name", "Email", "Role"], users.map((u) => {
      const role = h("select", { "aria-label": "Role of " + u.name, disabled: u.id === me.id, onchange: () => api("users", "PATCH", { id: u.id, role: role.value }).then(() => toast("Role updated"), (e) => toast(e.message)) }, options(["resident", "staff", "admin"]));
      role.value = u.role;
      const address = h("span", null, masked(u.email));
      const reveal = h("button", { type: "button", "aria-pressed": "false", "aria-label": "Show the email of " + u.name, onclick: () => {
        const show = reveal.getAttribute("aria-pressed") !== "true";
        reveal.setAttribute("aria-pressed", String(show));
        address.textContent = show ? u.email : masked(u.email);
        reveal.textContent = show ? "Hide" : "Show";
      } }, "Show");
      return [u.name, h("span", { class: "row" }, address, reveal), role];
    })),
    h("div", { class: "row", style: "margin-top:12px" },
      h("button", { type: "button", disabled: at <= 1, onclick: () => load(at - 1) }, "Previous"),
      h("span", { class: "muted" }, `Page ${at} of ${pages}, ${total} accounts`),
      h("button", { type: "button", disabled: at >= pages, onclick: () => load(at + 1) }, "Next")))).catch((e) => failed(out, e));
  load(1);
}

function method(root) {
  root.append(pageHead("Sources and method", "What each number is."),
    h("div", { class: "g2" },
      card("Government tables", h("ul", null, ["Motor vehicles registered by type and district, Punjab, up to 2021.", "District road accidents and casualties, 2011 and 2019.", "Hospitals, dispensaries and beds in Pakistan by year."].map((t) => h("li", null, t)))),
      card("Other sources", h("ul", null, ["Current weather and air quality: Open-Meteo.com.", "Modelled load and service calls: generated by the project code.", "Request desk and map pins: reports filed by people using this site.", "Response targets (2, 7 and 14 days) are set by this app, not by any department."].map((t) => h("li", null, t)))),
      card("Corrected errors", h("ul", null, ["Lahore's vehicles were counted twice, giving 13.5 million instead of 6.7 million.", "The accident loader failed on a column name.", "A weather API key was written into the code.", "The success summary printed fixed claims."].map((t) => h("li", null, t))))));
}

createApp({
  name: "CityDesk Punjab",
  prefix: "citydesk",
  mark: () => h("img", { src: "favicon.svg", alt: "" }),
  parents: { request: "mine", district: "districts" },
  nav: [
    { group: "Overview" },
    { path: "overview", label: "Overview", icon: "home" },
    { group: "Request desk" },
    { path: "report", label: "Report a problem", icon: "edit" },
    { path: "mine", label: "My reports", icon: "list" },
    { path: "nearby", label: "Nearby reports", icon: "pin" },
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
  routes: { overview, report, mine, nearby, desk, request, map: mapView, districts, district, safety, health, weather, models, account, method },
  search: () => D.map((d) => ({ label: d.name, hint: "District", run: () => go("district/" + encodeURIComponent(d.name)) })),
  notes: [
    { title: "Response targets", text: "2 days for high priority, 7 for normal, 14 for low.", path: "method" },
    { title: "Two years of accident data", text: "2011 and 2019 only.", path: "safety" },
    { title: "Demand figures are modelled", text: "They are generated, not measured.", path: "models" },
  ],
});
