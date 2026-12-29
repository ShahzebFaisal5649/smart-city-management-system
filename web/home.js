import { h, loadJson, stat } from "./kit.js";
import { landing } from "./landing.js";
import { sum, TYPES } from "./data.js";
import { punjabStage } from "./scenes.js";
import { streetStage, SPOTS } from "./street.js";
import { api } from "./api.js";

const report = (type) => (location.href = "app.html#/report/" + encodeURIComponent(type));
const street = streetStage(document.getElementById("hero"), { onPick: report, fallback: "This device cannot show 3D. Use the list to choose what is wrong." });
document.getElementById("chips").append(...TYPES.map((type) => {
  const preview = () => SPOTS[type] && street.select(type, false);
  return h("a", { class: "btn", href: "app.html#/report/" + encodeURIComponent(type), onmouseenter: preview, onfocus: preview, onmouseleave: () => street.select(null, false) }, type);
}));

const { districts } = await loadJson("data.json");
const vehicles = sum(districts, (d) => d.vehicles), then = sum(districts, (d) => d.years[2011]?.killed), now = sum(districts, (d) => d.years[2019]?.killed);
const lahore = districts.find((d) => d.name === "Lahore");
const steps = [
  { title: "Thirty-six districts", text: "Each tower stands where the district is run from. Height shows registered vehicles.", metric: "vehicles", view: { dist: 27, yaw: -0.22, pitch: 0.92, target: [0, 0, 0.9] } },
  { title: "Lahore towers over the rest", text: `${Math.round((100 * lahore.vehicles) / vehicles)}% of the province's registered vehicles belong to one district.`, metric: "vehicles", selected: "Lahore", view: { dist: 13, yaw: 0.3, pitch: 0.5, target: [4.4, 1.4, -0.8] } },
  { title: "Deaths on the road", text: `${now.toLocaleString("en-US")} people were killed in 2019, against ${then.toLocaleString("en-US")} in 2011.`, metric: "killed", view: { dist: 26, yaw: 0.35, pitch: 0.8, target: [0, 0.3, 0.6] } },
  { title: "Risk is not where the traffic is", text: "Measured per 100,000 vehicles, smaller districts stand out.", metric: "rate", view: { dist: 27, yaw: -0.5, pitch: 0.98, target: [0, 0, 0.6] } },
];
document.getElementById("steps").append(...steps.map((s) => h("div", { class: "step" }, h("h3", null, s.title), h("p", null, s.text))));
document.getElementById("figures").append(stat("Registered vehicles", vehicles), stat("Killed on the road, 2019", now, "int", `2011: ${then.toLocaleString("en-US")}`), stat("Districts covered", districts.length));
// teal pins for open reports, when the desk is reachable
const reports = await api("city").then((r) => Object.fromEntries(r.districts.map((d) => [d.district, d.open])), () => ({}));
const tour = punjabStage(document.getElementById("tour"), districts, { reports });
landing({
  onStep: (i) => {
    tour.set(steps[i].metric, steps[i].selected);
    tour.flyTo(steps[i].view);
  },
});
