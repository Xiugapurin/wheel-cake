import * as THREE from 'three';

const DEG = Math.PI / 180;

// Orbit rig around the grill. Elevation runs from horizontal (EL_MIN) to straight
// down (EL_MAX). The reachable distance shrinks as the camera climbs so that it
// always stays underneath the awning instead of clipping through it.
export class CameraRig {
  constructor(camera, dom, opts = {}) {
    this.camera = camera;
    this.dom = dom;
    this.nearTarget = opts.nearTarget ?? new THREE.Vector3(0, 0.95, 0);
    this.farTarget = opts.farTarget ?? new THREE.Vector3(0, 1.15, 0);
    this.ceiling = opts.ceiling ?? 1.95;
    this.EL_MIN = 1.5 * DEG;
    this.EL_MAX = 89.9 * DEG;
    this.D_MIN = 0.32;
    this.D_MAX = 5.2;
    this.home = { az: 0, el: 33 * DEG, dist: 1.65 };
    this.goal = { ...this.home };
    this.cur = { az: 0.5, el: 18 * DEG, dist: 3.4 };
    this.pan = new THREE.Vector3();
    this.panGoal = new THREE.Vector3();
    this.panMin = opts.panMin ?? new THREE.Vector3(-0.7, 0, -0.3);
    this.panMax = opts.panMax ?? new THREE.Vector3(0.6, 0, 0.3);
    this.focusTarget = null; this.focusPos = new THREE.Vector3(); this.focusK = 0; this.saved = null;
    this.guest = null; this.guestK = 0; this.guestAt = new THREE.Vector3(); this.guestTo = new THREE.Vector3(); this._look = new THREE.Vector3();
    this.keys = new Set();
    this.dragging = false;
    this.enabled = true;
    this._bind();
    this.update(0);
  }

  _bind() {
    const dom = this.dom;
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey) return;
      if (e.key.startsWith('Arrow') || ['+', '=', '-', '_'].includes(e.key)) e.preventDefault();
      this.keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
      if (e.key === 'r' || e.key === 'R') this.reset();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
    window.addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey) this.goal.dist *= Math.exp(e.deltaY * 0.01);
      else this.goal.dist *= Math.exp(e.deltaY * 0.0012);
      this._clamp();
    }, { passive: false });
  }

  // Called by the input layer when a drag should orbit the camera.
  startDrag(x, y) { this.dragging = true; this._lx = x; this._ly = y; }
  moveDrag(x, y) {
    if (!this.dragging) return;
    const dx = x - this._lx, dy = y - this._ly;
    this._lx = x; this._ly = y;
    this.goal.az -= dx * 0.0055;
    this.goal.el += dy * 0.0055;
    this._clamp();
  }
  endDrag() { this.dragging = false; }
  zoom(k) { this.goal.dist *= k; this._clamp(); }

  // Temporarily look at something else (a filling pan) from close up.
  focus(target, dist, elDeg, az = 0) {
    if (!this.focusTarget) { this.saved = { ...this.goal }; this.savedPan = this.panGoal.clone(); }
    this.panGoal.set(0, 0, 0);
    this.focusTarget = target; this.focusPos.copy(target);
    this.goal = { az, el: elDeg * DEG, dist };
    this.focusHome = { ...this.goal };
  }
  get restPose() { return this.focusTarget ? this.focusHome : this.home; }
  reset() { this.goal = { ...this.restPose }; this.panGoal.set(0, 0, 0); }
  // Whether the view has been moved away from its rest pose.
  get turned() {
    const g = this.goal, h = this.restPose;
    return Math.abs(g.az - h.az) > 0.02 || Math.abs(g.el - h.el) > 0.02 || Math.abs(g.dist - h.dist) > 0.02 || this.panGoal.lengthSq() > 1e-4;
  }
  // Whether the view has got to where it is going, as far as the eye can tell.
  get settled() {
    const c = this.cur, g = this.goal;
    return Math.abs(c.az - g.az) < 0.02 && Math.abs(c.el - g.el) < 0.02 && Math.abs(c.dist - g.dist) < 0.01 && Math.abs((this.focusTarget ? 1 : 0) - this.focusK) < 0.02;
  }
  unfocus() {
    if (!this.focusTarget) return;
    this.focusTarget = null;
    if (this.saved) { this.goal = { ...this.saved }; this.panGoal.copy(this.savedPan); }
  }

  // Shows something else for as long as the shop is open, without touching what the view and the
  // stations go back to: { position, target }, or null to go back.
  showcase(view) {
    if (view && this.guestK < 0.01) { this.guestAt.copy(view.position); this.guestTo.copy(view.target); }
    this.guest = view;
  }
  _visit(s) {
    this.guestK += ((this.guest ? 1 : 0) - this.guestK) * s;
    if (this.guestK < 1e-3) return;
    if (this.guest) { this.guestAt.lerp(this.guest.position, s); this.guestTo.lerp(this.guest.target, s); }
    this.camera.position.lerp(this.guestAt, this.guestK);
    this.camera.up.lerp(this._up ??= new THREE.Vector3(0, 1, 0), this.guestK).normalize();
    this.camera.lookAt(this._look.copy(this.target).lerp(this.guestTo, this.guestK));
  }

  maxDist(el) {
    const room = this.ceiling - this.nearTarget.y;
    return Math.min(this.D_MAX, room / Math.max(Math.sin(el), 1e-3));
  }

  _clamp() {
    const g = this.goal;
    g.el = THREE.MathUtils.clamp(g.el, this.EL_MIN, this.EL_MAX);
    g.dist = THREE.MathUtils.clamp(g.dist, this.D_MIN, this.D_MAX);
  }

  update(dt) {
    const k = this.keys, g = this.goal;
    // W/S/A/D and the arrows slide the look-at point along the worktop, relative to the view
    // direction; the further away the camera, the faster, so the picture moves at one pace.
    const kx = (k.has('ArrowRight') || k.has('d') ? 1 : 0) - (k.has('ArrowLeft') || k.has('a') ? 1 : 0);
    const kz = (k.has('ArrowUp') || k.has('w') ? 1 : 0) - (k.has('ArrowDown') || k.has('s') ? 1 : 0);
    if (kx || kz) {
      const ca = Math.cos(this.cur.az), sa = Math.sin(this.cur.az), v = 0.55 * this.cur.dist * dt / Math.hypot(kx, kz);
      this.panGoal.x += (kx * ca - kz * sa) * v;
      this.panGoal.z += (-kx * sa - kz * ca) * v;
      this.panGoal.clamp(this.panMin, this.panMax);
    }
    if (k.has('+') || k.has('=')) g.dist *= Math.exp(-1.4 * dt);
    if (k.has('-') || k.has('_')) g.dist *= Math.exp(1.4 * dt);
    this._clamp();

    const c = this.cur;
    const s = dt === 0 ? 1 : 1 - Math.exp(-dt * 7);
    c.az += (g.az - c.az) * s;
    c.el += (g.el - c.el) * s;
    c.dist += (g.dist - c.dist) * s;
    this.pan.lerp(this.panGoal, s);

    const dist = Math.min(c.dist, this.focusTarget ? c.dist : this.maxDist(c.el));
    const t = THREE.MathUtils.smoothstep(dist, 0.9, 3.2);
    const target = this._t ?? (this._t = new THREE.Vector3());
    target.lerpVectors(this.nearTarget, this.farTarget, t);
    this.focusK += ((this.focusTarget ? 1 : 0) - this.focusK) * s;
    if (this.focusK > 1e-3) target.lerp(this.focusPos, this.focusK);
    target.add(this.pan);
    const ce = Math.cos(c.el), se = Math.sin(c.el);
    this.camera.position.set(
      target.x + dist * ce * Math.sin(c.az),
      target.y + dist * se,
      target.z + dist * ce * Math.cos(c.az),
    );
    // Keep the camera above the ground when looking from the side at long range.
    if (this.camera.position.y < 0.12) this.camera.position.y = 0.12;
    // A fixed world-up breaks down when looking straight down; derive up from azimuth instead.
    this.camera.up.set(-Math.sin(c.az) * se, ce, -Math.cos(c.az) * se).normalize();
    this.camera.lookAt(target);
    this.effectiveDist = dist;
    this.target = target;
    this._visit(s);
  }
}
