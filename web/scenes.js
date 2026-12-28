import { createStage } from "./scene.js";
import { METRICS, fmt } from "./data.js";

const X = (lon) => (lon - 72.2) * 2.05, Z = (lat) => -(lat - 31.2) * 2.3;
const NAMED = ["Lahore", "Rawalpindi", "Faisalabad", "Multan", "Bahawalpur", "Sargodha"];

// One column per district, placed at its headquarters; height follows the chosen measure.
export function punjabStage(el, districts, { metric = "vehicles", selected = null, onPick, ...opts } = {}) {
  let api = {}, want = { metric, selected };
  const ctl = createStage(el, (THREE, scene, camera, host) => {
    const ground = new THREE.Mesh(new THREE.BoxGeometry(14, 0.4, 16.5), new THREE.MeshStandardMaterial({ color: 0x2a2e30, roughness: 0.92 }));
    ground.position.y = -0.22;
    ground.receiveShadow = true;
    const grid = new THREE.GridHelper(14, 14, 0x474d4f, 0x393e40);
    grid.scale.z = 16.5 / 14;
    scene.add(ground, grid);
    const label = (text, x, z) => {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 64;
      const g = c.getContext("2d");
      g.fillStyle = "#eceee8";
      g.font = "600 34px system-ui";
      g.textAlign = "center";
      g.fillText(text, 128, 44);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
      s.scale.set(2.4, 0.6, 1);
      s.position.set(x, 0.35, z);
      s.renderOrder = 5;
      return s;
    };
    const geo = new THREE.CylinderGeometry(0.2, 0.2, 1, 24);
    geo.translate(0, 0.5, 0);
    const columns = districts.map((d, i) => {
      const mesh = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ roughness: 0.28, clearcoat: 0.8, metalness: 0.1 }));
      mesh.position.set(X(d.lon), 0, Z(d.lat));
      mesh.castShadow = true;
      mesh.userData = { i, h: 0.01, goal: 0.01 };
      scene.add(mesh);
      if (NAMED.includes(d.name)) scene.add(label(d.name, X(d.lon), Z(d.lat) + 0.55));
      return mesh;
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 10, 48), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    ring.rotation.x = Math.PI / 2;
    scene.add(ring);
    let current = want.metric, chosen = want.selected;
    const paint = () => {
      const values = districts.map((d) => METRICS[current].value(d));
      const top = Math.max(...values.filter((v) => v != null));
      columns.forEach((m, i) => {
        m.userData.goal = values[i] == null ? 0.04 : 0.1 + (values[i] / top) * 4.6;
        m.material.color.setHex(values[i] == null ? 0x6b7073 : values[i] > top * 0.55 ? 0xef8a1d : values[i] > top * 0.28 ? 0xf2c14e : 0x5f8fe0);
        m.material.emissive.setHex(districts[i].name === chosen ? 0x444444 : 0);
      });
      const at = districts.findIndex((d) => d.name === chosen);
      ring.visible = at >= 0;
      if (at >= 0) ring.position.set(columns[at].position.x, 0.05, columns[at].position.z);
      host.invalidate();
    };
    paint();
    api = { set: (m, s) => ((current = m), (chosen = s), paint()) };
    return {
      pickables: () => columns,
      describe: (hit) => {
        const d = districts[hit.object.userData.i];
        return `${d.name}\n${METRICS[current].label}: ${fmt(METRICS[current].value(d), current)}`;
      },
      click: onPick && ((hit) => onPick(districts[hit.object.userData.i])),
      tick: (dt, elapsed, still) => {
        let moving = false;
        columns.forEach((m, i) => {
          const u = m.userData;
          if (Math.abs(u.goal - u.h) < 0.005) return;
          u.h = still ? u.goal : u.h + (u.goal - u.h) * Math.min(1, dt * (5 - (i % 7) * 0.4));
          m.scale.y = u.h;
          moving = true;
        });
        return moving;
      },
    };
  }, { dist: 24, pitch: 0.7, yaw: -0.3, fit: 1.4, target: [0, 0.6, 0], shadows: true, rim: 0xffd9a0, label: "Punjab districts as columns", ...opts });
  ctl.set = (m, s = null) => ((want = { metric: m, selected: s }), api.set?.(m, s));
  ctl.place = (d) => [X(d.lon), 0.6, Z(d.lat)];
  return ctl;
}
