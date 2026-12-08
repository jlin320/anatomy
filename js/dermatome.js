// Dermatome map painted on Z-Anatomy's skin regions ("Regions of human body").
// Each skin vertex gets a spinal level from its region name and its position relative to the
// skeleton (vertebrae, sternum, umbilicus level, limb bones, skull landmarks). The map follows the
// usual clinical charts (ASIA key points, trunk bands sloping downward anteriorly) and is a guide for
// localising shingles and radicular symptoms, not an exact individual map — dermatomes overlap.

export const LEVELS = ['V1', 'V2', 'V3', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8',
  'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'L1', 'L2', 'L3', 'L4', 'L5', 'S1', 'S2', 'S3', 'S4'];
const ZH = { V1: '三叉神經眼支', V2: '三叉神經上頜支', V3: '三叉神經下頜支' };
export const levelName = (k) => (k[0] === 'V' ? `${k} ${ZH[k]}` : `${k} ${{ C: '頸', T: '胸', L: '腰', S: '薦' }[k[0]]}${k.slice(1)} 神經`);

function palette(THREE) {
  const out = {};
  LEVELS.forEach((k, i) => {
    const c = new THREE.Color();
    c.setHSL((i * 0.381966) % 1, 0.62, i % 2 ? 0.5 : 0.62);      // golden-angle hues: neighbours never look alike
    out[k] = c;
  });
  return out;
}

export function addDermatomes(model, { THREE }) {
  const V = THREE.Vector3;
  const all = [...model.parts.values()];
  const get = (n) => all.find((p) => p.en === n);
  const skin = all.filter((p) => (model.pathOf(p)[0] === 'Regions of human body') && !/hair|eyelash/i.test(model.pathOf(p).join('/')));
  if (!skin.length) return null;
  // The left-side skin patches come out of the Z-Anatomy export with reversed triangle winding (they
  // are mirrored copies), so front-face-only drawing showed the inside of the far skin through them.
  // Drawing the thin skin double-sided keeps the nearest surface on top for display and for tapping.
  for (const p of all) if (model.pathOf(p)[0] === 'Regions of human body') p.doubleSided = true;
  model.root.updateMatrixWorld(true);
  const box = (n) => { const p = get(n); if (!p) return null; const b = new THREE.Box3(); p.meshes.forEach((m) => b.expandByObject(m)); return b; };
  const ctr = (n) => { const b = box(n); return b ? b.getCenter(new V()) : null; };
  const verts = (n) => {
    const p = get(n), out = [];
    if (!p) return out;
    for (const m of p.meshes) {
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) out.push(new V(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.matrixWorld));
    }
    return out;
  };

  // ---------------------------------------------------------------- landmarks
  const vert = {};
  for (let i = 1; i <= 12; i++) vert['T' + i] = ctr('Vertebra T' + i);
  for (let i = 1; i <= 5; i++) vert['L' + i] = ctr('Vertebra L' + i);
  for (let i = 3; i <= 7; i++) vert['C' + i] = ctr('Vertebra C' + i);
  if (!vert.T1 || !vert.L5) return null;
  const x0 = vert.T6.x;
  const zBack = vert.T6.z;
  const manub = box('Manubrium of sternum'), xiph = box('Xiphoid process'), pubic = box('Pubic symphysis');
  const zFront = manub ? manub.max.z : zBack + 0.15;
  const zc = (zBack + zFront) / 2;
  const rib4 = verts('Fourth rib (right)').reduce((b, v) => (v.z > b.z ? v : b), new V(0, 0, -1e9));
  const yUmb = (vert.L3.y + vert.L4.y) / 2;
  const ant = {                                 // anterior anchors of trunk dermatomes (T number -> height)
    2: manub ? manub.min.y : vert.T3.y, 4: rib4.y, 6: xiph ? xiph.min.y : vert.T9.y, 10: yUmb,
    12: pubic ? pubic.max.y + 0.06 : yUmb - 0.12, 13: pubic ? pubic.max.y + 0.02 : yUmb - 0.16,
  };
  const ka = Object.keys(ant).map(Number).sort((a, b) => a - b);
  const yAnt = (k) => {
    if (k <= ka[0]) return ant[ka[0]] + (ant[ka[0]] - ant[ka[1]]) / (ka[1] - ka[0]) * (ka[0] - k);
    for (let i = 0; i < ka.length - 1; i++) if (k <= ka[i + 1]) return ant[ka[i]] + (ant[ka[i + 1]] - ant[ka[i]]) * (k - ka[i]) / (ka[i + 1] - ka[i]);
    return ant[ka[ka.length - 1]] - 0.05 * (k - ka[ka.length - 1]);   // lumbar bands continue onto the hip and thigh
  };
  const vy = (name) => (vert[name] ? vert[name].y : null);
  const sacrum = box('Sacrum');
  const yPost = (k) => {                        // posterior: about one vertebra below the same-numbered body
    if (k >= 17 && sacrum) return sacrum.max.y - 0.02;
    const name = k <= 11 ? 'T' + (k + 1) : k === 12 ? 'L1' : 'L' + Math.min(5, k - 11);
    return vy(name);
  };
  const trunkLevel = (p, maxK = 13) => {
    // Each band follows its intercostal / subcostal nerve: highest at the spine, then running steadily
    // outward and downward around the flank to its lower end at the front. `a` is how far round the
    // body the point is (0 = spine, 0.5 = side, 1 = front midline).
    const lat = Math.abs(p.x - x0), dz = p.z - zc;
    const a = Math.atan2(lat * 1.4, -dz) / Math.PI;
    let best = null, bd = 1e9;
    for (let k = 1; k <= maxK; k++) {
      const y = yPost(k) + (yAnt(k) - yPost(k)) * a;
      const d = Math.abs(p.y - y);
      if (d < bd) { bd = d; best = k; }
    }
    const y2 = yPost(2) + (yAnt(2) - yPost(2)) * a, y3 = yPost(3) + (yAnt(3) - yPost(3)) * a;
    if (p.y > y2 + (y2 - y3) * 0.5 && a > 0.35) return 'C4';           // cape above the 2nd rib
    return best <= 12 ? 'T' + best : 'L' + (best - 12);
  };

  // limbs
  const axis = (n) => {                          // bone long axis: top centre -> bottom centre
    const b = box(n); if (!b) return null;
    const c = b.getCenter(new V());
    return { a: new V(c.x, b.max.y, c.z), b: new V(c.x, b.min.y, c.z), len: b.max.y - b.min.y };
  };
  const distTo = (p, ax) => { const t = Math.max(0, Math.min(1, (ax.a.y - p.y) / (ax.len || 1))); return p.distanceTo(ax.a.clone().lerp(ax.b, t)); };
  const frac = (p, ax) => Math.max(0, Math.min(1, (ax.a.y - p.y) / (ax.len || 1)));
  const across = (p, c5, c1) => { const v = c1.clone().sub(c5); return p.clone().sub(c5).dot(v) / v.lengthSq(); };
  const at = (ax, f) => ax.a.clone().lerp(ax.b, f);
  // Angle around a limb, in degrees: 0 = lateral (thumb / fibula side in the anatomical position),
  // 90 = front, ±180 = medial, -90 = back. `lat` points from the limb centre toward the lateral side.
  const FRONT = new V(0, 0, 1);
  const around = (p, centre, lat) => {
    const d = p.clone().sub(centre); d.y = 0;
    const l = lat.clone(); l.y = 0; l.normalize();
    const fr = FRONT.clone().addScaledVector(l, -FRONT.dot(l)).normalize();
    return Math.atan2(d.dot(fr), d.dot(l)) * 180 / Math.PI;
  };
  const outward = (p) => new V(Math.sign(p.x - x0) || 1, 0, 0);
  const L = {};
  for (const s of ['right', 'left']) {
    L[s] = {
      hum: axis(`Humerus (${s})`), rad: axis(`Radius (${s})`), uln: axis(`Ulna (${s})`), fem: axis(`Femur (${s})`),
      tib: axis(`Tibia (${s})`), fib: axis(`Fibula (${s})`),
      mc1: ctr(`First metacarpal bone (${s})`), mc5: ctr(`Fifth metacarpal bone (${s})`),
      // each finger's bones (metacarpal + phalanges) -> its dermatome: thumb C6, index & middle C7, ring & little C8
      digits: ['first', 'second', 'third', 'fourth', 'fifth'].flatMap((o, i) => {
        const lv = i === 0 ? 'C6' : i < 3 ? 'C7' : 'C8';
        const O = o[0].toUpperCase() + o.slice(1);
        return [`${O} metacarpal bone (${s})`, ...['Proximal', 'Middle', 'Distal'].map((ph) => `${ph} phalanx of ${o} finger of hand (${s})`)]
          .map((nm) => ctr(nm)).filter(Boolean).map((c) => ({ c, lv }));
      }),
      mt1: ctr(`First metatarsal bone (${s})`), mt5: ctr(`Fifth metatarsal bone (${s})`),
    };
  }
  const anus = ctr('Anal region') || (box('Coccyx') ? new V(x0, box('Coccyx').min.y - 0.02, 0) : null);
  const orb = ctr('Orbital region (right)') || ctr('Orbital region (left)');
  const oral = ctr('Oral region (right)') || ctr('Oral region (left)');
  const tempR = ctr('Temporal bone (right)'), mand = box('Mandible');
  const eyeY = orb ? orb.y : 0, mouthY = oral ? oral.y : 0, earZ = tempR ? tempR.z : 0;
  const jawY = mand ? mand.min.y + 0.02 : 0;

  // Buttock and sacrum: rings around the anus (S3 inner, S2, S1 outer); above them the lumbar bands
  // keep coming down from the spine over the top of the buttock.
  const buttock = (p) => {
    const r = Math.hypot(p.x - anus.x, p.y - anus.y);
    if (r < 0.085) return 'S3';
    if (r < 0.13) return 'S2';
    if (r < 0.165) return 'S1';
    return trunkLevel(p, 17);
  };

  // Upper back: the C5, C6, C7, C8 and T1 bands start at the spine at the base of the neck and fan out
  // over the shoulder blade to the shoulder, where they become the strips that run down the arm.
  // Band k's lower edge runs straight from the spine (between vertebrae) to the back of the shoulder.
  const yv = (k) => (vert[k] ? vert[k].y : null);
  const FAN = ['C4', 'C5', 'C6', 'C7', 'C8', 'T1'];
  const fanSpine = [yv('C5'), yv('C6'), yv('C7'), yv('T1'), (yv('T1') + yv('T2')) / 2, (yv('T2') + yv('T3')) / 2];
  const fanShoulder = {};
  for (const s of ['right', 'left']) {
    const sc = box(`Scapula (${s})`), hum = L[s].hum;
    if (!sc || !hum) continue;
    const yAc = sc.max.y, yAx = hum.a.y - 0.35 * hum.len, H = yAc - yAx;
    fanShoulder[s] = {
      lat: Math.max(Math.abs(sc.min.x - x0), Math.abs(sc.max.x - x0)),
      edge: [yAc + 0.01, yAc - 0.15 * H, yAc - 0.35 * H, yAc - 0.6 * H, yAc - 0.85 * H, yAx - 0.02],
    };
  }
  const fan = (p, side) => {
    const F = fanShoulder[side];
    if (!F || fanSpine.some((y) => y == null)) return null;
    const t = Math.min(1, Math.abs(p.x - x0) / F.lat);
    for (let i = 0; i < FAN.length; i++) if (p.y >= fanSpine[i] + (F.edge[i] - fanSpine[i]) * t) return FAN[i];
    return null;                                                    // below T1: the ordinary trunk bands
  };

  // ---------------------------------------------------------------- classification
  function classify(p, part) {
    const path = model.pathOf(part).join(' / ');
    const n = part.en;
    const side = /\(left\)/.test(n) || /\(left\)/.test(path) ? 'left' : 'right';
    const lat = Math.abs(p.x - x0);
    const S = L[side];
    // head & face
    if (/Regions of head/.test(path)) {
      if (/Occipital|Mastoid|Posterior auricular/.test(n)) return 'C2';
      if (/Parietal/.test(n)) return p.z < earZ ? 'C2' : 'V1';
      if (/Frontal|Eyebrow/.test(n)) return 'V1';
      if (/Temporal/.test(n)) return p.y > eyeY + 0.025 ? 'V1' : p.z > earZ + 0.035 ? 'V2' : 'V3';
      if (/Orbital/.test(n) && !/Infra/.test(n)) return p.y > eyeY ? 'V1' : 'V2';
      if (/Nasal region/.test(n)) return (lat < 0.008 || p.y > eyeY - 0.012) ? 'V1' : 'V2';
      if (/Infra-orbital|Zygomatic|Nasolabial|Philtrum|upper lip/.test(n)) return 'V2';
      if (/Mental|Mentolabial/.test(n)) return 'V3';
      if (/Buccal|Oral|Angle of mouth|Labial commissure/.test(n)) return p.y > mouthY ? 'V2' : 'V3';
      if (/Parotideomasseteric/.test(n)) return p.y < jawY + 0.015 && p.z < earZ + 0.035 ? 'C2' : 'V3';
      if (/Tragus|Anterior notch|Crura|Triangular|Auricular region/.test(n)) return 'V3';
      return p.y < eyeY - 0.03 ? 'C2' : 'C3';                          // rest of the auricle
    }
    // neck
    if (/Regions of neck/.test(path)) {
      if (/Submental|Submandibular/.test(n)) return 'C3';
      if (/supraclavicular/i.test(n)) return 'C4';
      if (p.z < zc) { const k = fan(p, side); if (k && k !== 'C4') return k; }   // base of the back of the neck
      return vert.C4 && p.y > vert.C4.y ? 'C3' : 'C4';
    }
    // upper limb
    // Limb sub-patches (bicipital grooves, femoral triangle, snuffbox…) lie on top of the larger
    // regions, so they use the same position rules — overlapping skin must get the same colour.
    // Upper limb, anatomical position (palms forward): the thumb (preaxial) side runs C5 (arm) → C6
    // (forearm, thumb); the hand is C6 thumb / C7 middle finger / C8 little finger; the little-finger
    // (postaxial) side runs back up C8 (lower forearm) → T1 (upper forearm, elbow) → T2 (inner arm, axilla);
    // C7 also takes the middle strip of the back of the forearm.
    if (/Regions of upper limb/.test(path)) {
      if (/Deltoid/.test(n)) return (S.hum && p.z < S.hum.a.z && fan(p, side)) || 'C5';   // back of the shoulder: the fan
      if (/Regions of hand/.test(path) && S.digits.length) {            // nearest finger bone decides
        let best = null, bd = 1e9;
        for (const d of S.digits) { const dd = p.distanceToSquared(d.c); if (dd < bd) { bd = dd; best = d.lv; } }
        return best;
      }
      // Arm and forearm: the same strips run the whole length, continuing the bands that come over the
      // shoulder from the spine. Around the limb: C6 outer edge, C5 (arm) / C6 (forearm) outer front,
      // T1 inner front (C8 on the lower forearm), C8 inner back, C7 the middle of the back.
      const strip = (th, f, upper) => {
        if (th >= -20 && th <= 25) return 'C6';
        if (th > 25 && th <= 105) return upper ? 'C5' : 'C6';
        if (th > 105) return upper ? (f < 0.25 ? 'T2' : 'T1') : (f < 0.5 ? 'T1' : 'C8');
        if (th < -140) return upper ? 'T1' : 'C8';
        if (th < -95) return 'C8';
        return 'C7';
      };
      if (S.hum && p.y > S.hum.b.y + 0.01) {                            // upper arm
        const f = frac(p, S.hum);
        return strip(around(p, at(S.hum, f), outward(p)), f, true);
      }
      if (S.rad && S.uln) {                                             // elbow, forearm, wrist
        const f = frac(p, S.rad);
        const r = at(S.rad, f), u = at(S.uln, frac(p, S.uln));
        return strip(around(p, r.clone().add(u).multiplyScalar(0.5), r.clone().sub(u)), f, false);
      }
      return 'C6';
    }
    // lower limb
    if (/Regions of lower limb/.test(path)) {
      if (/Gluteal/.test(n)) {
        // rings around the anus: S3 inner buttock, S2 outer buttock; the top of the buttock is L1–L2
        if (anus) return buttock(p);
        const b = box(`Gluteal region (${side})`) || box(n);
        const h = b ? (p.y - b.min.y) / (b.max.y - b.min.y) : 0.5;
        return h > 0.72 ? 'L2' : lat < 0.07 ? 'S3' : 'S2';
      }
      if (/Medial malleolus|Medial retromalleolar|Medial border of foot/.test(n)) return 'L4';
      if (/Lateral malleolus|Lateral retromalleolar|Lateral border of foot|Heel/.test(n)) return 'S1';
      const foot = /Regions of foot|Hallucial/.test(path + n);
      // Thigh: oblique bands on the front running down and inward — L1 under the groin crease, L2 upper
      // thigh, L3 lower thigh to the inner knee; the back of the thigh is the S2 strip.
      if (!foot && S.fem && S.tib && p.y > S.tib.a.y) {
        const f = frac(p, S.fem), th = around(p, at(S.fem, f), outward(p));
        if (th < -55 && th > -160) return 'S2';                         // back of the thigh: long middle strip
        if (th <= -25 && th >= -55) return 'S1';                        // outer back strip, continues down the calf
        // front: stripes run from the upper outer thigh down and inward to the inner knee, so a band
        // sits higher on the outer side and lower on the inner side (L1 groin, L2 front, L3 inner knee)
        const fe = f + 0.25 * Math.cos(th * Math.PI / 180);
        return fe < 0.1 ? 'L1' : fe < 0.5 ? 'L2' : 'L3';
      }
      // Leg: L4 inner shin and inner calf down to the inner ankle, L5 outer shin (to the top of the foot),
      // S1 outer back of the calf to the heel and outer foot, S2 the upper middle strip of the calf.
      if (!foot && S.tib && S.fib && p.y > Math.min(S.tib.b.y, S.fib.b.y)) {
        const f = frac(p, S.tib);
        const t = at(S.tib, f), b = at(S.fib, frac(p, S.fib));
        const th = around(p, t.clone().add(b).multiplyScalar(0.5), b.clone().sub(t));
        if (th >= -10 && th < 105) return 'L5';                        // outer half of the shin
        if (th >= 105 || th <= -160) return 'L4';                       // inner half of the shin
        if (th <= -125) return 'L4';
        if (th <= -65) return f < 0.85 ? 'S2' : 'S1';                   // middle of the calf, down to above the heel
        return 'S1';                                                    // outer back of the calf
      }
      if (foot && S.mt1 && S.mt5) {
        const u = across(p, S.mt5, S.mt1);
        if (/Sole|arch|Plantar/.test(path + n)) return u > 0.55 ? 'L5' : 'S1';
        return u > 1.05 ? 'L4' : u > 0.15 ? 'L5' : 'S1';               // top of the foot and big toe L5, inner edge L4
      }
      return 'L3';
    }
    // perineum
    if (/Anal region/.test(n)) return 'S4';
    if (/Urogenital/.test(n)) return 'S3';
    if (/Sacral region/.test(n)) return anus ? buttock(p) : 'S3';
    if (/Umbilicus/.test(n)) return 'T10';
    // trunk (thorax, abdomen, back); the upper back takes the C5–T1 fan first
    if (p.z < zc) { const k = fan(p, side); if (k) return k; }
    const t = trunkLevel(p, /Lumbar region/.test(n) ? 17 : 13);
    return t;
  }

  // ---------------------------------------------------------------- peripheral nerve territories
  // Which named cutaneous nerve supplies the skin (as in the usual peripheral-nerve charts): differs from
  // the dermatomes because each limb nerve carries fibres from several roots. Same landmarks as above.
  const calc = { right: ctr('Calcaneus (right)'), left: ctr('Calcaneus (left)') };
  const fingers = {};
  for (const s of ['right', 'left']) {
    fingers[s] = ['first', 'second', 'third', 'fourth', 'fifth'].map((o) => {
      const O2 = o[0].toUpperCase() + o.slice(1);
      return [`${O2} metacarpal bone (${s})`, ...['Proximal', 'Middle', 'Distal'].map((ph) => `${ph} phalanx of ${o} finger of hand (${s})`)]
        .map((nm, j) => ({ c: ctr(nm), j })).filter((b) => b.c);
    });
  }
  function classifyNerve(p, part) {
    const path = model.pathOf(part).join(' / ');
    const n = part.en;
    const side = /\(left\)/.test(n) || /\(left\)/.test(path) ? 'left' : 'right';
    const S = L[side];
    if (/Regions of head/.test(path)) {
      const k = classify(p, part);
      return k[0] === 'V' ? k : /Occipital|Parietal/.test(n) ? 'GON' : 'CP';
    }
    if (/Regions of neck/.test(path)) {
      if (/supraclavicular/i.test(n)) return 'SCL';
      if (p.z < zc - 0.02) return vert.C4 && p.y > vert.C4.y ? 'GON' : 'IC';     // back of the neck: dorsal rami
      return 'CP';
    }
    if (/Regions of upper limb/.test(path)) {
      if (/Deltoid/.test(n)) return 'AX';
      if (/Regions of hand/.test(path)) {
        const F = fingers[side];
        let fi = 0, seg = 0, bd = 1e9;
        F.forEach((bones, i) => bones.forEach((b) => { const d = p.distanceToSquared(b.c); if (d < bd) { bd = d; fi = i; seg = b.j; } }));
        // palm faces forward in the anatomical position
        const near = F[fi].find((b) => b.j === seg);
        const palmar = /Palm/.test(n) ? true : /Dorsum|Dorsal/.test(n) ? false : near ? p.z > near.c.z : true;
        // the ring finger is split down the middle: thumb side median (palm) / radial (back), little-finger side ulnar
        const ringRadial = () => {
          const a = F[2].find((b) => b.j === seg) || F[2][0], b = F[4].find((x) => x.j === seg) || F[4][0];
          return a && b ? p.distanceToSquared(a.c) < p.distanceToSquared(b.c) : true;
        };
        if (fi === 4 || (fi === 3 && !ringRadial())) return 'ULN';
        if (palmar) return 'MED';
        // back of the hand: radial nerve, except the ends of the thumb-side fingers (median)
        if (fi >= 1 && seg >= 2) return 'MED';
        if (fi === 0 && seg === 3) return 'MED';
        return 'RAD';
      }
      if (S.hum && p.y > S.hum.b.y + 0.01) {
        const f = frac(p, S.hum), th = around(p, at(S.hum, f), outward(p));
        if (th > 75 || th < -150) return 'MCA';
        if (th < -20) return 'RAD';
        return f < 0.45 ? 'AX' : 'RAD';
      }
      if (S.rad && S.uln) {
        const f = frac(p, S.rad), r = at(S.rad, f), u = at(S.uln, frac(p, S.uln));
        const th = around(p, r.clone().add(u).multiplyScalar(0.5), r.clone().sub(u));
        if (th > 90 || th < -140) return 'MCF';
        if (th < -30) return 'RAD';
        return 'MC';
      }
      return 'MC';
    }
    if (/Regions of lower limb/.test(path)) {
      if (/Gluteal/.test(n)) return 'CLU';
      if (/Medial malleolus|Medial retromalleolar|Medial border of foot/.test(n)) return 'SAPH';
      if (/Lateral malleolus|Lateral retromalleolar|Lateral border of foot/.test(n)) return 'SUR';
      if (/Heel/.test(n)) return 'TIB';
      const foot = /Regions of foot|Hallucial/.test(path + n);
      if (!foot && S.fem && S.tib && p.y > S.tib.a.y) {
        const f = frac(p, S.fem), th = around(p, at(S.fem, f), outward(p));
        if (f < 0.1 && th > 40 && th < 170) return 'IIG';
        if (th < -160 || th > 140) return f > 0.1 && f < 0.6 ? 'OBT' : 'FEM';
        if (th < -50) return 'PFC';
        if (th < 50) return f < 0.85 ? 'LFC' : 'LSC';
        return 'FEM';
      }
      if (!foot && S.tib && S.fib && p.y > Math.min(S.tib.b.y, S.fib.b.y)) {
        const f = frac(p, S.tib), t = at(S.tib, f), b = at(S.fib, frac(p, S.fib));
        const th = around(p, t.clone().add(b).multiplyScalar(0.5), b.clone().sub(t));
        if (th > 110 || th < -150) return 'SAPH';
        if (th >= -20) return f < 0.33 ? 'LSC' : 'SFN';
        if (f < 0.45) return th < -90 ? 'PFC' : 'LSC';
        return 'SUR';
      }
      if (foot && S.mt1 && S.mt5) {
        const u = across(p, S.mt5, S.mt1);
        const heel = calc[side];
        const fwd = heel ? S.mt1.clone().add(S.mt5).multiplyScalar(0.5).sub(heel).setY(0).normalize() : FRONT;
        const along = p.clone().sub(S.mt1).dot(fwd);                     // + beyond the middle of the 1st metatarsal
        if (/Sole|arch|Plantar/.test(path + n)) {
          if (heel && p.clone().sub(heel).dot(fwd) < 0.035) return 'TIB';
          return u > 0.35 ? 'MPL' : 'LPL';
        }
        if (u > 1.05) return 'SAPH';
        if (u < 0) return 'SUR';
        if (u > 0.6 && along > 0.02) return 'DFN';                        // first web space
        return 'SFN';
      }
      return 'FEM';
    }
    if (/Anal region|Urogenital/.test(n)) return 'PUD';
    if (/Sacral region/.test(n)) return 'CLU';
    const k = classify(p, part);
    if (k === 'C4') return 'SCL';
    if (k === 'L1' && p.z > zc) return 'IIG';
    return 'IC';
  }

  // ---------------------------------------------------------------- referred pain (visceral pain felt on the skin)
  // An organ's pain is felt in the dermatomes of the spinal levels its sensory nerves enter (and the
  // diaphragm's, C3–C5, at the shoulder tip). 2 = where it is usually felt, 1 = where it may spread.
  const leftSign = (() => { const a = ctr('Humerus (left)'); return a && a.x < x0 ? -1 : 1; })();
  const lvl = (k) => LEVELS.indexOf(k);
  const inR = (k, a, b) => lvl(k) >= lvl(a) && lvl(k) <= lvl(b);
  const REFERRED = {
    heart: (q) => (q.trunk && q.front && inR(q.k, 'T1', 'T4') && (q.left || q.lat < 0.06) ? 2
      : (q.arm && q.left && inR(q.k, 'C8', 'T2')) || (q.left && q.trunk && !q.front && inR(q.k, 'T2', 'T5') && q.lat < 0.12)
        || (q.left && (q.k === 'V3' || (q.neck && q.front))) ? 1 : 0),
    diaphragm: (q) => (q.k === 'C4' && q.lat > 0.09 ? 2 : (q.k === 'C4' || (q.neck && q.k === 'C3')) ? 1 : 0),
    gallbladder: (q) => (q.trunk && q.front && !q.left && inR(q.k, 'T6', 'T9') && q.lat < 0.16 ? 2
      : (q.trunk && !q.front && !q.left && inR(q.k, 'T6', 'T9')) || (!q.left && q.k === 'C4' && q.lat > 0.09) ? 1 : 0),
    stomach: (q) => (q.trunk && q.front && inR(q.k, 'T6', 'T9') && q.lat < 0.08 ? 2 : q.trunk && !q.front && inR(q.k, 'T6', 'T9') && q.lat < 0.06 ? 1 : 0),
    pancreas: (q) => (q.trunk && q.front && inR(q.k, 'T6', 'T10') && q.lat < 0.1 ? 2 : q.trunk && !q.front && inR(q.k, 'T7', 'T10') && q.lat < 0.14 ? 1 : 0),
    appendix: (q) => (q.trunk && q.front && !q.left && inR(q.k, 'T11', 'L1') && q.lat > 0.03 && q.lat < 0.15 ? 2
      : q.trunk && q.front && q.k === 'T10' && q.lat < 0.06 ? 1 : 0),
    kidney: (q) => (q.trunk && !q.left && inR(q.k, 'T10', 'L1') && (!q.front || q.lat > 0.12) ? 2
      : (!q.left && q.front && (q.k === 'L1' || q.k === 'T12') && q.lat < 0.12) || (!q.left && q.leg && q.k === 'L1') ? 1 : 0),
  };
  const zoneOf = (id, p, part, k) => {
    const path = model.pathOf(part).join(' / ');
    const q = { k, front: p.z > zc, lat: Math.abs(p.x - x0), left: (p.x - x0) * leftSign > 0,
      trunk: !/Regions of (head|neck|upper limb|lower limb)/.test(path), arm: /Regions of upper limb/.test(path),
      leg: /Regions of lower limb/.test(path), neck: /Regions of neck/.test(path) };
    return REFERRED[id] ? REFERRED[id](q) : 0;
  };

  // ---------------------------------------------------------------- vertex colours
  const pal = palette(THREE);
  const SKIN = new THREE.Color('#e7c3a6');
  const nPal = {};
  NERVE_KEYS.forEach((k, i) => { nPal[k] = new THREE.Color(NERVES[k][2]); });
  const ZONE = [SKIN, new THREE.Color('#ffa340'), new THREE.Color('#ff2020')];
  const painted = [];                            // per skin mesh: { attr, part, pos (world), lv, nv }
  for (const part of skin) {
    for (const m of part.meshes) {
      const pos = m.geometry.attributes.position, n = pos.count;
      const lv = new Int8Array(n), nv = new Int8Array(n), wp = new Float32Array(n * 3), v = new V();
      for (let i = 0; i < n; i++) {
        v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.matrixWorld);
        wp[i * 3] = v.x; wp[i * 3 + 1] = v.y; wp[i * 3 + 2] = v.z;
        lv[i] = LEVELS.indexOf(classify(v, part));
        nv[i] = NERVE_KEYS.indexOf(classifyNerve(v, part));
      }
      const attr = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
      m.geometry.setAttribute('color', attr);
      painted.push({ attr, part, wp, lv, nv, base: new Float32Array(n * 3) });
    }
    part.base.copy(SKIN); part.color.copy(SKIN);
    part.infoAt = (point) => {
      if (mode === 'derm') return `皮節 Dermatome：${levelName(classify(point, part))}`;
      if (mode && mode.startsWith('nerve')) return `周邊神經 Cutaneous nerve：${nerveName(classifyNerve(point, part))}`;
      if (mode && mode.startsWith('ref:')) return ['', '可能延伸區 May spread here', '常見疼痛區 Usually felt here'][zoneOf(mode.slice(4), point, part, classify(point, part))];
      return '';
    };
    // Tapping the skin highlights the whole band / nerve territory (across every skin patch), not the patch.
    part.selectAt = (point) => {
      if (mode === 'derm') { highlight(classify(point, part)); return true; }
      if (mode === 'nerve') { highlight(classifyNerve(point, part)); return true; }
      return false;
    };
  }
  // base colours for a mode: 'derm', 'nerve', 'nerve:MED' (one nerve), 'ref:heart' (referred pain)
  function paint(m) {
    const one = m && m.startsWith('nerve:') ? NERVE_KEYS.indexOf(m.slice(6)) : -1;
    const ref = m && m.startsWith('ref:') ? m.slice(4) : null;
    for (const P of painted) {
      const b = P.base, v = new V();
      for (let i = 0; i < P.lv.length; i++) {
        let c = SKIN;
        if (m === 'derm') c = pal[LEVELS[P.lv[i]]] || SKIN;
        else if (m === 'nerve') c = nPal[NERVE_KEYS[P.nv[i]]] || SKIN;
        else if (one >= 0) c = P.nv[i] === one ? nPal[NERVE_KEYS[one]] : SKIN;
        else if (ref) { v.set(P.wp[i * 3], P.wp[i * 3 + 1], P.wp[i * 3 + 2]); c = ZONE[zoneOf(ref, v, P.part, LEVELS[P.lv[i]])]; }
        b[i * 3] = c.r; b[i * 3 + 1] = c.g; b[i * 3 + 2] = c.b;
      }
    }
  }
  let lit = null;
  function highlight(key, force = false) {
    const keys = mode === 'nerve' ? NERVE_KEYS : LEVELS;
    const idx = key ? keys.indexOf(key) : -1;
    if (!force && (idx < 0 ? null : idx) === lit) return;
    lit = idx < 0 ? null : idx;
    for (const { attr, base, lv, nv } of painted) {
      const a = attr.array, ids = mode === 'nerve' ? nv : lv;
      for (let i = 0; i < ids.length; i++) {
        const j = i * 3;
        if (lit === null) { a[j] = base[j]; a[j + 1] = base[j + 1]; a[j + 2] = base[j + 2]; }
        else if (ids[i] === lit) {                                       // the band: brighter, toward white
          a[j] = base[j] + (1 - base[j]) * 0.55; a[j + 1] = base[j + 1] + (1 - base[j + 1]) * 0.55; a[j + 2] = base[j + 2] + (1 - base[j + 2]) * 0.55;
        } else { a[j] = base[j] * 0.35; a[j + 1] = base[j + 1] * 0.35; a[j + 2] = base[j + 2] * 0.35; }  // everything else dimmed
      }
      attr.needsUpdate = true;
    }
  }
  let mode = null;
  return {
    palette: pal,
    highlight: (k) => { if (mode) highlight(k); },
    // true / 'derm' = dermatomes, 'nerve' = peripheral nerves, 'nerve:KEY' = one nerve, 'ref:ID' = referred pain, falsy = plain skin
    set(state) {
      const m = state === true ? 'derm' : state || null;
      if (m !== mode) { mode = m; if (m) paint(m); }
      if (m) highlight(null, true);
      lit = null;
      for (const part of skin) {
        for (const mm of part.meshes) { mm.material.vertexColors = !!m; mm.material.needsUpdate = true; }
        part.color.set(m ? 0xffffff : SKIN); part.base.copy(part.color);
      }
    },
    isOn: () => !!mode,
  };
}

// cutaneous nerves: key -> [中文, English, colour]
export const NERVES = {
  V1: ['三叉神經眼支', 'Trigeminal V1 (ophthalmic)', '#7e57c2'], V2: ['三叉神經上頜支', 'Trigeminal V2 (maxillary)', '#26a69a'], V3: ['三叉神經下頜支', 'Trigeminal V3 (mandibular)', '#ef6c00'],
  GON: ['枕大神經', 'Greater occipital nerve', '#8d6e63'], CP: ['頸神經叢（耳大、頸橫神經）', 'Cervical plexus (great auricular, transverse cervical)', '#9ccc65'],
  SCL: ['鎖骨上神經', 'Supraclavicular nerves', '#4dd0e1'], IC: ['肋間神經與脊神經背側支（節段分布）', 'Intercostal nerves & dorsal rami (segmental)', '#cfc4b8'],
  AX: ['腋神經', 'Axillary nerve', '#ffca28'], RAD: ['橈神經', 'Radial nerve', '#42a5f5'], MC: ['肌皮神經（前臂外側皮神經）', 'Musculocutaneous (lateral cutaneous nerve of forearm)', '#66bb6a'],
  MCA: ['臂內側皮神經、肋間臂神經', 'Medial cutaneous nerve of arm / intercostobrachial', '#f48fb1'], MCF: ['前臂內側皮神經', 'Medial cutaneous nerve of forearm', '#ab47bc'],
  MED: ['正中神經', 'Median nerve', '#e53935'], ULN: ['尺神經', 'Ulnar nerve', '#3949ab'],
  IIG: ['髂腹下、髂腹股溝、生殖股神經', 'Iliohypogastric, ilioinguinal & genitofemoral nerves', '#80cbc4'],
  LFC: ['股外側皮神經', 'Lateral femoral cutaneous nerve', '#ffb300'], FEM: ['股神經（前皮支）', 'Femoral nerve (anterior cutaneous branches)', '#43a047'],
  OBT: ['閉孔神經', 'Obturator nerve', '#8e24aa'], PFC: ['股後皮神經', 'Posterior femoral cutaneous nerve', '#6d4c41'],
  SAPH: ['隱神經（股神經分支）', 'Saphenous nerve (femoral)', '#00acc1'], LSC: ['腓腸外側皮神經（腓總神經）', 'Lateral sural cutaneous nerve (common fibular)', '#c0ca33'],
  SFN: ['腓淺神經', 'Superficial fibular nerve', '#fb8c00'], DFN: ['腓深神經', 'Deep fibular nerve', '#d81b60'], SUR: ['腓腸神經', 'Sural nerve', '#5e35b1'],
  TIB: ['脛神經（跟骨支）', 'Tibial nerve (calcaneal branches)', '#1e88e5'], MPL: ['足底內側神經', 'Medial plantar nerve', '#00897b'], LPL: ['足底外側神經', 'Lateral plantar nerve', '#f4511e'],
  CLU: ['臀皮神經', 'Cluneal nerves', '#a1887f'], PUD: ['陰部神經', 'Pudendal nerve', '#ec407a'],
};
const NERVE_KEYS = Object.keys(NERVES);
export const nerveName = (k) => (NERVES[k] ? `${NERVES[k][0]} ${NERVES[k][1]}` : k);
