export const METRICS = {
  vehicles: { label: "Registered vehicles", value: (d) => d.vehicles },
  accidents: { label: "Accidents, 2019", value: (d) => d.years[2019]?.accidents },
  killed: { label: "People killed, 2019", value: (d) => d.years[2019]?.killed },
  rate: { label: "Deaths per 100,000 vehicles", value: (d) => (d.years[2019]?.killed != null ? (1e5 * d.years[2019].killed) / d.vehicles : undefined) },
};
export const fmt = (v, metric) => (v == null ? "no data" : metric === "rate" ? v.toFixed(1) : Math.round(v).toLocaleString("en-US"));
export const sum = (rows, f) => rows.reduce((s, r) => s + (f(r) || 0), 0);
