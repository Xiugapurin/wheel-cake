import * as THREE from 'three';
import { GRILL, COOK, FLAVORS } from './config.js';
import { LAYOUT } from './layout.js';
import { Shell, Bare, initCakeAssets, CAKE_DIM } from './cake.js';
import { easeInOut, easeOut } from './fx.js';
import { Prompts, Badge, Confirm } from './ui.js';
import { SpoonRig, healPan, dropInto, surfaceY } from './spoon.js';
import { Pile, CAKE_R, newFrame } from './filling/pile.js';
import { SpoonLoad } from './filling/load.js';
import { Drops, PlateSpill } from './filling/spills.js';
import { HeightMap } from './clearance.js';
import { runJobs } from './core/jobs.js';
import { PourAim } from './pour.js';
import { Spices } from './shop/spices.js';
import { Gauges, DoneTag, cupDoneness, steamAt } from './doneness.js';

const UP = new THREE.Vector3(0, 1, 0);
const TOOL_KEYS = { 1: 'oil', 2: 'batter', 3: 'pick' };
const POUR_RATE = 380;          // mm of batter per second at the centre of the stream

export class Game {
  constructor({ M, scene, camera, rig, dom, grill, toolset, steam, sound, tweens, pans, batter, cutting, store, service }) {
    Object.assign(this, { scene, camera, rig, dom, grill, steam, sound, tweens, batter, cutting, store, service });
    this.tools = toolset.tools;
    this.proxies = toolset.proxies;
    this.pans = pans ?? [];
    initCakeAssets();
    this.dyn = new THREE.Group(); this.dyn.name = 'cakes';
    scene.add(this.dyn);

    const gc = new THREE.Vector3().fromArray(GRILL.center);
    this.gc = gc; this.plateY = gc.y;
    this.holes = grill.holes.map((h, i) => ({
      i, shell: null, filling: null, spill: null, busy: false,
      pos: new THREE.Vector3(gc.x + h.x, gc.y - GRILL.holeDepth, gc.z + h.z),
    }));
    this.tool = null;
    this.touch = null;               // the Touch layer on a phone or tablet
    this.away = false;               // the camera is showing the shop's goods; the pointer means nothing here
    this.mode = 'grill';
    this.pan = -1;
    this.held = null;
    this.acting = false; this.scraping = false;
    this.hover = -1; this.overPlate = false; this.local = [0, 0];
    this.tray = [];
    this.ray = new THREE.Raycaster();
    this.ndc = new THREE.Vector2(0, 0);
    this.cursor = new THREE.Vector3(gc.x, gc.y, gc.z);
    this.plane = new THREE.Plane(UP, -gc.y);
    this.scoopPt = new THREE.Vector3(); this.leave = 0; this.arriving = this.waits = false;
    this.drops = new Drops(scene);
    this.spoon = new SpoonLoad(this.tools.fill.obj.userData.load);
    this.spoon.onDrop = (p) => this._shedFromSpoon(p);
    this.clearance = null;
    this.spoonRig = new SpoonRig({ tool: this.tools.fill, camRig: rig, clearance: () => this.clearance });
    this.hoverProbes = []; this.pointerSeen = false; this.pressedHot = false;
    this.time = 0; this.pourTilt = 0;
    this.stats = { made: 0 };
    this.prompts = new Prompts(document.getElementById('prompts'));
    this.badge = new Badge(document.getElementById('badge'));
    this.confirm = new Confirm(document.getElementById('confirm'));

    this._buildStream();
    this.pourAim = new PourAim({ scene, center: gc, holes: this.holes, batter, stream: this.stream });
    this._buildTrayHit();
    this.spices = new Spices(this, M);
    this.gauges = new Gauges(this.holes, this.plateY, scene, batter.renderer.toneMappingExposure); this.doneTag = new DoneTag();
    this._done = this.holes.map(() => ({ done: 0, side: -1, level: 0, lid: -1, under: 0 }));
    this._bind();
    cutting.attach(this);
    service.attach(this);
  }

  // ---------- setup ----------
  _buildStream() {
    const g = new THREE.CylinderGeometry(1, 0.8, 1, 10, 6, true);
    g.translate(0, -0.5, 0);
    this.stream = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: 0xe6d39c, roughness: 0.22, clearcoat: 0.5 }));
    this.stream.visible = false;
    this.scene.add(this.stream);
  }
  _buildTrayHit() {
    const t = LAYOUT.tray;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(t.w, t.d), new THREE.MeshBasicMaterial({ visible: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(t.center[0], t.center[1] + 0.002, t.center[2]);
    this.scene.add(m);
    this.trayHit = m;
  }
  _bind() {
    const dom = this.dom;
    // With `touch` set, fingers are its business; a mouse plugged into a tablet still works as ever.
    const mine = (f) => (e) => { if (!this.touch || e.pointerType === 'mouse') f(e); };
    dom.addEventListener('pointerdown', mine((e) => this._down(e)));
    window.addEventListener('pointermove', mine((e) => this._move(e)));
    window.addEventListener('pointerup', mine((e) => { if (e.button === 2 && this.turn && !this.turn.far && this.tool === 'cake') this.selectTool(null); this.turn = null; this._up(); }));
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (TOOL_KEYS[k] && this.mode === 'grill') this.selectTool(this.tool === TOOL_KEYS[k] ? null : TOOL_KEYS[k]);
      if (k === 'escape' && !this.service.pop.close() && !this.cutting.escape()) { if (this.mode === 'scoop') this._exitScoop(true); else this.selectTool(null); }
      if (k === 'enter') this.service.enter();
      if (k === 'x' && !this.tool) this._wipe();
      if (k === 'c' && this._freeView() && this.tray.length) this._askClearTray();
      if (k === '5' && this._freeView()) this.service.throws.next();
      if (k === '4' && !this.tool && this.mode === 'grill') this.cutting.pickUpKnife();
      if (k === 'z' && !this.tool) { if (this.cutting.viewing) this.cutting.eat(); else this.cutting.clear(); }
      if (k === 'm') this.sound.setEnabled(!this.sound.enabled);
    });
  }

  // ---------- tools ----------
  selectTool(id) {
    if (id) this.cutting.leave();
    if (this.tool === 'cake' && id !== 'cake') this.service.throws.putBack();
    if (this.held && id !== 'pick') this._putBack();
    if (this.tool === 'fill' && id !== 'fill' && !this.tipping) this._emptySpoon();
    // Wanted back while it is still being emptied, it finishes that first.
    if (id === 'fill' && this.tool !== 'fill' && !this.tipping) this.spoonRig.pickUp();
    this.tool = id;
    this.acting = false;
    if (id && id !== 'cake') this.sound.clink();
  }
  _emptySpoon() { this.spoon.empty(); this.spoonRig.setHeap(0); }

  // ---------- input ----------
  _setNdc(e) {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  _pickScene() {
    this.ray.setFromCamera(this.ndc, this.camera);
    const out = { hole: -1, tool: null, pan: -1, tray: false, trayItem: null };
    const hit = this.ray.intersectObjects(this.grill.hits, false)[0];
    if (hit) { out.hole = hit.object.userData.hole; return out; }
    out.trayItem = this._pickCake();
    if (this.ray.intersectObject(this.trayHit, false)[0]) out.tray = true;
    const rh = this.ray.intersectObjects(this.proxies.filter((m) => m.userData.tool !== this.tool && m.userData.tool !== 'fill'), false)[0];
    if (rh) out.tool = rh.object.userData.tool;
    // The jars stand right in front of the tray and may cover the cakes on it.
    if (rh && out.trayItem && this.spices.jars[out.tool]) { const c = out.trayItem; if (rh.distance < this.ray.ray.origin.distanceTo(c.group.position) - c.r) out.trayItem = null; }
    const ph = this.ray.intersectObjects(this.pans.filter((p) => p.visible), true)[0];
    if (ph) { let o = ph.object; while (o && o.userData.pan === undefined) o = o.parent; out.pan = o ? o.userData.pan : -1; }
    return out;
  }
  // The finished cake under the pointer: the first one actually drawn there. Only where there is
  // none does a near miss count, taking each as an upright cylinder round all of it.
  _pickCake() {
    const o = this.ray.ray.origin, d = this.ray.ray.direction, near = [];
    for (const c of this.tray) {
      if (c.moving) continue;
      const foot = c.group.position, r = c.r + 0.001, y0 = c.y, y1 = c.y + c.h + 0.001;
      let t0 = (y0 - o.y) / d.y, t1 = (y1 - o.y) / d.y;
      if (t0 > t1) [t0, t1] = [t1, t0];
      const x = o.x - foot.x, z = o.z - foot.z, a = d.x * d.x + d.z * d.z, b = x * d.x + z * d.z, q = b * b - a * (x * x + z * z - r * r);
      if (a > 1e-9) { if (q < 0) continue; const s = Math.sqrt(q); t0 = Math.max(t0, (-b - s) / a); t1 = Math.min(t1, (-b + s) / a); } else if (x * x + z * z > r * r) continue;
      if (t0 <= t1 && t1 > 0) near.push([t0, c]);
    }
    near.sort((a, b) => a[0] - b[0]);
    let best = null, far = Infinity;
    for (const [t, c] of near) {
      if (t > far) break;
      const hit = this.ray.intersectObject(c.group, true)[0];
      if (hit && hit.distance < far) { far = hit.distance; best = c; }
    }
    return best ?? near[0]?.[1] ?? null;
  }
  _down(e) {
    this.sound.start();
    this.dom.focus();
    this._setNdc(e);
    if (e.button === 2 || e.button === 1) {
      if (this.mode === 'scoop') this._exitScoop(false); else { this.rig.startDrag(e.clientX, e.clientY); this.turn = { x: e.clientX, y: e.clientY, far: false }; }
      return;
    }
    if (e.button !== 0) return;
    this.pointerSeen = true;
    this.pressedHot = !!this._hoverCursor();
    if (this._press() || this._click()) return;
    this.rig.startDrag(e.clientX, e.clientY);
  }
  // Starts what goes on until release: digging, brushing or pouring. False when there is nothing
  // of the kind to do here.
  _press() {
    if (this.mode === 'scoop') {
      this._scoopFrame();
      if (this._overPan()) this._dig(); else this.waits = this.arriving;
      return this.scraping || this.waits;
    }
    this._updateCursor();
    if (this.spices.holding) return this.spices.press();
    if ((this.tool !== 'oil' && this.tool !== 'batter') || !this.overPlate) return false;
    this.acting = true;
    if (this.tool === 'oil') this.sound.brush();
    this.sound.hiss();
    return true;
  }
  _dig() { this.scraping = true; this.waits = false; this.leave = 0; this.sound.plop(); }
  // Does what a single click does here; `ray` is already set. True when the click was used.
  _click() {
    if (this.service.pop.close()) return true;
    if (this.mode === 'scoop') { if (!this.arriving) this._exitScoop(false); return true; }
    if (this.tool === 'cake') { this.ray.setFromCamera(this.ndc, this.camera); return this.service.throws.fire(this.ray, this._pickScene()); }
    if (this.cutting.knifeState === 'busy') return false;
    if (this.cutting.pointerDown(this.ray)) return true;
    const p = this._pickScene();
    if (this._use(p)) return true;
    if (!this.tool && this.service.click(p)) return true;
    if (p.pan >= 0 && !this.held) this._enterScoop(p.pan);
    else if (p.tool) this.selectTool(p.tool);
    else return false;
    return true;
  }
  // Puts the tool in hand, or what it carries, to use on what was picked.
  _use(p) {
    if (p.hole >= 0 && this.tool === 'fill') this._deposit(this.holes[p.hole]);
    else if (p.hole >= 0 && this.tool === 'pick') this._pickAction(this.holes[p.hole]);
    else if (this.held && p.tray) this._heldToTray();
    else return false;
    return true;
  }
  _move(e) {
    this.pointerSeen = true;
    this._setNdc(e);
    if (this.turn && Math.hypot(e.clientX - this.turn.x, e.clientY - this.turn.y) > 5) this.turn.far = true;
    if (this.rig.dragging) this.rig.moveDrag(e.clientX, e.clientY);
  }
  _up() {
    this.spices.release();
    this.acting = this.waits = false; this.rig.endDrag(); this.pressedHot = false;
    if (this.scraping) {
      this.scraping = false;
      // A beat to level the spoon and lift it clear before heading back to the grill.
      if (this.spoon.ml > 1) this.leave = 0.45;
    }
  }

  // ---------- pointer feedback ----------
  // The cursor is a grab hand over anything a click would act on. A mode with clickable
  // things of its own adds a probe: fn(ray, game) returns true (grab hand), a CSS cursor
  // name, or nothing when the pointer is not over anything of its.
  addHoverProbe(fn) { this.hoverProbes.push(fn); }
  _hoverCursor() {
    if (!this.pointerSeen || this.away) return null;
    this.ray.setFromCamera(this.ndc, this.camera);
    for (const fn of this.hoverProbes) { const c = fn(this.ray, this); if (c) return c === true ? 'grab' : c; }
    if (this.tool) return null;
    const p = this._pickScene();
    return p.tool || p.pan >= 0 || p.trayItem ? 'grab' : null;
  }
  _syncCursor() {
    let css = this._hoverCursor() ?? (this.tool ? 'none' : 'default');
    if (this.rig.dragging) css = this.tool ? 'none' : 'default';
    else if (this.pressedHot && (css === 'grab' || css === 'default')) css = 'grabbing';
    if (css !== this._css) { this._css = css; this.dom.style.cursor = css; }
  }

  // ---------- filling: scoop ----------
  _enterScoop(i) {
    if (this.tool !== 'fill') this.selectTool('fill');
    this.mode = 'scoop'; this.pan = i; this.scraping = false; this.leave = 0;
    // Until the view has got there the tub slides away from under the pointer, so a press beside it
    // is no wish to leave: it `waits` for the tub to come.
    this.arriving = true; this.waits = false;
    const c = this.pans[i].getWorldPosition(new THREE.Vector3());
    this.rig.focus(new THREE.Vector3(c.x, c.y - 0.02, c.z), 0.4, 60, 0, LAYOUT.pans);
  }
  _exitScoop(discard) {
    this.mode = 'grill'; this.pan = -1; this.scraping = this.arriving = this.waits = false; this.leave = 0;
    const empty = discard || this.spoon.ml < 1;
    this.rig.unfocus(empty ? undefined : 'grill');
    if (empty) this.selectTool(null);
  }
  _overPan() {
    const s = this.pans[this.pan].userData.scoop, p = this.scoopPt;
    return this._scoopHit && Math.abs(p.x) <= s.hx + 0.012 && Math.abs(p.z) <= s.hz + 0.012;
  }
  // Turns the spoon over a cup: on a shell, on wet batter, on what is already there, or straight
  // onto the brass.
  // The spoon goes over the cup on its own, high enough for its heap to hang clear of the one in
  // there, turns over, lets go and only then leaves; the hand is free at once.
  _deposit(hole) {
    if (!this._takes(hole) || this.tipping) return;
    this.tipping = { hole, up: Math.min(0.045, this.spoon.top), over: false };
    this.selectTool(null);
  }
  _takes(hole) { return this.spoon.ml >= 1 && !hole.busy && !hole.shell?.lid; }
  _pourSpoon(hole, fall) {
    const g = this.spoon.group, pile = this._pileOf(hole);
    g.updateWorldMatrix(true, false);
    const at = g.matrixWorld.clone(), parts = this.spoon.take();
    pile.receive(parts, at, 0.1, fall);
    pile.falling = parts; pile.plop = parts;
  }
  // The filling lying in a cup, started if there is none yet.
  _pileOf(hole) {
    if (hole.shell) {
      if (!hole.shell.filling) hole.shell.setFilling(this._newPile());
      this._ground(hole);
      return hole.shell.filling;
    }
    if (!hole.filling) { hole.filling = this._newPile(); this.dyn.add(hole.filling.group); hole.filling.group.position.copy(hole.pos); }
    this._ground(hole);
    return hole.filling;
  }
  _newPile() {
    const pile = new Pile();
    pile.onSlide = (p, from) => this._slideOff(p, from);
    return pile;
  }
  // Tells a cup's filling what it is resting on right now.
  _ground(hole, dt = 0) {
    const s = hole.shell, pile = s ? s.filling : hole.filling;
    if (!pile || pile.closed || hole.busy) return;
    const st = this.batter.stats[hole.i], g = pile.group;
    if (!s) {
      // Riding on the batter as its level changes, or lying in the empty cup.
      const y = hole.pos.y + (st.fill > 0.04 ? Math.max(0.0003, st.level - 0.003) : 0), was = g.position.y;
      g.position.y += (y - was) * (dt ? Math.min(1, dt * 8) : 1);
      const bare = st.fill <= 0.04;
      if (bare !== pile.bare) { pile.bare = bare; pile.wake(); }
      pile.sole = hole.pos.y - g.position.y;
    } else pile.bare = !s.isShell;
    const plate = this.plateY - g.position.y - (s ? s.group.position.y : 0);
    if (pile.plate === null || Math.abs(plate - pile.plate) > 0.0004) { pile.plate = plate; pile._shed(); if (!pile.asleep) pile.wake(); }
  }

  // ---------- loose filling ----------
  _shedFromSpoon(p) {
    const load = this.tools.fill.obj.userData.load, v = new THREE.Vector3(p.x, p.y, p.z), w = new THREE.Vector3(p.vx, p.vy, p.vz);
    load.updateWorldMatrix(true, false);
    v.applyMatrix4(load.matrixWorld); w.transformDirection(load.matrixWorld).multiplyScalar(0.12);
    this._fall(p, v, w);
  }
  _slideOff(p, pile) {
    const v = new THREE.Vector3(p.x, p.y, p.z), l = Math.hypot(p.x, p.z) || 1;
    pile.group.updateWorldMatrix(true, false);
    v.applyMatrix4(pile.group.matrixWorld);
    this._fall(p, v, new THREE.Vector3(p.x / l * 0.1, 0, p.z / l * 0.1));
  }
  _fall(p, pos, vel) {
    Object.assign(p, { loose: false, touched: false, gliding: null, slid: 0, vx: 0, vy: 0, vz: 0 });
    this.drops.add(p, pos, vel, (d) => this._land(d));
  }
  // Everything finished that a falling blob can hit, as { x, z, y (foot), r, cake }; looked up once a frame.
  _targets() {
    const out = this.tray.filter((c) => !c.moving).map((c) => ({ x: c.x, z: c.z, y: c.y, r: c.r, cake: c })), it = this.cutting.item, b = this.cutting.center;
    if (it && it.stage !== 'flying') out.push({ x: b.x, z: b.z, y: b.y, r: it.cake.r + (it.cut ? 0.012 : 0), cake: it.cake });
    for (const h of this.holes) if (h.shell?.lid) { const c = this._asCake(h.shell); out.push({ x: h.pos.x, z: h.pos.z, y: h.pos.y, r: c.r, cake: c }); }
    return out;
  }
  // Height of a finished piece at distance `rho` from its middle, near enough to roll off.
  _outline({ base, lid, gap, h }, r, rho) {
    if (rho >= r) return 0;
    if (lid) return rho < CAKE_R ? h : base.height + gap * 0.7;
    return base.filling ? base.height + (h - base.height) * Math.pow(1 - Math.pow(rho / r, 2.2), 0.45) : h;
  }
  // Rolls a blob that has come down on finished cakes off to their sides. True while it is on one.
  _rollOff(d) {
    const { p, pos, vel } = d;
    let x = 0, z = 0, on = -1;
    for (const c of this._around ??= this._targets()) {
      const dx = pos.x - c.x, dz = pos.z - c.z, rho = Math.hypot(dx, dz), r = c.r + p.r * 0.8, top = c.y + this._outline(c.cake, r, rho) + p.r * 0.45;
      if (rho >= r || pos.y > top) continue;
      const a = rho > 0.002 ? Math.atan2(dz, dx) : d.yaw;
      // It did not come from above: it is beside the piece, and keeps falling there.
      if (d.was < top - p.r * 0.3) {
        const out = Math.min(r - rho, 0.004);
        pos.x += Math.cos(a) * out; pos.z += Math.sin(a) * out;
        continue;
      }
      x += Math.cos(a); z += Math.sin(a); on = Math.max(on, top);
    }
    if (on < 0) return false;
    const l = Math.hypot(x, z) || 1, v = Math.min(0.4, Math.hypot(vel.x, vel.z) + 0.03);
    vel.set(x / l * v, 0, z / l * v); pos.y = on;
    return true;
  }
  // Where a falling blob comes down; whatever can take it in does (see Drops.add).
  _land(d) {
    const { p, pos, vel } = d;
    if (this._rollOff(d)) return (d.rolled = (d.rolled ?? 0) + 1) > 300 ? pos.y : -1;
    for (const root of this.pans) {
      if (!root.visible) continue;
      const s = root.userData.scoop, o = root.position, x = pos.x - o.x, z = pos.z - o.z;
      if (Math.abs(x) > LAYOUT.pans.w / 2 || Math.abs(z) > LAYOUT.pans.d / 2) continue;
      if (Math.abs(x) > s.hx || Math.abs(z) > s.hz) {
        // On the rounded rim: it slips in.
        const k = 0.25 / Math.hypot(x, z), rim = o.y + p.r * 0.5;
        if (pos.y < rim) { pos.y = rim; vel.set(-x * k, 0, -z * k); }
        return -1;
      }
      if (pos.y + p.r * 0.6 > o.y + surfaceY(s, x, z)) return -1;
      // A stray flavour just sinks in; a pan stays what its label says.
      dropInto(s, x, z, root.userData.pan === p.f ? p.v : p.v * 0.3);
      return null;
    }
    const lx = pos.x - this.gc.x, lz = pos.z - this.gc.z;
    if (Math.abs(lx) < GRILL.plateW / 2 && Math.abs(lz) < GRILL.plateD / 2) {
      let hole = null, far = Infinity;
      for (const h of this.holes) { const k = Math.hypot(pos.x - h.pos.x, pos.z - h.pos.z); if (k < far) { far = k; hole = h; } }
      const open = far < CAKE_R * 0.92 && !hole.busy && !hole.shell?.lid, pile = open ? hole.shell?.filling ?? hole.filling : null;
      // A pile's top counts from what it lies on, down in the cup.
      const foot = pile ? pile.group.position.y + (hole.shell?.group.position.y ?? 0) : 0;
      if (pos.y - p.r > Math.max(this.plateY, pile ? foot + pile.top : 0)) return -1;
      if (open) {
        const at = this._pileOf(hole);
        at.receive([Object.assign(p, { x: pos.x, y: pos.y, z: pos.z })], new THREE.Matrix4());
        p.vx = vel.x; p.vy = vel.y; p.vz = vel.z;
        return null;
      }
      hole.spill ??= this._newSpill(hole);
      hole.spill.receive([Object.assign(p, { x: pos.x, y: Math.max(pos.y, this.plateY + p.r * 0.5), z: pos.z })], new THREE.Matrix4());
      if (Math.random() < 0.5) this.sound.hiss();
      return null;
    }
    return this.clearance ? this.clearance.over(pos.x, pos.z, 0.001) : LAYOUT.counter.y;
  }
  _newSpill(hole) {
    const s = new PlateSpill(this.dyn, hole.pos.x, this.plateY, hole.pos.z), g = this.gc;
    // Pushed over the edge of another cup, it falls in.
    s.cups = this.holes.filter((h) => h !== hole).map((h) => ({ hole: h, x: h.pos.x - hole.pos.x, z: h.pos.z - hole.pos.z }));
    s.onSlide = (p, from) => this._slideOff(p, from);
    s.bounds = { x0: g.x - GRILL.plateW / 2 - hole.pos.x, x1: g.x + GRILL.plateW / 2 - hole.pos.x, z0: g.z - GRILL.plateD / 2 - hole.pos.z, z1: g.z + GRILL.plateD / 2 - hole.pos.z };
    return s;
  }
  // Clears the grill of everything that is not a cake yet.
  _wipe() {
    this.batter.wipe();
    for (const h of this.holes) {
      const gone = [h.spill, h.filling].filter(Boolean);
      h.spill = h.filling = null;
      for (const pile of gone) { pile.asleep = true; this.tweens.add(0.25, (k) => pile.group.scale.setScalar(Math.max(1e-3, 1 - k)), () => pile.dispose()); }
    }
  }
  _updateFilling(dt) {
    newFrame();
    this._around = null;
    this.spoon.update(dt, this.fed); this.fed = false;
    const e = this.spoon.extent();
    this.spoonRig.setHeap(e.x, e.z);
    for (const h of this.holes) {
      this._ground(h, dt);
      const pile = h.shell ? h.shell.filling : h.filling;
      if (pile) {
        pile.update(dt);
        if (pile.plop?.some((p) => p.touched)) { pile.plop = null; this.sound.plop(); }
        // Everything in it has rolled out again.
        if (!pile.parts.length && !h.busy) { pile.dispose(); if (h.shell) h.shell.filling = null; else h.filling = null; }
      }
      if (h.spill) { h.spill.keepOut = Math.max(CAKE_R, pile?.reach ?? 0); h.spill.update(dt); }
    }
    this.held?.shell.filling?.update(dt);
    for (const c of this.tray) this._tend(c, dt);
    if (this.cutting.item && !this.cutting.item.cut && !this.cutting.item.ash) this._tend(this.cutting.item.cake, dt);
    this.drops.update(dt);
    // The tub being dug caves in as it is dug; the others close up a few times a second.
    const digging = this.scraping ? this.pan : -1;
    if (digging >= 0) healPan(this.pans[digging].userData.scoop, dt, true);
    this.healIn = (this.healIn ?? 0) - dt;
    if (this.healIn <= 0) {
      this.healIn = 0.1;
      this.pans.forEach((root, i) => { if (i !== digging) healPan(root.userData.scoop, 0.1); });
    }
    runJobs(4);
  }

  // ---------- pick ----------
  // What the pick would do on this hole right now; drives both the click and the prompt.
  _pickIntent(hole) {
    const st = this.batter.stats[hole.i], s = hole.shell;
    if (hole.busy || this.tipping?.hole === hole) return { kind: 'none' };
    if (this.held) {
      if (s?.lid) return { kind: 'none', why: '這顆已經蓋好了' };
      const full = s?.isShell || st.fill >= 0.2;
      if (this.held.shell.isShell && full) return { kind: 'merge', text: '蓋上去' };
      return { kind: 'place', text: '放進這格' };
    }
    if (s) {
      if (s.lid) return { kind: 'tray', text: '移到展示盤' };
      return { kind: 'lift', text: s.filling ? '挑起來' : '挑起餅殼' };
    }
    if (st.fill < 0.06) return hole.filling ? { kind: 'lift', text: '挑起餡料' } : { kind: 'none' };
    if (st.done < COOK.setAt) return { kind: 'none', why: '麵糊還沒凝固' };
    return { kind: 'lift', text: hole.filling ? '挑起來' : '挑起餅殼' };
  }
  // Turns the batter in a cup into a solid shell and removes it from the fluid.
  _solidify(hole) {
    const st = this.batter.stats[hole.i];
    const shell = new Shell(this.batter.sample(hole.i), st.done);
    shell.group.position.copy(hole.pos);
    this.dyn.add(shell.group);
    this.batter.eraseCup(hole.i);
    st.fill = 0; st.level = 0; st.done = 0; st.spill = 0;
    if (hole.filling) { shell.setFilling(hole.filling); hole.filling = null; }
    return shell;
  }
  // Filling with no batter in the cup comes out as a piece of its own.
  _liftBare(hole) {
    const pile = hole.filling, bare = new Bare(pile, pile.done);
    hole.filling = null;
    bare.group.position.copy(hole.pos);
    this.dyn.add(bare.group);
    return bare;
  }
  _pickAction(hole) {
    const it = this._pickIntent(hole);
    if (it.kind === 'none') return;
    this.sound.tick();
    if (it.kind === 'tray') return this._toTray(hole);
    if (it.kind === 'merge') return this._merge(hole);
    if (it.kind === 'place') return this._moveHeldTo(hole);
    const shell = hole.shell ?? (this.batter.stats[hole.i].fill < 0.06 ? this._liftBare(hole) : this._solidify(hole));
    hole.shell = null;
    shell.filling?.liftOff();
    this.held = { shell, from: hole.i, lift: 0 };
    this.tweens.add(0.22, (k) => { if (this.held) this.held.lift = k; }, null, easeOut);
  }
  _putBack() {
    const h = this.held; if (!h) return;
    this.held = null;
    this._settle(h.shell, this.holes[h.from]);
  }
  _moveHeldTo(hole) { const h = this.held; this.held = null; this._settle(h.shell, hole); }
  _settle(shell, hole) {
    hole.busy = true;
    const g = shell.group, p0 = g.position.clone(), q0 = g.quaternion.clone(), q1 = new THREE.Quaternion(), p1 = hole.pos.clone();
    if (shell.isShell && hole.filling) return this._slideUnder(shell, hole);
    // Loose filling comes to rest on whatever is in the cup already.
    if (!shell.isShell && (hole.shell || hole.filling)) p1.y += (hole.shell?.height ?? 0) + ((hole.shell ? hole.shell.filling : hole.filling)?.top ?? 0);
    this.tweens.add(0.3, (k) => {
      g.position.lerpVectors(p0, p1, k); g.position.y += Math.sin(k * Math.PI) * 0.02;
      g.quaternion.slerpQuaternions(q0, q1, k);
    }, () => { hole.busy = false; this._seat(shell, hole); this.sound.thud(); });
  }
  _seat(shell, hole) {
    const wet = this.batter.stats[hole.i].fill > 0.04;
    if (!shell.isShell && !hole.shell && !hole.filling && !wet) {
      const pile = shell.filling;
      pile.done = shell.done;
      hole.filling = pile; this.dyn.add(pile.group); pile.group.position.copy(hole.pos);
    } else if (!shell.isShell) this._pour(shell.filling, this._pileOf(hole));
    else {
      const under = hole.filling;
      hole.filling = null; hole.shell = shell;
      if (under) shell.setFilling(under);
    }
    if (!shell.isShell) shell.group.removeFromParent();
    this._ground(hole);
  }
  // Puts a shell into a cup that has filling lying loose in it: the shell steps aside, the filling
  // is lifted clear of it, the shell goes in beneath and the two come down together.
  _slideUnder(shell, hole) {
    const g = shell.group, pile = hole.filling, h = pile.group, p0 = g.position.clone(), q0 = g.quaternion.clone(), q1 = new THREE.Quaternion(), y0 = h.position.y;
    const ramp = THREE.MathUtils.smootherstep, on = shell.height - 0.002, y1 = Math.max(p0.y, hole.pos.y + pile.top + 0.003), clear = y1 + shell.height + 0.008;
    // Aside to where the least is standing in the way.
    const far = CAKE_DIM.R + Math.max(CAKE_R, pile.reach) + 0.004, others = this._standing().filter((c) => Math.hypot(c.x - hole.pos.x, c.z - hole.pos.z) > 0.01);
    const tall = ([x, z]) => others.reduce((m, c) => (Math.hypot(hole.pos.x + x * far - c.x, hole.pos.z + z * far - c.z) < c.r + CAKE_DIM.R ? Math.max(m, c.top) : m), 0);
    const [sx, sz] = [[0, 1], [1, 0], [-1, 0], [0, -1]].reduce((a, b) => (tall(b) < tall(a) ? b : a));
    pile.liftOff();
    this.tweens.add(1, (k) => {
      const out = ramp(k, 0, 0.3) - ramp(k, 0.46, 0.76), into = ramp(k, 0, 0.3), fall = ramp(k, 0.72, 1);
      g.position.set(THREE.MathUtils.lerp(p0.x, hole.pos.x, into) + sx * far * out, THREE.MathUtils.lerp(THREE.MathUtils.lerp(p0.y, y1, into), hole.pos.y, fall), THREE.MathUtils.lerp(p0.z, hole.pos.z, into) + sz * far * out);
      g.quaternion.slerpQuaternions(q0, q1, into);
      h.position.y = THREE.MathUtils.lerp(THREE.MathUtils.lerp(y0, clear, ramp(k, 0.16, 0.5)), hole.pos.y + on, fall);
    }, () => { hole.busy = false; this._seat(shell, hole); this.sound.thud(); }, (k) => k);
  }
  // Tips everything in one heap onto another.
  _pour(from, onto) {
    from.group.updateWorldMatrix(true, false);
    onto.receive(from.parts, from.group.matrixWorld);
    from.dispose();
  }

  // Closes a cake: the held shell turns over onto the other, then presses the filling flat.
  _merge(hole) {
    const h = this.held, lid = h.shell;
    const base = hole.shell ?? this._solidify(hole);
    hole.shell = base;
    this.held = null; hole.busy = true;
    const heap = () => base.filling?.top ?? 0, own = lid.filling?.top ?? 0;
    const g = lid.group, p0 = g.position.clone(), q0 = g.quaternion.clone();
    const p1 = hole.pos.clone(); p1.y += base.height + Math.max(0, heap() - 0.006) + own + lid.height;
    // Flip about the horizontal axis perpendicular to the travel direction.
    const dir = p1.clone().sub(p0); dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
    const axis = new THREE.Vector3().crossVectors(UP, dir.normalize()).normalize();
    const qa = new THREE.Quaternion(), level = new THREE.Quaternion(), qt = new THREE.Quaternion();
    this.tweens.add(0.5, (k) => {
      g.position.lerpVectors(p0, p1, k);
      g.position.y += Math.sin(k * Math.PI) * (0.04 + own);
      qa.setFromAxisAngle(axis, Math.PI * easeInOut(Math.min(1, k * 1.15)));
      // The tilt it had on the pick eases out so it lands flat.
      g.quaternion.copy(qa).multiply(qt.slerpQuaternions(q0, level, Math.min(1, k * 1.3)));
    }, () => {
      if (lid.filling) {
        if (!base.filling) base.setFilling(this._newPile());
        const more = lid.filling; lid.filling = null;
        this._pour(more, base.filling);
      }
      const pile = base.filling, y0 = g.position.y, from = y0 - hole.pos.y - base.height - lid.height;
      const { gap, lean, turn, dx, dz } = pile ? pile.beginPress(from, base.height, lid.height) : { gap: 0, lean: 0, turn: 0, dx: 0, dz: 0 };
      const q1 = g.quaternion.clone(), tip = new THREE.Quaternion(), about = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn));
      this.tweens.add(pile ? 0.3 + Math.min(0.5, Math.max(0, from - gap) * 9) : 0.12, (k) => {
        const up = pile ? pile.press(k) : THREE.MathUtils.lerp(from, 0, k);
        g.position.set(hole.pos.x + dx * k, hole.pos.y + base.height + up + lid.height, hole.pos.z + dz * k);
        g.quaternion.copy(tip.setFromAxisAngle(about, lean * k)).multiply(q1);
      }, () => {
        base.group.attach(g);
        base.lid = lid; base.gap = gap; base.lean = lean;
        hole.busy = false;
      }, easeInOut);
      this.sound.thud();
      if (gap > 0.004) this.sound.plop();
      for (let n = 0; n < 5; n++) this.steam.emit(hole.pos.x, hole.pos.y + 0.03, hole.pos.z, 1.3);
    }, easeInOut);
  }

  // ---------- tray ----------
  // Lets a plated heap that is still sagging come to rest, and measures it again once it has.
  _tend(cake, dt) {
    const pile = cake.base.filling;
    if (!pile || pile.asleep) return;
    pile.update(dt);
    if (pile.asleep) { const { h, r } = this._asCake(cake.base); Object.assign(cake, { h, r }); }
  }
  // Everything that is one piece on the display plate, however little of a cake it is.
  _asCake(s, flip = false) {
    const pile = s.filling, lean = s.lid ? CAKE_DIM.R * Math.sin(s.lean ?? 0) : 0;
    const h = s.lid ? s.height + s.gap + s.lid.height + lean : Math.max(s.height, pile ? pile.group.position.y + pile.top : 0);
    const r = Math.max(s.isShell ? CAKE_DIM.R : 0, pile?.reach ?? 0, s.skirtReach ?? 0, s.lid?.skirtReach ?? 0);
    return { base: s, lid: s.lid, gap: s.gap, group: s.group, h, r, flip };
  }
  // A place on the plate where a cake of this size stands clear of the others: on the plate if
  // it can, on top of closed cakes if it must.
  _place(cake) {
    const t = LAYOUT.tray, per = t.nx * t.nz;
    let best = null;
    for (let n = 0; n < per * 2; n++) {
      const k = n % per, off = n >= per ? t.pitch * 0.25 : 0;
      const x = t.center[0] + (k % t.nx - (t.nx - 1) / 2) * t.pitch + off, z = t.center[2] + (Math.floor(k / t.nx) - (t.nz - 1) / 2) * t.pitch + off;
      const y = this._supportAt(cake, x, z);
      if (y !== null && (!best || y < best.y - 1e-4)) best = { x, y, z };
      if (best && best.y <= t.center[1]) break;
    }
    return best;
  }
  // Height at which a cake would rest at (x, z); null when what is under it cannot carry one.
  _supportAt(cake, x, z, below = this.tray) {
    let y = LAYOUT.tray.center[1];
    for (const c of below) {
      if (c === cake || Math.hypot(c.x - x, c.z - z) >= c.r + cake.r + 0.001) continue;
      if (!c.lid && c.base.filling) return null;
      y = Math.max(y, c.y + c.h + 0.001);
    }
    return y;
  }
  // Cakes left hanging after one below them went come down.
  _settleTray() {
    const done = [];
    for (const c of [...this.tray].sort((a, b) => a.y - b.y)) {
      const y = this._supportAt(c, c.x, c.z, done);
      if (y !== null && y < c.y - 0.001) {
        const g = c.group, y0 = g.position.y, y1 = y + (c.flip ? c.h : 0);
        c.y = y;
        if (!c.moving) this.tweens.add(0.22, (k) => { g.position.y = THREE.MathUtils.lerp(y0, y1, k); }, () => this.sound.thud(), (k) => k * k);
      }
      done.push(c);
    }
  }
  _toTray(hole) {
    const s = hole.shell; hole.shell = null;
    this._fly(this._asCake(s));
    this.stats.made++;
  }
  // A bare shell is laid crust up; one carrying filling stays the way it was held.
  _heldToTray() {
    const s = this.held.shell; this.held = null;
    this._fly(this._asCake(s, s.isShell && !s.filling));
  }
  _fly(cake, at = null) {
    let spot = this.tray.length < 60 ? at ?? this._place(cake) : null;
    while (!spot || spot.y - LAYOUT.tray.center[1] > 0.16) {
      if (!this.tray.length) break;
      this._retire(this.tray[0]);
      spot = this._place(cake);
    }
    cake.t0 ??= this.time;
    Object.assign(cake, spot);
    const y = spot.y + (cake.flip ? cake.h : 0);
    const g = cake.group, p0 = g.position.clone(), q0 = g.quaternion.clone();
    const p1 = new THREE.Vector3(spot.x, y, spot.z);
    const spin = new THREE.Quaternion().setFromAxisAngle(UP, (Math.random() - 0.5) * 2);
    const q1 = cake.flip ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI).premultiply(spin) : spin;
    cake.moving = true;
    g.userData.trayItem = cake;
    this.tray.push(cake);
    this.tweens.add(0.75, (k) => {
      g.position.lerpVectors(p0, p1, k);
      g.position.y += Math.sin(k * Math.PI) * 0.12;
      g.quaternion.slerpQuaternions(q0, q1, k);
    }, () => { cake.moving = false; g.position.y = cake.y + (cake.flip ? cake.h : 0); this.sound.thud(); });
  }
  _retire(cake) {
    if (!cake) return;
    const g = cake.group; this.tray.splice(this.tray.indexOf(cake), 1);
    const s0 = g.scale.clone();
    this.tweens.add(0.3, (k) => g.scale.copy(s0).multiplyScalar(1 - k), () => {
      this.dyn.remove(g); cake.base.dispose(); cake.lid?.dispose();
      this._settleTray();
    });
  }
  clearTray() { for (const c of [...this.tray]) if (!c.moving) this._retire(c); this.spices.clearPaper(); }
  _askClearTray() {
    this.rig.keys.clear();
    this.confirm.ask('回收展示台上的紅豆餅？', () => this.clearTray());
  }
  _freeView() { return !this.tool && this.mode === 'grill' && !this.cutting.viewing; }
  // Something lies on the grill that is not going to become a cake by itself.
  get messy() { return this.holes.some((h) => h.spill?.parts.length || (h.filling?.bare && h.filling.parts.length)); }

  // ---------- frame ----------
  _updateCursor() {
    if (this.away) return;
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    if (hit) {
      const c = LAYOUT.counter;
      hit.x = THREE.MathUtils.clamp(hit.x, c.xMin - 0.1, c.xMax + 0.1);
      hit.z = THREE.MathUtils.clamp(hit.z, c.zMin - 0.15, c.zMax + 0.25);
      this.cursor.copy(hit);
    }
    const lx = this.cursor.x - this.gc.x, lz = this.cursor.z - this.gc.z;
    this.overPlate = !!hit && Math.abs(lx) < GRILL.plateW / 2 - 0.004 && Math.abs(lz) < GRILL.plateD / 2 - 0.004;
    this.local = [lx, lz];
    const over = this.ray.intersectObjects(this.grill.hits, false)[0];
    this.hover = over ? over.object.userData.hole : -1;
    if (this.tool === 'batter') {
      const a = this.pourAim;
      a.aim(this.ray.ray);
      this.overPlate = a.on;
      if (a.on) this.local = [a.point.x - this.gc.x, a.point.z - this.gc.z];
    }
  }

  update(dt) {
    this.time += dt;
    this.touch?.update();
    this._updateCursor();
    if (!this.clearance) this._bakeClearance();
    if (this.mode === 'scoop') {
      this._scoopFrame();
      if (this.arriving && this.rig.settled) this.arriving = false;
      if (this.waits && this._overPan()) this._dig();
      if (this.leave > 0 && (this.leave -= dt) <= 0) this._exitScoop(false);
    }
    this._continuous(dt);
    this.batter.update(dt);
    this._cook(dt);
    this._poseTools(dt);
    this.spices.update(dt);
    this._updateFilling(dt);
    this.cutting.update(dt);
    this.service.update(dt);
    this.sound.oozeFlow = this.cutting.ooze.flow;
    this.sound.update();
    this.service.draw();
    this._tagDoneness();
    if (this.touch) this.touch.draw(); else this._prompts();
    this._syncCursor();
  }

  // How done the cup under the pointer, or the one a finger asked about, is in a word.
  _tagDoneness() {
    const t = this.touch, free = this.mode === 'grill' && !this.away && !this.cutting.viewing && !this.acting && !this.service.pop.open;
    const i = !free ? -1 : t?.asked >= 0 ? t.asked : this.pointerSeen ? this.hover : -1, h = this.holes[i];
    const d = h && !h.busy ? cupDoneness(h, this.batter.stats[i], this._done[i]) : null;
    if (t && free && !d) t.asked = -1;
    this.gauges.pick(d ? i : -1);
    this.doneTag.show(d, d && this._edgeBelow(h), t ? t.lowest : this.prompts.el.offsetTop - 6);
  }
  // The point of the grill's edge that is straight below a cup in the picture.
  _edgeBelow(h) {
    const at = this.worldScreen(h.pos.x, this.plateY, h.pos.z), w = GRILL.plateW / 2, d = GRILL.plateD / 2;
    const c = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => this.worldScreen(this.gc.x + x, this.plateY, this.gc.z + z));
    c.forEach((a, i) => { const b = c[(i + 1) % 4]; if (a.x !== b.x && (a.x - at.x) * (b.x - at.x) <= 0) at.y = Math.max(at.y, a.y + (b.y - a.y) * (at.x - a.x) / (b.x - a.x)); });
    return at;
  }

  // Everything fixed on the stall, as a height map the spoon is kept above.
  _bakeClearance() {
    const c = LAYOUT.counter, cp = LAYOUT.canopy;
    const hide = [this.dyn, ...this.service.movable, this.stream, this.steam.points, this.gauges.mesh, ...Object.values(this.tools).filter((t) => !t.standing).map((t) => t.holder)];
    for (const p of this.pans) hide.push(p.userData.scoop.fill, ...p.userData.scoop.chunks);
    const columns = [];
    for (const x of cp.postX) for (const z of cp.postZ) columns.push([x, z, 0.03]);
    this.clearance = new HeightMap(this.batter.renderer, this.scene, {
      x0: c.xMin - 0.35, x1: c.xMax + 0.35, z0: c.zMin - 0.4, z1: c.zMax + 0.5, yMin: c.y - 0.05, yMax: 1.32,
      hide: hide.filter(Boolean), columns,
    });
  }

  _scoopFrame() {
    if (this.away) return;
    const root = this.pans[this.pan], o = root.getWorldPosition(new THREE.Vector3());
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.ray.intersectPlane(new THREE.Plane(UP, -(o.y - 0.02)), new THREE.Vector3());
    this._scoopHit = !!hit;
    if (hit) this.scoopPt.set(hit.x - o.x, 0, hit.z - o.z);
  }

  _poseSpoon(dt) {
    if (this.tipping && !this._takes(this.tipping.hole)) { this.tipping = null; this._emptySpoon(); }
    const sp = this.spoon, tip = this.tipping, held = this.tool === 'fill' || !!tip, scoop = !tip && held && this.mode === 'scoop';
    const carry = this.cursor.clone(); carry.y = this.plateY + this.tools.fill.hover;
    if (tip) { carry.x = tip.hole.pos.x; carry.z = tip.hole.pos.z; }
    this.fed = this.spoonRig.update(dt, {
      mode: !held ? 'rest' : scoop ? 'scoop' : 'carry',
      pan: scoop ? this.pans[this.pan] : null, aim: scoop ? this.scoopPt : null,
      scraping: scoop && this.scraping, lifting: this.leave > 0, load: sp, carry, roll: tip?.over ? 2.8 : 0, up: tip?.up, standing: this._standing(true),
    });
    if (!tip) return;
    tip.over ||= this.spoonRig.arrived;
    // Not before nothing but air is under the filling: the bowl's lip would go through it.
    const fall = this.spoonRig.roll > 2.2 ? sp.letGo(dt) : 0;
    if (fall) { this._pourSpoon(tip.hole, fall); this.tipping = null; }
  }

  _continuous(dt) {
    const b = this.batter, on = this.acting && this.overPlate && this.mode === 'grill';
    const [u, v] = b.uvOf(this.local[0], this.local[1]);
    b.brush = on && this.tool === 'oil' ? { u, v, rate: 5 } : null;
    // Batter is laid along the path since the last frame, so a quick drag leaves an unbroken line.
    b.pour = on && this.tool === 'batter' && this.pourAim.ready ? { u, v, u0: b.pour?.u ?? u, v0: b.pour?.v ?? v, rate: POUR_RATE } : null;
    this.pouring = !!b.pour;
    this.sound.pourLevel = this.pouring ? 1 : 0;
    this.pourTilt += ((this.acting && this.tool === 'batter' ? 1 : 0) - this.pourTilt) * (1 - Math.exp(-dt * 9));
  }

  _cook(dt) {
    let sizzle = 0;
    const rate = 1 / COOK.secondsToGolden, stats = this.batter.stats;
    this.baking = false;
    for (const hole of this.holes) {
      const s = hole.shell, st = stats[hole.i];
      this.batter.solid[hole.i] = s ? 1 : 0;
      this.grill.setOil(hole.i, st.oil);
      let wet = 0, done = 0, lidOn = false;
      const cup = cupDoneness(hole, st, this._done[hole.i]);
      this.gauges.set(hole.i, cup, dt); this.baking ||= !!cup;
      if (s) {
        s.setDone(s.done + dt * rate);
        wet = Math.max(0, 1.25 - s.done * 0.7) * s.fill; done = s.done; lidOn = !!s.lid;
      } else if (st.fill > 0.04) {
        wet = Math.max(0, 1.25 - st.done * 0.7) * Math.min(1, st.fill); done = st.done;
      } else if (hole.filling) {
        const pile = hole.filling;
        pile.done += dt * rate * 0.8; done = pile.done; wet = 0.25 * Math.max(0, 1.4 - done);
        const char = 0.55 * THREE.MathUtils.smoothstep(done, 0.5, 2.2);
        if (pile.asleep && char - (pile.browned ?? 0) > 0.01) { pile.browned = char; for (const p of pile.parts) p.char = Math.max(p.char, char); pile.tint(); }
      }
      wet += Math.min(0.6, st.spill * 250);
      const spill = hole.spill;
      if (spill?.heat > 0) {
        wet += Math.min(0.8, spill.heat * 0.12);
        if (Math.random() < dt * Math.min(5, spill.heat * 0.5)) { const at = spill.parts[Math.floor(Math.random() * spill.parts.length)]; this.steam.emit(hole.pos.x + at.x, this.plateY + 0.01, hole.pos.z + at.z, 1); }
      }
      sizzle += wet;
      // The steam tells how far the side in the mould is; a lid holds a good part of it back.
      if (cup) { const s = steamAt(cup.under); if (Math.random() < s.rate * (lidOn && cup.under < COOK.burntAt ? 0.6 : 1) * dt) this.steam.emit(hole.pos.x, this.plateY + 0.012, hole.pos.z, s.size, s.vel, s.look); }
      else if (Math.random() < wet * dt * 3.2 + (done > COOK.burntAt ? dt * 4 : 0)) this.steam.emit(hole.pos.x, this.plateY + 0.012, hole.pos.z, done > COOK.burntAt ? 1.6 : 1);
    }
    this.gauges.turn(this.rig.cur.az);
    this.sound.sizzleLevel = Math.min(1, sizzle / 4);
  }

  _poseTools(dt) {
    const s = 1 - Math.exp(-dt * 16), sRest = 1 - Math.exp(-dt * 7);
    const q = new THREE.Quaternion(), target = new THREE.Vector3();
    for (const t of Object.values(this.tools)) {
      if (t.id === 'fill' && (this.tool === 'fill' || this.spoonRig.active)) { this._poseSpoon(dt); continue; }
      if (t.pose) { t.pose(dt, t.id === this.tool); continue; }
      if (t.id !== this.tool) {
        t.holder.position.lerp(t.rest.pos, sRest);
        q.setFromEuler(t.rest.rot); t.holder.quaternion.slerp(q, sRest);
        if (t.id === 'batter') this.pourAim.rest();
        continue;
      }
      target.copy(this.cursor); target.y = this.plateY + t.hover;
      const e = t.carryRot.clone();
      if (t.id === 'batter') {
        // The body hangs to the viewer's right of the spout from every side, off the target.
        e.y += this.rig.cur.az;
        e.z = -0.2 + this.pourTilt * 0.5;
        target.y -= this.pourTilt * 0.03;
        this.pourAim.tip(this.cursor, dt, target);
        target.y += this._potLift(t, target, q.setFromEuler(e));
        this.pourAim.carry(t.holder, target, dt);
        t.holder.quaternion.slerp(q, s);
        continue;
      }
      if (t.id === 'oil') {
        const over = this.acting && this.overPlate;
        target.y = this.plateY + (over ? (this.hover >= 0 ? -GRILL.holeDepth * 0.55 : 0.001) : 0.03);
        if (over) { target.x += Math.sin(this.time * 17) * 0.008; target.z += Math.cos(this.time * 13) * 0.008; }
      }
      if (t.id === 'pick') {
        const at = this.hover >= 0 ? this.holes[this.hover] : null, s = at?.shell, pile = s ? s.filling : at?.filling;
        // The tip goes in under a crust, but not through the middle of a heap or a finished cake.
        const top = s?.lid ? s.height + s.gap + s.lid.height * 0.5 : pile ? pile.group.position.y - (s ? 0 : at.pos.y) + pile.top * 0.8 : 0;
        target.y = Math.max(this.plateY + (this.held ? 0.03 : at ? -0.004 : t.hover), at ? at.pos.y + top + (this.held ? 0.03 : 0) : 0);
      }
      t.holder.position.lerp(target, s);
      q.setFromEuler(e); t.holder.quaternion.slerp(q, s);
    }
    if (this.held) {
      const g = this.held.shell.group, tip = this.tools.pick.holder.position;
      target.set(tip.x, this.plateY - GRILL.holeDepth + this.held.lift * (GRILL.holeDepth + 0.022), tip.z);
      // Carried over whatever is heaped up under it.
      for (const c of this._standing()) if (Math.hypot(c.x - tip.x, c.z - tip.z) < 0.6 * (c.r + CAKE_R)) target.y = Math.max(target.y, c.top + 0.004);
      g.position.lerp(target, s);
      q.setFromEuler(new THREE.Euler(0.22 * this.held.lift, 0, 0.12 * this.held.lift)); g.quaternion.slerp(q, s);
    }
    this.pourAim.draw(dt, { held: this.tool === 'batter', pouring: this.pouring, tip: this.tools.batter.holder.position, time: this.time });
  }

  // Every cake and heap on the grill and the display plate, as an upright cylinder; with `spills`
  // also the filling that lies on the grill plate itself.
  _standing(spills = false) {
    const out = [...this.tray.map((c) => ({ x: c.x, z: c.z, r: c.r, top: c.y + c.h })), ...this.service.standing];
    for (const h of this.holes) {
      if (spills && h.spill) out.push({ x: h.pos.x, z: h.pos.z, r: h.spill.reach, top: this.plateY + h.spill.top });
      const s = h.shell, pile = s ? s.filling : h.filling;
      if (!s && !pile) continue;
      const heap = pile ? (s ? h.pos.y : 0) + pile.group.position.y + pile.top : 0;
      out.push({ x: h.pos.x, z: h.pos.z, r: Math.max(CAKE_R, pile?.reach ?? 0), top: Math.max(heap, s ? h.pos.y + s.height + (s.lid ? s.gap + s.lid.height : 0) : 0) });
    }
    return out;
  }

  // How far the pot, posed at `at` with rotation `q`, must rise to clear everything under it.
  _potLift(t, at, q) {
    const pts = this._potPts ??= [], v = new THREE.Vector3(), pad = 0.005, hm = this.clearance, standing = this._standing();
    pts.length = 0;
    let need = 0;
    for (const s of t.obj.userData.probes) {
      v.copy(s.p).applyQuaternion(q).add(at);
      if (hm) pts.push({ x: v.x, y: v.y, z: v.z, r: s.r });
      else need = Math.max(need, this.plateY + pad - (v.y - s.r));
      for (const c of standing) if (Math.hypot(v.x - c.x, v.z - c.z) < c.r + s.r + pad) need = Math.max(need, c.top + pad - (v.y - s.r));
    }
    return Math.max(need, hm ? hm.sink(pts, pad) : 0);
  }

  // Keyboard actions only; what the mouse can do is shown by the cursor.
  _prompts() {
    const P = this.cutting.prompts(), scoop = this.mode === 'scoop';
    const carrying = this.tool === 'fill' && this.spoon.ml > 1;
    // While the knife is cutting, Esc waits.
    if (this.cutting.knifeState !== 'busy' && this.tool === 'fill') P.push({ keys: ['Esc'], text: carrying ? '倒掉' : '放下' });
    else if (this.cutting.knifeState !== 'busy' && this.tool) P.push({ keys: ['Esc'], text: this.held || this.tool === 'cake' ? '放回' : '放下' });
    if (this.tool && !scoop && !carrying) P.push({ keys: ['1', '2', '3'], text: '換工具' });
    P.push(...this.service.prompts());
    if (this._freeView()) {
      P.push({ keys: ['1'], text: '油刷' }, { keys: ['2'], text: '麵糊' }, { keys: ['3'], text: '鐵籤' });
      if (this.tray.length && this.service.guest) P.push({ keys: ['5'], text: '拿餅來丟' });
      if (this.tray.length) P.push({ keys: ['C'], text: '回收紅豆餅' });
      if (this.messy) P.push({ keys: ['X'], text: '清理鐵板' });
    }
    P.push({ gap: true }, { keys: ['W', 'A', 'S', 'D'], text: '移動' });
    if (!scoop && this.rig.turned) P.push({ keys: ['R'], text: '回正' });
    this.prompts.set(P);
    this.badge.set(scoop ? '長按拖曳挖餡' : this.spices.holding ? '在盤子上長按拖曳撒佐料' : this.tool === 'cake' ? (this.service.guest ? '點客人，丟過去！' : '點哪裡就丟哪裡') : null);
  }

  // ---------- helpers for automated checks ----------
  holeScreen(i) { const p = this.holes[i].pos; return this.worldScreen(p.x, this.plateY, p.z); }
  beadScreen(i) { const p = this.gauges.bead(i, this.camera, new THREE.Vector3()); return this.worldScreen(p.x, p.y, p.z); }
  worldScreen(x, y, z) {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.dom.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }
  snapshot() {
    const r = (v, n = 2) => +v.toFixed(n);
    const heap = (p) => ({ fillingMl: r(p?.ml ?? 0, 1), flavors: p ? Object.fromEntries(Object.entries(p.flavors).map(([k, v]) => [k, r(v, 1)])) : {}, heapMm: r((p?.top ?? 0) * 1000, 1), settled: p?.asleep ?? true });
    return {
      cutting: this.cutting.snapshot(),
      tool: this.tool, mode: this.mode, held: !!this.held, spoonMl: r(this.spoon.ml, 1), tray: this.tray.length, made: this.stats.made,
      holes: this.holes.map((h) => {
        const st = this.batter.stats[h.i], s = h.shell;
        return {
          fill: r(s ? s.fill : st.fill), done: r(s ? s.done : st.done), spillMm: r(st.spill * 1000), oil: r(st.oil), solid: !!s, lid: !!s?.lid,
          ...heap(s ? s.filling : h.filling), spillMl: r(h.spill?.ml ?? 0, 1), gap: s ? r(s.gap * 1000, 1) : 0, skirt: s ? r(s.skirtCoverage) : 0, busy: h.busy,
        };
      }),
      trayCakes: this.tray.map((c) => ({ h: r(c.h * 1000, 1), r: r(c.r * 1000, 1), y: r((c.y - LAYOUT.tray.center[1]) * 1000, 1), shells: [c.base, c.lid].filter((s) => s?.isShell).length, ...heap(c.base.filling), baseFill: r(c.base.fill), lidFill: c.lid ? r(c.lid.fill) : 0, skirt: r(Math.max(c.base.skirtCoverage, c.lid?.skirtCoverage ?? 0)) })),
      spoonFlavors: heap(this.spoon).flavors, drops: this.drops.count, dropsMl: r(this.drops.items.reduce((a, d) => a + d.p.v, 0), 1), goneMl: r(this.drops.gone, 1), shedMl: r(this.drops.fallen, 1),
    };
  }
}

export { CAKE_DIM };
