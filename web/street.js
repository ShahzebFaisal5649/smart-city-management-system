// A street corner at night, built from primitives. Six things on it can be faulty, one per kind of
// report the desk takes; picking one starts a report of that kind.
import { createStage } from "./scene.js";

export const SPOTS = {
  "Road damage": [5.6, 0, 1.15],
  "Street light": [-3.1, 2.6, 6.4],
  "Water supply": [-6.2, 0.2, 3.1],
  "Sewerage": [1.1, 0, -6],
  "Garbage collection": [6.6, 0.3, 3.4],
  "Traffic signal": [2.9, 2.9, 2.9],
};

export function streetStage(el, { onPick, selected = null, ...opts } = {}) {
  let api = {}, want = selected;
  const pins = document.createElement("div");
  pins.className = "pins";

  const ctl = createStage(el, (THREE, scene, camera, host) => {
    el.append(pins);
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const tex = (w, h, paint, repeat) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      paint(c.getContext("2d"));
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      if (repeat) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(...repeat);
      }
      return t;
    };
    const mat = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...more });
    const glow = (color, strength = 1) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: strength });
    const add = (mesh, x, y, z, parent = scene, shadow = true) => {
      mesh.position.set(x, y, z);
      if (shadow) mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const box = (w, h, d, material, x, y, z, parent) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material), x, y, z, parent);
    const cyl = (top, bottom, h, material, x, y, z, parent, seg = 14) => add(new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, h, seg), material), x, y, z, parent);

    // ground: asphalt with grain, raised paved footpaths with kerbs, lane paint and crossings
    const asphalt = tex(256, 256, (g) => {
      g.fillStyle = "#2b3035";
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = rand() > 0.5 ? "#383e44" : "#21262a";
        g.fillRect(rand() * 256, rand() * 256, 1.6, 1.6);
      }
    }, [6, 6]);
    const paving = tex(128, 128, (g) => {
      g.fillStyle = "#59626a";
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = "#454d55";
      g.lineWidth = 3;
      for (let i = 0; i <= 128; i += 32) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i, 128);
        g.moveTo(0, i);
        g.lineTo(128, i);
        g.stroke();
      }
    }, [5, 5]);
    box(30, 0.3, 30, mat(0xffffff, { map: asphalt, roughness: 0.72 }), 0, -0.15, 0);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        box(12, 0.18, 12, mat(0xffffff, { map: paving }), sx * 8.6, 0.09, sz * 8.6);
        box(12.14, 0.16, 0.14, mat(0x9aa3aa), sx * 8.6, 0.09, sz * 2.6);
        box(0.14, 0.16, 12.14, mat(0x9aa3aa), sx * 2.6, 0.09, sz * 8.6);
      }
    const paint = mat(0xd9dee2, { roughness: 0.6 }), yellow = mat(0xf0a526, { roughness: 0.6 });
    for (const sign of [-1, 1]) {
      for (let s = 4.4; s < 14; s += 1.7) {
        box(0.9, 0.012, 0.09, paint, sign * s, 0.008, 0);
        box(0.09, 0.012, 0.9, paint, 0, 0.008, sign * s);
      }
      for (let k = -2.1; k <= 2.11; k += 0.52) {
        box(0.8, 0.012, 0.26, paint, sign * 3.1, 0.008, k);
        box(0.26, 0.012, 0.8, paint, k, 0.008, sign * 3.1);
      }
      box(0.16, 0.014, 2.3, yellow, sign * 3.75, 0.009, sign * 1.17);
      box(2.3, 0.014, 0.16, yellow, -sign * 1.17, 0.009, sign * 3.75);
    }

    // buildings: brick and plaster with lit windows, parapets, rooftop water tanks and shop fronts
    const facade = (base, columns, floors) => {
      const lit = [];
      for (let i = 0; i < columns * floors; i++) lit.push(rand());
      const draw = (glowOnly) => (g) => {
        g.fillStyle = glowOnly ? "#000" : base;
        g.fillRect(0, 0, 256, 256);
        const w = 256 / columns, h = 256 / floors;
        lit.forEach((v, i) => {
          const x = (i % columns) * w, y = Math.floor(i / columns) * h;
          g.fillStyle = v < 0.3 ? "#ffc774" : v < 0.36 ? "#bfe6e2" : glowOnly ? "#000" : "#141b21";
          g.fillRect(x + w * 0.22, y + h * 0.24, w * 0.56, h * 0.52);
          if (!glowOnly) {
            g.fillStyle = "rgba(0,0,0,.35)";
            g.fillRect(x + w * 0.49, y + h * 0.24, w * 0.03, h * 0.52);
            g.fillRect(x + w * 0.18, y + h * 0.76, w * 0.64, h * 0.06);
          }
        });
      };
      return mat(0xffffff, { map: tex(256, 256, draw(false)), emissive: 0xffffff, emissiveMap: tex(256, 256, draw(true)), emissiveIntensity: 0.75 });
    };
    const roof = mat(0x343c43), dark = mat(0x22292f);
    const building = (x, z, w, d, h, colour, awning) => {
      const floors = Math.max(2, Math.round(h / 1.05));
      const front = facade(colour, Math.max(2, Math.round(w / 1.1)), floors), flank = facade(colour, Math.max(2, Math.round(d / 1.1)), floors);
      add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [flank, flank, roof, roof, front, front]), x, 0.18 + h / 2, z);
      box(w + 0.16, 0.22, d + 0.16, mat(colour), x, 0.28 + h, z);
      box(w - 0.14, 0.1, d - 0.14, roof, x, 0.38 + h, z);
      cyl(0.34, 0.34, 0.55, mat(0x1f7f78, { roughness: 0.5 }), x - w * 0.22, 0.7 + h, z - d * 0.2);
      box(0.6, 0.3, 0.5, mat(0x8b949b), x + w * 0.2, 0.55 + h, z + d * 0.15);
      if (awning) {
        const front = z + d / 2;
        box(w * 0.86, 0.6, 0.06, glow(0xffd9a0, 0.5), x, 0.62, front + 0.02);
        for (let k = -w * 0.42; k < w * 0.42; k += 0.42) box(0.21, 0.06, 0.6, mat(awning), x + k + 0.1, 1.06, front + 0.3).rotation.x = 0.28;
        box(w * 0.86, 0.06, 0.6, mat(0xe6e9ec), x, 1.04, front + 0.29).rotation.x = 0.28;
      }
    };
    building(-5.6, -5.6, 3.6, 3.6, 4.6, "#8a4f3a", 0xc4551a);
    building(-10, -5.2, 3.8, 3.2, 6.6, "#69737c");
    building(-5.4, -10.4, 3.4, 4, 3.4, "#a89880", 0x126f66);
    building(-10.4, -10.4, 4.2, 4.2, 8, "#4d5a66");
    building(6, -5.6, 3.8, 3.4, 3, "#a89880", 0xc4551a);
    building(10.6, -6, 3.6, 4, 4.4, "#69737c");
    building(6, -10.6, 4, 3.6, 5.6, "#8a4f3a");
    building(-9.2, 6.2, 3.4, 3.4, 2.6, "#8b7f6a", 0x126f66);
    building(-6.8, 10.8, 4.2, 3.4, 3.8, "#69737c");

    // the near corner stays low: a small park with trees and benches
    box(8.4, 0.06, 7.4, mat(0x24392f), 8.8, 0.21, 8.4);
    const trunk = mat(0x5c4330), leaves = [mat(0x2e5c45, { flatShading: true }), mat(0x3c6e4c, { flatShading: true })];
    const tree = (x, z, s) => {
      cyl(0.09 * s, 0.13 * s, 0.9 * s, trunk, x, 0.2 + 0.45 * s, z);
      [[0, 1.25, 0, 0.62], [0.32, 1.05, 0.12, 0.42], [-0.3, 1.02, -0.14, 0.44], [0.04, 1.65, 0.05, 0.38]].forEach(([dx, dy, dz, r], i) =>
        add(new THREE.Mesh(new THREE.IcosahedronGeometry(r * s, 1), leaves[i % 2]), x + dx * s, 0.2 + dy * s, z + dz * s));
    };
    [[6, 8.6, 1], [9.2, 6.4, 0.85], [11, 10, 1.2], [7.4, 11.2, 0.9], [-3.7, -8.6, 0.8], [3.7, -9, 0.9], [-11.6, 3.6, 1]].forEach((t) => tree(...t));
    for (const [x, z] of [[8.2, 8.8], [9.8, 8.8]]) {
      box(1.1, 0.07, 0.36, trunk, x, 0.52, z);
      box(1.1, 0.34, 0.06, trunk, x, 0.76, z - 0.18);
      box(0.9, 0.3, 0.28, dark, x, 0.36, z);
    }

    // sodium street lamps with curved arms; one of them has failed and flickers
    const post = mat(0x46525b, { metalness: 0.6, roughness: 0.45 });
    let faulty;
    const lamp = (x, z, dx, dz, lit, broken) => {
      cyl(0.055, 0.085, 3, post, x, 1.6, z);
      const arm = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.04, 8, 16, Math.PI / 2), post);
      arm.position.set(x + dx * 0.45, 3.08, z + dz * 0.45);
      arm.rotation.y = Math.atan2(dz, -dx);
      scene.add(arm);
      const hx = x + dx * 0.55, hz = z + dz * 0.55;
      box(dx ? 0.46 : 0.22, 0.1, dz ? 0.46 : 0.22, post, hx, 3.54, hz);
      const bulb = box(dx ? 0.3 : 0.14, 0.04, dz ? 0.3 : 0.14, glow(0xff9a1f, 3), hx, 3.47, hz);
      // the lens hangs a little below the hood so it reads from above
      const lens = add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10), bulb.material), hx, 3.42, hz, scene, false);
      lens.scale.y = 0.65;
      let light = null;
      if (lit) {
        light = new THREE.PointLight(0xff8a14, 34, 11, 1.7);
        light.position.set(hx, 3.3, hz);
        scene.add(light);
      }
      if (broken) faulty = { bulb, light };
    };
    lamp(-2.9, -2.9, 1, 0, true);
    lamp(-2.9, 6.4, 1, 0, true, true);
    lamp(2.9, -7.6, -1, 0, true);
    lamp(7.8, -2.9, 0, 1, true);
    lamp(-8, 2.9, 0, -1, true);
    lamp(2.9, 9.4, -1, 0, true);

    // signals: two heads per approach, cycling
    const lenses = { x: [], z: [] };
    const signal = (x, z, axis, face) => {
      cyl(0.06, 0.08, 2.6, post, x, 1.4, z);
      const head = new THREE.Group();
      head.position.set(x, 2.9, z);
      head.rotation.y = face;
      scene.add(head);
      box(0.28, 0.76, 0.24, dark, 0, 0, 0, head);
      lenses[axis].push([0xff4d3a, 0xffb000, TEAL].map((colour, i) => {
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), glow(colour, 0.08));
        lens.position.set(0, 0.23 - i * 0.23, 0.11);
        head.add(lens);
        return lens;
      }));
    };
    const TEAL = 0x17c3b2;
    signal(2.9, 2.9, "x", Math.PI / 2);
    signal(-2.9, -2.9 - 0.45, "x", -Math.PI / 2);
    signal(-2.9, 2.9, "z", 0);
    signal(2.9, -2.9 - 0.45, "z", Math.PI);
    const phase = (axis, t) => {
      const u = (t + (axis === "x" ? 0 : 7)) % 14;
      return u < 6 ? 2 : u < 7 ? 1 : 0;
    };

    // traffic: cars, motorcycles and auto rickshaws keep left and stop at red
    const rubber = mat(0x0e1113, { roughness: 0.9 }), glass = mat(0x1a2a36, { roughness: 0.15, metalness: 0.7 });
    const wheel = new THREE.CylinderGeometry(0.17, 0.17, 0.12, 16);
    wheel.rotateX(Math.PI / 2);
    const lights = (g, front, back, half, y) => {
      for (const side of half ? [-half, half] : [0]) {
        box(0.04, 0.08, 0.12, glow(0xfff1cf, 2), front, y, side, g);
        box(0.04, 0.07, 0.1, glow(0xff3020, 1.4), back, y, side, g);
      }
    };
    const car = (colour) => {
      const g = new THREE.Group(), body = new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.3, metalness: 0.35, clearcoat: 1 });
      box(1.5, 0.3, 0.72, body, 0, 0.34, 0, g);
      box(0.8, 0.27, 0.66, glass, -0.08, 0.62, 0, g);
      box(0.62, 0.06, 0.67, body, -0.1, 0.77, 0, g);
      for (const x of [-0.48, 0.48]) for (const z of [-0.36, 0.36]) add(new THREE.Mesh(wheel, rubber), x, 0.18, z, g);
      lights(g, 0.76, -0.76, 0.24, 0.38);
      return g;
    };
    const rickshaw = () => {
      const g = new THREE.Group(), green = mat(0x0f7d5c, { roughness: 0.4 }), cream = mat(0xf2c230, { roughness: 0.5 });
      box(0.9, 0.34, 0.66, green, -0.08, 0.36, 0, g);
      box(0.05, 0.5, 0.66, green, -0.5, 0.74, 0, g);
      box(0.86, 0.09, 0.72, cream, -0.08, 1.02, 0, g);
      for (const z of [-0.3, 0.3]) box(0.04, 0.5, 0.04, dark, 0.3, 0.76, z, g);
      box(0.26, 0.26, 0.3, green, 0.46, 0.34, 0, g);
      add(new THREE.Mesh(wheel, rubber), 0.55, 0.17, 0, g);
      for (const z of [-0.32, 0.32]) add(new THREE.Mesh(wheel, rubber), -0.36, 0.17, z, g);
      lights(g, 0.6, -0.54, 0, 0.42);
      return g;
    };
    const bike = () => {
      const g = new THREE.Group();
      for (const x of [-0.3, 0.3]) add(new THREE.Mesh(wheel, rubber), x, 0.17, 0, g);
      box(0.56, 0.14, 0.14, mat(0xa0281c), 0, 0.33, 0, g);
      box(0.2, 0.36, 0.24, mat(0x2b4a66), -0.05, 0.6, 0, g);
      add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), mat(0xd9dee2, { roughness: 0.3 })), 0.01, 0.88, 0, g);
      lights(g, 0.4, -0.4, 0, 0.42);
      return g;
    };
    // [model, lane axis, direction, starting distance along the lane]
    const traffic = [
      [car(0xd9dee2), "x", 1, -9], [rickshaw(), "x", 1, -2], [car(0x9a2c1f), "x", -1, -7], [bike(), "x", -1, 3],
      [car(0x24506e), "z", 1, -5], [bike(), "z", 1, -10], [rickshaw(), "z", -1, -8], [car(0x3a4248), "z", -1, 5],
    ].map(([mesh, axis, dir, s]) => {
      scene.add(mesh);
      mesh.rotation.y = axis === "x" ? (dir > 0 ? 0 : Math.PI) : dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      return { mesh, axis, dir, s, v: 2.4 };
    });
    const park = (c) => {
      const across = c.axis === "x" ? -1.15 * c.dir : 1.15 * c.dir;
      c.mesh.position.set(c.axis === "x" ? c.s * c.dir : across, 0, c.axis === "x" ? across : c.s * c.dir);
    };
    traffic.forEach(park);

    // the faults
    const spot = (name) => {
      const g = new THREE.Group();
      g.position.set(SPOTS[name][0], 0, SPOTS[name][2]);
      scene.add(g);
      return g;
    };
    const hole = (parent, r, colour, y) => {
      const geo = new THREE.CircleGeometry(r, 14);
      const p = geo.attributes.position;
      for (let i = 1; i < p.count - 1; i++) {
        const k = 0.75 + rand() * 0.45;
        p.setXY(i, p.getX(i) * k, p.getY(i) * k);
      }
      p.setXY(p.count - 1, p.getX(1), p.getY(1));
      const m = add(new THREE.Mesh(geo, mat(colour, { roughness: 1 })), 0, y, 0, parent, false);
      m.rotation.x = -Math.PI / 2;
      m.receiveShadow = true;
      return m;
    };
    const cone = (parent, x, z) => {
      add(new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.42, 16), mat(0xff6a00, { roughness: 0.5 })), x, 0.21, z, parent);
      cyl(0.077, 0.091, 0.07, mat(0xf2f4f6), x, 0.22, z, parent);
      box(0.3, 0.04, 0.3, dark, x, 0.02, z, parent);
    };
    const pothole = spot("Road damage");
    hole(pothole, 0.55, 0x565d63, 0.012);
    hole(pothole, 0.38, 0x07090b, 0.02);
    cone(pothole, -0.75, 0.25);
    cone(pothole, 0.72, -0.3);

    const sewer = spot("Sewerage");
    hole(sewer, 0.95, 0x1c2a20, 0.012).material.roughness = 0.12;
    cyl(0.42, 0.42, 0.05, post, 0, 0.03, 0, sewer, 24);
    cyl(0.3, 0.3, 0.06, mat(0x050607), 0, 0.035, 0, sewer, 24);
    cyl(0.34, 0.34, 0.06, post, 0.7, 0.06, 0.3, sewer, 24).rotation.z = 0.12;
    cone(sewer, -0.8, 0.5);

    const leak = spot("Water supply");
    hole(leak, 1, 0x2a6478, 0.19).material.roughness = 0.08;
    cyl(0.11, 0.11, 0.3, mat(0x2f7fb5, { metalness: 0.5, roughness: 0.35 }), 0, 0.33, 0, leak);
    cyl(0.14, 0.14, 0.07, post, 0, 0.5, 0, leak);
    const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.032, 6, 5), mat(0x9fdcf0, { roughness: 0.1, emissive: 0x1d5566 }), 90);
    drops.frustumCulled = false;
    leak.add(drops);
    const dummy = new THREE.Object3D();
    const spray = (t) => {
      for (let i = 0; i < 90; i++) {
        const u = (t * 0.9 + i / 90) % 1, a = i * 2.4, reach = 0.25 + (i % 7) * 0.07;
        dummy.position.set(Math.cos(a) * reach * u, 0.55 + 2.6 * u - 2.9 * u * u, Math.sin(a) * reach * u);
        dummy.updateMatrix();
        drops.setMatrixAt(i, dummy.matrix);
      }
      drops.instanceMatrix.needsUpdate = true;
    };
    spray(0.3);

    const rubbish = spot("Garbage collection");
    box(0.66, 0.6, 0.5, mat(0x0f6b60, { roughness: 0.5 }), -0.3, 0.48, 0, rubbish);
    box(0.7, 0.05, 0.54, dark, -0.36, 0.84, -0.04, rubbish).rotation.z = 0.35;
    [[0.35, 0.1, 0.24], [0.62, -0.18, 0.19], [0.42, 0.42, 0.17], [0.1, 0.46, 0.14], [-0.25, 0.46, 0.12]].forEach(([x, z, r], i) =>
      add(new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat([0x15181b, 0x2c3238, 0xb9bfc4][i % 3], { flatShading: true })), x, 0.18 + r * 0.75, z, rubbish));

    // selection ring and pickable volumes
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.045, 10, 64), new THREE.MeshBasicMaterial({ color: 0xff8a00 }));
    ring.rotation.x = Math.PI / 2;
    scene.add(ring);
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const hits = Object.entries(SPOTS).map(([name, [x, y, z]]) => {
      const m = add(new THREE.Mesh(new THREE.SphereGeometry(0.85, 8, 6), hidden), x, Math.max(0.3, y), z, scene, false);
      m.userData.name = name;
      return m;
    });
    const buttons = Object.entries(SPOTS).map(([name, [x, y, z]]) => {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: name });
      b.setAttribute("aria-label", `Report: ${name}`);
      b.onclick = () => onPick?.(name);
      pins.append(b);
      return { b, name, at: new THREE.Vector3(x, y ? y + 0.9 : 1.15, z) };
    });
    const choose = (name) => {
      const at = SPOTS[name];
      ring.visible = !!at;
      if (at) ring.position.set(at[0], 0.24, at[2]);
      buttons.forEach((p) => p.b.setAttribute("aria-pressed", String(p.name === name)));
      host.invalidate();
    };
    choose(want);
    api = { choose };

    let clock = 2;
    const signals = () => {
      for (const axis of ["x", "z"]) {
        const on = phase(axis, clock);
        lenses[axis].forEach((set) => set.forEach((lens, i) => (lens.material.emissiveIntensity = i === on ? 2.6 : 0.08)));
      }
    };
    signals();
    const v = new THREE.Vector3();
    return {
      pickables: () => hits,
      describe: (hit) => `${hit.object.userData.name}\nClick to report this`,
      click: (hit) => onPick?.(hit.object.userData.name),
      tick: (dt, elapsed, still) => {
        if (still) return false;
        clock += dt;
        signals();
        for (const c of traffic) {
          let limit = Infinity;
          for (const o of traffic) if (o !== c && o.axis === c.axis && o.dir === c.dir && o.s > c.s) limit = Math.min(limit, o.s - 1.9);
          if (phase(c.axis, clock) !== 2 && c.s <= -4.3 + 0.05) limit = Math.min(limit, -4.3);
          const goal = Math.max(0, Math.min(2.4, (limit - c.s) * 1.6));
          c.v += (goal - c.v) * Math.min(1, dt * 5);
          c.s += c.v * dt;
          if (c.s > 15) c.s = -15;
          park(c);
        }
        spray(elapsed);
        const on = Math.sin(elapsed * 23) + Math.sin(elapsed * 7.3) > 0.9;
        faulty.bulb.material.emissiveIntensity = on ? 2.4 : 0.06;
        if (faulty.light) faulty.light.intensity = on ? 22 : 0;
        return true;
      },
      afterPlace: (cam, width, height) => {
        for (const p of buttons) {
          v.copy(p.at).project(cam);
          const x = (v.x * 0.5 + 0.5) * width, y = (-v.y * 0.5 + 0.5) * height;
          const w = p.b.offsetWidth, h = p.b.offsetHeight;
          p.b.hidden = v.z > 1 || x < 4 || x > width - 4 || y < 4 || y > height - 4;
          if (!p.b.hidden) p.b.style.transform = `translate(${Math.max(4, Math.min(width - w - 4, x - w / 2))}px, ${Math.max(4, y - h - 12)}px)`;
        }
      },
    };
  }, { dist: 27, pitch: 0.62, yaw: 0.68, fit: 1.05, fov: 32, target: [0, 0.6, 0], shadows: true, exposure: 1.15, sunColor: 0xa9c4ff, sun: 1.25, ambient: 0.95, ground: 0x3a2a1a, rim: 0xff9a2e, minPitch: 0.28, label: "A street corner at night with six faults that can be reported", ...opts });

  ctl.select = (name, fly = true) => {
    want = name;
    api.choose?.(name);
    const at = SPOTS[name];
    if (fly) ctl.flyTo(at ? { target: [at[0], 0.6, at[2]], dist: 15 } : { target: [0, 0.6, 0], dist: opts.dist ?? 27 });
  };
  return ctl;
}
