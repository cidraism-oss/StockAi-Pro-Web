"use client";

import {
  useEffect,
  useRef,
  useState
} from "react";

import { usePathname } from "next/navigation";

const key = "stockai-motion-paused";

const colours = [
  "100,220,255",
  "141,115,255",
  "88,148,255",
  "195,130,255"
];

export default function NeuralField() {
  const canvas = useRef<HTMLCanvasElement>(null);

  const boost = useRef(0);

  const scene = useRef({
    time: 0,
    x: 0,
    y: 0
  });

  const path = usePathname();

  const [paused, setPaused] = useState(false);

  useEffect(() => {
    try {
      setPaused(
        localStorage.getItem(key) === "yes"
      );
    } catch {
      // Continue without saved preferences.
    }
  }, []);

  useEffect(() => {
    boost.current = 1;
  }, [path]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");

    if (!el || !ctx) return;

    const reduced = matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    let w = 0;
    let h = 0;
    let frame = 0;
    let last = 0;

    let {
      time,
      x,
      y
    } = scene.current;

    let targetX = x;
    let targetY = y;

    function draw() {
      if (!ctx) return;

      const size = Math.min(w, h);

      const cx =
        w / 2 + x * size * 0.07;

      const cy =
        h * 0.47 + y * size * 0.07;

      const count = w < 700 ? 24 : 42;

      const previous: {
        x: number;
        y: number;
      }[] = [];

      ctx.clearRect(0, 0, w, h);

      ctx.globalCompositeOperation = "lighter";

      for (let i = 0; i < count; i++) {
        const colour = colours[i % 4];

        const phase = i * 2.17;

        const angle =
          Math.floor(i / 3) * 2.4 +
          i * 0.055;

        const radius =
          0.39 + (i * 0.317) % 0.76;

        function point(z: number) {
          const d = z + time * 0.12;

          const a =
            angle +
            0.34 *
              Math.sin(d * 2 + phase) +
            time * 0.13;

          const r =
            radius *
            (
              1 +
              0.09 *
                Math.sin(9 * d + phase)
            ) /
            (z + 0.29);

          return {
            x:
              cx +
              w *
                0.48 *
                r *
                Math.cos(a) +
              size *
                0.065 *
                Math.sin(d * 4),

            y:
              cy +
              h *
                0.54 *
                r *
                Math.sin(a) +
              size *
                0.055 *
                Math.cos(d * 3)
          };
        }

        let p = point(0);

        for (let j = 0; j < 36; j++) {
          const z = (j + 1) / 9;

          const q = point(z);

          const alpha =
            (1 - z / 4) * 0.4;

          ctx.strokeStyle =
            "rgba(" +
            colour +
            "," +
            alpha +
            ")";

          ctx.lineWidth =
            1.5 / (0.9 + z);

          ctx.beginPath();

          ctx.moveTo(p.x, p.y);

          ctx.lineTo(q.x, q.y);

          const b = previous[j];

          if (
            b &&
            (i + j) % 4 === 0 &&
            Math.hypot(
              b.x - q.x,
              b.y - q.y
            ) < size * 0.32
          ) {
            ctx.quadraticCurveTo(
              (b.x + q.x) / 2 + 13,
              (b.y + q.y) / 2 - 17,
              b.x,
              b.y
            );
          }

          ctx.stroke();

          if (j % 4 === i % 4) {
            ctx.fillStyle =
              "rgba(" +
              colour +
              "," +
              alpha * 1.7 +
              ")";

            ctx.beginPath();

            ctx.arc(
              q.x,
              q.y,
              2 / (z + 0.5),
              0,
              Math.PI * 2
            );

            ctx.fill();
          }

          previous[j] = q;

          p = q;
        }

        const z =
          3.9 -
          (
            (time * 0.44 + phase) %
            3.9
          );

        const q = point(z);

        const r =
          19 / (z + 0.7);

        const light =
          ctx.createRadialGradient(
            q.x,
            q.y,
            0,
            q.x,
            q.y,
            r
          );

        light.addColorStop(
          0,
          "#e0faff"
        );

        light.addColorStop(
          0.14,
          "rgba(" +
            colour +
            ",0.6)"
        );

        light.addColorStop(
          1,
          "rgba(" +
            colour +
            ",0)"
        );

        ctx.fillStyle = light;

        ctx.fillRect(
          q.x - r,
          q.y - r,
          r * 2,
          r * 2
        );
      }
    }

    function animate(now: number) {
      if (
        now - last >=
        (w < 700 ? 40 : 32)
      ) {
        const dt = Math.min(
          0.06,
          (now - last) / 1000
        );

        last = now;

        time +=
          dt *
          (
            0.42 +
            boost.current * 1.8
          );

        boost.current *= 0.92;

        x += (targetX - x) * 0.05;

        y += (targetY - y) * 0.05;

        draw();
      }

      frame = requestAnimationFrame(
        animate
      );
    }

    function refresh() {
      cancelAnimationFrame(frame);

      if (
        !el ||
        !ctx ||
        document.hidden
      ) {
        return;
      }

      w = Math.max(1, innerWidth);

      h = Math.max(1, innerHeight);

      const scale = Math.min(
        devicePixelRatio || 1,
        1.4,
        Math.sqrt(
          3000000 / (w * h)
        )
      );

      el.width = Math.round(
        w * scale
      );

      el.height = Math.round(
        h * scale
      );

      ctx.setTransform(
        scale,
        0,
        0,
        scale,
        0,
        0
      );

      draw();

      if (
        !paused &&
        !reduced.matches
      ) {
        frame = requestAnimationFrame(
          animate
        );
      }
    }

    function move(
      event: PointerEvent
    ) {
      targetX =
        event.clientX / w - 0.5;

      targetY =
        event.clientY / h - 0.5;
    }

    refresh();

    window.addEventListener(
      "pointermove",
      move
    );

    window.addEventListener(
      "resize",
      refresh
    );

    document.addEventListener(
      "visibilitychange",
      refresh
    );

    reduced.addEventListener(
      "change",
      refresh
    );

    return () => {
      scene.current = {
        time,
        x,
        y
      };

      cancelAnimationFrame(frame);

      window.removeEventListener(
        "pointermove",
        move
      );

      window.removeEventListener(
        "resize",
        refresh
      );

      document.removeEventListener(
        "visibilitychange",
        refresh
      );

      reduced.removeEventListener(
        "change",
        refresh
      );
    };
  }, [paused]);

  function toggle() {
    setPaused(!paused);

    try {
      localStorage.setItem(
        key,
        paused ? "no" : "yes"
      );
    } catch {
      // Continue without saved preferences.
    }
  }

  return (
    <>
      <canvas
        ref={canvas}
        className="neural-field"
        aria-hidden="true"
      />

      <button
        type="button"
        className="motion-toggle"
        onClick={toggle}
        aria-label={
          paused
            ? "Resume background motion"
            : "Pause background motion"
        }
      >
        {paused ? "▶" : "Ⅱ"}
      </button>
    </>
  );
}
