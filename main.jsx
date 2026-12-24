import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Waves,
  RotateCcw,
  Play,
  Pause,
  Box,
  Scan,
  Layers,
  SlidersHorizontal,
  Thermometer,
  Zap,
  Clock3,
  Move,
  ChevronDown,
  Check,
} from "lucide-react";
import { Button } from "./button";
import Scene from "./Scene";
import "./style.css";

function Chart({ data: d, power }) {
  const { history: rows, s } = d;
  const chart = useRef();
  const [width, resize] = useState(488);
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.height) resize((157 * r.width) / r.height);
    });
    observer.observe(chart.current);
    return () => observer.disconnect();
  }, []);
  const span = width - 84;
  const end = Math.max(d.time + 1, s.minutes),
    start = rows[0][0];
  const vals = [
    s.target,
    ...rows.flatMap((r) => r.slice(1, 4)),

  ];
  const min = power ? 0 : Math.floor(Math.min(...vals) - 0.4);
  const step = power
    ? s.max_power / 3
    : Math.ceil((Math.max(...vals) + 0.5 - min) / 3);
  const X = (x) => 50 + ((x - start) / (end - start)) * span,
    Y = (y) => 122 - (34 * (y - min)) / step;
  const color = power ? "#ee7628" : "#2260eb",
    last = rows.at(-1);
  function path(values, index, stroke, dash) {
    return (
      <path
        fill="none"
        stroke={stroke}
        strokeWidth="2.1"
        strokeDasharray={dash}
        d={values
          .map(
            ([x, ...rest], i) =>
              (i ? (power ? "V" + Y(rest[index - 1]) + " H" : " L") : "M") +
              X(x) +
              (power && i ? "" : " " + Y(rest[index - 1])),
          )
          .join(" ")}
      />
    );
  }
  return (
    <section className="panel graph">
      <div className="flex items-center justify-between">
        <h3>
          {power ? <Zap color={color} /> : <Thermometer color={color} />}
          {power ? "Мощность, Вт" : "Температура, °C"}
        </h3>
        <span className="muted">
          {power ? (
            "ПИД · " + (d.energy ?? 0).toFixed(3) + " кВт·ч"
          ) : (
            <>
              Цель ±0,3 °C <b className="dash" />
            </>
          )}
        </span>
      </div>
      <svg
        ref={chart}
        viewBox={`0 0 ${width} 157`}
        className="w-full flex-1 min-h-0"
        preserveAspectRatio="none"
      >
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <text x="40" y={Y(min + step * i) + 4} textAnchor="end">
              {+(min + step * i).toFixed(1)}
            </text>
            <path
              d={"M50 " + Y(min + step * i) + " h" + span}
              stroke="#e6ebf2"
            />
          </g>
        ))}
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <text key={i} x={50 + (span * i) / 6} y="146" textAnchor="middle">
            {+(start + ((end - start) * i) / 6).toFixed(1)}
          </text>
        ))}
        {!power && (
          <g>
            <rect x={50} width={span} y={Y(s.target+.3)}
              height={Y(s.target-.3)-Y(s.target+.3)} fill="#26a079" opacity=".12" />
            <path d={"M50 " + Y(s.target) + " h" + span}
              stroke="#26a079" strokeDasharray="3 4" />
          </g>
        )}
        {path(rows, power ? 4 : 1, color)}
        {!power &&
          s.noise > 0 &&
          rows.map((r, i) => (
            <circle key={i} cx={X(r[0])} cy={Y(r[2])} r="1.7" fill="#7950bc" />
          ))}
        <circle
          cx={X(last[0])}
          cy={Y(last[power ? 4 : 1])}
          r="4"
          fill={color}
        />
      </svg>
      <small>Время, мин</small>
    </section>
  );
}
function App() {
  const [data, set] = useState(),
    [running, run] = useState(false),
    [speed, rate] = useState(4),
    [flat, plan] = useState(false),
    [volume, show] = useState(true),
    [error, warn] = useState(""),
    [edit, draft] = useState(null),
    [broken, fail] = useState(false);
  const queue = useRef(Promise.resolve());
  function send(body) {
    const pending = edit;
    queue.current = queue.current
      .then(async () => {
        const resp = await fetch("/api", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const next = await resp.json();
        if (next.error) {
          run(false);
          warn(next.error);
          set((old) => ({ ...old }));
          return;
        }
        set(next);
        if (!body.step) warn("");
        if (body.reset)
          draft((current) => (current === pending ? null : current));
      })
      .catch(() => {
        run(false);
        warn("Нет связи с моделью. Перезапустите app.py.");
      });
    return queue.current;
  }
  useEffect(() => {
    send({ reset: {} });
  }, []);
  useEffect(() => {
    if (!running) return;
    let stop = false,
      timer;
    async function tick() {
      await send({ step: true });
      if (!stop) timer = setTimeout(tick, 1000 / speed);
    }
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [running, speed]);
  if (!data) return <p>{error || "Подготовка модели…"}</p>;
  const { s, time, history, low, high, result } = data,
    last = history.at(-1),
    v = edit || s;
  function change(obj) {
    run(false);
    draft({ ...v, ...obj });
  }
  function reset(apply = false) {
    run(false);
    if (!apply) {
      draft(null);
      send({ reset: s });
      return;
    }
    const values = { ...v };
    function num(x) {
      if (
        String(x).trim() === "" ||
        !Number.isFinite(+String(x).replace(",", "."))
      )
        throw Error();
      return +String(x).replace(",", ".");
    }
    try {
      for (let k in values)
        values[k] = Array.isArray(values[k])
          ? values[k].map(num)
          : num(values[k]);
      send({ reset: values });
    } catch {
      warn("Заполните все поля числами.");
    }
  }
  function field(k, title, unit, i) {
    const value = i == null ? v[k] : v[k][i];
    return (
      <label key={k + i}>
        {title}
        <span className="entry">
          <input
            aria-label={title || k + i}
            inputMode="decimal"
            value={value}
            onKeyDown={(e) => {
              if (e.key === "Enter") reset(true);
            }}
            onChange={(e) =>
              change({
                [k]:
                  i == null
                    ? e.target.value
                    : v[k].map((x, j) => (i === j ? e.target.value : x)),
              })
            }
          />
          {unit}
        </span>
      </label>
    );
  }
  function dims(k, title) {
    return (
      <div>
        <p>{title}, м</p>
        <div className="dims">
          {[0, 1, 2].map((i) => field(k, "", null, i))}
        </div>
      </div>
    );
  }
  const bad = data.in_band == null && (
    result === null
      ? high < s.target - 0.3 || low > s.target + 0.3
      : Math.abs(result) > 0.3);
  const message = data.in_band != null
    ? "В допуске с " + (+data.in_band.toFixed(2)) + " мин"
    :
    result !== null
      ? "Отклонение в контрольный момент " + result.toFixed(2) + " °C"
      : bad
        ? "Вне допуска · " +
          (high < s.target
            ? "макс. " + high.toFixed(2)
            : "мин. " + low.toFixed(2)) +
          " °C"
        : "ПИД с прогнозом";
  return (
    <>
      <header>
        <div className="brand">
          <span>
            <Waves size={23} />
          </span>
          Термолаб
        </div>
        <span className="state">
          <i style={{ background: running ? "#13b886" : "#96a4b9" }} />
          {running ? "Расчёт" : time ? "Пауза" : "Готово к запуску"}
        </span>
        <div className="flex items-center gap-2 ml-auto">
          <strong className="clock">
            <Clock3 size={17} />
            {+time.toFixed(2)} мин
          </strong>
          <select
            aria-label="Минут модели в секунду"
            title="Минут модели в секунду"
            value={speed}
            onChange={(e) => rate(+e.target.value)}
          >
            {[1, 2, 4, 8, 16].map((x) => (
              <option key={x} value={x}>
                {x}×
              </option>
            ))}
          </select>
          <Button
            className="outlineBtn"
            onClick={() => reset()}
            title="Сбросить время"
          >
            <RotateCcw />
            Сброс
          </Button>
          <Button
            disabled={!!edit}
            className="primary min-w-32"
            onClick={() => run(!running)}
          >
            {running ? <Pause /> : <Play fill="currentColor" />}
            {running ? "Пауза" : time ? "Продолжить" : "Запустить"}
          </Button>
        </div>
      </header>
      <main>
        <aside className="panel">
          <h3>
            <SlidersHorizontal />
            Параметры
          </h3>
          <div className="pair">
            {field("target", "Цель", "°C")}
            {field("minutes", "Контроль", "мин")}
          </div>
          <div className="pair">
            {field("initial", "В комнате", "°C")}
            {field("outdoor", "На улице", "°C")}
          </div>
          <hr />
          {dims("room", "Комната")}
          {dims("radiator", "Радиатор")}
          {field("max_power", "Предел мощности", "Вт")}
          <div>
            <p className="flex justify-between">
              Высота датчика{" "}
              <strong>{(s.sensor_xyz[2] * s.room[2]).toFixed(2)} м</strong>
            </p>
            <input
              aria-label="Высота датчика"
              disabled={!!edit}
              type="range"
              min="0"
              max={s.room[2]}
              step=".01"
              value={s.sensor_xyz[2] * s.room[2]}
              onChange={(e) =>
                send({
                  move: {
                    sensor_xyz: [
                      ...s.sensor_xyz.slice(0, 2),
                      +e.target.value / s.room[2],
                    ],
                  },
                })
              }
            />
          </div>
          <hr />
          {field("noise", "Шум датчика, σ", "°C")}

          {edit && (
            <div className="sticky bottom-0 bg-white py-2 flex gap-2">
              <Button className="primary flex-1" onClick={() => reset(true)}>
                Новый опыт
              </Button>
              <Button
                className="outlineBtn"
                onClick={() => {
                  draft(null);
                  warn("");
                }}
              >
                Отмена
              </Button>
            </div>
          )}
        </aside>
        <article className="panel">
          <div className="toolbar">
            <div className="seg">
              {["3D", "План"].map((t, i) => (
                <button
                  key={i}
                  className={flat === !!i ? "selected" : ""}
                  onClick={() => plan(!!i)}
                >
                  {i ? <Scan /> : <Box />}
                  {t}
                </button>
              ))}
            </div>
            <span
              className="forecast"
              style={{ color: bad ? "#bd4821" : undefined }}
            >
              {!bad && <Check size={16} />}
              {message}
            </span>
            {!flat && (
              <Button
                className={volume ? "primary" : "outlineBtn"}
                onClick={() => show(!volume)}
              >
                <Layers />
                Поле
              </Button>
            )}
          </div>
          <div
            className={
              "relative flex-1 min-h-0" + (edit ? " pointer-events-none" : "")
            }
          >
            {broken ? (
              "Для просмотра сцены включите WebGL 2"
            ) : (
              <Scene
                {...{ data, flat, volume, send }}
                failed={() => fail(true)}
              />
            )}
            <div className="scale" title="Температура воздуха">
              <div />
              12<span>22</span>32 °C
            </div>
            <div className="hint">
              <Move size={14} />
              Тяните за подпись{flat ? "" : " · вращайте за контуром"}
            </div>
          </div>
          <footer>
            {[
              ["У датчика", last[1].toFixed(2), "°C"],
              ["Из сети", Math.round(last[4]), "Вт"],
              ["В воздух", Math.round(data.heat), "Вт"],
              ["На улице", s.outdoor, "°C"],
            ].map(([title, n, u]) => (
              <div key={title}>
                {title}
                <strong>
                  {n} <small>{u}</small>
                </strong>
              </div>
            ))}
          </footer>
        </article>
        <div className="charts">
          <Chart data={data} />
          <Chart data={data} power />
        </div>
      </main>
      {error && (
        <button
          className="fixed bottom-5 left-1/2 -translate-x-1/2 bg-red-800 text-white px-5 py-3 rounded-xl"
          onClick={() => warn("")}
        >
          {error} ×
        </button>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
