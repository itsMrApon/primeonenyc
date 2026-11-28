<script setup lang="ts">
/**
 * Line-drawn sphere orb, ported from chatcn's voice-session (canvas renderer only).
 * Each state has a target "form"; the canvas eases toward it and stops its RAF when settled.
 * `level` (0..1 getter) swells the orb while listening / speaking.
 */
export type OrbState = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "muted" | "error";

const props = withDefaults(defineProps<{ state?: OrbState; size?: number; level?: () => number }>(), {
  state: "idle",
  size: 144,
  level: () => 0
});

interface Form {
  scale: number; flow: number; stir: number; wave: number; travel: number; turn: number; breathe: number;
  ink: number; back: number; trace: number; dots: number; split: number; squash: number; shimmer: number;
}
const f = (p: Partial<Form>): Form => ({
  scale: 0.9, flow: 0, stir: 0, wave: 0, travel: 0, turn: 0, breathe: 0,
  ink: 1, back: 0.11, trace: 1, dots: 0, split: 0, squash: 0, shimmer: 0, ...p
});
const FORMS: Record<OrbState, Form> = {
  idle: f({ flow: 0.022, stir: 0.32, turn: 0.1, breathe: 0.014 }),
  connecting: f({ scale: 0.86, flow: 0.012, stir: 0.4, turn: 0.5, trace: 0.3, back: 0.08 }),
  listening: f({ flow: 0.03, stir: 0.6, wave: 0.014, travel: -0.9, turn: 0.16, breathe: 0.01 }),
  thinking: f({ scale: 0.84, flow: 0.08, stir: 1.3, turn: 1, breathe: 0.024, shimmer: 1 }),
  speaking: f({ flow: 0.026, stir: 0.7, wave: 0.02, travel: 1.3, turn: 0.22 }),
  muted: f({ scale: 0.86, ink: 0.62, back: 0.05, dots: 1 }),
  error: f({ scale: 0.86, ink: 0.55, back: 0.06, split: 1 })
};
const KEYS = Object.keys(FORMS.idle) as (keyof Form)[];
const BREATH: Partial<Record<OrbState, number>> = { idle: 4.6, listening: 3.4, thinking: 1.8 };

function withLevel(form: Form, state: OrbState, level: number): Form {
  if (state === "listening")
    return { ...form, scale: form.scale + 0.06 * level, flow: form.flow + 0.05 * level, stir: form.stir + 1.1 * level, wave: form.wave + 0.05 * level, travel: form.travel - 2.2 * level };
  if (state === "speaking")
    return { ...form, scale: form.scale + 0.08 * level, flow: form.flow + 0.03 * level, stir: form.stir + 1.4 * level, wave: form.wave + 0.065 * level, travel: form.travel + 2.6 * level };
  return form;
}

type Pt = [number, number];
const BANDS = 5;
const GLOWS = 4;
const TILT = 0.36;
const COS_T = Math.cos(TILT);
const SIN_T = Math.sin(TILT);
interface Phase { flow: number; wave: number; turn: number; breath: number; trace: number; sweep: number }
const STILL: Phase = { flow: 1.3, wave: 2.2, turn: 0.6, breath: 0, trace: 0.15, sweep: 0.4 };

function sphere(form: Form, ph: Phase, cx: number, cy: number, r: number, lines: number, samples: number) {
  const front: Pt[][][] = Array.from({ length: BANDS * GLOWS }, () => []);
  const back: Pt[][] = [];
  const radius = r * form.scale * (1 + form.breathe * Math.sin(ph.breath));
  const sx = 1 + form.squash * 0.5;
  const sy = 1 - form.squash;
  const ct = Math.cos(ph.turn);
  const st = Math.sin(ph.turn);
  for (let i = 0; i < lines; i++) {
    const lat = -Math.PI / 2 + (Math.PI * (i + 1)) / (lines + 1);
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    const start = ph.trace + i * 0.06;
    const off = (1 - (i + 0.5) / lines - (ph.sweep * 1.3 - 0.15)) / 0.18;
    const lit = 1 - form.shimmer * (1 - Math.exp(-off * off));
    const step = Math.round(lit * (GLOWS - 1));
    let line: Pt[] | null = null;
    let band = -2;
    let prev: Pt | null = null;
    let prevZ = 0;
    let prevOn = false;
    for (let j = 0; j <= samples; j++) {
      const a = (j / samples) * Math.PI * 2;
      const ux = cl * Math.cos(a);
      const uy = sl;
      const uz = cl * Math.sin(a);
      const fx = ux * ct - uz * st;
      const fz = ux * st + uz * ct;
      const vy = uy * COS_T - uz * SIN_T;
      const vz = uy * SIN_T + uz * COS_T;
      const flow =
        0.5 * Math.sin(2.3 * fx + 1.4 * uy + ph.flow) +
        0.3 * Math.sin(3.1 * uy - 1.9 * fz - ph.flow * 1.27 + 1.1) +
        0.2 * Math.sin(4.3 * fz + 2.6 * fx + ph.flow * 0.71 + 2.4);
      const dist = Math.acos(Math.min(1, Math.max(-1, vz)));
      const wave = Math.sin(dist * 8 - ph.wave) * Math.max(vz, 0);
      const give = 0.3 + 0.7 * cl;
      const rr = radius * (1 + give * (form.flow * flow + form.wave * wave));
      const lift = form.wave * wave * radius * 0.7 * give;
      const p: Pt = [cx + ux * rr * sx, cy - (vy * rr + lift) * sy];
      let on = true;
      if (form.trace < 0.985) on = ((((j / samples - start) % 1) + 1) % 1) < form.trace;
      if (prev && on && prevOn) {
        const z = (prevZ + vz) / 2;
        const next = z < 0 ? -1 : Math.min(BANDS - 1, Math.floor(z * BANDS)) * GLOWS + step;
        if (next !== band || !line) {
          line = [prev];
          if (next < 0) back.push(line);
          else front[next]!.push(line);
          band = next;
        }
        line.push(p);
      } else {
        line = null;
        band = -2;
      }
      prev = p;
      prevZ = vz;
      prevOn = on;
    }
  }
  return { front, back };
}

const approach = (c: number, t: number, rate: number, dt: number) => c + (t - c) * (1 - Math.exp(-rate * dt));

const canvas = ref<HTMLCanvasElement | null>(null);
const m = { form: { ...FORMS[props.state] }, phase: { ...STILL }, level: 0, raf: 0, last: 0, running: false };
let reduced = false;
let io: IntersectionObserver | null = null;
let visible = true;

function frame(now: number) {
  m.raf = 0;
  const el = canvas.value;
  const ctx = el?.getContext("2d");
  if (!el || !ctx) return void (m.running = false);
  const dt = m.last ? Math.min(0.05, (now - m.last) / 1000) : 1 / 60;
  m.last = now;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = el.clientWidth;
  const h = el.clientHeight;
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  if (el.width !== bw || el.height !== bh) {
    el.width = bw;
    el.height = bh;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const state = props.state;
  const raw = state === "listening" || state === "speaking" ? Math.min(1, Math.max(0, props.level() || 0)) : 0;
  let form: Form;
  let phase: Phase;
  if (reduced) {
    form = { ...withLevel(FORMS[state], state, 0.4), breathe: 0 };
    if (form.trace < 1) form.trace = 0.55;
    phase = STILL;
  } else {
    m.level = approach(m.level, raw, raw > m.level ? 16 : 5, dt);
    const target = withLevel(FORMS[state], state, m.level);
    for (const k of KEYS) m.form[k] = approach(m.form[k], target[k], k === "split" || k === "squash" ? 11 : k === "trace" ? 4 : 6, dt);
    form = m.form;
    const p = m.phase;
    p.flow += dt * form.stir;
    p.wave += dt * form.travel * 6;
    p.turn += dt * form.turn;
    p.breath += (dt * Math.PI * 2) / (BREATH[state] ?? 3.6);
    p.trace += dt * 0.42;
    p.sweep = (p.sweep + dt / 1.8) % 1;
    phase = p;
  }

  const px = Math.min(w, h);
  const cx = w / 2;
  const cy = h / 2;
  const r = (px / 2) * 0.9;
  const lines = Math.round(Math.min(22, Math.max(5, px / 10)));
  const samples = px > 120 ? 120 : px > 60 ? 84 : 56;
  const { front, back } = sphere(form, phase, cx, cy, r, lines, samples);
  const weight = Math.min(1.6, Math.max(0.9, px / 130));
  const color = getComputedStyle(el).color;

  const trace = (pts: Pt[]) => {
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]![0], pts[k]![1]);
  };
  const paint = () => {
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (form.dots > 0.5) ctx.setLineDash([0, weight * 3.2]);
    else if (form.dots > 0.01) ctx.setLineDash([weight * 6 * (1 - form.dots), weight * 3.2]);
    if (form.back > 0.005 && back.length) {
      ctx.beginPath();
      back.forEach(trace);
      ctx.globalAlpha = form.back * form.ink;
      ctx.lineWidth = weight * 0.7;
      ctx.stroke();
    }
    front.forEach((bl, band) => {
      if (!bl.length) return;
      const z = (Math.floor(band / GLOWS) + 0.5) / BANDS;
      const lit = (band % GLOWS) / (GLOWS - 1);
      ctx.beginPath();
      bl.forEach(trace);
      ctx.globalAlpha = (0.28 + 0.72 * z ** 0.8) * (0.45 + 0.55 * lit) * form.ink;
      ctx.lineWidth = weight * (0.7 + 0.55 * z) * (form.dots > 0.5 ? 1.5 : 1);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  };
  if (form.split > 0.01) {
    const gap = form.split * r * 0.12;
    for (const half of [-1, 1]) {
      ctx.save();
      ctx.translate(0, (gap / 2) * half);
      ctx.beginPath();
      ctx.rect(0, half < 0 ? 0 : cy, w, half < 0 ? cy : h - cy);
      ctx.clip();
      paint();
      ctx.restore();
    }
  } else paint();

  // Every state keeps some motion (stir / turn), so the loop only stops when hidden or reduced.
  if (!reduced && visible && !document.hidden) m.raf = requestAnimationFrame(frame);
  else {
    m.running = false;
    m.last = 0;
  }
}

function kick() {
  if (m.running) return;
  m.running = true;
  m.raf = requestAnimationFrame(frame);
}

const onVisibility = () => !document.hidden && kick();

onMounted(() => {
  reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (canvas.value) {
    io = new IntersectionObserver((e) => {
      visible = e[e.length - 1]?.isIntersecting ?? true;
      if (visible) kick();
    });
    io.observe(canvas.value);
  }
  document.addEventListener("visibilitychange", onVisibility);
  kick();
});
watch(() => props.state, kick);
onBeforeUnmount(() => {
  cancelAnimationFrame(m.raf);
  io?.disconnect();
  document.removeEventListener("visibilitychange", onVisibility);
});
</script>

<template>
  <div class="orb" :style="{ width: `${size}px`, height: `${size}px` }" :data-state="state" aria-hidden="true">
    <canvas ref="canvas" class="orb__canvas" />
  </div>
</template>

<style scoped>
.orb {
  position: relative;
  flex-shrink: 0;
  color: var(--ai-fg, currentColor);
  user-select: none;
}

.orb__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
</style>
