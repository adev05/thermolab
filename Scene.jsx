import { makeVolume } from "./volume";
import { Minus, Plus, Maximize } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
const V = T.Vector3,
  clamp = (x) => Math.min(1, Math.max(0, x));
function build(el, s, flat, move, failed) {
  const [w, d, h] = s.room,
    [a, b, c] = s.radiator;
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 200);
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    failed();
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  el.prepend(canvas);
  const heater = new T.Group(),
    sensor = new T.Group();
  scene.add(heater, sensor, new T.HemisphereLight(0xffffff, 0xacc4ed, 2.1));
  const light = new T.DirectionalLight(0xfffaf2, 2.2);
  light.position.set(3, -4, 8);
  scene.add(light);
  function box(parent, size, pos, color, r = 0, opacity = 1) {
    const g = r
      ? new RoundedBoxGeometry(...size, 2, r)
      : new T.BoxGeometry(...size);
    const mesh = new T.Mesh(
      g,
      new T.MeshStandardMaterial({
        color,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity === 1,
      }),
    );
    mesh.position.set(...pos);
    parent.add(mesh);
    return mesh;
  }
  function line(parent, pts, color = 0x67737c) {
    const obj = new T.Line(
      new T.BufferGeometry().setFromPoints(pts.map((p) => new V(...p))),
      new T.LineBasicMaterial({ color }),
    );
    parent.add(obj);
    return obj;
  }
  box(
    scene,
    [w + 0.07, d + 0.07, 0.105],
    [w / 2, d / 2, -0.067],
    0xb0c3d9,
    0.025,
  );
  const walls = [];
  if (!flat) {
    for (let x of [0, w])
      for (let y of [0, d])
        line(scene, [
          [x, y, 0],
          [x, y, h],
        ]);
    line(scene, [
      [0, 0, h],
      [w, 0, h],
      [w, d, h],
      [0, d, h],
      [0, 0, h],
    ]);
    for (let x of [0, w])
      walls.push(
        box(scene, [0.025, d, h], [x, d / 2, h / 2], 0xdce1e3, 0, 0.54),
      );
    for (let y of [0, d])
      walls.push(
        box(scene, [w, 0.025, h], [w / 2, y, h / 2], 0xebeeef, 0, 0.55),
      );
  }
  const map = document.createElement("canvas");
  map.width = 384;
  map.height = 320;
  const ctx = map.getContext("2d"),
    texture = new T.CanvasTexture(map);
  texture.colorSpace = T.SRGBColorSpace;
  const floor = new T.Mesh(
    new T.PlaneGeometry(w, d),
    new T.MeshBasicMaterial({ map: texture }),
  );
  floor.position.set(w / 2, d / 2, 0);
  scene.add(floor);
  for (let i = 0; i < 10; i++)
    box(
      heater,
      [a * 0.069, b * 0.98, c * 0.87],
      [-a * 0.46 + i * a * 0.086, 0, c * 0.555],
      0xff9b54,
      0.024,
    );
  box(
    heater,
    [a * 0.17, b * 0.9, c * 0.88],
    [a * 0.41, 0, c * 0.55],
    0xff7129,
    0.024,
  );
  box(heater, [a * 0.91, b * 0.56, c * 0.65], [0, 0, c * 0.5], 0xbe5118);
  for (let x of [-1, 1])
    for (let y of [-1, 1])
      box(
        heater,
        [a * 0.12, b * 0.29, c * 0.15],
        [x * a * 0.34, y * b * 0.32, c * 0.08],
        0x344354,
        0.026,
      );
  box(
    heater,
    [a * 0.09, b * 0.5, 0.012],
    [a * 0.41, 0, c * 0.99],
    0x513b33,
    0.006,
  );
  const dot = new T.Mesh(
    new T.SphereGeometry(0.09, 28, 20),
    new T.MeshBasicMaterial({ color: 0x235deb }),
  );
  sensor.add(dot);
  const stem = line(
    sensor,
    [
      [0, 0, 0],
      [0, 0, -1],
    ],
    0x285cd1,
  );
  const ring = new T.Mesh(
    new T.RingGeometry(0.094, 0.121, 48),
    new T.MeshBasicMaterial({ color: 0x235deb, side: T.DoubleSide }),
  );
  sensor.add(ring);
  const cloud = makeVolume(w, d, h);
  scene.add(cloud);
  for (const group of [heater, sensor]) {
    group.renderOrder = 2;
    group.traverse((o) => {
      if (o.material) o.material.transparent = true;
    });
  }
  let zoom = 1;
  function scale(factor) {
    zoom = factor ? Math.min(3, Math.max(0.5, zoom * factor)) : 1;
    if (!factor) {
      az = -1.05;
      elev = 0.34;
    }
    el.parentElement.querySelector("output").textContent =
      Math.round(100 * zoom) + "%";
    schedule();
  }
  function wheel(e) {
    e.preventDefault();
    scale(
      Math.exp(
        -Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 16 : 1))) *
          (e.ctrlKey ? 0.012 : 0.002),
      ),
    );
  }
  el.addEventListener("wheel", wheel, { passive: false });
  let az = -1.05,
    elev = 0.34,
    width,
    height,
    drag,
    frame,
    last;
  const center = new V(w / 2, d / 2, flat ? 0 : h / 2);
  function draw() {
    const dir = flat
      ? new V(0, 0, 1)
      : new V(
          Math.cos(az) * Math.cos(elev),
          Math.sin(az) * Math.cos(elev),
          Math.sin(elev),
        );
    camera.up.set(0, flat ? 1 : 0, flat ? 0 : 1);
    camera.position.copy(center).addScaledVector(dir, 50);
    camera.lookAt(center);
    const tall = flat
      ? d
      : Math.hypot(w, d) * Math.sin(elev) + h * Math.cos(elev);
    const span = Math.max(
      tall * 1.065,
      (((flat ? w : Math.hypot(w, d)) * height) / width) * 1.14,
    );
    camera.zoom = zoom;
    cloud.material.uniforms.direction.value.copy(dir);
    camera.top = span / 2;
    camera.bottom = -span / 2;
    camera.right = (span * width) / height / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    walls.forEach(
      (m, i) =>
        (m.visible = i < 2 ? (i === 0) === dir.x > 0 : (i === 2) === dir.y > 0),
    );
    renderer.render(scene, camera);
    [heater, sensor].forEach((obj, i) => {
      const p = obj.position.clone();
      if (!i) p.z += c;
      p.project(camera);
      const label = el.querySelectorAll(".tag")[i];
      const px = ((1 + p.x) * width) / 2,
        py = ((1 - p.y) * height) / 2;
      label.style.visibility =
        Math.abs(p.x) > 1 || Math.abs(p.y) > 1 ? "hidden" : "visible";
      label.anchor = [px, py];
      label.style.left =
        Math.max(
          58,
          Math.min(width - 58, px + (i ? 1 : -1) * Math.min(112, width * 0.14)),
        ) + "px";
      label.style.top = Math.max(40, py - 40) + "px";
    });
    const [one, two] = el.querySelectorAll(".tag");
    if (
      Math.abs(parseFloat(one.style.left) - parseFloat(two.style.left)) < 152 &&
      Math.abs(parseFloat(one.style.top) - parseFloat(two.style.top)) < 36
    ) {
      const y = parseFloat(one.style.top);
      two.style.top = (y < 83 ? y + 38 : y - 38) + "px";
    }
    for (const label of [one, two]) {
      const [x, y] = label.anchor,
        dx = x - parseFloat(label.style.left),
        dy = y - parseFloat(label.style.top);
      const l = label.querySelector("em");
      l.style.width = Math.hypot(dx, dy) + "px";
      l.style.transform = "rotate(" + Math.atan2(dy, dx) + "rad)";
    }
  }
  function schedule() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = null;
        draw();
      });
  }
  const resize = new ResizeObserver(() => {
    width = el.clientWidth;
    height = el.clientHeight;
    renderer.setSize(width, height);
    schedule();
  });
  resize.observe(el);
  function update(data, volume) {
    last = data;
    const {
      temps: t,
      s: {
        radiator_xy: [x, y],
        sensor_xyz: [u, v, z],
      },
    } = data;
    if (!drag) {
      heater.position.set(a / 2 + x * (w - a), b / 2 + y * (d - b), 0.002);
      sensor.position.set(w * u, d * v, h * z + 0.005);
    }
    stem.scale.z = h * z;
    ring.position.z = -h * z;
    const active = volume && !flat;
    if (active !== cloud.visible || Boolean(floor.material.map) === active) {
      cloud.visible = active;
      floor.material.map = active ? null : texture;
      floor.material.color.set(active ? 0xf5f6f7 : 0xffffff);
      floor.material.needsUpdate = true;
    }
    if (active) {
      cloud.setField(t);
      schedule();
      return;
    }
    // Texture samples the same cell centres as the measurement model.
    const palette = ["#3c7fdb", "#92cafa", "#ecefdc", "#ffb253", "#eb5128"].map(
      (x) => new T.Color(x),
    );
    const color = new T.Color();
    function sample(x, y, z) {
      x = clamp((6 * x - 0.5) / 5) * 5;
      y = clamp((5 * y - 0.5) / 4) * 4;
      z = clamp((4 * z - 0.5) / 3) * 3;
      const i = Math.min(4, Math.floor(x)),
        j = Math.min(3, Math.floor(y)),
        k = Math.min(2, Math.floor(z));
      x -= i;
      y -= j;
      z -= k;
      const n = i * 20 + j * 4 + k;
      const f = (o) => t[n + o] * (1 - z) + t[n + o + 1] * z;
      const value =
        (f(0) * (1 - y) + f(4) * y) * (1 - x) +
        (f(20) * (1 - y) + f(24) * y) * x;
      const l = 4 * clamp((value - 12) / 20),
        m = Math.min(3, Math.floor(l));
      return color.lerpColors(palette[m], palette[m + 1], l - m);
    }
    const img = ctx.createImageData(96, 80),
      small = document.createElement("canvas");
    small.width = 96;
    small.height = 80;
    for (let j = 0; j < 80; j++)
      for (let i = 0; i < 96; i++) {
        const col = sample(
            (i + 0.5) / 96,
            1 - (j + 0.5) / 80,
            z,
          ).convertLinearToSRGB(),
          n = 4 * (96 * j + i);
        img.data[n] = 255 * col.r;
        img.data[n + 1] = 255 * col.g;
        img.data[n + 2] = 255 * col.b;
        img.data[n + 3] = 255;
      }
    small.getContext("2d").putImageData(img, 0, 0);
    ctx.drawImage(small, 0, 0, 384, 320);
    texture.needsUpdate = true;
    schedule();
  }
  const ray = new T.Raycaster(),
    bounds = new T.Box3(new V(), new V(w, d, h));
  function aim(e) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      {
        x: (2 * (e.clientX - rect.left)) / width - 1,
        y: 1 - (2 * (e.clientY - rect.top)) / height,
      },
      camera,
    );
  }
  function point(obj) {
    return ray.ray.intersectPlane(
      new T.Plane(new V(0, 0, 1), -obj.position.z),
      new V(),
    );
  }
  el.onpointerdown = (e) => {
    aim(e);
    const tag = e.target.closest(".tag");
    const obj = tag
      ? tag.dataset.type === "heater"
        ? heater
        : sensor
      : ray.intersectObject(sensor).length
        ? sensor
        : ray.intersectObject(heater).length
          ? heater
          : null;
    if (!obj && (flat || ray.ray.intersectsBox(bounds))) return;
    drag = {
      obj,
      offset: obj ? point(obj).sub(obj.position) : null,
      x: e.clientX,
      y: e.clientY,
    };
    el.setPointerCapture(e.pointerId);
  };
  el.onpointermove = (e) => {
    if (!drag) return;
    const { obj, offset, x, y } = drag;
    if (obj) {
      aim(e);
      const p = point(obj).sub(offset);
      const dx = obj === heater ? a / 2 : 0,
        dy = obj === heater ? b / 2 : 0;
      obj.position.x = Math.max(dx, Math.min(w - dx, p.x));
      obj.position.y = Math.max(dy, Math.min(d - dy, p.y));
    } else {
      az -= (e.clientX - x) * 0.009;
      elev = Math.max(0.15, Math.min(1.43, elev + (e.clientY - y) * 0.008));
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
    schedule();
  };
  el.onpointerup = () => {
    if (!drag) return;
    const obj = drag.obj;
    drag = null;
    if (obj === heater)
      move({
        radiator_xy: [
          clamp((obj.position.x - a / 2) / (w - a)),
          clamp((obj.position.y - b / 2) / (d - b)),
        ],
      });
    if (obj === sensor)
      move({
        sensor_xyz: [
          obj.position.x / w,
          obj.position.y / d,
          last.s.sensor_xyz[2],
        ],
      });
  };
  el.onpointercancel = () => {
    drag = null;
    update(last, cloud.visible);
  };
  return {
    update,
    scale,
    dispose() {
      el.removeEventListener("wheel", wheel);
      resize.disconnect();
      cancelAnimationFrame(frame);
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      texture.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
export default function Scene({ data, flat, volume, send, failed }) {
  const ref = useRef(),
    view = useRef();
  useLayoutEffect(() => {
    view.current = build(
      ref.current,
      data.s,
      flat,
      (move) => send({ move }),
      failed,
    );
    return () => view.current?.dispose();
  }, [flat, data.s.room.join(), data.s.radiator.join()]);
  useLayoutEffect(
    () => view.current?.update(data, volume),
    [data, flat, volume],
  );
  return (
    <>
      <div ref={ref} className="absolute inset-0 touch-none select-none">
        <div title="Температура корпуса" className="tag" data-type="heater">
          <em />
          <i />
          Корпус · {data.temps.at(-1).toFixed(1)} °C
        </div>
        <div title="Показание датчика" className="tag blue">
          <em />
          <i />
          Датчик · {data.history.at(-1)[2].toFixed(1)} °C
        </div>
      </div>
      <div className="zoom">
        <button
          aria-label="Отдалить"
          onClick={() => view.current.scale(1 / 1.2)}
        >
          <Minus />
        </button>
        <output key={flat + data.s.room.join() + data.s.radiator.join()}>
          100%
        </output>
        <button aria-label="Приблизить" onClick={() => view.current.scale(1.2)}>
          <Plus />
        </button>
        <button
          aria-label="Вписать комнату"
          title="Вписать комнату"
          onClick={() => view.current.scale(0)}
        >
          <Maximize />
        </button>
      </div>
    </>
  );
}
