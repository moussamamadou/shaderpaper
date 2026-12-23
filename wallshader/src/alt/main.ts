import gsap from 'gsap';
import { ARTS } from '../arts';
import { exportStill, save as handOver } from '../app/exporter';
import { DEVICES } from '../app/devices';
import { Sound } from '../app/sound';
import { defOf, docFrom, lookOf, type Doc } from '../app/store';
import { contrast, hexToRgb, luminance, mixHex, toLinear } from '../engine/color';
import { Engine } from '../engine/engine';
import type { Palette } from '../engine/types';
import { Cut, Edge, type Box } from './cut';
import { counter, reel } from './reel';

const $ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
/** Progress through a stretch of the film, 0 to 1. */
const run = (u: number, a: number, b: number) => clamp((u - a) / (b - a));
const wrap1 = (p: number) => ((p % 1) + 1) % 1;
const body = document.body, root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;

const engine = new Engine($<HTMLCanvasElement>('#art') as unknown as HTMLCanvasElement, ARTS);
const sound = new Sound();

/* ---------- The film: everything on screen follows from one number, `u`, screens scrolled ---------- */

/** Where each part begins, in screens. The slow parts are slow on purpose: they make the twenty cuts at the end feel fast. */
const AT = { moon: 2.65, eclipse: 3.65, petals: 5.9, bloom: 6.95, step: 7.25, field: 8.1, sand: 11.45, dunes: 12.5, pair: 13.1, both: 14.1, flutes: 15.2, twenty: 16, each: 0.42 };
/** The twenty start with the ones not yet met. */
const ROLL = [...ARTS.slice(3), ...ARTS.slice(0, 3)];
const LAST = AT.twenty + AT.each * ROLL.length;
/** Loops of the artwork per screen scrolled: about three seconds of its time. */
const RATE = 0.2;

interface Shot { doc: Doc; phase: number; box: Box }
interface Scene {
  a: Shot; b?: Shot; edge: Edge; m: number; from: [number, number];
  field: string; lift: number;
  /** The picture the clock and the save button belong to, and the ink on whatever surrounds it. */
  main: Shot; ink?: string; settled: boolean;
  /** Ink for the header, where the field reaches it before the rest of the words. */
  top?: string;
}

let W = 1, H = 1;
const thin = () => W <= 820 || W < H;
const full = (): Box => ({ x: 0, y: 0, w: W, h: H, r: 0 });
const mixBox = (a: Box, b: Box, t: number): Box => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t), r: lerp(a.r, b.r, t) });
const PHONE = 1206 / 2622;
const phoneBox = (cx: number, y: number, h: number): Box => ({ x: cx - (h * PHONE) / 2, y, w: h * PHONE, h, r: h * PHONE * 0.13 });

/** Where the flower's phone stands on its field of colour. */
const stand = () => (thin() ? phoneBox(W / 2, H * 0.1, Math.min(H * 0.6, (W * 0.74) / PHONE)) : phoneBox(W * 0.73, H * 0.1, H * 0.76));

/** Where the pair's phone hangs once both screens are in place. */
const hand = () => phoneBox(thin() ? W * 0.72 : W * 0.8, thin() ? H * 0.36 : H * 0.13, thin() ? H * 0.42 : H * 0.7);

const docs = new Map<string, Doc>();
const piece = (id: string) => { let d = docs.get(id); if (!d) docs.set(id, (d = docFrom(defOf(id)))); return d; };
// Composed for what stands on them: the ribbon hangs at the right and leaves the words an empty night, the moon sits below the clock.
const opening = docFrom(defOf('ribbon'));
opening.framing.wide = { x: 0.66, y: 0, zoom: 1.12, turn: 0.86, quiet: 0 };
opening.framing.tall = { x: 0.1, y: 0.5, zoom: 0.9, turn: 0, quiet: 0 };
piece('eclipse').framing.wide.y = -0.36;
/** Where a piece has its centre on this screen, so an edge can grow out of it. */
const heart = (id: string): [number, number] => {
  const tall = W < H, p = defOf(id).poses[tall ? 'phone' : 'desktop'], f = piece(id).framing[tall ? 'tall' : 'wide'], s = Math.min(W, H) / 2;
  return [W / 2 + (p.x + f.x) * s, H / 2 - (p.y + f.y) * s];
};

const MOODS = defOf('bloom').presets;
/** One flower whose colours change while its shape and its moment stay. */
function flower(at: number): Doc {
  const i = clamp(Math.floor(at), 0, 3), t = i < 3 ? ease(run(at - i, 0.86, 1)) : 0;
  const a = MOODS[i].palette, b = MOODS[Math.min(3, i + 1)].palette;
  return { ...piece('bloom'), palette: (t ? a.map((c, k) => mixHex(c, b[k], t)) : a) as Palette };
}
const inkOn = (field: string, p: Palette) => {
  const f = luminance(field), dark = contrast(luminance(p[0]), f), light = contrast(luminance(p[4]), f);
  return Math.max(dark, light) < 4.5 ? (f > 0.18 ? '#0c0a10' : '#ffffff') : dark >= light ? p[0] : p[4];
};

/** Time that passes by itself: only before the first scroll, and under a name being pointed at. */
let drift = 0, peek: string | null = null, peekT = 0;
const START: Record<string, number> = { ribbon: 0.1, eclipse: 0.3, bloom: 0.1, dunes: 0.55 };
const phaseOf = (id: string, u: number, from: number) => (START[id] ?? 0.12) + (u - from) * RATE;
const mood = (u: number) => clamp((u - AT.field) / ((AT.sand - AT.field) / 4), 0, 3.999);

function scene(u: number): Scene {
  const F = full(), mid: [number, number] = [W / 2, H / 2];
  const base = { edge: Edge.None as Edge, m: 0, from: mid, lift: 0, settled: true };
  const ribbon = (): Shot => ({ doc: opening, phase: phaseOf('ribbon', u, 0) + drift, box: F });
  const eclipse = (): Shot => ({ doc: piece('eclipse'), phase: phaseOf('eclipse', u, AT.moon), box: F });

  if (u < AT.eclipse) {
    const a = ribbon(), m = run(u, AT.moon, AT.eclipse);
    if (!m) return { ...base, a, field: '#020817', main: a };
    // The moon is black at its centre, so opening a circle there is the eclipse beginning.
    const b = eclipse();
    return { ...base, a, b, edge: Edge.Moon, m: m ** 1.5, from: heart('eclipse'), field: '#04030c', main: m > 0.6 ? b : a, settled: m > 0.985 };
  }
  if (u < AT.sand) {
    const pal = flower(mood(u)), t = ease(run(u, AT.step, AT.field));
    const home = stand();
    const b: Shot = { doc: pal, phase: phaseOf('bloom', u, AT.petals), box: mixBox(F, home, t) };
    if (u < AT.bloom) {
      const a = eclipse(), m = run(u, AT.petals, AT.bloom);
      if (!m) return { ...base, a, field: '#04030c', main: a };
      return { ...base, a, b, edge: Edge.Petals, m: ease(m), from: heart('bloom'), field: '#04030c', main: m > 0.5 ? b : a, settled: false };
    }
    const field = pal.palette[3];
    return { ...base, a: b, field, lift: t, main: b, ink: t > 0.55 ? inkOn(field, pal.palette) : undefined, top: t > 0.03 ? inkOn(field, pal.palette) : undefined, settled: t < 0.02 || t > 0.98 };
  }
  const dunes = piece('dunes'), dp = phaseOf('dunes', u, AT.sand);
  if (u < AT.dunes) {
    const pal = flower(3.99), home = stand();
    const a: Shot = { doc: pal, phase: phaseOf('bloom', u, AT.petals), box: home }, b: Shot = { doc: dunes, phase: dp, box: F }, m = run(u, AT.sand, AT.dunes);
    return { ...base, a, b, edge: Edge.Sand, m, field: pal.palette[3], lift: 1, main: m > 0.6 ? b : a, ink: m < 0.35 ? inkOn(pal.palette[3], pal.palette) : undefined, top: m < 0.86 ? inkOn(pal.palette[3], pal.palette) : undefined, settled: m > 0.97 };
  }
  if (u < AT.twenty) {
    const t = ease(run(u, AT.pair, AT.both)), late = ease(run(u, AT.pair + 0.35, AT.both));
    const dw = thin() ? W * 1.02 : Math.min(W * 0.62, H * 0.62 * 1.6), dh = dw / 1.6;
    // The desktop runs off the left edge; the phone hangs lower, across empty field.
    const desk: Box = thin() ? { x: -W * 0.14, y: H * 0.1, w: dw, h: dh, r: 8 } : { x: -W * 0.03, y: H * 0.13, w: dw, h: dh, r: 10 };
    const field = dunes.palette[3], a: Shot = { doc: dunes, phase: dp, box: mixBox(F, desk, t) };
    if (!t) return { ...base, a, field, main: a };
    const b: Shot = { doc: dunes, phase: dp, box: { ...hand(), y: hand().y + (1 - late) * H } };
    return { ...base, a, b, m: 1, field, lift: t, main: late > 0.5 ? b : a, ink: t > 0.5 ? inkOn(field, dunes.palette) : undefined, top: t > 0.03 ? inkOn(field, dunes.palette) : undefined, settled: t > 0.98 };
  }
  const at = clamp((u - AT.twenty) / AT.each, 0, ROLL.length - 0.001), i = Math.floor(at);
  const id = peek ?? ROLL[i].id;
  const a: Shot = { doc: piece(id), phase: 0.14 + (peek ? peekT : (at - i) * AT.each * RATE * 1.6), box: F };
  return { ...base, a, field: '#0c0a10', main: a };
}

/* ---------- Drawing ---------- */

let film: Cut;
const flash = { v: 0 };
let u = 0, goal = 0, vel = 0, dirty = 3, q = 1, ms = 16, held = false;
const poke = () => { dirty = Math.max(dirty, 2); };
const dpr = () => Math.min(devicePixelRatio || 1, 2);
let now!: Scene;

/** The frame being worked on by itself, and how far it has come away from the film. */
let deskH = 0;
const solo = { on: false, t: 0, doc: null as Doc | null, phase: 0, wide: false, from: full(), box: full(), field: '#111', preset: 0 };
function soloBox(wide: boolean): Box {
  if (thin()) {
    const top = 66, area = H - top - Math.max(300, deskH + 40);
    if (!wide) return phoneBox(W / 2, top, area);
    const w = Math.min(W - 36, area * 1.6); return { x: (W - w) / 2, y: top + (area - w / 1.6) / 2, w, h: w / 1.6, r: 8 };
  }
  const room = W - Math.min(340, W * 0.27) - 110;
  if (!wide) return phoneBox(room / 2, H * 0.07, H * 0.86);
  const w = Math.min(room - 44, H * 0.86 * 1.6); return { x: 44, y: (H - w / 1.6) / 2, w, h: w / 1.6, r: 10 };
}

function paint(live: boolean) {
  const k = dpr() * (live ? q : 1);
  const draw = (slot: 0 | 1, s: Shot) => engine.draw(slot, lookOf(s.doc, s.box.w / s.box.h), s.phase, s.box.w * k, s.box.h * k, { width: s.box.w * dpr(), height: s.box.h * dpr() }, [0.2, 0.2, 0]);
  if (solo.on && solo.doc) {
    const a: Shot = { doc: solo.doc, phase: solo.phase, box: mixBox(solo.from, solo.box, solo.t) };
    draw(0, a);
    film.present({ a: a.box, edge: Edge.None, m: 0, from: [0, 0], ground: hexToRgb(solo.field), grain: [a.doc.grain, 0], flash: flash.v, lift: solo.t });
    return;
  }
  const s = now;
  draw(0, s.a);
  if (s.b) draw(1, s.b);
  film.present({ a: s.a.box, b: s.b?.box, edge: s.edge, m: s.m, from: s.from, ground: hexToRgb(s.field), grain: [s.a.doc.grain, s.b?.doc.grain ?? 0], flash: flash.v, lift: s.lift });
}

/* ---------- Words ---------- */

const beats = [...document.querySelectorAll<HTMLElement>('.beat')].map((el) => ({ el, a: +el.dataset.in!, b: +el.dataset.out!, on: false, kin: [...el.querySelectorAll<HTMLElement>('.kin')] }));
$('#mood').innerHTML = MOODS.map((m) => `<b style="color:${inkOn(m.palette[3], m.palette)}">${m.name}</b>`).join('');
const moodEls = [...document.querySelectorAll<HTMLElement>('#mood b')];
$('#list').innerHTML = ROLL.map((a) => `<li><button type="button" data-id="${a.id}"><span>${a.name}</span></button></li>`).join('');
const rows = [...document.querySelectorAll<HTMLButtonElement>('#list button')];

/** What the keyboard and screen readers can reach. `inert` would say it in one word, but it repaints everything inside. */
function reach() {
  const can = (sel: string, on: boolean) => put(`reach ${sel}`, on, () => {
    const el = $(sel), inside = 'a, button, [role=slider]';
    el.setAttribute('aria-hidden', String(!on));
    for (const c of el.matches(`${inside}, select`) ? [el] : el.querySelectorAll<HTMLElement>(inside)) c.tabIndex = on ? 0 : -1;
  });
  for (const sel of ['#mark', '#all', '#end', '#now']) can(sel, !solo.on);
  can('#yours', !solo.on && frames.length > 0);
  can('#b-index', !solo.on && body.classList.contains('index'));
  can('#solo', solo.on);
  can('[data-for=phone]', solo.on && !solo.wide);
  can('[data-for=desktop]', solo.on && solo.wide);
}

const NAMES = ROLL.map((a) => a.name), rowOf = (id: string) => ROLL.findIndex((a) => a.id === id);
const what = reel($('#what'), NAMES), title = reel($('#piece'), NAMES), when = counter($('#when'));

const seen = new Map<string, unknown>();
/** Touch the page only where something changed. */
const put = <T>(key: string, v: T, f: (v: T) => void) => { if (seen.get(key) !== v) { seen.set(key, v); f(v); } };
const toggle = (sel: string, cls: string, on: boolean) => put(sel + cls, on, () => document.querySelectorAll(sel).forEach((el) => el.classList.toggle(cls, on)));
/** Every change here is a transform, an opacity or a filter: none of them lays out or repaints. */
function words(s: Scene) {
  for (const [i, b] of beats.entries()) put('b' + i, u >= b.a && u < b.b, (on) => { b.el.classList.toggle('on', on); b.on = on; seen.delete('smear'); });
  put('mood', Math.floor(mood(u) + 0.07), (m) => moodEls.forEach((el, i) => { el.classList.toggle('now', i === m); el.classList.toggle('past', i < m); }));
  const twenty = u >= AT.twenty, id = s.main.doc.art;
  put('index', twenty, () => { body.classList.toggle('index', twenty); reach(); });
  put('loose', s.lift > 0 && !s.settled, (on) => body.classList.toggle('loose', on));
  put('art', id, () => {
    const i = rowOf(id);
    what(i); title(i);
    if (twenty) { rows.forEach((r, k) => { if ((k === i) !== r.hasAttribute('aria-current')) r.toggleAttribute('aria-current'); if (k === i) r.setAttribute('aria-current', 'true'); }); sound.detent(); }
    void readInk();
  });
  put('sec', tenths(s.main), (t) => { when(t); if (!twenty) sound.tick(); });
  put('ink', `${s.ink}${s.top}${s.field}`, () => { setInk(); void readInk(); });
  // Letters smear along the movement and draw themselves in when it ends.
  const smear = reduced ? 1 : Math.round(clamp(1 + Math.abs(vel) * 0.3, 1, 1.42) * 100) / 100;
  put('smear', smear, () => { for (const b of beats) if (b.on) for (const k of b.kin) k.style.transform = smear === 1 ? '' : `scaleX(${smear})`; });
}
const tenths = (s: { doc: Doc; phase: number }) => { const n = Math.round(defOf(s.doc.art).loop * 10); return Math.floor(wrap1(s.phase) * n) % n; };
const secondsOf = (s: { doc: Doc; phase: number }) => (tenths(s) / 10).toFixed(1);

/** Ink is white or black. On the open field it follows the field. On a picture it is measured where the words stand. */
let measured = false, measuredTop = false, measuredList = false;
const isDark = (hex: string) => luminance(hex) < 0.3;
function setInk() {
  const s = now, top = s.top ?? s.ink;
  toggle('#mark, #all, #count', 'dark', ended || (top ? isDark(top) : measuredTop));
  toggle('#now, #piece', 'dark', s.ink ? isDark(s.ink) : measured);
  toggle('#list', 'dark', measuredList);
  if (solo.doc) toggle('#close, #desk > :not(#moods)', 'dark', isDark(inkOn(solo.field, solo.doc.palette)));
}
const inkFrom = (px: Uint8Array, x0: number, x1: number, y0: number, y1: number) => {
  const v: number[] = [];
  for (let y = Math.floor(clamp(y0) * 64); y < Math.min(64, y1 * 64); y++) for (let x = Math.floor(clamp(x0) * 64); x < Math.min(64, x1 * 64); x++) {
    const i = (y * 64 + x) * 4;
    v.push(0.2126 * toLinear(px[i] / 255) + 0.7152 * toLinear(px[i + 1] / 255) + 0.0722 * toLinear(px[i + 2] / 255));
  }
  v.sort((a, b) => a - b);
  // White is preferred where the two are close, as phones do.
  const white = contrast(1, v[Math.floor(v.length * 0.92)]);
  return white > 2.8 || white * 1.35 >= contrast(0, v[Math.floor(v.length * 0.08)]);
};
let reads = 0;
async function readInk() {
  if (now.ink || solo.on) return;
  const n = ++reads, { doc, phase } = now.main;
  const px = await engine.sample(lookOf(doc, W / H), phase, W, H, [0.2, 0.2, 0]);
  if (n !== reads) return;
  measured = !inkFrom(px, 0, 0.6, thin() ? 0.7 : 0.66, 0.97);
  measuredTop = !inkFrom(px, 0, 1, 0, 0.09);
  measuredList = !inkFrom(px, 0.88, 1, 0.13, 0.82);
  setInk();
}

/* ---------- Stopping ---------- */

let rested = false, ended = false, restT = 0, keepT = 0, touched = false;
/** A clock for every screen the film can show, each laid out once and then only faded in and out. */
type Face = 'full' | 'stand' | 'hand' | 'phone' | 'desktop';
const FACES: Face[] = ['full', 'stand', 'hand', 'phone', 'desktop'];
const clocks = Object.fromEntries(FACES.map((f) => {
  const el = document.createElement('div');
  el.className = `clock${f === 'phone' || f === 'desktop' ? ' alone' : ''}`;
  el.append(document.createElement('span'), document.createElement('b'));
  $('#clocks').append(el);
  return [f, el];
})) as unknown as Record<Face, HTMLElement>;
const clockIn = (b: Box) => { const tall = b.w < b.h; return { top: tall ? 0.085 : 0.12, size: tall ? b.w * 0.27 : Math.min(b.h * 0.17, b.w * 0.12), half: tall ? 0.36 : 0.16 }; };
function setClocks() {
  const boxes: Record<Face, Box> = { full: full(), stand: stand(), hand: hand(), phone: soloBox(false), desktop: soloBox(true) };
  for (const f of FACES) { const b = boxes[f], c = clockIn(b); Object.assign(clocks[f].style, { left: `${b.x + b.w / 2}px`, top: `${b.y + b.h * c.top}px`, fontSize: `${c.size}px` }); }
}
/** The page is written to once a minute, on the minute. */
function tellTime() {
  const d = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, ''), date = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  put('time', time, () => FACES.forEach((f) => (clocks[f].lastElementChild!.textContent = time)));
  put('date', date, () => FACES.forEach((f) => (clocks[f].firstElementChild!.textContent = date)));
  setTimeout(tellTime, 60_050 - (Date.now() % 60_000));
}
let face: Face | null = null;
function showClock(f: Face | null) {
  if (f === face) return;
  if (face) clocks[face].classList.remove('on');
  if (f) clocks[f].classList.add('on');
  face = f;
}
/** Choose the clock's ink from the picture behind it, before it is shown. */
async function readClock(f: Face, s: Shot) {
  const b = s.box, c = clockIn(b);
  const px = await engine.sample(lookOf(s.doc, b.w / b.h), s.phase, b.w, b.h, [0.2, 0.2, 0]);
  const dark = !inkFrom(px, 0.5 - c.half, 0.5 + c.half, c.top, c.top + (c.size * 1.2) / b.h);
  put(`clock${f}`, dark, () => clocks[f].classList.toggle('dark', dark));
}
const faceOf = (s: Shot): Face => (s.box.w > W * 0.99 ? 'full' : u < AT.dunes ? 'stand' : 'hand');
function move() {
  clearTimeout(restT); clearTimeout(keepT);
  restT = keepT = 0;
  if (!rested) return;
  rested = false;
  showClock(null); toggle('#take', 'on', false);
}
/** The film has come to a stop. The frame on screen becomes a wallpaper, and after a moment it is remembered. */
async function rest() {
  if (rested || solo.on || ended || !touched || peek) return;
  const s = now;
  if (!s.settled) return;
  rested = true;
  const f = faceOf(s.main);
  await readClock(f, s.main);
  if (!rested) return;
  showClock(f); toggle('#take', 'on', true);
  $('#now').setAttribute('aria-label', `${defOf(s.main.doc.art).name} at ${secondsOf(s.main)} seconds`);
  sound.shutter();
  void readInk();
  if (!reduced) gsap.fromTo(flash, { v: 0.3 }, { v: 0, duration: 0.5, ease: 'power3.out', onUpdate: poke });
  keepT = window.setTimeout(() => void keep(s.main), 650);
}

/* ---------- Your frames ---------- */

interface Frame { doc: Doc; phase: number; wide: boolean; picture: HTMLCanvasElement }
const frames: Frame[] = [];
const MOST = 12;
async function keep(s: Shot): Promise<void> {
  const doc = structuredClone(s.doc), wide = s.box.w > s.box.h, phase = wrap1(s.phase);
  const far = (a: number, b: number) => Math.min(wrap1(a - b), wrap1(b - a));
  if (frames.some((f) => f.doc.art === doc.art && f.doc.palette.join() === doc.palette.join() && far(f.phase, phase) < 0.02)) return;
  const w = wide ? 800 : 440, h = Math.round(w / (wide ? 1.6 : PHONE));
  const px = await engine.readRegion(lookOf(doc, w / h), phase, { w, h }, { x: 0, y: 0, w, h }, 1, [0.2, 0.2, 0]);
  const picture = document.createElement('canvas');
  picture.width = w; picture.height = h;
  picture.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px as Uint8Array<ArrayBuffer>), w, h), 0, 0);
  const f = { doc, phase, wide, picture };
  frames.push(f);
  if (frames.length > MOST) { frames.shift(); $('#wall').firstElementChild!.remove(); }
  hang(f);
}
const WORDS = ['', 'once', 'twice', 'three times', 'four times', 'five times', 'six times', 'seven times', 'eight times', 'nine times', 'ten times', 'eleven times', 'twelve times'];
const tally = reel($('#count'), ['', ...Array.from({ length: MOST }, (_, i) => `${i + 1} ${i ? 'frames' : 'frame'}`)]);
const mini = $<HTMLCanvasElement>('#mini'), miniPen = mini.getContext('2d')!;
/** One print is added to the last page, far below the screen and only while the film stands still. */
function hang(f?: Frame) {
  const n = frames.length;
  $('#tally').textContent = n ? `You stopped ${WORDS[n]}` : 'You never stopped';
  $('#told').textContent = n ? 'Every place you paused was kept. Pick one to change its colours, nudge the moment or save it.' : 'So there is nothing here yet. Scroll back up and rest on anything you like the look of.';
  if (!f) return;
  const yours = $('#yours');
  tally(n); toggle('#yours', 'some', true); reach();
  yours.setAttribute('aria-label', `Your ${n} ${n === 1 ? 'frame' : 'frames'}`);
  const p = f.picture, k = Math.max(mini.width / p.width, mini.height / p.height);
  miniPen.drawImage(p, (mini.width - p.width * k) / 2, (mini.height - p.height * k) / 2, p.width * k, p.height * k);
  if (!reduced) mini.animate([{ transform: 'scale(2.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 700, easing: 'cubic-bezier(.16, 1, .3, 1)' });

  const b = document.createElement('button'), d = document.createElement('div'), s = document.createElement('span'), name = defOf(f.doc.art).name, sec = `${secondsOf(f)} s`;
  b.type = 'button'; b.className = `print ${f.wide ? 'wide' : 'tall'}`;
  b.setAttribute('aria-label', `Open ${name} at ${sec}`);
  d.append(p); s.append(name, Object.assign(document.createElement('i'), { textContent: sec }));
  b.append(d, s);
  b.addEventListener('click', () => open(f.doc, f.phase, f.wide, b));
  $('#wall').append(b);
}

/* ---------- One frame, on its own ---------- */

const sizesFor = (wide: boolean) => {
  const list = DEVICES.filter((d) => (wide ? ['desktop', 'wide'] : ['iphone', 'android']).includes(d.kind)).flatMap((d) => d.sizes);
  const sw = Math.round(screen.width * (devicePixelRatio || 1)), sh = Math.round(screen.height * (devicePixelRatio || 1));
  // The screen in front of the visitor comes first, when it is the kind being saved.
  return wide === sw > sh && sw * sh > 6e5 ? [{ name: 'This screen', w: sw, h: sh }, ...list.filter((s) => s.w !== sw || s.h !== sh)] : list;
};
const SIZES = { phone: sizesFor(false), desktop: sizesFor(true) };
const pick = { phone: $<HTMLSelectElement>('[data-for=phone]'), desktop: $<HTMLSelectElement>('[data-for=desktop]') };
for (const k of ['phone', 'desktop'] as const) pick[k].innerHTML = SIZES[k].map((s, i) => `<option value="${i}">${s.name}, ${s.w} × ${s.h}</option>`).join('');
const kind = () => (solo.wide ? 'desktop' : 'phone');
let back: HTMLElement | null = null, job: AbortController | null = null;
const soloName = reel($('#s-name'), NAMES), soloWhen = counter($('#s-when')), saving = reel($('#s-save'), ['Save wallpaper', 'Cancel', 'Saved to your downloads']);
const slider = $('#s-time'), thumb = $('#s-time i'), done = $('#done');
const swatches = [...document.querySelectorAll<HTMLElement>('#moods button')], shapes = [...document.querySelectorAll<HTMLElement>('#shape button')];
/** The moment changes many times a second, so it touches only the thumb and the digits. */
function dressTime() {
  const t = tenths({ doc: solo.doc!, phase: solo.phase });
  thumb.style.transform = `translateX(${(wrap1(solo.phase) * 100).toFixed(2)}%)`;
  soloWhen(t);
  poke();
}
function dress() {
  const d = solo.doc!, def = defOf(d.art);
  solo.field = d.palette[3];
  soloName(rowOf(d.art));
  swatches.forEach((b, i) => b.setAttribute('aria-pressed', String(def.presets[i].palette.join() === d.palette.join())));
  shapes.forEach((b) => b.setAttribute('aria-pressed', String(!!b.dataset.wide === solo.wide)));
  for (const k of ['phone', 'desktop'] as const) pick[k].classList.toggle('on', k === kind());
  dressTime(); setInk(); reach();
}
let soloT = 0;
/** The clock stands on the picture whenever the picture is still. */
function soloClock() {
  showClock(null); clearTimeout(soloT);
  soloT = window.setTimeout(async () => {
    if (!solo.on || !solo.doc) return;
    const sec = secondsOf({ doc: solo.doc, phase: solo.phase });
    slider.setAttribute('aria-valuenow', sec); slider.setAttribute('aria-valuetext', `${sec} of ${defOf(solo.doc.art).loop} seconds`);
    const f = kind();
    await readClock(f, { doc: solo.doc, phase: solo.phase, box: solo.box });
    if (solo.on && f === kind()) showClock(f);
  }, 260);
}
function frameSolo(first = false) {
  if (!first) solo.from = mixBox(solo.from, solo.box, solo.t);
  solo.box = soloBox(solo.wide); solo.t = 0;
  gsap.killTweensOf(solo);
  gsap.to(solo, { t: 1, duration: reduced ? 0 : 0.85, ease: 'expo.inOut', onUpdate: poke, onComplete: soloClock });
}
function open(doc: Doc, phase: number, wide: boolean, by: HTMLElement) {
  move(); back = by;
  solo.doc = structuredClone(doc); solo.phase = phase; solo.wide = wide;
  const r = by.classList.contains('print') ? by.firstElementChild!.getBoundingClientRect() : null;
  solo.from = r ? { x: r.x, y: r.y, w: r.width, h: r.height, r: 20 } : { ...now.main.box };
  solo.on = true;
  const def = defOf(doc.art);
  swatches.forEach((b, i) => { const p = def.presets[i]; b.setAttribute('aria-label', p.name); b.title = p.name; b.style.background = `linear-gradient(90deg,${p.palette.map((c, k) => `${c} ${k * 20}% ${k * 20 + 20}%`).join()})`; });
  slider.setAttribute('aria-valuemax', String(def.loop));
  saving(0);
  dress(); frameSolo(true);
  body.classList.add('solo');
  $('#close').focus({ preventScroll: true });
  reach();
}
function close() {
  if (!solo.on) return;
  job?.abort();
  gsap.killTweensOf(solo); clearTimeout(soloT);
  solo.on = false;
  body.classList.remove('solo');
  showClock(null); rested = false; toggle('#take', 'on', false);
  if (said.textContent) said.textContent = '';
  setInk(); poke();
  back?.focus({ preventScroll: true });
  reach();
  arm();
}
const said = $('#said');
$('#close').addEventListener('click', close);
$('#moods').addEventListener('click', (e) => {
  const i = swatches.indexOf((e.target as Element).closest('button')!);
  if (i < 0 || job) return;
  solo.doc!.palette = [...defOf(solo.doc!.art).presets[i].palette]; sound.lock(); dress(); soloClock();
});
$('#shape').addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button');
  if (!b || job || !!b.dataset.wide === solo.wide) return;
  solo.wide = !!b.dataset.wide; showClock(null); dress(); frameSolo();
});
const scrub = (p: number) => { if (job) return; solo.phase = p; sound.tick(); dressTime(); soloClock(); };
const grab = $('#grab');
let pull: { x: number; p: number; w: number } | null = null;
// Dragging the picture is gentle; dragging the ruler goes exactly where the finger is.
grab.addEventListener('pointerdown', (e) => { pull = { x: e.clientX, p: solo.phase, w: W / 0.6 }; grab.setPointerCapture(e.pointerId); });
slider.addEventListener('pointerdown', (e) => { const r = slider.getBoundingClientRect(); pull = { x: e.clientX, p: clamp((e.clientX - r.x) / r.width, 0, 0.9999), w: r.width }; slider.setPointerCapture(e.pointerId); scrub(pull.p); });
for (const el of [grab, slider]) {
  el.addEventListener('pointermove', (e) => { if (!pull) return; const p = pull.p + (e.clientX - pull.x) / pull.w; scrub(el === slider ? clamp(p, 0, 0.9999) : p); });
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => (pull = null));
}
slider.addEventListener('keydown', (e) => {
  const loop = defOf(solo.doc!.art).loop, by = { ArrowRight: 0.1, ArrowUp: 0.1, ArrowLeft: -0.1, ArrowDown: -0.1, PageUp: 1, PageDown: -1 }[e.key];
  if (by === undefined && e.key !== 'Home' && e.key !== 'End') return;
  e.preventDefault();
  scrub(by === undefined ? (e.key === 'Home' ? 0 : 0.9999) : solo.phase + by / loop);
});
$('#solo').addEventListener('wheel', (e) => { e.preventDefault(); scrub(solo.phase + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * 0.00025); }, { passive: false });

$('#save').addEventListener('click', async () => {
  if (job) { job.abort(); return; }
  const { w, h } = SIZES[kind()][+pick[kind()].value], d = solo.doc!, btn = $('#save');
  job = new AbortController(); held = true;
  const say = (s: string) => { if (said.textContent !== s) said.textContent = s; };
  let ok = false;
  say(''); saving(1); btn.setAttribute('aria-label', 'Cancel saving');
  try {
    const file = await exportStill(engine, lookOf(d, w / h), solo.phase, w, h, 'image/png', [0.2, 0.2, 0], (k) => { done.style.transform = `scaleX(${k.toFixed(3)})`; }, job.signal);
    ok = await handOver(file, `Wallshader-${defOf(d.art).name}-${secondsOf({ doc: d, phase: solo.phase })}s-${w}x${h}.png`);
    if (ok) { sound.shutter(); if (!reduced) gsap.fromTo(flash, { v: 0.5 }, { v: 0, duration: 0.7, ease: 'power3.out', onUpdate: poke }); }
  } catch (e) {
    say((e as Error).name === 'Error' && (e as Error).message !== 'Cancelled' ? (e as Error).message : '');
  } finally { job = null; held = false; done.style.transform = 'scaleX(.001)'; saving(ok ? 2 : 0); btn.setAttribute('aria-label', ok ? 'Saved. Save again' : 'Save wallpaper'); if (ok) setTimeout(() => { if (!job) saving(0); }, 3200); poke(); }
});

/* ---------- Running ---------- */

/** `y` is read once, when the browser reports a scroll. Asking for it every frame could force a layout. */
let lvh = 1, started = false, y = 0;
function measure() {
  const w = root.clientWidth, probe = $('#art').getBoundingClientRect().height;
  // A phone's address bar comes and goes while scrolling. That is not a new screen.
  if (w === W && Math.abs(probe - H) < 2) return;
  const keepU = u;
  W = w; H = lvh = probe;
  engine.size(W, H, dpr());
  $('#track').style.height = `${(LAST + 1) * lvh}px`;
  body.classList.toggle('thin', thin());
  deskH = $('#desk').offsetHeight;
  setClocks();
  if (started) scrollTo(0, keepU * lvh);
  if (solo.on) { solo.from = solo.box = soloBox(solo.wide); soloClock(); }
  poke();
}
const arm = () => { if (!restT && !rested && !solo.on) restT = window.setTimeout(() => { restT = 0; void rest(); }, 170); };
function read() {
  y = scrollY / lvh;
  goal = clamp(y, 0, LAST - 0.001);
  const over = y > LAST + 0.45;
  if (over !== ended) { ended = over; body.classList.toggle('ended', ended); if (ended) move(); setInk(); }
  // The header would only cross the prints further down.
  put('deep', y > LAST + 1.08, (on) => body.classList.toggle('deep', on));
}
addEventListener('scroll', () => { if (solo.on) return; touched = true; peek = null; read(); }, { passive: true });
addEventListener('resize', measure);

function jump(to: number) { scrollTo(0, to * lvh); touched = true; read(); u = goal; vel = 0; move(); poke(); if (!reduced) gsap.fromTo(flash, { v: 0.4 }, { v: 0, duration: 0.5, onUpdate: poke }); }
const go = (sel: string, f: () => void) => document.querySelectorAll(sel).forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); f(); }));
go('#mark, .again', () => jump(0));
go('#all', () => jump(AT.twenty + AT.each * 0.5));
go('#yours', () => $('#end').scrollIntoView({ behavior: 'instant' as ScrollBehavior }));
$('#take').addEventListener('click', (e) => { const m = now.main; open(m.doc, m.phase, m.box.w > m.box.h, e.currentTarget as HTMLElement); });
$('#sound').addEventListener('click', (e) => { const on = sound.toggle(), b = e.currentTarget as HTMLElement; b.textContent = on ? 'Turn sound off' : 'Turn sound on'; b.setAttribute('aria-pressed', String(on)); });

// Pointing at a name brings it to life; leaving returns to the frame that was there. The list always takes the pointer, even
// unseen, because switching that off and on would paint all of it again.
for (const [i, r] of rows.entries()) {
  const look = () => { if (peek === r.dataset.id || !body.classList.contains('index')) return; peek = r.dataset.id!; peekT = 0; move(); poke(); };
  if (!coarse) r.addEventListener('pointerenter', look);
  r.addEventListener('click', () => { if (!body.classList.contains('index')) return; const t = peekT; peek = null; jump(AT.twenty + AT.each * (i + 0.1 + Math.min(0.8, (t % 0.6)))); });
}
$('#list').addEventListener('pointerleave', () => { if (peek) { peek = null; poke(); } });

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return close();
  // The film underneath stays where it was.
  if (solo.on && ['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(e.key) && !(e.target as Element).closest('#desk, #close')) e.preventDefault();
  if (!solo.on || e.key !== 'Tab') return;
  const f = [...document.querySelectorAll<HTMLElement>('#solo :is(button, select, [role=slider])')].filter((el) => el.tabIndex >= 0), first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

let then = 0;
function tick(t: number) {
  requestAnimationFrame(tick);
  const raw = t - then, dt = Math.min(raw / 1000, 0.05);
  then = t;
  if (held || document.hidden) return;
  if (!solo.on) {
    const was = u;
    u = reduced ? goal : u + (goal - u) * (1 - Math.exp(-dt * 10));
    if (Math.abs(goal - u) < 0.0006) u = goal;
    vel += ((u - was) / Math.max(dt, 0.004) - vel) * (1 - Math.exp(-dt * 9));
    if (Math.abs(vel) < 0.004) vel = 0;
    if (u !== was) { move(); poke(); } else if (touched) arm();
    if (vel) poke();
    if (!touched && !reduced) { drift += dt / 14; poke(); }
    if (peek && !reduced) { peekT += dt / defOf(peek).loop; poke(); }
    // Nothing is drawn behind the closing page.
    if (y > LAST + 1.02) return;
  }
  if (dirty <= 0) return;
  dirty--;
  const live = dirty > 0;
  if (live && raw < 400) {
    ms += (raw - ms) * 0.1;
    if (ms > 23 && q > 0.4) { q = Math.max(0.4, q * 0.85); ms = 16; } else if (ms < 17.5 && q < 1) q = Math.min(1, q * 1.004);
  }
  now = scene(u);
  if (!solo.on) words(now);
  paint(live);
}

/** Prepare the pictures in the order they will be met. */
async function warm() {
  for (const id of ['eclipse', 'bloom', 'dunes', ...ROLL.map((a) => a.id)]) {
    const p = engine.piece(id);
    if (p.ready) continue;
    await new Promise((r) => setTimeout(r, 140));
    while (held) await new Promise((r) => setTimeout(r, 300));
    await p.compile(engine.renderer, engine.live[0]).catch((e) => console.warn(`Could not prepare ${id}`, e));
  }
}

async function boot() {
  history.scrollRestoration = 'manual';
  reach();
  try { await engine.init(new URLSearchParams(location.search).has('gl')); } catch (e) {
    console.error(e);
    body.innerHTML = '<p class="stop">This browser cannot draw Wallshader. It needs WebGPU or WebGL 2, so try a current version of Chrome, Edge, Safari or Firefox.</p>';
    return;
  }
  film = new Cut(engine);
  // Lettering is measured once, in its own typeface, so nothing shifts when the font arrives.
  await Promise.race([document.fonts.load('560 20px "Mona Sans Variable"', 'Wallshader'), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
  tellTime();
  measure(); started = true; read(); u = goal;
  hang();
  now = scene(u); words(now); setInk();
  paint(false);
  requestAnimationFrame((t) => { then = t; body.classList.remove('boot'); requestAnimationFrame(tick); void warm(); });
}
void boot();
