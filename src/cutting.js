import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { GRILL, FLAVORS, COOK } from './config.js';
import { AshHeap, ASH } from './ash.js';
import { buildBoard, buildKnife, KNIFE } from './knife.js';
import { Ooze, Reservoir, mixRheology, batterRheology, FACE } from './ooze.js';
import { cutCake, capMaterial } from './cutgeo.js';
import { Shell, Bare, initCakeAssets, CAKE_DIM } from './cake.js';
import { Pile, blend, getFillingMaterial, splitPortions } from './filling/pile.js';
import { FLAVOR_INDEX } from './filling/look.js';
import { Morsels, Strings } from './filling/morsels.js';
import { enqueue, finishJob } from './core/jobs.js';
import { texSet } from './core/materials.js';
import { cutTexture } from './texture.js';
import { easeInOut, easeOut, easeOutBack } from './fx.js';

const UP = new THREE.Vector3(0, 1, 0);
const XAXIS = new THREE.Vector3(1, 0, 0);
const B = LAYOUT.board;
const HOVER = 0.034;              // how far above the cake the held knife rides
const HAND = 0.3;                 // the knife is held turned this far toward the right hand
const OPEN = { angle: 0.4, apart: 0.0065, wedge: 0.0011 };
const CRUMB_DENSITY = 550;        // kg/m³, a set batter cake; its weight bears on the filling
const lin = (c) => new THREE.Color(c).convertSRGBToLinear();
const FREE_ML = 34;               // more filling than this mostly stays put when a cake is opened

const shellsOf = (cake) => [cake.base, cake.lid].filter((s) => s?.isShell);
// Mean doneness of the cake, weighted by how much batter each shell holds.
export function cakeDoneness(cake) {
  const shells = shellsOf(cake);
  if (!shells.length) return cake.base.done;
  return shells.reduce((a, s) => a + s.done * s.fill, 0) / shells.reduce((a, s) => a + s.fill, 0);
}
// Burnt right through: such a cake falls to ash under the knife.
const charred = (cake) => shellsOf(cake).length > 0 && cakeDoneness(cake) > COOK.burntAt - 1e-6;

// The cutting board, its knife, and whatever cake is on the board.
export class CuttingStation {
  constructor({ M, scene, renderer }) {
    this.scene = scene;
    this.board = buildBoard();
    scene.add(this.board);
    this.center = new THREE.Vector3().fromArray(B.center);
    this.knife = buildKnife(M);
    this.holder = new THREE.Group();
    this.holder.add(this.knife);
    scene.add(this.holder);

    const K = LAYOUT.knife, mid = KNIFE.blade / 2 + KNIFE.handle / 2 - 0.02;
    this.rest = {
      pos: new THREE.Vector3(K[0], K[1] + 0.0046, K[2] - mid),
      quat: new THREE.Quaternion().setFromAxisAngle(XAXIS, -0.041)
        .multiply(new THREE.Quaternion().setFromAxisAngle(UP, -Math.PI / 2))
        .multiply(new THREE.Quaternion().setFromAxisAngle(XAXIS, Math.PI / 2)),
    };
    this.holder.position.copy(this.rest.pos); this.holder.quaternion.copy(this.rest.quat);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.045, KNIFE.blade + KNIFE.handle + 0.03), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.set(K[0], K[1] + 0.02, K[2]);
    scene.add(hit);
    this.knifeHit = hit;

    const A = initCakeAssets();
    this.crumbDetail = texSet('cake_crumb_sponge').normalMap ?? A.tex.crumbNormal;
    this.ooze = new Ooze(renderer, this.board, A.tex.chunkyNormal);
    this.item = null;                 // { cake, stage: 'flying' | 'whole' | 'cutting' | 'cut', cut, info }
    this.viewing = false;
    this.knifeState = 'rest';         // 'rest' | 'held' | 'busy'
    this.heading = 0;
    this.target = new THREE.Vector3().copy(this.center);
    this.landing = false;             // on its way back to the rest
    this.cuts = 0; this.steamFor = 0;
    this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._v = new THREE.Vector3();
    this._plane = new THREE.Plane(UP, 0);
  }

  attach(game) {
    this.game = game;
    game.addHoverProbe((ray) => this._hover(ray));
  }

  get holding() { return this.knifeState !== 'rest'; }
  get busy() { return this.knifeState === 'busy' || this.item?.stage === 'flying'; }
  get occupied() { return !!this.item; }

  // ---------- pointer ----------
  _overCake(ray) {
    const it = this.item;
    return !!it && it.stage === 'whole' && ray.intersectObject(it.cake.group, true).length > 0;
  }
  _hover(ray) {
    if (this.knifeState !== 'rest') return 'none';
    if (this.game.mode !== 'grill') return null;
    if (ray.intersectObject(this.knifeHit, false).length) return true;
    return this._overCake(ray) ? true : null;
  }
  // Left click; `ray` is already set from the pointer. Returns true when the click was used.
  pointerDown(ray) {
    if (this.knifeState === 'held') {
      if (this._overCake(ray)) { this._cut(); return true; }
      return false;
    }
    if (ray.intersectObject(this.knifeHit, false).length) { this._pickUp(); return true; }
    if (this._overCake(ray)) { this._sendBack(); return true; }
    return false;
  }
  escape() {
    if (this.knifeState === 'busy') return true;
    if (this.knifeState === 'held') { this._putDown(); return true; }
    if (this.viewing) { this.leave(); return true; }
    return false;
  }

  // ---------- view ----------
  enter() {
    if (this.viewing) return;
    this.viewing = true;
    this.game.rig.focus(new THREE.Vector3(this.center.x, this.center.y + 0.02, this.center.z), 0.36, 40, 0, B);
  }
  leave() {
    if (this.knifeState === 'busy') return;
    if (this.knifeState === 'held') this._putDown();
    if (!this.viewing) return;
    this.viewing = false;
    this.game.rig.unfocus();
  }

  // ---------- knife ----------
  _pickUp() {
    const g = this.game;
    if (g.tool) g.selectTool(null);
    this.knifeState = 'held'; this.landing = false;
    g.sound.clink();
    this.enter();
  }
  _putDown() { this.knifeState = 'rest'; this.landing = true; }
  _pose(pos, heading, roll = 0) {
    this.holder.position.copy(pos);
    this.holder.quaternion.setFromAxisAngle(UP, heading - Math.PI / 2).multiply(this._q.setFromAxisAngle(XAXIS, roll));
  }
  _poseKnife(dt) {
    const h = this.holder;
    if (this.knifeState === 'rest') {
      const s = 1 - Math.exp(-dt * 9), p = h.position, r = this.rest.pos, away = Math.hypot(p.x - r.x, p.z - r.z) > 0.004;
      // Up over whatever stands on the board, across, and only then down beside it.
      const y = away ? this.center.y + (this.item?.cake.h ?? 0) + 0.02 : r.y;
      const free = away ? THREE.MathUtils.clamp((p.y - y) / 0.01 + 1, 0, 1) : 1;
      p.y += (y - p.y) * s;
      p.x += (r.x - p.x) * s * free; p.z += (r.z - p.z) * s * free;
      h.quaternion.slerp(this.rest.quat, s * free);
      if (this.landing && !away && p.y - r.y < 0.002) { this.landing = false; this.game.sound.clink(); }
      return;
    }
    if (this.knifeState !== 'held') return;
    const g = this.game, s = 1 - Math.exp(-dt * 14);
    const top = this.center.y + (this.item && this.item.stage !== 'cut' ? this.item.cake.h : 0.03) + HOVER;
    this._plane.constant = -top;
    const hit = g.ray.ray.intersectPlane(this._plane, this._v);
    if (hit) {
      this.target.set(
        THREE.MathUtils.clamp(hit.x, this.center.x - 0.2, this.center.x + 0.24), top,
        THREE.MathUtils.clamp(hit.z, this.center.z - 0.22, this.center.z + 0.14),
      );
    }
    this.heading = g.rig.cur.az + HAND;
    h.position.lerp(this.target, s);
    this._q2.setFromAxisAngle(UP, this.heading - Math.PI / 2);
    h.quaternion.slerp(this._q2, s);
  }

  // ---------- cake on and off the board ----------
  // Brings a cake over from the display plate.
  take(cake) {
    const g = this.game;
    if (this.busy || cake.moving) return;
    this._dismiss();
    const at = g.tray.indexOf(cake);
    if (at >= 0) g.tray.splice(at, 1);
    g._settleTray();
    // What ran out of the last cake goes with it, even if that one is still being eaten.
    this.ooze.clear();
    cake.moving = true;
    const it = this.item = { cake, stage: 'flying', cut: null, info: this._describe(cake) };
    const grp = cake.group, p0 = grp.position.clone(), p1 = this.center.clone();
    if (cake.flip) p1.y += cake.h;
    g.tweens.add(0.75, (k) => {
      grp.position.lerpVectors(p0, p1, k);
      grp.position.y += Math.sin(k * Math.PI) * 0.1;
    }, () => { cake.moving = false; if (this.item === it) it.stage = 'whole'; g.sound.thud(); });
    this.enter();
  }
  _sendBack() {
    const it = this.item;
    if (!it || it.stage !== 'whole') return;
    this.item = null;
    this.game._fly(it.cake);
  }
  // Whole or in halves, whatever is on the board shrinks away as it is eaten.
  eat() {
    const it = this.item, g = this.game;
    if (!it || this.busy) return false;
    this.item = null;
    this.knife.userData.smear.visible = false;
    if (it.ash) return this._sweep(it);
    const parts = it.cut ? it.cut.halves : [it.cake.group];
    const s0 = parts.map((p) => p.scale.clone());
    g.sound.eat();
    g.tweens.add(0.45, (k) => { parts.forEach((p, i) => p.scale.copy(s0[i]).multiplyScalar(1 - k)); it.riders?.forEach((r) => r.update(0, 1)); }, () => {
      it.riders?.forEach((r) => r.dispose());
      if (!this.item) this.ooze.clear();
      if (it.cut) { for (const h of it.cut.halves) h.removeFromParent(); it.cut.dispose(); }
      g.dyn.remove(it.cake.group);
      it.cake.base.dispose(); it.cake.lid?.dispose();
    }, (k) => k * k);
    return true;
  }
  // Ash is nothing to eat; it is wiped off the board.
  _sweep(it) {
    this.game.sound.brush();
    this.game.tweens.add(0.4, (k) => { it.ash.group.scale.set(1 - k * 0.5, Math.max(0.001, 1 - k), 1 - k * 0.5); it.ash.group.position.x = k * 0.02; }, () => { it.ash.group.visible = false; it.ash.dispose(); }, (k) => k * k);
    return true;
  }
  pickUpKnife() {
    if (this.knifeState !== 'rest' || !this.viewing) return;
    this._pickUp();
  }
  // Clears the board: a whole cake goes back to the plate, a cut one is taken away.
  clear() {
    if (this.busy) return;
    this._dismiss();
  }
  _dismiss() {
    const it = this.item, g = this.game;
    if (!it) return;
    if (it.stage === 'whole') return this._sendBack();
    this.item = null;
    this.ooze.clear();
    this.knife.userData.smear.visible = false;
    if (it.ash) { this._sweep(it); return; }
    const { cake, cut } = it;
    if (cut) {
      it.riders.forEach((r) => r.dispose());
      for (const h of cut.halves) h.removeFromParent();
      cut.dispose();
    }
    g.dyn.remove(cake.group);
    cake.base.dispose(); cake.lid?.dispose();
  }

  // What the cake is made of, and how its insides will behave when it is opened.
  _describe(cake) {
    const pile = cake.base.filling, flavors = pile?.flavors ?? {}, done = cakeDoneness(cake);
    return { doneness: done, flavor: pile?.flavor ?? null, flavors, fillingMl: pile?.ml ?? 0, filling: mixRheology(flavors, done), shells: shellsOf(cake).map((s) => ({ done: s.done, fill: s.fill })), heat: 1 };
  }

  // ---------- the cut ----------
  _cut() {
    const it = this.item, g = this.game, cake = it.cake, T = g.tweens;
    it.stage = 'cutting'; this.knifeState = 'busy';
    const a = this.heading, t = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));     // along the blade, toward the handle
    const c = this.center, top = cake.h, dent = Math.min(0.0028, top * 0.08), sq = cake.flip ? 0 : dent / top;
    const from = this.holder.position.clone(), q0 = this.holder.quaternion.clone();
    const at = (y, slide, roll = 0) => this._pose(this._v.copy(c).addScaledVector(t, slide).setY(c.y + y), a, roll);
    const grp = cake.group, q1 = new THREE.Quaternion().setFromAxisAngle(UP, a - Math.PI / 2);
    const burnt = charred(cake), texture = cutTexture(burnt ? { ...it.info, fillingMl: 0 } : it.info);
    it.info.heat = Math.exp(-Math.max(0, g.time - (cake.t0 ?? g.time)) / 150);
    // The halves are made while the knife is still on its way down.
    if (burnt) it.ash = new AshHeap(cake, this.board, c, new THREE.Vector3(t.z, 0, -t.x), this.ooze.renderer); else this._prepare(it, t);

    // Over the middle of the cake and down onto the crust.
    T.add(0.3, (k) => {
      this.holder.position.lerpVectors(from, this._v.copy(c).addScaledVector(t, -0.024).setY(c.y + top + 0.0005), k);
      this.holder.quaternion.slerpQuaternions(q0, q1, k);
    }, () => {
      // The crust gives a little under the edge before it parts.
      g.sound.press(texture);
      T.add(0.34, (k) => {
        at(top - dent * k, -0.024 + 0.004 * k);
        grp.scale.set(1 + 0.3 * sq * k, 1 - sq * k, 1 + 0.3 * sq * k);
      }, () => {
        grp.scale.set(1, 1, 1);
        g.sound.cut(texture);
        if (burnt) { this._crumble(it, at, top - dent); return; }
        const cut = it.cut = this._split(it, t);
        this._release(it);
        it.riders = [new Morsels(cut, this.board, this.ooze, it.info.filling), new Strings(cut, this.board)];
        const [h0, h1] = cut.halves;
        const y0 = top - dent, depth = y0 - 0.0004;
        // Through the cake on a drawing stroke; the blade wedges the halves a hair apart.
        T.add(1.05, (k) => {
          const e = easeInOut(k);
          at(y0 - depth * e, -0.02 + 0.046 * k + 0.009 * Math.sin(k * Math.PI * 5) * (1 - k));
          const spring = 1 - sq * (1 - easeOutBack(Math.min(1, k * 5)));
          const w = OPEN.wedge * THREE.MathUtils.smoothstep(e, 0, 0.35);
          this._open(cut, 0, w, spring);
          this._smear(THREE.MathUtils.smoothstep(e, 0.25, 0.9));
        }, () => {
          g.sound.thud(); g.sound.tick();
          this.steamFor = 3.2 * it.info.heat; it.opened = 0;
          const lift = top + HOVER;
          T.add(0.75, (k) => {
            const e = easeInOut(k);
            // A turn of the blade pushes the halves open, then it lifts away toward the hand.
            at(0.0004 + lift * easeInOut(THREE.MathUtils.clamp((k - 0.3) / 0.7, 0, 1)), 0.026 + 0.03 * e, 0.16 * Math.sin(Math.min(1, k * 2.2) * Math.PI));
            this._open(cut, easeOut(Math.min(1, k * 1.6)), OPEN.wedge, 1);
            this.ooze.exposure = THREE.MathUtils.smoothstep(k, 0.05, 0.6);
          }, () => {
            this.ooze.exposure = 1;
            it.stage = 'cut'; this.cuts++;
            this._putDown();
            // A tool picked up mid-cut takes over the hand.
            if (g.tool) this.leave();
          }, (k) => k);
        }, (k) => k);
      }, easeOut);
    }, easeInOut);
  }

  // The blade meets nothing that holds: it sinks through what is falling and comes out sooty.
  _crumble(it, at, y0) {
    const g = this.game, T = g.tweens, depth = y0 - 0.0004, lift = Math.max(it.cake.h, 0.03) + HOVER;
    it.info.smear = { col: lin('#3a342e'), amount: 0.55 };
    g.dyn.remove(it.cake.group); g.scene.add(it.cake.group);
    it.ash.begin(); g.sound.crumble();
    T.add(0.85, (k) => { at(y0 - depth * easeInOut(k), -0.02 + 0.046 * k); this._smear(THREE.MathUtils.smoothstep(k, 0.2, 0.9)); }, () => {
      g.sound.tick();
      // It waits in the ash until the last of it is down.
      T.add(ASH.last - 0.85, () => at(0.0004, 0.026), () => {
        T.add(0.6, (k) => at(0.0004 + lift * easeInOut(k), 0.026 + 0.03 * easeInOut(k)), () => {
          it.stage = 'cut'; this.cuts++;
          this._putDown();
          if (g.tool) this.leave();
        }, (k) => k);
      }, (k) => k);
    }, (k) => k);
  }

  _prepare(it, tangent) {
    this.board.updateMatrixWorld(true);
    it.job = enqueue(cutCake(it.cake, new THREE.Matrix4().copy(this.board.matrixWorld).invert(), tangent, this.crumbDetail), (cut) => {
      it.ready = cut;
      this.ooze.renderer.initTexture(cut.map);
    });
  }
  // Replaces the whole cake by its two halves, standing exactly where it stood.
  _split(it, tangent) {
    finishJob(it.job);
    const cut = it.ready;
    this.game.dyn.remove(it.cake.group);
    for (const h of cut.halves) this.board.add(h);
    cut.tangent = tangent.clone(); cut.hinge = it.cake.r + 0.004;
    return cut;
  }
  // Halves swing open like a book hinged at the far end of the cut, and slide apart.
  _open(cut, k, wedge, squashY) {
    const t = cut.tangent, n = cut.normal, pivot = this._v.copy(t).multiplyScalar(-cut.hinge);
    cut.halves.forEach((h, i) => {
      const s = i === 0 ? 1 : -1, ang = s * OPEN.angle * k, ca = Math.cos(ang), sa = Math.sin(ang);
      const off = s * (wedge + OPEN.apart * k);
      h.rotation.y = ang;
      h.position.set(
        pivot.x - (pivot.x * ca + pivot.z * sa) + n.x * off, 0,
        pivot.z - (-pivot.x * sa + pivot.z * ca) + n.z * off,
      );
      h.scale.y = squashY;
    });
  }
  _smear(k) {
    const it = this.item, m = this.knife.userData.smear, info = it.info;
    if (!info.smear) {
      const col = it.cake.base.filling ? it.cake.base.filling.color : lin('#ecdca4');
      if (info.rawMl > 0.5) col.lerp(lin('#ecdca4'), THREE.MathUtils.clamp(info.rawMl / (info.rawMl + info.fillingMl + 1e-6), 0, 0.8));
      // Runny insides coat the blade; a stiff paste only leaves a streak.
      const wet = THREE.MathUtils.clamp(1.15 - Math.log10(Math.max(1, info.filling.tau)) * 0.28, 0.3, 0.95);
      info.smear = { col, amount: info.fillingMl > 0.5 || info.rawMl > 0.5 ? wet : 0 };
    }
    m.material.color.copy(info.smear.col);
    m.material.opacity = info.smear.amount * k;
    m.visible = m.material.opacity > 0.01;
  }

  // Sets up what will run out of the two halves and starts the films.
  _release(it) {
    const { cake, cut, info } = it;
    const pile = cake.base.filling, gap = cake.gap ?? 0;
    const a = (cake.lid ? pile?.closed?.reach : pile?.reach) || CAKE_DIM.R;
    // A big heap mostly holds itself up; only so much of it is free to run.
    const free = Math.min(info.fillingMl, FREE_ML) + Math.max(0, info.fillingMl - FREE_ML) * 0.25;
    const push = cake.lid ? CRUMB_DENSITY * 9.81 * cake.lid.height * (gap > 0 ? 1 : 0.3) : 0;
    const mk = () => {
      const fill = new Reservoir({ volume: free * 1e-6 / 2, area: Math.PI * a * a / 2, depth: 0.6 * a, width: 2 * a, ...info.filling, push, confined: !!cake.lid });
      const raw = cut.sections.map((sec, k) => {
        const thick = Math.max(0, sec.thick - sec.cooked), r = Math.max(0.001, CAKE_DIM.R - sec.cooked);
        // Only the part of the wet layer that shows on the face is there to drain; the filling has pushed the rest aside.
        const open = thick > 0 ? Math.min(1, (k ? cut.areas.lid : cut.areas.base) / (2 * r * thick)) : 0;
        return new Reservoir({ volume: Math.PI * r * r / 2 * thick * open, area: Math.PI * r * r / 2, depth: 0.6 * r, width: 2 * r, ...batterRheology(sec.shell.done) });
      });
      const none = () => new Reservoir({ volume: 0, area: 1, depth: 1, width: 0, mu: 1, tau: 0, rho: 1 });
      return { fill, base: raw[0] ?? none(), lid: raw[1] ?? none() };
    };
    const res = [mk(), mk()];
    const rawV = res[0].base.v0 + res[0].lid.v0;
    const rawDone = rawV > 0 ? (res[0].base.v0 * cut.sections[0].shell.done + res[0].lid.v0 * (cut.sections[1]?.shell.done ?? 0)) / rawV : info.doneness;
    info.batter = batterRheology(rawDone);
    info.rawMl = rawV * 2e6;
    const mean = (get) => { let sum = 0, ml = 0; for (const [id, v] of Object.entries(info.flavors)) { sum += get(FLAVORS[FLAVOR_INDEX[id]]) * v; ml += v; } return ml ? sum / ml : null; };
    const look = {
      color: pile ? pile.color : lin('#ecdca4'),
      rough: mean((f) => f.rough) ?? 0.25,
      lumpy: mean((f) => (f.bump === 'chunky' ? 1.6 : f.bump === 'fine' ? 0.7 : 0)) ?? 0,
      gloss: mean((f) => (f.bump === 'smooth' ? 0.6 : 0.2)) ?? 0.2,
      sheen: pile ? blend(info.flavors, (f, c) => c.set(f.sheen)) : new THREE.Color('#fff0b0'),
    };
    it.left = (r) => (info.fillingMl > 0 ? 1 - r.out * 2e6 / info.fillingMl : 1);
    this.ooze.begin({
      halves: cut.halves.map((group, i) => ({ group, tangent: cut.tangent, normal: cut.normal.clone().multiplyScalar(i === 0 ? 1 : -1), flip: i === 0 ? 1 : -1 })),
      res, mask: cut.emit, areas: cut.areas, filling: info.filling, batter: info.batter, look,
    });
    it.res = res;
    this.steamFor = 0;
  }

  // Compiles the shaders that first appear mid-cut, so the cut itself does not hitch.
  _prewarm() {
    const g = this.game, tmp = new THREE.Group();
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), capMaterial(this.crumbDetail, this.crumbDetail, this.crumbDetail));
    const pool = this.ooze.boardMesh.clone(), film = this.ooze.faceMeshes[0].clone();
    pool.visible = true;
    cap.receiveShadow = true;
    const heap = new THREE.Mesh(g.drops.meshes[0].geometry, getFillingMaterial());
    heap.receiveShadow = true;
    tmp.add(cap, pool, film, heap);
    this.ooze.renderer.compile(tmp, g.camera, g.scene);
    cap.geometry.dispose(); cap.material.dispose();
    // Kept for good: a program goes with the last material that uses it.
    const done = COOK.burntAt, burnt = new Shell(flatSample(0.5, done), done), pile = new Pile(), stand = new THREE.Group();
    pile.mesh = new THREE.Mesh(heap.geometry, getFillingMaterial());
    burnt.filling = pile; burnt.group.add(pile.mesh);
    this.ashSample = new AshHeap({ base: burnt, h: 0.03, group: burnt.group }, stand, this.center, XAXIS, this.ooze.renderer);
    this.ashSample.heap.visible = true; stand.add(burnt.group);
    this.ooze.renderer.compile(stand, g.camera, g.scene);
  }

  // ---------- frame ----------
  update(dt) {
    if (!this.warm) { this.warm = true; this._prewarm(); }
    this._poseKnife(dt);
    const it = this.item;
    it?.ash?.update(dt);
    if (it?.opened !== undefined) it.opened += dt;
    if (it?.res) {
      it.cut.caps.forEach((cap, i) => {
        const r = it.res[i].fill;
        cap.material.userData.uniforms.uLevel.value.set(it.cut.cavity.y0 / FACE.h, it.cut.cavity.y1 / FACE.h, it.left(r));
      });
      if (this.steamFor > 0) {
        this.steamFor -= dt;
        if (Math.random() < dt * 14 * it.info.heat) this.game.steam.emit(this.center.x, this.center.y + it.cake.h * 0.55, this.center.z, 0.9);
      }
    }
    this.ooze.update(dt);
    it?.riders?.forEach((r) => r.update(dt, this.ooze.exposure));
  }

  // Keyboard actions for the prompt bar.
  prompts() {
    const P = [];
    if (!this.viewing || this.knifeState === 'busy') return P;
    if (this.knifeState === 'held') P.push({ keys: ['Esc'], text: '放下刀子' });
    else P.push({ keys: ['Esc'], text: '返回' }, { keys: ['4'], text: '刀子' });
    if (this.item && !this.busy) P.push({ keys: ['Z'], text: this.item.ash ? '清掉' : '吃掉' });
    return P;
  }

  // ---------- helpers for automated checks ----------
  knifeScreen() { const p = this.knifeState === 'rest' ? this.knifeHit.position : this.holder.position; return this.game.worldScreen(p.x, p.y, p.z); }
  boardScreen() { return this.game.worldScreen(this.center.x, this.center.y, this.center.z); }
  cakeScreen() { return this.game.worldScreen(this.center.x, this.center.y + (this.item ? this.item.cake.h * 0.6 : 0.02), this.center.z); }
  snapshot() {
    const r = (v, n = 2) => +v.toFixed(n), it = this.item;
    const out = { viewing: this.viewing, knife: this.knifeState, stage: it?.stage ?? 'empty', cuts: this.cuts };
    if (it) {
      const i = it.info;
      out.cake = {
        doneness: r(i.doneness, 3), flavor: i.flavor, flavors: Object.fromEntries(Object.entries(i.flavors).map(([k, v]) => [k, r(v, 1)])), fillingMl: r(i.fillingMl, 1), shells: i.shells.length, h: r(it.cake.h * 1000, 1), heat: r(i.heat),
        viscosity: r(i.filling.mu, 1), yieldStress: r(i.filling.tau, 1),
        batterViscosity: i.batter ? r(i.batter.mu, 1) : null, batterYield: i.batter ? r(i.batter.tau, 2) : null,
        rawBatterMl: i.rawMl !== undefined ? r(i.rawMl, 1) : null,
      };
      if (it.ash) out.ash = r(it.ash.t);
      if (it.res) out.flow = { ...this.ooze.snapshot(), sinceOpen: r(it.opened ?? 0), cavityLeft: r(it.res[0].fill.v0 > 0 ? it.res[0].fill.v / it.res[0].fill.v0 : 0) };
    }
    return out;
  }
}

// A flat batter sample for one cup: `fill` of the mould's depth, `spill` metres of batter on the plate around it.
function flatSample(fill, done, spill = 0) {
  const rings = 16, sectors = 48, reach = GRILL.holeR * 1.42, level = fill * CAKE_DIM.H;
  const rim = Math.round(rings * (CAKE_DIM.R / reach)), rows = [];
  for (let r = 0; r <= rings; r++) {
    const row = [];
    for (let s = 0; s < sectors; s++) row.push(r <= rim ? { h: 0.004, level, done } : { h: spill * (0.6 + 0.4 * Math.sin(s * 0.7 + r)), level: GRILL.holeDepth + spill, done });
    rows.push(row);
  }
  return { rings, sectors, reach, rows };
}

// Puts a finished cake straight onto the display plate, for trying the cut without baking.
//   { done, lidDone, baseFill, lidFill, spill }   the shells
//   flavor + fillingMl, or fill: { redbean: 60, custard: 40, … }   the filling, in order of spooning
//   kind: 'whole' (default) | 'open' (one shell, filling up) | 'shell' (one bare shell) | 'filling' (no shell)
export function spawnCake(game, o = {}) {
  const { done = 1, lidDone = done, flavor = 'custard', fillingMl = 30, baseFill = 0.85, lidFill = 0.8, spill = 0, kind = 'whole' } = o;
  const fill = kind === 'shell' ? {} : o.fill ?? (fillingMl > 0 ? { [flavor]: fillingMl } : {});
  const pile = new Pile(), entries = Object.entries(fill).filter(([, ml]) => ml > 0);
  let y = 0.012;
  for (const [id, ml] of entries) {
    // Each spoonful lands off to its own side, as it would in play.
    const a = Math.random() * 6.28, d = entries.length > 1 ? 0.009 : 0.002, parts = splitPortions(FLAVOR_INDEX[id], ml), s = Math.cbrt(ml / 40) * 0.016;
    for (const p of parts) Object.assign(p, { x: Math.cos(a) * d + (Math.random() - 0.5) * 2 * s, y: y + Math.random() * s * 1.6, z: Math.sin(a) * d + (Math.random() - 0.5) * 2 * s });
    y += s * 1.8;
    pile.parts.push(...parts);
  }
  const full = pile.parts.length > 0;
  let base;
  if (kind === 'filling') { pile.bare = true; pile.plate = GRILL.holeDepth; base = new Bare(pile, done); } else {
    base = new Shell(flatSample(baseFill, done, spill), done);
    if (full) { base.setFilling(pile); pile.plate = GRILL.holeDepth - base.height + 0.002; }
  }
  if (full) {
    // Let it settle here and now, putting back whatever rolls off.
    pile.onSlide = (p) => { Object.assign(p, { x: 0, y: pile.shape.H * 0.7, z: 0, loose: false, touched: false, gliding: null, slid: 0, vx: 0, vy: 0, vz: 0 }); pile.parts.push(p); };
    pile.add([]);
    pile.settle();
    pile.liftOff();
    pile.settle();
  }
  if (kind === 'whole') {
    const lid = new Shell(flatSample(lidFill, lidDone), lidDone);
    const { gap, lean, turn, dx, dz } = full ? pile.beginPress(pile.top, base.height, lid.height) : { gap: 0, lean: 0, turn: 0, dx: 0, dz: 0 };
    if (full) pile.press(1);
    lid.group.quaternion.setFromAxisAngle(new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), lean).multiply(new THREE.Quaternion().setFromAxisAngle(XAXIS, Math.PI));
    lid.group.position.set(dx, base.height + gap + lid.height, dz);
    base.group.add(lid.group);
    base.lid = lid; base.gap = gap; base.lean = lean;
  }
  if (full) pile.refine(true);
  pile.onSlide = null;
  const t = LAYOUT.tray;
  base.group.position.set(t.center[0], t.center[1] + 0.12, t.center[2]);
  game.dyn.add(base.group);
  const cake = game._asCake(base, kind === 'shell');
  game._fly(cake);
  return game.tray.indexOf(cake);
}
