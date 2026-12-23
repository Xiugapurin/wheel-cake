import * as THREE from 'three';
import { GRILL, COOK, FLAVORS } from './config.js';
import { LAYOUT } from './layout.js';
import { Shell, initCakeAssets, makeDollop, dollopScale, squash, CAKE_DIM } from './cake.js';
import { easeInOut, easeOut, easeOutBack } from './fx.js';
import { Prompts, Badge, Confirm } from './ui.js';
import { SpoonRig } from './spoon.js';
import { HeightMap } from './clearance.js';
import { PourAim } from './pour.js';

const UP = new THREE.Vector3(0, 1, 0);
const TOOL_KEYS = { 1: 'oil', 2: 'batter', 3: 'pick' };
const SPOON_MAX_ML = 70;
const SPOON_HEAP = new THREE.Vector3(0.8, 1.05, 0.72);   // a heaped spoonful: narrower than a settled dollop, and taller
const POUR_RATE = 380;          // mm of batter per second at the centre of the stream

export class Game {
  constructor({ scene, camera, rig, dom, grill, toolset, steam, sound, tweens, pans, batter, cutting }) {
    Object.assign(this, { scene, camera, rig, dom, grill, steam, sound, tweens, batter, cutting });
    this.tools = toolset.tools;
    this.proxies = toolset.proxies;
    this.pans = pans ?? [];
    this.assets = initCakeAssets();
    this.dyn = new THREE.Group(); this.dyn.name = 'cakes';
    scene.add(this.dyn);

    const gc = new THREE.Vector3().fromArray(GRILL.center);
    this.gc = gc; this.plateY = gc.y;
    this.holes = grill.holes.map((h, i) => ({
      i, shell: null, filling: null, busy: false,
      pos: new THREE.Vector3(gc.x + h.x, gc.y - GRILL.holeDepth, gc.z + h.z),
    }));
    this.tool = null;
    this.mode = 'grill';
    this.pan = -1;
    this.spoon = { ml: 0, flavor: null, mesh: null };
    this.held = null;
    this.acting = false; this.scraping = false;
    this.hover = -1; this.overPlate = false; this.local = [0, 0];
    this.tray = [];
    this.ray = new THREE.Raycaster();
    this.ndc = new THREE.Vector2(0, 0);
    this.cursor = new THREE.Vector3(gc.x, gc.y, gc.z);
    this.plane = new THREE.Plane(UP, -gc.y);
    this.scoopPt = new THREE.Vector3(); this.leave = 0;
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
    this._bind();
    cutting.attach(this);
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
    dom.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', () => this._up());
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (TOOL_KEYS[k] && this.mode === 'grill') this.selectTool(this.tool === TOOL_KEYS[k] ? null : TOOL_KEYS[k]);
      if (k === 'escape' && !this.cutting.escape()) { if (this.mode === 'scoop') this._exitScoop(true); else this.selectTool(null); }
      if (k === 'x' && !this.tool) this.batter.wipe();
      if (k === 'c' && this._freeView() && this.tray.length) this._askClearTray();
      if (k === '4' && !this.tool && this.mode === 'grill') this.cutting.pickUpKnife();
      if (k === 'z' && !this.tool) { if (this.cutting.viewing) this.cutting.eat(); else this.cutting.clear(); }
      if (k === 'm') this.sound.setEnabled(!this.sound.enabled);
    });
  }

  // ---------- tools ----------
  selectTool(id) {
    if (id) this.cutting.leave();
    if (this.held && id !== 'pick') this._putBack();
    if (this.tool === 'fill' && id !== 'fill') this._emptySpoon();
    if (id === 'fill' && this.tool !== 'fill') this.spoonRig.pickUp();
    this.tool = id;
    this.acting = false;
    if (id) this.sound.clink();
  }
  _emptySpoon() {
    this.spoon.ml = 0; this.spoon.flavor = null;
    this.tools.fill.obj.userData.load.clear(); this.spoon.mesh = null;
    this.spoonRig.setHeap(0);
  }
  _syncSpoon() {
    const load = this.tools.fill.obj.userData.load, sp = this.spoon;
    if (sp.ml < 0.5) { load.clear(); sp.mesh = null; this.spoonRig.setHeap(0); return; }
    if (!sp.mesh || sp.mesh.userData.flavor !== sp.flavor) {
      load.clear();
      sp.mesh = makeDollop(sp.flavor, sp.ml); sp.mesh.rotation.y = 0;
      load.add(sp.mesh);
    }
    sp.mesh.userData.ml = sp.ml;
    const sc = dollopScale(sp.ml, sp.mesh.scale).multiply(SPOON_HEAP);
    // Low enough that its flattened underside beds into the bowl without coming out below it.
    sp.mesh.position.y = 0.42 * sc.y - 0.0048;
    this.spoonRig.setHeap(sc.x * 1.15, sc.z * 1.15);
  }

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
    const items = this.tray.filter((c) => !c.moving).map((c) => c.group);
    const th = this.ray.intersectObjects(items, true)[0];
    if (th) { let o = th.object; while (o && !o.userData.trayItem) o = o.parent; out.trayItem = o?.userData.trayItem ?? null; }
    if (this.ray.intersectObject(this.trayHit, false)[0]) out.tray = true;
    const rh = this.ray.intersectObjects(this.proxies.filter((m) => m.userData.tool !== this.tool && m.userData.tool !== 'fill'), false)[0];
    if (rh) out.tool = rh.object.userData.tool;
    const ph = this.ray.intersectObjects(this.pans, true)[0];
    if (ph) { let o = ph.object; while (o && o.userData.pan === undefined) o = o.parent; out.pan = o ? o.userData.pan : -1; }
    return out;
  }
  _down(e) {
    this.sound.start();
    this.dom.focus();
    this._setNdc(e);
    if (e.button === 2 || e.button === 1) {
      if (this.mode === 'scoop') this._exitScoop(false); else this.rig.startDrag(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0) return;
    this.pointerSeen = true;
    this.pressedHot = !!this._hoverCursor();
    if (this.mode === 'scoop') {
      this._scoopFrame();
      if (this._overPan()) { this.scraping = true; this.leave = 0; this.sound.plop(); } else this._exitScoop(false);
      return;
    }
    this._updateCursor();
    if ((this.tool === 'oil' || this.tool === 'batter') && this.overPlate) {
      this.acting = true;
      if (this.tool === 'oil') this.sound.brush();
      this.sound.hiss();
      return;
    }
    if (this.cutting.pointerDown(this.ray, e)) return;
    const p = this._pickScene();
    if (p.hole >= 0 && this.tool === 'fill') return this._deposit(this.holes[p.hole]);
    if (p.hole >= 0 && this.tool === 'pick') return this._pickAction(this.holes[p.hole]);
    if (this.held && p.tray) return this._heldToTray();
    if (p.trayItem?.lid && !this.tool) return this.cutting.take(p.trayItem);
    if (p.pan >= 0 && !this.held) return this._enterScoop(p.pan);
    if (p.tool) return this.selectTool(p.tool);
    this.rig.startDrag(e.clientX, e.clientY);
  }
  _move(e) {
    this.pointerSeen = true;
    this._setNdc(e);
    if (this.rig.dragging) this.rig.moveDrag(e.clientX, e.clientY);
  }
  _up() {
    this.acting = false; this.rig.endDrag(); this.pressedHot = false;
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
    if (!this.pointerSeen) return null;
    this.ray.setFromCamera(this.ndc, this.camera);
    for (const fn of this.hoverProbes) { const c = fn(this.ray, this); if (c) return c === true ? 'grab' : c; }
    if (this.tool) return null;
    const p = this._pickScene();
    return p.tool || p.pan >= 0 || (p.trayItem && p.trayItem.lid) ? 'grab' : null;
  }
  _syncCursor() {
    let css = this._hoverCursor() ?? (this.tool ? 'none' : 'default');
    if (this.rig.dragging) css = this.tool ? 'none' : 'default';
    else if (this.pressedHot && (css === 'grab' || css === 'default')) css = 'grabbing';
    if (css !== this._css) { this._css = css; this.dom.style.cursor = css; }
  }

  // ---------- filling: scoop ----------
  _enterScoop(i) {
    const flavor = FLAVORS[i].id;
    if (this.spoon.flavor !== flavor) this._emptySpoon();
    if (this.tool !== 'fill') this.selectTool('fill');
    this.spoon.flavor = flavor;
    this.mode = 'scoop'; this.pan = i; this.scraping = false; this.leave = 0;
    const c = this.pans[i].getWorldPosition(new THREE.Vector3());
    this.rig.focus(new THREE.Vector3(c.x, c.y - 0.02, c.z), 0.4, 60);
  }
  _exitScoop(discard) {
    this.mode = 'grill'; this.pan = -1; this.scraping = false; this.leave = 0;
    this.rig.unfocus();
    if (discard || this.spoon.ml < 1) this.selectTool(null);
  }
  _overPan() {
    const s = this.pans[this.pan].userData.scoop, p = this.scoopPt;
    return this._scoopHit && Math.abs(p.x) <= s.hx + 0.012 && Math.abs(p.z) <= s.hz + 0.012;
  }
  _deposit(hole) {
    const sp = this.spoon, st = this.batter.stats[hole.i];
    if (sp.ml < 1 || hole.busy) return;
    const solid = hole.shell;
    if (solid ? !!solid.lid : st.fill < 0.2) return;
    const ml = sp.ml, flavor = sp.flavor;
    const from = this.tools.fill.holder.position.clone();
    this.selectTool(null);
    let d = solid ? solid.filling : hole.filling;
    const surface = () => (solid ? solid.height : Math.max(0.002, this.batter.stats[hole.i].level)) - 0.003;
    if (d) {
      // More on top of what is already there: the heap grows, and takes on the mix's colour.
      const total = d.userData.ml + ml;
      if (d.userData.flavor !== flavor) {
        d.material = d.material.clone();
        d.material.color.lerp(this.assets.fillMats[flavor].color, ml / total);
      }
      d.userData.ml = total;
      const s0 = d.scale.clone(), s1 = dollopScale(total);
      this.tweens.add(0.3, (k) => d.scale.lerpVectors(s0, s1, k), () => this.sound.plop(), easeOutBack);
      return;
    }
    d = makeDollop(flavor, ml);
    const target = d.scale.clone();
    if (solid) solid.setFilling(d); else { hole.filling = d; d.position.copy(hole.pos); this.dyn.add(d); }
    const baseY = solid ? 0 : hole.pos.y, y0 = from.y - (solid ? hole.pos.y : 0), small = target.clone().multiplyScalar(0.75);
    d.userData.dropping = true;
    this.tweens.add(0.28, (k) => {
      d.position.y = THREE.MathUtils.lerp(y0, baseY + surface(), k * k);
      d.scale.lerpVectors(small, target, k);
    }, () => {
      d.userData.dropping = false;
      this.sound.plop();
      this.tweens.add(0.35, (k) => { d.scale.y = target.y * (1 - 0.18 * Math.sin(k * Math.PI)); });
    }, (k) => k);
  }

  // ---------- pick ----------
  // What the pick would do on this hole right now; drives both the click and the prompt.
  _pickIntent(hole) {
    const st = this.batter.stats[hole.i], s = hole.shell;
    if (hole.busy) return { kind: 'none' };
    if (this.held) {
      if (s) return s.lid ? { kind: 'none', why: '這顆已經蓋好了' } : { kind: 'merge', text: '蓋上去' };
      if (st.fill >= 0.2) return { kind: 'merge', text: '蓋上去' };
      return { kind: 'place', text: '放進這格' };
    }
    if (s) {
      if (s.lid) return { kind: 'tray', text: '移到展示盤' };
      if (s.filling) return { kind: 'none', why: '先挑一片沒加餡的餅殼來蓋' };
      return { kind: 'lift', text: '挑起餅殼' };
    }
    if (st.fill < 0.06) return { kind: 'none' };
    if (hole.filling) return { kind: 'none', why: '先挑一片沒加餡的餅殼來蓋' };
    if (st.done < COOK.setAt) return { kind: 'none', why: '麵糊還沒凝固' };
    return { kind: 'lift', text: '挑起餅殼' };
  }
  // Turns the batter in a cup into a solid shell and removes it from the fluid.
  _solidify(hole) {
    const st = this.batter.stats[hole.i];
    const shell = new Shell(this.batter.sample(hole.i), st.done);
    shell.group.position.copy(hole.pos);
    this.dyn.add(shell.group);
    this.batter.eraseCup(hole.i);
    st.fill = 0; st.level = 0; st.done = 0; st.spill = 0;
    if (hole.filling) { shell.group.attach(hole.filling); shell.setFilling(hole.filling); hole.filling = null; }
    return shell;
  }
  _pickAction(hole) {
    const it = this._pickIntent(hole);
    if (it.kind === 'none') return;
    this.sound.tick();
    if (it.kind === 'tray') return this._toTray(hole);
    if (it.kind === 'merge') return this._merge(hole);
    if (it.kind === 'place') return this._moveHeldTo(hole);
    const shell = hole.shell ?? this._solidify(hole);
    hole.shell = null;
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
    const g = shell.group, p0 = g.position.clone(), q0 = g.quaternion.clone(), q1 = new THREE.Quaternion();
    this.tweens.add(0.3, (k) => {
      g.position.lerpVectors(p0, hole.pos, k); g.position.y += Math.sin(k * Math.PI) * 0.02;
      g.quaternion.slerpQuaternions(q0, q1, k);
    }, () => { hole.shell = shell; hole.busy = false; this.sound.thud(); });
  }

  _merge(hole) {
    const h = this.held, lid = h.shell;
    const base = hole.shell ?? this._solidify(hole);
    hole.shell = base;
    this.held = null; hole.busy = true;
    const fill = base.filling, sq = fill ? squash(fill.userData.ml) : { a: 0, c: 0, gap: 0 };
    const g = lid.group, p0 = g.position.clone(), q0 = g.quaternion.clone();
    const p1 = hole.pos.clone(); p1.y += base.height + sq.gap + lid.height;
    // Flip about the horizontal axis perpendicular to the travel direction.
    const dir = p1.clone().sub(p0); dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
    const axis = new THREE.Vector3().crossVectors(UP, dir.normalize()).normalize();
    const qa = new THREE.Quaternion(), level = new THREE.Quaternion(), qt = new THREE.Quaternion();
    this.tweens.add(0.5, (k) => {
      g.position.lerpVectors(p0, p1, k);
      g.position.y += Math.sin(k * Math.PI) * 0.04;
      qa.setFromAxisAngle(axis, Math.PI * easeInOut(Math.min(1, k * 1.15)));
      // The tilt it had on the pick eases out so it lands flat.
      g.quaternion.copy(qa).multiply(qt.slerpQuaternions(q0, level, Math.min(1, k * 1.3)));
    }, () => {
      base.group.attach(g);
      base.lid = lid; base.gap = sq.gap;
      hole.busy = false;
      this.sound.thud();
      if (fill) {
        const s0 = fill.scale.clone(), s1 = new THREE.Vector3(sq.a, sq.c, sq.a), y0 = fill.position.y, y1 = base.height + sq.gap / 2;
        this.tweens.add(0.3, (k) => { fill.scale.lerpVectors(s0, s1, k); fill.position.y = THREE.MathUtils.lerp(y0, y1, k); }, null, easeOutBack);
      }
      for (let n = 0; n < 5; n++) this.steam.emit(hole.pos.x, hole.pos.y + 0.03, hole.pos.z, 1.3);
    }, easeInOut);
  }

  // ---------- tray ----------
  _slot(n) {
    const t = LAYOUT.tray, per = t.nx * t.nz, layer = Math.floor(n / per), k = n % per;
    const ix = k % t.nx, iz = Math.floor(k / t.nx);
    const off = layer % 2 ? t.pitch * 0.25 : 0;
    return { x: t.center[0] + (ix - (t.nx - 1) / 2) * t.pitch + off, z: t.center[2] + (iz - (t.nz - 1) / 2) * t.pitch + off, layer };
  }
  _freeSlot() {
    const used = new Set(this.tray.map((c) => c.slot));
    let n = 0; while (used.has(n)) n++;
    return n;
  }
  _stackY(slot) {
    const t = LAYOUT.tray, layer = Math.floor(slot / (t.nx * t.nz));
    return t.center[1] + layer * (2 * CAKE_DIM.H + 0.008);
  }
  _toTray(hole) {
    const s = hole.shell; hole.shell = null;
    this._fly({ base: s, lid: s.lid, gap: s.gap, group: s.group, h: s.height + s.gap + (s.lid ? s.lid.height : 0), flip: false });
    this.stats.made++;
  }
  _heldToTray() {
    const s = this.held.shell; this.held = null;
    this._fly({ base: s, lid: null, gap: 0, group: s.group, h: s.height, flip: true });
  }
  _fly(cake) {
    const t = LAYOUT.tray, per = t.nx * t.nz;
    if (this.tray.length >= per * 2) this._retire(this.tray[0]);
    cake.slot = this._freeSlot();
    cake.t0 ??= this.time;
    const sl = this._slot(cake.slot);
    const y = this._stackY(cake.slot) + (cake.flip ? cake.h : 0);
    const g = cake.group, p0 = g.position.clone(), q0 = g.quaternion.clone();
    const p1 = new THREE.Vector3(sl.x, y, sl.z);
    const spin = new THREE.Quaternion().setFromAxisAngle(UP, (Math.random() - 0.5) * 2);
    const q1 = cake.flip ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI).premultiply(spin) : spin;
    cake.moving = true;
    g.userData.trayItem = cake;
    this.tray.push(cake);
    this.tweens.add(0.75, (k) => {
      g.position.lerpVectors(p0, p1, k);
      g.position.y += Math.sin(k * Math.PI) * 0.12;
      g.quaternion.slerpQuaternions(q0, q1, k);
    }, () => { cake.moving = false; this.sound.thud(); });
  }
  _retire(cake) {
    if (!cake) return;
    const g = cake.group; this.tray.splice(this.tray.indexOf(cake), 1);
    const s0 = g.scale.clone();
    this.tweens.add(0.3, (k) => g.scale.copy(s0).multiplyScalar(1 - k), () => {
      this.dyn.remove(g); cake.base.dispose(); cake.lid?.dispose();
    });
  }
  clearTray() { for (const c of [...this.tray]) if (!c.moving) this._retire(c); }
  _askClearTray() {
    this.rig.keys.clear();
    this.confirm.ask('回收展示台上的紅豆餅？', () => this.clearTray());
  }
  _freeView() { return !this.tool && this.mode === 'grill' && !this.cutting.viewing; }

  // ---------- frame ----------
  _updateCursor() {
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
    this._updateCursor();
    if (!this.clearance) this._bakeClearance();
    if (this.mode === 'scoop') {
      this._scoopFrame();
      if (this.leave > 0 && (this.leave -= dt) <= 0) this._exitScoop(false);
    }
    this._continuous(dt);
    this.batter.update(dt);
    this._cook(dt);
    this._poseTools(dt);
    this.cutting.update(dt);
    this.sound.update();
    this._prompts();
    this._syncCursor();
  }

  // Everything fixed on the stall, as a height map the spoon is kept above.
  _bakeClearance() {
    const c = LAYOUT.counter, cp = LAYOUT.canopy;
    const hide = [this.dyn, this.stream, this.steam.points, ...Object.values(this.tools).map((t) => t.holder)];
    for (const p of this.pans) hide.push(p.userData.scoop.fill, p.userData.scoop.chunks);
    const columns = [];
    for (const x of cp.postX) for (const z of cp.postZ) columns.push([x, z, 0.03]);
    this.clearance = new HeightMap(this.batter.renderer, this.scene, {
      x0: c.xMin - 0.35, x1: c.xMax + 0.35, z0: c.zMin - 0.4, z1: c.zMax + 0.5, yMin: c.y - 0.05, yMax: 1.32,
      hide: hide.filter(Boolean), columns,
    });
  }

  _scoopFrame() {
    const root = this.pans[this.pan], o = root.getWorldPosition(new THREE.Vector3());
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.ray.intersectPlane(new THREE.Plane(UP, -(o.y - 0.02)), new THREE.Vector3());
    this._scoopHit = !!hit;
    if (hit) this.scoopPt.set(hit.x - o.x, 0, hit.z - o.z);
  }

  _poseSpoon(dt) {
    const sp = this.spoon, held = this.tool === 'fill', scoop = held && this.mode === 'scoop';
    const carry = this.cursor.clone(); carry.y = this.plateY + this.tools.fill.hover;
    const got = this.spoonRig.update(dt, {
      mode: !held ? 'rest' : scoop ? 'scoop' : 'carry',
      pan: scoop ? this.pans[this.pan] : null, aim: scoop ? this.scoopPt : null,
      scraping: scoop && this.scraping, lifting: this.leave > 0,
      room: SPOON_MAX_ML - sp.ml, full: sp.ml / SPOON_MAX_ML, carry,
    });
    if (got > 0) { sp.ml = Math.min(SPOON_MAX_ML, sp.ml + got); this._syncSpoon(); }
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
    for (const hole of this.holes) {
      const s = hole.shell, st = stats[hole.i];
      this.batter.solid[hole.i] = s ? 1 : 0;
      this.grill.setOil(hole.i, st.oil);
      let wet = 0, done = 0, lidOn = false;
      if (s) {
        s.setDone(s.done + dt * rate);
        wet = Math.max(0, 1.25 - s.done * 0.7) * s.fill; done = s.done; lidOn = !!s.lid;
      } else if (st.fill > 0.04) {
        wet = Math.max(0, 1.25 - st.done * 0.7) * Math.min(1, st.fill); done = st.done;
        // Filling rides on the batter as its level changes.
        const d = hole.filling;
        if (d && !d.userData.dropping) d.position.y += (hole.pos.y + Math.max(0.002, st.level) - 0.003 - d.position.y) * Math.min(1, dt * 8);
      }
      wet += Math.min(0.6, st.spill * 250);
      sizzle += wet;
      const p = (lidOn ? 0.35 : 1) * wet * dt * 3.2 + (done > COOK.burntAt ? dt * 4 : 0);
      if (Math.random() < p) this.steam.emit(hole.pos.x, this.plateY + 0.012, hole.pos.z, done > COOK.burntAt ? 1.6 : 1);
    }
    this.sound.sizzleLevel = Math.min(1, sizzle / 4);
  }

  _poseTools(dt) {
    const s = 1 - Math.exp(-dt * 16), sRest = 1 - Math.exp(-dt * 7);
    const q = new THREE.Quaternion(), target = new THREE.Vector3();
    for (const t of Object.values(this.tools)) {
      if (t.id === 'fill' && (this.tool === 'fill' || this.spoonRig.active)) { this._poseSpoon(dt); continue; }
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
      if (t.id === 'pick') target.y = this.plateY + (this.held ? 0.03 : this.hover >= 0 ? -0.004 : t.hover);
      t.holder.position.lerp(target, s);
      q.setFromEuler(e); t.holder.quaternion.slerp(q, s);
    }
    if (this.held) {
      const g = this.held.shell.group, tip = this.tools.pick.holder.position;
      target.set(tip.x, this.plateY - GRILL.holeDepth + this.held.lift * (GRILL.holeDepth + 0.022), tip.z);
      g.position.lerp(target, s);
      q.setFromEuler(new THREE.Euler(0.22 * this.held.lift, 0, 0.12 * this.held.lift)); g.quaternion.slerp(q, s);
    }
    this.pourAim.draw(dt, { held: this.tool === 'batter', pouring: this.pouring, tip: this.tools.batter.holder.position, time: this.time });
  }

  // How far the pot, posed at `at` with rotation `q`, must rise to clear everything under it.
  _potLift(t, at, q) {
    const pts = this._potPts ??= [], v = new THREE.Vector3(), pad = 0.005, hm = this.clearance;
    pts.length = 0;
    let need = 0;
    for (const s of t.obj.userData.probes) {
      v.copy(s.p).applyQuaternion(q).add(at);
      if (hm) pts.push({ x: v.x, y: v.y, z: v.z, r: s.r });
      else need = Math.max(need, this.plateY + pad - (v.y - s.r));
    }
    return Math.max(0, hm ? hm.sink(pts, pad) : need);
  }

  // Keyboard actions only; what the mouse can do is shown by the cursor.
  _prompts() {
    const P = this.cutting.prompts(), scoop = this.mode === 'scoop';
    const carrying = this.tool === 'fill' && this.spoon.ml > 1;
    if (this.tool === 'fill') P.push({ keys: ['Esc'], text: carrying ? '倒掉' : '放下' });
    else if (this.tool) P.push({ keys: ['Esc'], text: this.held ? '放回' : '放下' });
    if (this.tool && !scoop && !carrying) P.push({ keys: ['1', '2', '3'], text: '換工具' });
    if (this._freeView()) {
      P.push({ keys: ['1'], text: '油刷' }, { keys: ['2'], text: '麵糊' }, { keys: ['3'], text: '鐵籤' });
      if (this.tray.length) P.push({ keys: ['C'], text: '回收紅豆餅' });
    }
    P.push({ gap: true }, { keys: ['W', 'A', 'S', 'D'], text: '視角' });
    const g = this.rig.goal, h = this.rig.restPose;
    if (!scoop && (Math.abs(g.az - h.az) > 0.02 || Math.abs(g.el - h.el) > 0.02 || Math.abs(g.dist - h.dist) > 0.02 || this.rig.panGoal.lengthSq() > 1e-4)) P.push({ keys: ['R'], text: '回正' });
    this.prompts.set(P);
    this.badge.set(scoop ? (this.spoon.ml >= SPOON_MAX_ML - 0.5 ? '湯匙滿了' : '長按拖曳挖餡') : null);
  }

  // ---------- helpers for automated checks ----------
  holeScreen(i) { const p = this.holes[i].pos; return this.worldScreen(p.x, this.plateY, p.z); }
  worldScreen(x, y, z) {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.dom.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }
  snapshot() {
    const r = (v, n = 2) => +v.toFixed(n);
    return {
      cutting: this.cutting.snapshot(),
      tool: this.tool, mode: this.mode, held: !!this.held, spoonMl: r(this.spoon.ml, 1), tray: this.tray.length, made: this.stats.made,
      holes: this.holes.map((h) => {
        const st = this.batter.stats[h.i], s = h.shell;
        return {
          fill: r(s ? s.fill : st.fill), done: r(s ? s.done : st.done), spillMm: r(st.spill * 1000), oil: r(st.oil), solid: !!s, lid: !!s?.lid,
          fillingMl: r((s ? s.filling : h.filling)?.userData.ml ?? 0, 1), skirt: s ? r(s.skirtCoverage) : 0,
        };
      }),
      trayCakes: this.tray.map((c) => ({ h: r(c.h * 1000, 1), fillingMl: r(c.base.filling?.userData.ml ?? 0, 1), baseFill: r(c.base.fill), lidFill: c.lid ? r(c.lid.fill) : 0, skirt: r(Math.max(c.base.skirtCoverage, c.lid?.skirtCoverage ?? 0)) })),
    };
  }
}

export { CAKE_DIM };
