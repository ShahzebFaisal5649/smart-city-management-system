export const METRICS = {
  vehicles: { label: "Registered vehicles", value: (d) => d.vehicles },
  accidents: { label: "Accidents, 2019", value: (d) => d.years[2019]?.accidents },
  killed: { label: "People killed, 2019", value: (d) => d.years[2019]?.killed },
  rate: { label: "Deaths per 100,000 vehicles", value: (d) => (d.years[2019]?.killed != null ? (1e5 * d.years[2019].killed) / d.vehicles : undefined) },
  reports: { label: "Open reports on this desk", value: (d, open = {}) => open[d.name] || 0 },
};
export const fmt = (v, metric) => (v == null ? "no data" : metric === "rate" ? v.toFixed(1) : Math.round(v).toLocaleString("en-US"));
export const sum = (rows, f) => rows.reduce((s, r) => s + (f(r) || 0), 0);
export const TYPES = ["Road damage", "Street light", "Water supply", "Sewerage", "Garbage collection", "Traffic signal", "Other"];
// response targets set by this app, matching server/app.js
export const TARGET_DAYS = { high: 2, normal: 7, low: 14 };
