import { createStage } from "./scene.js";
import { METRICS, fmt } from "./data.js";

const X = (lon) => (lon - 72.2) * 2.05, Z = (lat) => -(lat - 31.2) * 2.3;
const NAMED = ["Lahore", "Rawalpindi", "Faisalabad", "Multan", "Bahawalpur", "Sargodha"];
const ORANGE = 0xff8a00, AMBER = 0xffc870, TEAL = 0x17c3b2, NONE = 0x5d6972;

function texture(THREE, w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function sprite(THREE, text, scale = 2.4) {
  const map = texture(THREE, 256, 64, (g) => {
    g.font = "700 32px Overpass, system-ui";
    const w = Math.min(250, g.measureText(text).width + 24);
    g.fillStyle = "rgba(12,16,20,.82)";
    g.fillRect((256 - w) / 2, 10, w, 44);
    g.fillStyle = "#e9eef2";
    g.textAlign = "center";
    g.fillText(text, 128, 44);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false }));
  s.scale.set(scale, scale / 4, 1);
  s.renderOrder = 5;
  return s;
}

// One tower per district, placed at its headquarters; height follows the chosen measure.
// `reports` (district name -> open reports on this desk) puts a teal pin above each district with work waiting.
export function punjabStage(el, districts, { metric = "vehicles", selected = null, onPick, reports = {}, ...opts } = {}) {
  let api = {}, want = { metric, selected, reports };
  const ctl = createStage(el, (THREE, scene, camera, host) => {
    // a slate model board with a raised concrete edge and a one-degree grid
    const slate = new THREE.MeshStandardMaterial({ color: 0x1b232a, roughness: 0.85, metalness: 0.05 });
    const ground = new THREE.Mesh(new THREE.BoxGeometry(14, 0.4, 16.5), slate);
    ground.position.y = -0.22;
    ground.receiveShadow = true;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.3, 17.1), new THREE.MeshStandardMaterial({ color: 0x39444d, roughness: 0.9 }));
    edge.position.y = -0.36;
    edge.receiveShadow = true;
    scene.add(edge, ground);
    const line = new THREE.MeshBasicMaterial({ color: 0x33414b });
    for (let lon = 70; lon <= 75; lon++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.004, 16.2), line);
      m.position.set(X(lon), 0, 0);
      const t = sprite(THREE, `${lon}° E`, 1.4);
      t.position.set(X(lon), 0.05, 8.1);
      scene.add(m, t);
    }
    for (let lat = 29; lat <= 34; lat++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(13.7, 0.004, 0.02), line);
      m.position.set(0, 0, Z(lat));
      const t = sprite(THREE, `${lat}° N`, 1.4);
      t.position.set(-6.9, 0.05, Z(lat));
      scene.add(m, t);
    }

    const windows = texture(THREE, 64, 64, (g) => {
      g.fillStyle = "#000";
      g.fillRect(0, 0, 64, 64);
      [0, 1, 2, 3].forEach((row) => [0, 1, 2].forEach((col) => {
        g.fillStyle = (row * 3 + col) % 5 < 2 ? "#ffe3b0" : "#14181c";
        g.fillRect(6 + col * 19, 4 + row * 16, 12, 9);
      }));
    });
    const geo = new THREE.BoxGeometry(0.42, 1, 0.42);
    geo.translate(0, 0.5, 0);
    const cap = new THREE.BoxGeometry(0.48, 0.05, 0.48);
    const towers = districts.map((d, i) => {
      const map = windows.clone();
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      const side = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.15, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.55 });
      const top = new THREE.MeshStandardMaterial({ roughness: 0.7 });
      const mesh = new THREE.Mesh(geo, [side, side, top, top, side, side]);
      mesh.position.set(X(d.lon), 0, Z(d.lat));
      mesh.castShadow = mesh.receiveShadow = true;
      const lid = new THREE.Mesh(cap, top);
      lid.castShadow = true;
      mesh.userData = { i, h: 0.01, goal: 0.01, side, top, map, lid };
      scene.add(mesh, lid);
      if (NAMED.includes(d.name)) {
        const t = sprite(THREE, d.name, 2.2);
        t.position.set(X(d.lon), 0.3, Z(d.lat) + 0.62);
        scene.add(t);
      }
      return mesh;
    });
    const pinHead = new THREE.SphereGeometry(0.17, 18, 14), pinStem = new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8);
    const pinMat = new THREE.MeshStandardMaterial({ color: TEAL, emissive: TEAL, emissiveIntensity: 0.7, roughness: 0.3 });
    const pins = districts.map(() => {
      const g = new THREE.Group(), head = new THREE.Mesh(pinHead, pinMat), stem = new THREE.Mesh(pinStem, pinMat);
      head.position.y = 0.55;
      stem.position.y = 0.25;
      g.add(head, stem);
      g.visible = false;
      scene.add(g);
      return g;
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 10, 48), new THREE.MeshBasicMaterial({ color: ORANGE }));
    ring.rotation.x = Math.PI / 2;
    scene.add(ring);
    let { metric: current, selected: chosen, reports: open } = want;
    const paint = () => {
      const values = districts.map((d) => METRICS[current].value(d, open));
      const top = Math.max(1e-9, ...values.filter((v) => v != null));
      towers.forEach((m, i) => {
        const u = m.userData, v = values[i];
        u.goal = v == null ? 0.06 : 0.12 + (v / top) * 4.6;
        const colour = v == null ? NONE : v > top * 0.55 ? ORANGE : v > top * 0.28 ? AMBER : TEAL;
        u.side.color.setHex(colour);
        u.top.color.setHex(colour);
        u.top.emissive.setHex(districts[i].name === chosen ? 0x553311 : 0);
        pins[i].visible = !!open[districts[i].name];
      });
      const at = districts.findIndex((d) => d.name === chosen);
      ring.visible = at >= 0;
      if (at >= 0) ring.position.set(towers[at].position.x, 0.05, towers[at].position.z);
      host.invalidate();
    };
    const size = (m) => {
      const u = m.userData;
      m.scale.y = u.h;
      u.map.repeat.set(1, Math.max(0.25, u.h * 1.7));
      u.lid.position.set(m.position.x, u.h + 0.025, m.position.z);
      pins[u.i].position.set(m.position.x, u.h + 0.05, m.position.z);
    };
    towers.forEach(size);
    paint();
    api = { set: (m, s, r) => ((current = m), (chosen = s), (open = r), paint()) };
    return {
      pickables: () => towers,
      describe: (hit) => {
        const d = districts[hit.object.userData.i];
        const lines = [d.name, `${METRICS[current].label}: ${fmt(METRICS[current].value(d, open), current)}`];
        if (current !== "reports" && open[d.name]) lines.push(`Open reports: ${open[d.name]}`);
        return lines.join("\n");
      },
      click: onPick && ((hit) => onPick(districts[hit.object.userData.i])),
      tick: (dt, elapsed, still) => {
        let moving = false;
        towers.forEach((m, i) => {
          const u = m.userData;
          if (Math.abs(u.goal - u.h) < 0.005) return;
          u.h = still ? u.goal : u.h + (u.goal - u.h) * Math.min(1, dt * (5 - (i % 7) * 0.4));
          size(m);
          moving = true;
        });
        return moving;
      },
    };
  }, { dist: 27, pitch: 0.92, yaw: -0.22, fit: 1.15, fov: 34, target: [0, 0, 0.9], shadows: true, sunColor: 0xdbe7ff, sun: 2, ambient: 1.1, ground: 0x2a2018, rim: 0xff9a2e, label: "Punjab districts as towers", ...opts });
  ctl.set = (m, s = null, r = want.reports) => ((want = { metric: m, selected: s, reports: r }), api.set?.(m, s, r));
  ctl.place = (d) => [X(d.lon), 0.6, Z(d.lat)];
  return ctl;
}
