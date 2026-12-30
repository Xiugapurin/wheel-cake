import * as THREE from 'three';
import { CameraRig } from '../core/camera.js';
import { LAYOUT } from '../layout.js';
import { FLAVORS, GRILL } from '../config.js';

const DEG = Math.PI / 180;
const FOV = 42;
const ACROSS = 32;                 // least angle seen across the screen; on a tall one FOV alone would push the camera up through the awning
const EL_LOW = 18 * DEG;
const PAD = 0.012;                 // worktop shown past the edge of what is framed (m)
const TAGS = 0.06;                 // the name tags stand up this far behind the last row of tubs, as seen from the front

const P = LAYOUT.pans, T = LAYOUT.tray;
const area = (x, y, z, w, d, el) => ({ at: new THREE.Vector3(x, y, z), w, d, el });
// All the tubs there are: the whole extra column once one flavour of it has been bought.
const tubs = (more) => {
  const c = P.centers.filter((_, i) => more || !FLAVORS[i].buy);
  const [[px, pw], [pz, pd]] = [0, 1].map((k) => { const v = c.map((p) => p[k]), lo = Math.min(...v), hi = Math.max(...v); return [(lo + hi) / 2, hi - lo]; });
  return area(px, P.rimY, pz - TAGS / 2, pw + P.w, pd + P.d + TAGS, 62);
};
export const STATIONS = {
  tubs: tubs(false),
  grill: area(...GRILL.center, GRILL.plateW, GRILL.plateD, 58),
  plate: area(...T.center, T.w, T.d, 58),
};

// Moves between fixed stations instead of orbiting the stall. Each view is fitted into `stage`,
// the part of the screen the buttons leave free, whatever the screen's shape.
export class StationRig extends CameraRig {
  constructor(camera, dom, stage, opts) {
    super(camera, dom, opts);
    this.stage = stage;
    this.D_MIN = 0.15;
    this._cam = camera.clone();
    this.resize();
    this.show('grill');
    this.update(0);
  }

  setTubs(owned) {
    const was = STATIONS.tubs;
    STATIONS.tubs = tubs(owned.some((f) => f.buy));
    if (this.framed === was) this.show('tubs');
  }
  show(name) { this.station = name; this._frame(STATIONS[name]); }
  focus(target, dist, elDeg, az, size) { this._frame({ at: target, ...size, el: elDeg }); }
  unfocus(next = this.station) { this.show(next); }
  reset() { this._frame(this.framed); }
  resize() {
    const aspect = window.innerWidth / window.innerHeight;
    this.camera.fov = Math.max(FOV, 2 * Math.atan(Math.tan(ACROSS / 2 * DEG) / aspect) / DEG);
    this.camera.aspect = aspect; this.camera.updateProjectionMatrix();
    if (this.framed) this.reset();
  }

  // The view from `v.el`, or from lower down where the awning is in the way of standing far enough back.
  _frame(v) {
    this.framed = v;
    for (let el = v.el; !this._fit(v, el * DEG) && el > EL_LOW / DEG + 3; el -= 3);
    this.goal = { ...this.focusHome };
    // The short way round, however often the view has been turned.
    this.cur.az -= 2 * Math.PI * Math.round(this.cur.az / (2 * Math.PI));
  }
  _under(el) { return (this.ceiling - this.focusTarget.y) / Math.sin(el); }
  _fit(v, el) {
    const free = this.stage.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
    const cam = this._cam, s = Math.sin(el), c = Math.cos(el), to = v.at.clone(), p = new THREE.Vector3();
    cam.fov = this.camera.fov; cam.aspect = this.camera.aspect; cam.updateProjectionMatrix();
    let dist = 1;
    for (let n = 0; n < 16; n++) {
      cam.position.set(to.x, to.y + dist * s, to.z + dist * c);
      cam.up.set(0, c, -s); cam.lookAt(to); cam.updateMatrixWorld();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const i of [-1, 1]) for (const j of [-1, 1]) {
        p.set(v.at.x + i * (v.w / 2 + PAD), v.at.y, v.at.z + j * (v.d / 2 + PAD)).project(cam);
        const x = (p.x + 1) / 2 * W, y = (1 - p.y) / 2 * H;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const perPx = 2 * dist * Math.tan(cam.fov / 2 * DEG) / H;
      to.x += ((x0 + x1) / 2 - (free.left + free.right) / 2) * perPx;
      to.z += ((y0 + y1) / 2 - (free.top + free.bottom) / 2) * perPx / s;
      dist *= Math.max((x1 - x0) / free.width, (y1 - y0) / free.height);
    }
    this.focusTarget = to;
    this.focusHome = { az: 0, el, dist };
    return dist < this._under(el);
  }

  _clamp() {
    super._clamp();
    const g = this.goal, h = this.focusHome;
    if (!h) return;
    g.el = Math.max(g.el, EL_LOW);
    g.dist = THREE.MathUtils.clamp(g.dist, h.dist * 0.5, Math.max(h.dist * 0.5, Math.min(h.dist * 1.6, this._under(g.el))));
  }

  update(dt) {
    if (this.focusTarget) this.focusPos.lerp(this.focusTarget, dt === 0 ? 1 : 1 - Math.exp(-dt * 7));
    super.update(dt);
  }
}
