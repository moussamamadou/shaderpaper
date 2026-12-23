import { NodeMaterial, QuadMesh, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { Fn, abs, atan, clamp, cos, exp, float, floor, fract, length, max, min, mix, pow, sin, smoothstep, step, texture, uniform, uv, vec2, vec4, select, type N } from '../engine/tsl';
import { hash21, linearToSrgb, luma } from '../engine/lib';
import type { Engine } from '../engine/engine';

export interface Box { x: number; y: number; w: number; h: number; r: number }
/** How the next picture arrives. Each edge belongs to one of the two artworks it joins. */
export const enum Edge { None = 0, Moon = 1, Petals = 2, Sand = 3, Flutes = 4 }

export interface Sheet {
  a: Box; b?: Box;
  edge: Edge;
  /** 0 = only A, 1 = all of B. */
  m: number;
  /** Where the edge grows from, in CSS pixels. */
  from: [number, number];
  ground: [number, number, number];
  grain: [number, number];
  /** Light of the shutter, and how far the pictures stand off the field. */
  flash: number; lift: number;
}

/** Same finish as the studio's live view: grain and dither at final resolution. */
const finish = (lin: N, pixel: N, grain: N, cell: N): N => {
  const srgb = linearToSrgb(lin).toVar();
  const g1 = hash21(floor(pixel.div(cell)).add(3.7)), g2 = hash21(floor(pixel.div(cell)).add(vec2(41.3, 17.9)));
  const l = luma(srgb);
  srgb.addAssign(g1.add(g2).sub(1).mul(grain).mul(0.12).mul(smoothstep(0, 0.25, l).mul(float(1).sub(smoothstep(0.7, 1.05, l).mul(0.6))).add(0.12)));
  return clamp(srgb.add(hash21(pixel.add(0.5)).add(hash21(pixel.add(vec2(113.5, 71.5)))).sub(1).div(255)), 0, 1);
};

/** Lays one or two live pictures on a flat field, joined by an edge taken from the artwork itself. */
export class Cut {
  private u = {
    res: uniform(new Vector2(1, 1)), px: uniform(1), cell: uniform(1),
    a: uniform(new Vector4()), b: uniform(new Vector4()), r: uniform(new Vector2()),
    edge: uniform(0), m: uniform(0), from: uniform(new Vector2()), far: uniform(1),
    ground: uniform(new Vector3()), grain: uniform(new Vector2()), flash: uniform(0), lift: uniform(0),
  };
  private ta: N; private tb: N;
  private quad: QuadMesh;

  constructor(private engine: Engine) {
    const u = this.u;
    this.ta = texture(engine.live[0].texture); this.tb = texture(engine.live[1].texture);
    const box = (px: N, r: N, rad: N) => {
      const q = abs(px.sub(r.xy.add(r.zw.mul(0.5)))).sub(r.zw.mul(0.5)).add(rad);
      return length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(rad);
    };
    const mat = new NodeMaterial();
    mat.depthTest = mat.depthWrite = false;
    mat.fragmentNode = Fn(() => {
      const px = uv().mul(u.res).toVar();
      const v = px.sub(u.from), d = length(v).toVar(), a = atan(v.y, v.x).toVar();
      const is = (n: number) => step(abs(u.edge.sub(n)), 0.5);

      // Distance to the edge in pixels, positive where the next picture shows.
      const moon = u.m.mul(u.far).sub(d);
      // Two rings of petals, the inner one turned half a petal, opening a little ahead of the outer.
      const ring = (k: N, turn: N) => k.mul(u.far).mul(pow(abs(cos(a.mul(4).add(turn))), 0.55).mul(0.5).add(0.5)).mul(2).sub(d);
      const petals = max(ring(u.m, u.m.mul(1.4)), ring(u.m.mul(0.86), u.m.mul(1.4).add(Math.PI / 2)));
      // Crests pinch to a point and lean, as slip faces do.
      const x = px.x.div(u.res.y);
      const crest = (f: number, o: number, drift: N) => { const s = abs(sin(x.mul(f).add(o).add(drift))); return float(1).sub(s).mul(float(1).sub(s)); };
      const dune = crest(1.25, 0.7, u.m.mul(0.9)).mul(0.3).add(crest(2.3, 2.1, u.m.mul(-0.6)).mul(0.1));
      const sand = px.y.sub(u.res.y.mul(float(1.02).sub(u.m.mul(1.04)).sub(dune.mul(sin(u.m.mul(Math.PI)).mul(0.9).add(0.1).mul(step(0.0001, u.m))))));
      const n = float(11), col = floor(px.x.div(u.res.x).mul(n));
      const wait = abs(col.sub(5)).div(5).mul(0.45);
      const flutes = clamp(u.m.sub(wait).div(0.55), 0, 1).sub(fract(px.x.div(u.res.x).mul(n))).mul(u.res.x.div(n));

      const e = select(u.edge.lessThan(0.5), float(1e4).mul(u.m.sub(0.5)), moon.mul(is(1)).add(petals.mul(is(2))).add(sand.mul(is(3))).add(flutes.mul(is(4)))).toVar();
      const moving = step(0.5, u.edge).mul(step(0.0005, u.m)).mul(step(u.m, 0.9995));

      const da = box(px, u.a, u.r.x).toVar(), db = box(px, u.b, u.r.y).toVar();
      const shade = (q: N, dist: N) => exp(max(q, 0).div(u.px.mul(dist)).negate());
      const out = u.ground.toVar();
      out.mulAssign(float(1).sub(shade(box(px.sub(vec2(0, u.px.mul(14))), u.a, u.r.x), 34).mul(0.3).mul(u.lift)));
      const light = (c: N) => c.add(u.flash.mul(c.mul(0.9).add(0.03)));
      const pa = finish(light(this.ta.sample(clamp(px.sub(u.a.xy).div(u.a.zw), 0, 1)).rgb), px, u.grain.x, u.cell);
      out.assign(mix(out, pa, clamp(float(0.5).sub(da), 0, 1)));

      // The arriving picture is in front, so it throws a shadow on the one it covers.
      const show = smoothstep(-0.7, 0.7, e).toVar();
      out.mulAssign(float(1).sub(shade(e.negate(), 46).mul(0.55).mul(moving)));
      out.mulAssign(float(1).sub(shade(box(px.sub(vec2(0, u.px.mul(14))), u.b, u.r.y), 34).mul(0.32).mul(u.lift).mul(float(1).sub(step(0.5, u.edge))).mul(show)));
      const pb = finish(light(this.tb.sample(clamp(px.sub(u.b.xy).div(u.b.zw), 0, 1)).rgb), px, u.grain.y, u.cell);
      return vec4(mix(out, pb, clamp(float(0.5).sub(db), 0, 1).mul(show)), 1);
    })();
    this.quad = new QuadMesh(mat);
  }

  present(s: Sheet) {
    const u = this.u, r = this.engine.renderer, dpr = r.getPixelRatio(), size = r.getSize(new Vector2());
    const W = size.x * dpr, H = size.y * dpr, [fx, fy] = [s.from[0] * dpr, s.from[1] * dpr];
    u.res.value.set(W, H); u.px.value = dpr; u.cell.value = Math.max(1, dpr * 0.75);
    const put = (v: any, b: Box) => v.value.set(b.x * dpr, b.y * dpr, b.w * dpr, b.h * dpr);
    put(u.a, s.a); put(u.b, s.b ?? { x: -9, y: -9, w: 1, h: 1, r: 0 });
    u.r.value.set(s.a.r * dpr, (s.b?.r ?? 0) * dpr);
    u.edge.value = s.edge; u.m.value = s.b ? s.m : 0;
    u.from.value.set(fx, fy);
    u.far.value = Math.hypot(Math.max(fx, W - fx), Math.max(fy, H - fy)) * 1.02;
    u.ground.value.set(...s.ground); u.grain.value.set(...s.grain);
    u.flash.value = s.flash; u.lift.value = s.lift;
    this.ta.value = this.engine.live[0].texture; this.tb.value = this.engine.live[1].texture;
    r.setRenderTarget(null);
    this.quad.render(r);
  }
}
