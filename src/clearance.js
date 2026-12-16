import * as THREE from 'three';

// Top-down height map of everything solid between yMin and yMax, drawn once. A hand-held
// tool is tested against it with a handful of spheres instead of ray casting the stall.
export class HeightMap {
  constructor(renderer, scene, { x0, x1, z0, z1, yMin, yMax, cell = 0.002, hide = [], columns = [] }) {
    const nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell);
    Object.assign(this, { x0, z0, yMin, yMax, cell, nx, nz });
    const w = nx * cell, d = nz * cell;
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 0, yMax - yMin);
    cam.position.set(x0 + w / 2, yMax, z0 + d / 2);
    cam.up.set(0, 0, -1);
    cam.lookAt(x0 + w / 2, yMin, z0 + d / 2);
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uMin: { value: yMin }, uSpan: { value: yMax - yMin } },
      vertexShader: /* glsl */`
        varying float vY;
        void main() {
          vec4 p = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
          #endif
          vec4 wp = modelMatrix * p;
          vY = wp.y;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        uniform float uMin, uSpan; varying float vY;
        void main() {
          float h = clamp((vY - uMin) / uSpan, 0.0, 1.0) * 255.0;
          gl_FragColor = vec4(floor(h) / 255.0, fract(h), 0.0, 1.0);
        }`,
    });
    const rt = new THREE.WebGLRenderTarget(nx, nz, { depthBuffer: true });
    const shown = hide.filter((o) => o.visible);
    for (const o of shown) o.visible = false;
    const prev = { target: renderer.getRenderTarget(), over: scene.overrideMaterial, bg: scene.background, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.autoUpdate };
    scene.overrideMaterial = mat; scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, cam);
    const px = new Uint8Array(nx * nz * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, nx, nz, px);
    renderer.setRenderTarget(prev.target);
    renderer.setClearColor(prev.color, prev.alpha);
    renderer.shadowMap.autoUpdate = prev.shadows;
    scene.overrideMaterial = prev.over; scene.background = prev.bg;
    for (const o of shown) o.visible = true;
    rt.dispose(); mat.dispose();

    // Image row 0 is the +Z edge; store rows by increasing Z.
    const h = this.h = new Float32Array(nx * nz), span = yMax - yMin;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = ((nz - 1 - j) * nx + i) * 4;
      h[j * nx + i] = yMin + (px[k] + px[k + 1] / 255) / 255 * span;
    }
    // Anything that rises past yMax is cut open by the view and would read as hollow.
    for (const [x, z, r] of columns) {
      const i0 = Math.max(0, Math.floor((x - r - x0) / cell)), i1 = Math.min(nx - 1, Math.floor((x + r - x0) / cell));
      const j0 = Math.max(0, Math.floor((z - r - z0) / cell)), j1 = Math.min(nz - 1, Math.floor((z + r - z0) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) h[j * nx + i] = yMax;
    }
  }

  // Highest point within r of (x, z), measured along each axis.
  over(x, z, r) {
    const { x0, z0, cell, nx, nz, h } = this;
    const i0 = Math.max(0, Math.floor((x - r - x0) / cell)), i1 = Math.min(nx - 1, Math.floor((x + r - x0) / cell));
    const j0 = Math.max(0, Math.floor((z - r - z0) / cell)), j1 = Math.min(nz - 1, Math.floor((z + r - z0) / cell));
    let m = this.yMin;
    for (let j = j0; j <= j1; j++) for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) if (h[k] > m) m = h[k];
    return m;
  }

  // How far a set of spheres (centres already in world space) would have to rise to clear
  // everything by `pad`. Zero or less means it is clear. A sphere may claim a wider footprint
  // than its radius with `reach`.
  sink(points, pad) {
    let worst = -Infinity;
    for (const s of points) {
      const need = this.over(s.x, s.z, (s.reach ?? s.r) + pad) + pad - (s.y - s.r);
      if (need > worst) worst = need;
    }
    return worst;
  }
}
