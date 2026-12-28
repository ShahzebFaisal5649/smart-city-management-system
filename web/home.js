import { h, loadJson, stat } from "./kit.js";
import { landing } from "./landing.js";
import { sum } from "./data.js";
import { punjabStage } from "./scenes.js";

const { districts } = await loadJson("data.json");
const vehicles = sum(districts, (d) => d.vehicles), then = sum(districts, (d) => d.years[2011]?.killed), now = sum(districts, (d) => d.years[2019]?.killed);
const lahore = districts.find((d) => d.name === "Lahore");
const steps = [
  { title: "Thirty-six districts", text: "Each column stands where the district is run from. Height shows registered vehicles.", metric: "vehicles", view: { dist: 24, yaw: -0.3, pitch: 0.7, target: [0, 0.6, 0] } },
  { title: "Lahore towers over the rest", text: `${Math.round((100 * lahore.vehicles) / vehicles)}% of the province's registered vehicles belong to one district.`, metric: "vehicles", selected: "Lahore", view: { dist: 13, yaw: 0.3, pitch: 0.45, target: [4.4, 1.4, -0.8] } },
  { title: "Deaths on the road", text: `${now.toLocaleString("en-US")} people were killed in 2019, against ${then.toLocaleString("en-US")} in 2011.`, metric: "killed", view: { dist: 22, yaw: 0.45, pitch: 0.6, target: [0, 0.8, 0] } },
  { title: "Risk is not where the traffic is", text: "Measured per 100,000 vehicles, smaller districts stand out.", metric: "rate", view: { dist: 23, yaw: -0.6, pitch: 0.8, target: [0, 0.6, 0] } },
];
document.getElementById("steps").append(...steps.map((s) => h("div", { class: "step" }, h("h3", null, s.title), h("p", null, s.text))));
document.getElementById("figures").append(stat("Registered vehicles", vehicles), stat("Killed on the road, 2019", now, "int", `2011: ${then.toLocaleString("en-US")}`), stat("Districts covered", districts.length));
punjabStage(document.getElementById("hero"), districts, { spin: 0.05, shift: 0.22, dist: 25 });
const tour = punjabStage(document.getElementById("tour"), districts);
landing({
  onStep: (i) => {
    tour.set(steps[i].metric, steps[i].selected);
    tour.flyTo(steps[i].view);
  },
});
