import { useEffect, useRef, useState } from "react";
import type { SeasonalParticlePlacement, SeasonalTheme } from "../../../shared/seasonalTheme";
import "./SeasonalCanvas.css";

type Draw = "dot" | "flake" | "sparkle" | "heart" | "leaf" | "petal" | "bat" | "drop" | "egg" | "clover" | "balloon" | "confetti" | "star" | "streak" | "bubble" | "firefly" | "plus";
type Range = readonly [number, number];
/** How one kind of particle looks and moves. */
interface ShapeSpec {
  draw: Draw;
  /** Where it travels: fall, rise, cross the screen, or wander in place. */
  dir: "down" | "up" | "side" | "drift";
  speed: Range; size: Range; alpha: Range;
  vx?: Range; sway?: number; spin?: number; twinkle?: boolean;
}
interface Particle {
  s: ShapeSpec; x: number; y: number; vx: number; vy: number; size: number; alpha: number; color: string; phase: number; rot: number; spin: number;
}
/** A theme is just a palette, a particle count (on 1920x1080) and the shapes cycled through. */
interface ThemeSpec { count: number; shapes: readonly ShapeSpec[]; palette: readonly string[] }

const shape = (draw: Draw, dir: ShapeSpec["dir"], speed: Range, size: Range, alpha: Range, extra: Partial<ShapeSpec> = {}): ShapeSpec => ({ draw, dir, speed, size, alpha, ...extra });
const DOT = shape("dot", "down", [22, 48], [1.2, 3.2], [0.3, 0.75]);
const FLAKE = shape("flake", "down", [16, 36], [3, 6], [0.35, 0.7], { spin: 0.5 });
const SPARKLE = shape("sparkle", "down", [12, 30], [2, 4.5], [0.4, 0.85], { spin: 0.6, twinkle: true });
const HEART = shape("heart", "up", [14, 30], [7, 15], [0.22, 0.45]);
const LEAF = shape("leaf", "down", [18, 38], [5, 9], [0.3, 0.55], { spin: 1.2 });
const PETAL = shape("petal", "down", [14, 30], [3.5, 6.5], [0.35, 0.6], { spin: 1 });
const BAT = shape("bat", "side", [28, 55], [7, 11], [0.3, 0.5], { sway: 3 });
const DROP = shape("drop", "down", [380, 520], [8, 15], [0.14, 0.3], { vx: [-70, -45], sway: 0 });
const EGG = shape("egg", "down", [14, 28], [6, 10], [0.35, 0.55], { spin: 0.4 });
const CLOVER = shape("clover", "down", [16, 32], [4, 7], [0.35, 0.6], { spin: 0.8 });
const BALLOON = shape("balloon", "up", [18, 36], [9, 14], [0.3, 0.5]);
const CONFETTI = shape("confetti", "down", [20, 45], [2.5, 4], [0.45, 0.8], { spin: 3 });
const CONFETTI_UP = { ...CONFETTI, dir: "up" } as ShapeSpec;
const STAR = shape("star", "drift", [0, 2], [0.6, 1.8], [0.3, 0.9], { vx: [-1.5, 1.5], sway: 0, twinkle: true });
const STREAK = shape("streak", "side", [320, 520], [18, 40], [0.12, 0.28], { vx: [320, 520], sway: 0 });
const BUBBLE = shape("bubble", "up", [14, 32], [3, 9], [0.2, 0.4]);
const FIREFLY = shape("firefly", "drift", [0, 6], [1.5, 3], [0.35, 0.8], { vx: [-7, 7], sway: 5, twinkle: true });
const PLUS = shape("plus", "down", [10, 24], [2, 4], [0.4, 0.85], { twinkle: true, spin: 0.3 });

const THEMES: Record<SeasonalTheme, ThemeSpec> = {
  christmas: { count: 60, shapes: [DOT], palette: ["255,255,255"] },
  newyear: { count: 46, shapes: [SPARKLE], palette: ["245,197,66", "224,230,238", "255,226,140"] },
  valentines: { count: 16, shapes: [HEART], palette: ["255,125,160", "240,70,100", "255,160,185"] },
  halloween: { count: 18, shapes: [LEAF, LEAF, LEAF, LEAF, BAT], palette: ["236,126,32", "200,90,20", "140,90,190"] },
  easter: { count: 22, shapes: [EGG, PETAL, PETAL], palette: ["255,190,210", "190,225,255", "200,240,200", "255,240,170", "225,200,250"] },
  stpatricks: { count: 22, shapes: [CLOVER], palette: ["60,170,90", "100,200,110", "40,140,80"] },
  aprilfools: { count: 44, shapes: [CONFETTI, CONFETTI, CONFETTI, CONFETTI_UP], palette: ["255,95,130", "80,190,255", "255,210,70", "130,225,130", "190,130,255"] },
  earthday: { count: 22, shapes: [LEAF], palette: ["70,170,90", "110,200,120", "50,140,100", "130,190,70"] },
  starwars: { count: 56, shapes: [STAR, STAR, STAR, STAR, STAR, STREAK], palette: ["255,255,255", "190,215,255", "255,235,170"] },
  pride: { count: 44, shapes: [CONFETTI], palette: ["228,3,3", "255,140,0", "255,237,0", "0,128,38", "36,64,142", "115,41,130"] },
  childrensday: { count: 18, shapes: [BALLOON, BALLOON, CONFETTI], palette: ["255,95,110", "80,175,255", "255,210,70", "120,215,130", "190,130,255"] },
  party: { count: 44, shapes: [CONFETTI, CONFETTI, CONFETTI, BALLOON], palette: ["255,95,130", "80,190,255", "255,210,70", "130,225,130", "190,130,255"] },
  winter: { count: 36, shapes: [FLAKE], palette: ["235,245,255", "200,225,255"] },
  spring: { count: 28, shapes: [PETAL], palette: ["255,183,205", "255,215,225", "255,255,255"] },
  summer: { count: 26, shapes: [FIREFLY], palette: ["255,236,130", "210,240,120"] },
  autumn: { count: 24, shapes: [LEAF], palette: ["220,100,30", "190,60,30", "235,170,50", "150,100,50"] },
  rain: { count: 70, shapes: [DROP], palette: ["170,200,235"] },
  space: { count: 70, shapes: [STAR], palette: ["255,255,255", "190,210,255", "225,200,255"] },
  ocean: { count: 24, shapes: [BUBBLE], palette: ["170,225,255", "140,210,240", "210,240,255"] },
  retro: { count: 32, shapes: [PLUS], palette: ["255,70,200", "70,225,255", "170,110,255"] },
};

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const between = ([min, max]: Range) => rand(min, max);

function create(spec: ThemeSpec, width: number, height: number, initial: boolean, index: number, scale: number): Particle {
  const s = spec.shapes[index % spec.shapes.length];
  const speed = between(s.speed) * scale;
  const p: Particle = {
    s, x: rand(0, width), y: rand(0, height), vx: (s.vx ? between(s.vx) : rand(-6, 6)) * scale, vy: 0,
    size: between(s.size) * scale, alpha: between(s.alpha), color: spec.palette[Math.floor(Math.random() * spec.palette.length)],
    phase: rand(0, 6.28), rot: rand(0, 6.28), spin: s.spin ? rand(-s.spin, s.spin) : 0,
  };
  if (s.dir === "down") { p.vy = speed; if (!initial) p.y = rand(-20, -4); }
  else if (s.dir === "up") { p.vy = -speed; if (!initial) p.y = height + rand(10, 40); }
  else if (s.dir === "side") { p.vy = rand(-6, 6) * scale; p.y = rand(height * 0.08, height * 0.6); if (!initial) p.x = -50; }
  else p.vy = rand(-1, 1) * Math.max(speed, 1);
  return p;
}

/** The top bar is a thin strip: fewer, smaller and slower particles. */
const TOPBAR_SCALE = 0.6;

function particleCount(spec: ThemeSpec, width: number, height: number, placement: SeasonalParticlePlacement) {
  if (placement === "topbar") return Math.min(22, Math.max(5, Math.round(spec.count * 0.3 * Math.min(1.5, width / 1920))));
  const scale = Math.min(1.5, Math.max(0.45, (width * height) / (1920 * 1080)));
  return Math.max(6, Math.round(spec.count * scale));
}

function draw(ctx: CanvasRenderingContext2D, p: Particle, time: number) {
  const { size: s } = p;
  const color = `rgba(${p.color},${p.alpha})`;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  if (p.s.twinkle) ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(time * 1.6 + p.phase));
  ctx.beginPath();
  switch (p.s.draw) {
    case "dot": case "star":
      ctx.arc(0, 0, s, 0, 6.2832); ctx.fill(); break;
    case "firefly":
      ctx.globalAlpha *= 0.3; ctx.arc(0, 0, s * 3, 0, 6.2832); ctx.fill();
      ctx.globalAlpha /= 0.3; ctx.beginPath(); ctx.arc(0, 0, s, 0, 6.2832); ctx.fill(); break;
    case "flake":
      ctx.rotate(p.rot); ctx.lineWidth = 0.9; ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) { ctx.moveTo(-s, 0); ctx.lineTo(s, 0); ctx.rotate(1.0472); }
      ctx.stroke(); break;
    case "sparkle":
      ctx.rotate(p.rot);
      ctx.moveTo(0, -s * 1.6); ctx.quadraticCurveTo(0, 0, s * 1.6, 0); ctx.quadraticCurveTo(0, 0, 0, s * 1.6);
      ctx.quadraticCurveTo(0, 0, -s * 1.6, 0); ctx.quadraticCurveTo(0, 0, 0, -s * 1.6); ctx.fill(); break;
    case "plus":
      ctx.rotate(p.rot); ctx.lineWidth = 1.2; ctx.lineCap = "round";
      ctx.moveTo(-s * 1.4, 0); ctx.lineTo(s * 1.4, 0); ctx.moveTo(0, -s * 1.4); ctx.lineTo(0, s * 1.4); ctx.stroke(); break;
    case "heart":
      ctx.rotate(Math.sin(time * 0.7 + p.phase) * 0.25);
      ctx.moveTo(0, s * 0.35); ctx.bezierCurveTo(-s * 0.9, -s * 0.25, -s * 0.5, -s * 0.9, 0, -s * 0.4);
      ctx.bezierCurveTo(s * 0.5, -s * 0.9, s * 0.9, -s * 0.25, 0, s * 0.35); ctx.fill(); break;
    case "leaf":
      ctx.rotate(p.rot);
      ctx.moveTo(0, -s); ctx.quadraticCurveTo(s * 0.8, -s * 0.2, 0, s); ctx.quadraticCurveTo(-s * 0.8, -s * 0.2, 0, -s); ctx.fill(); break;
    case "petal":
      ctx.rotate(p.rot); ctx.ellipse(0, 0, s * 0.55, s, 0, 0, 6.2832); ctx.fill(); break;
    case "egg":
      ctx.rotate(Math.sin(time * 0.6 + p.phase) * 0.3);
      ctx.ellipse(0, 0, s * 0.72, s, 0, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-s * 0.7, s * 0.1); ctx.lineTo(s * 0.7, s * 0.1); ctx.stroke(); break;
    case "clover":
      ctx.rotate(p.rot);
      for (let i = 0; i < 4; i++) { ctx.moveTo(0, 0); ctx.arc(Math.cos(i * 1.5708) * s * 0.55, Math.sin(i * 1.5708) * s * 0.55, s * 0.55, 0, 6.2832); }
      ctx.fill(); break;
    case "balloon":
      ctx.rotate(Math.sin(time * 0.8 + p.phase) * 0.12);
      ctx.ellipse(0, 0, s * 0.72, s, 0, 0, 6.2832); ctx.fill();
      ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(0, s); ctx.quadraticCurveTo(s * 0.3, s * 1.4, 0, s * 1.9); ctx.stroke(); break;
    case "confetti":
      ctx.rotate(p.rot + time * p.spin * 0.3); ctx.fillRect(-s, -s / 2, s * 2, s); break;
    case "bat": {
      const flap = Math.sin(time * 9 + p.phase) * s * 0.45;
      ctx.moveTo(0, -s * 0.15); ctx.quadraticCurveTo(-s * 0.7, -s * 0.9 - flap, -s * 1.5, -s * 0.2 - flap);
      ctx.quadraticCurveTo(-s * 1.1, 0, -s * 0.8, s * 0.1); ctx.quadraticCurveTo(-s * 0.4, -s * 0.05, 0, s * 0.45);
      ctx.quadraticCurveTo(s * 0.4, -s * 0.05, s * 0.8, s * 0.1); ctx.quadraticCurveTo(s * 1.1, 0, s * 1.5, -s * 0.2 - flap);
      ctx.quadraticCurveTo(s * 0.7, -s * 0.9 - flap, 0, -s * 0.15); ctx.fill(); break;
    }
    case "drop":
      ctx.lineWidth = 1; ctx.lineCap = "round"; ctx.moveTo(0, 0); ctx.lineTo(p.vx * 0.03, -s); ctx.stroke(); break;
    case "streak":
      ctx.lineWidth = 1; ctx.lineCap = "round"; ctx.moveTo(0, 0); ctx.lineTo(-s, 0); ctx.stroke(); break;
    case "bubble":
      ctx.lineWidth = 1; ctx.arc(0, 0, s, 0, 6.2832); ctx.stroke();
      ctx.beginPath(); ctx.arc(-s * 0.35, -s * 0.35, s * 0.18, 0, 6.2832); ctx.fill(); break;
  }
  ctx.restore();
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function isFullscreen() {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(document.fullscreenElement ?? doc.webkitFullscreenElement);
}

function useFullscreen() {
  const [fullscreen, setFullscreen] = useState(isFullscreen);
  useEffect(() => {
    const update = () => setFullscreen(isFullscreen());
    document.addEventListener("fullscreenchange", update);
    document.addEventListener("webkitfullscreenchange", update);
    return () => {
      document.removeEventListener("fullscreenchange", update);
      document.removeEventListener("webkitfullscreenchange", update);
    };
  }, []);
  return fullscreen;
}

export default function SeasonalCanvas({ theme, placement }: { theme: SeasonalTheme; placement: SeasonalParticlePlacement }) {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const fullscreen = useFullscreen();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const enabled = !reducedMotion && !fullscreen;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!enabled || !canvas || !ctx) return;
    const spec = THEMES[theme];
    const host = placement === "topbar" ? canvas.parentElement : null;
    const scale = placement === "topbar" ? TOPBAR_SCALE : 1;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];
    let frame = 0;
    let last = 0;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      width = host ? host.clientWidth : window.innerWidth;
      height = host ? host.clientHeight : window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const target = particleCount(spec, width, height, placement);
      while (particles.length < target) particles.push(create(spec, width, height, true, particles.length, scale));
      particles.length = Math.min(particles.length, target);
    };

    const step = (time: number) => {
      frame = requestAnimationFrame(step);
      const dt = Math.min(0.05, (time - last) / 1000);
      last = time;
      const seconds = time / 1000;
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += (p.vx + Math.sin(seconds * 0.8 + p.phase) * (p.s.sway ?? 8)) * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        if (p.y > height + 40 || p.y < -80 || p.x > width + 80 || p.x < -80) {
          particles[i] = create(spec, width, height, false, i, scale);
          continue;
        }
        draw(ctx, p, seconds);
      }
    };

    const start = () => {
      if (frame || document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(step);
    };
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    resize();
    start();
    const observer = host ? new ResizeObserver(resize) : null;
    if (host) observer?.observe(host);
    else window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    if (placement === "screen") document.documentElement.dataset.seasonalEffect = theme;
    return () => {
      stop();
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
      if (placement === "screen") delete document.documentElement.dataset.seasonalEffect;
    };
  }, [enabled, theme, placement]);

  if (!enabled) return null;
  return <canvas ref={canvasRef} className={`seasonal-canvas seasonal-canvas--${placement}`} aria-hidden="true" />;
}
