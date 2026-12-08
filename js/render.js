// Nicer shading without extra libraries:
//  - soft studio reflections (an environment map baked from a small built-in "light box" scene)
//  - neutral tone mapping (keeps the teaching colours close to what they are set to)
//  - screen-space ambient occlusion: creases and gaps between structures get slightly darker, which makes
//    overlapping muscles, vessels and organs much easier to tell apart. Turns itself off on devices that
//    cannot keep up (or without WebGL 2), and can be switched off with the HQ button.

export function makeRenderer(THREE, renderer, scene, camera) {
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;

  // ---------------------------------------------------------------- environment (reflections)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const box = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ color: 0x3a3f47, side: THREE.BackSide }));
  box.add(room);
  const panel = (w, h, x, y, z, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); box.add(m);
  };
  panel(6, 3, 0, 4.9, 0, 3.0);         // soft top light
  panel(3, 3, -4.9, 1, 2, 2.0);        // front-left
  panel(3, 3, 4.9, 1, 2, 1.4);         // front-right
  panel(4, 2, 0, 0.5, 4.9, 1.2);       // front fill
  panel(4, 2, 0, 1.5, -4.9, 0.8);      // back rim
  scene.environment = pmrem.fromScene(box, 0.04).texture;
  scene.environmentIntensity = 0.55;
  box.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  pmrem.dispose();

  // ---------------------------------------------------------------- ambient occlusion
  const gl2 = renderer.capabilities.isWebGL2;
  const size = new THREE.Vector2();
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: gl2 ? 4 : 0 });
  rt.depthTexture = new THREE.DepthTexture(1, 1);
  rt.depthTexture.type = THREE.UnsignedIntType;
  const aoRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const quadScene = new THREE.Scene(); quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const aoMat = new THREE.ShaderMaterial({
    uniforms: { tDepth: { value: rt.depthTexture }, projInv: { value: new THREE.Matrix4() }, proj: { value: new THREE.Matrix4() },
      radius: { value: 0.03 }, intensity: { value: 1.6 }, aspect: { value: 1 } },
    vertexShader: vert,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tDepth; uniform mat4 projInv; uniform mat4 proj; uniform float radius, intensity, aspect;
      vec3 viewPos(vec2 uv, float d) { vec4 v = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
      void main() {
        float d = texture2D(tDepth, vUv).x;
        if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
        vec3 P = viewPos(vUv, d);
        vec3 N = normalize(cross(dFdx(P), dFdy(P)));
        float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float rUv = radius / -P.z * proj[1][1] * 0.5;
        float occ = 0.0;
        for (int i = 0; i < 12; i++) {
          float t = (float(i) + 0.5) / 12.0;
          float a = float(i) * 2.39996 + noise * 6.28318;
          vec2 off = vec2(cos(a) / aspect, sin(a)) * rUv * sqrt(t);
          vec2 suv = vUv + off;
          float sd = texture2D(tDepth, suv).x;
          vec3 v = viewPos(suv, sd) - P;
          float l = length(v);
          occ += max(0.0, dot(N, v) / (l + 1e-5) - 0.08) * (1.0 - smoothstep(radius, radius * 2.5, l));
        }
        gl_FragColor = vec4(vec3(clamp(1.0 - occ / 12.0 * intensity, 0.0, 1.0)), 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const compMat = new THREE.ShaderMaterial({
    uniforms: { tColor: { value: rt.texture }, tAO: { value: aoRT.texture }, tDepth: { value: rt.depthTexture }, texel: { value: new THREE.Vector2() } },
    vertexShader: vert,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tColor, tAO, tDepth; uniform vec2 texel;
      void main() {
        vec4 c = texture2D(tColor, vUv);
        float ao = (2.0 * texture2D(tAO, vUv).r + texture2D(tAO, vUv + vec2(texel.x, 0.0)).r + texture2D(tAO, vUv - vec2(texel.x, 0.0)).r
          + texture2D(tAO, vUv + vec2(0.0, texel.y)).r + texture2D(tAO, vUv - vec2(0.0, texel.y)).r) / 6.0;
        gl_FragColor = vec4(c.rgb * ao, 1.0);
        vec4 raw = gl_FragColor;
        #include <tonemapping_fragment>
        if (texture2D(tDepth, vUv).x >= 1.0) gl_FragColor = raw;   // background: not tone mapped, as without AO
        #include <colorspace_fragment>
      }`,
    depthTest: false, depthWrite: false,
  });

  let on = gl2;
  let slow = 0, frames = 0;
  const api = {
    get ao() { return on; },
    setAO(v) { on = !!v && gl2; slow = 0; frames = 0; },
    render(target) {
      if (!on) { renderer.render(scene, camera); return; }
      renderer.getDrawingBufferSize(size);
      if (rt.width !== size.x || rt.height !== size.y) {
        rt.setSize(size.x, size.y);
        aoRT.setSize(Math.max(1, size.x >> 1), Math.max(1, size.y >> 1));
        compMat.uniforms.texel.value.set(1.5 / aoRT.width, 1.5 / aoRT.height);
      }
      // AO radius follows the zoom: about 1.5 % of the distance to what is being looked at
      const dist = target ? camera.position.distanceTo(target) : 2;
      aoMat.uniforms.radius.value = Math.max(0.004, dist * 0.015);
      aoMat.uniforms.projInv.value.copy(camera.projectionMatrixInverse);
      aoMat.uniforms.proj.value.copy(camera.projectionMatrix);
      aoMat.uniforms.aspect.value = camera.aspect;
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      quad.material = aoMat;
      renderer.setRenderTarget(aoRT);
      renderer.render(quadScene, quadCam);
      quad.material = compMat;
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCam);
    },
    // called once a frame with the frame time: a device that can't keep 30 fps with AO loses it
    watch(dt) {
      if (!on || frames > 240) return false;
      frames++;
      if (frames > 30) slow += dt > 1 / 28 ? 1 : -0.5;
      if (slow > 45) { on = false; return true; }
      return false;
    },
  };
  return api;
}
