// Inner anatomy: organs, axial skeleton and trunk vessels, built procedurally from
// ellipsoids and tubes in the same coordinates as the body (metres, Y up, faces +Z,
// figure's LEFT is +X). Heights come from the landmarks the points use (rib spaces,
// vertebrae, navel), and every piece is fitted inside the body's skin.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ab, ICS_Y, Tv, Lv, Sv } from './body.js';

const V3 = THREE.Vector3;
const V = (a) => new V3(a[0], a[1], a[2]);
const mir = (a) => [-a[0], a[1], a[2]];
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ geometry helpers
const radFn = (r) => (typeof r === 'function' ? r : Array.isArray(r) ? (t) => {
  const x = t * (r.length - 1), i = Math.min(r.length - 2, Math.floor(x));
  return lerp(r[i], r[i + 1], x - i);
} : () => r);

// axes for an ellipsoid whose 2nd radius runs along `long`; the 3rd faces roughly `hint`
export function axesFrom(long, hint = [0, 0, 1]) {
  const l = V(long).normalize();
  const s = new V3().crossVectors(l, V(hint)).normalize();
  const d = new V3().crossVectors(s, l).normalize();
  return [s.toArray(), l.toArray(), d.toArray()];
}

function ellipsoid(c, r, { axes, seg = 24, bump = 0, freq = 9 } = {}) {
  const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.66));
  g.deleteAttribute('uv');
  if (bump) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 + bump * Math.sin(freq * x + 2.1 * Math.sin(freq * 0.8 * y)) * Math.sin(freq * z + 1.7 * Math.sin(freq * 0.9 * x + 1.3)) + bump * 0.5 * Math.sin(freq * 1.9 * y + z * 5);
      p.setXYZ(i, x * k, y * k, z * k);
    }
    g.computeVertexNormals();
  }
  const [a0, a1, a2] = axes || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const m = new THREE.Matrix4().makeBasis(V(a0).multiplyScalar(r[0]), V(a1).multiplyScalar(r[1]), V(a2).multiplyScalar(r[2]));
  m.setPosition(V(c));
  return g.applyMatrix4(m);
}

// tube along a smooth curve. r = radius across the curve (number, list or fn of t);
// rh = radius along the `hint` direction (default r), for flattened sections.
function tube(pts, r, { rh, hint = [0, 0, 1], radial = 10, step = 0.005, caps = true, color } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts.map(V), false, 'centripetal');
  const n = Math.max(4, Math.ceil(curve.getLength() / step));
  const rf = radFn(r), hf = rh == null ? rf : radFn(rh), H = V(hint).normalize();
  const pos = [], nor = [], idx = [], col = [];
  const cf = color ? (typeof color === 'function' ? color : () => color) : null;
  const tc = new THREE.Color();
  let A = new V3(), B = new V3(), first, last;
  for (let i = 0; i <= n; i++) {
    const t = i / n, P = curve.getPointAt(t), T = curve.getTangentAt(t);
    A.copy(H).addScaledVector(T, -H.dot(T));
    if (A.lengthSq() < 1e-6) A.set(1, 0, 0).addScaledVector(T, -T.x);
    A.normalize();
    B.crossVectors(T, A);
    const ra = hf(t), rb = rf(t);
    if (cf) tc.set(cf(t));
    for (let j = 0; j < radial; j++) {
      const th = (2 * Math.PI * j) / radial, c = Math.cos(th), s = Math.sin(th);
      pos.push(P.x + A.x * c * ra + B.x * s * rb, P.y + A.y * c * ra + B.y * s * rb, P.z + A.z * c * ra + B.z * s * rb);
      const nn = new V3().addScaledVector(A, c / ra).addScaledVector(B, s / rb).normalize();
      nor.push(nn.x, nn.y, nn.z);
      if (cf) col.push(tc.r, tc.g, tc.b);
    }
    if (i < n) for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + ((j + 1) % radial), c2 = a + radial, d = b + radial;
      idx.push(a, b, c2, b, d, c2);
    }
    const end = { P: P.clone(), T: T.clone(), A: A.clone(), B: B.clone(), ra, rb, t };
    if (i === 0) first = end; if (i === n) last = end;
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (cf) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  if (caps) {
    const cap = (e) => {
      const cg = ellipsoid(e.P.toArray(), [e.ra, Math.min(e.ra, e.rb), e.rb], { axes: [e.A.toArray(), e.T.toArray(), e.B.toArray()], seg: radial });
      if (cf) paint(cg, cf(e.t));
      return cg;
    };
    g = mergeGeometries([g, cap(first), cap(last)]);
  }
  return g;
}

function paint(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// ------------------------------------------------------------------ fitting inside the skin
// The female trunk is narrower above the pelvis: squeeze the organs to match before fitting.
function sexScale(g, sex) {
  if (sex !== 'female') return;
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), k = smooth(0.98, 1.08, y) * (1 - smooth(1.42, 1.52, y));
    p.setXYZ(i, p.getX(i) * (1 - 0.075 * k), y, p.getZ(i) * (1 - 0.055 * k));
  }
}
// scale a compact piece about its centre (down to `minScale`) until it clears the skin,
// then pull any vertex still too close to the skin straight inwards.
function fit(M, g, margin, minScale) {
  const sdf = M.sdfTrunk, p = g.attributes.position, n = p.count;
  let s = 1;
  if (minScale < 1) {
    g.computeBoundingBox();
    const c = g.boundingBox.getCenter(new V3());
    const stride = Math.max(1, Math.floor(n / 350));
    const clear = (k) => { for (let i = 0; i < n; i += stride) if (sdf([c.x + (p.getX(i) - c.x) * k, c.y + (p.getY(i) - c.y) * k, c.z + (p.getZ(i) - c.z) * k]) > -margin) return false; return true; };
    while (s > minScale && !clear(s)) s *= 0.97;
    s = Math.max(s, minScale);
    if (s < 1) g.translate(-c.x, -c.y, -c.z).scale(s, s, s).translate(c.x, c.y, c.z);
  }
  let pulled = 0;
  const e = 0.0005;
  for (let i = 0; i < n; i++) {
    let q = [p.getX(i), p.getY(i), p.getZ(i)];
    let d = sdf(q) + margin;
    if (d <= 0) continue;
    for (let it = 0; it < 10 && d > 0; it++) {
      const gx = sdf([q[0] + e, q[1], q[2]]) - sdf([q[0] - e, q[1], q[2]]);
      const gy = sdf([q[0], q[1] + e, q[2]]) - sdf([q[0], q[1] - e, q[2]]);
      const gz = sdf([q[0], q[1], q[2] + e]) - sdf([q[0], q[1], q[2] - e]);
      const L = Math.hypot(gx, gy, gz) || 1;
      const k = it < 4 ? 1 : 1.5; // overshoot a little where the skin curves in
      q = [q[0] - (gx / L) * d * k, q[1] - (gy / L) * d * k, q[2] - (gz / L) * d * k];
      d = sdf(q) + margin;
    }
    p.setXYZ(i, q[0], q[1], q[2]);
    pulled++;
  }
  if (pulled) p.needsUpdate = true;
  return { scale: s, pulled };
}

// ------------------------------------------------------------------ the parts
// layer: organs | skeleton | vessels. mers: the channels whose organ this is.
// pts: further related points. shell: see-through wrapper (picking prefers what is inside it).
export const PART_INFO = {
  lungs: { layer: 'organs', name: 'Lungs', zh: '肺', py: 'Fei', kind: 'Zang organ', mers: ['LU'], color: '#8fd3ff', view: 'front',
    anat: 'The two lungs fill most of the chest, from just above the collarbones down to about the 6th rib at the front and the 10th at the back. The trachea divides behind the sternum into the two main bronchi.',
    tcm: 'Metal. Governs qi and respiration, regulates the water passages, controls the skin and body hair and opens into the nose.',
    caution: 'Points on the chest, the upper back and the supraclavicular fossa lie over the lungs: needle them obliquely or transversely, never deep (risk of pneumothorax).' },
  heart: { layer: 'organs', name: 'Heart', zh: '心', py: 'Xin', kind: 'Zang organ', mers: ['HT'], color: '#ff4d6d', view: 'front',
    anat: 'Behind the sternum, about two-thirds of it left of the midline. The apex lies in the left 5th intercostal space, just inside the nipple line.',
    tcm: 'Fire. Governs blood and the vessels, houses the Shen (mind), manifests in the complexion and opens into the tongue.' },
  pericardium: { layer: 'organs', name: 'Pericardium', zh: '心包', py: 'Xinbao', kind: 'Zang organ', mers: ['PC'], color: '#ff6ad5', view: 'front', shell: true,
    anat: 'A fibrous sac that encloses the heart and the roots of the great vessels.',
    tcm: 'Fire. The "protector of the Heart": it receives pathogens in the Heart\'s place and shares its role in governing the mind and emotions.' },
  liver: { layer: 'organs', name: 'Liver', zh: '肝', py: 'Gan', kind: 'Zang organ', mers: ['LR'], color: '#1fa463', view: 'front',
    anat: 'The largest internal organ: under the right dome of the diaphragm, behind the lower right ribs, with its left lobe reaching across the epigastrium.',
    tcm: 'Wood. Stores the blood, ensures the smooth flow of qi, controls the sinews, manifests in the nails and opens into the eyes.',
    caution: 'Deep needling under the right costal margin (e.g. LR14, GB24) can reach the liver.' },
  gallbladder: { layer: 'organs', name: 'Gall bladder', zh: '胆', py: 'Dan', kind: 'Fu organ (also an extraordinary organ)', mers: ['GB'], pts: ['EX-LE6'], color: '#9cf06a', view: 'front',
    anat: 'A small pear-shaped sac on the underside of the liver. Its fundus touches the abdominal wall where the right 9th costal cartilage meets the edge of the rectus muscle.',
    tcm: 'Wood. Stores and excretes bile, a "pure" fluid, which is why it is also counted among the extraordinary organs; governs decisiveness.' },
  stomach: { layer: 'organs', name: 'Stomach', zh: '胃', py: 'Wei', kind: 'Fu organ', mers: ['ST'], color: '#ffb020', view: 'front',
    anat: 'J-shaped, in the left upper abdomen under the diaphragm and the left ribs, ending at the pylorus just right of the midline. The oesophagus runs down in front of the spine and joins it below the diaphragm.',
    tcm: 'Earth. Receives food and "rots and ripens" it; its qi descends. The origin of fluids.' },
  spleen: { layer: 'organs', name: 'Spleen & pancreas', zh: '脾', py: 'Pi', kind: 'Zang organ', mers: ['SP'], color: '#ffe066', view: 'side',
    anat: 'The spleen lies high in the left flank behind the stomach, along the 9th–11th ribs. The pancreas runs across the back of the abdomen from the curve of the duodenum to the spleen.',
    tcm: 'Earth. Transforms and transports food and fluids, holds the blood in the vessels and controls the muscles and limbs. The TCM Spleen includes much of what the pancreas does.' },
  smallint: { layer: 'organs', name: 'Small intestine', zh: '小肠', py: 'Xiaochang', kind: 'Fu organ', mers: ['SI'], color: '#ff8fa3', view: 'front',
    anat: 'About 6 m of bowel coiled in the centre of the abdomen, from the duodenum (curving round the head of the pancreas) to the ileum, which joins the large intestine low on the right.',
    tcm: 'Fire. Receives food from the Stomach and separates the clear from the turbid.' },
  colon: { layer: 'organs', name: 'Large intestine', zh: '大肠', py: 'Dachang', kind: 'Fu organ', mers: ['LI'], pts: ['EX-LE7'], color: '#5f8dff', view: 'front',
    anat: 'Frames the small intestine: up the right side (ascending colon), across under the stomach (transverse), down the left (descending), then the sigmoid colon and rectum in the pelvis. The appendix hangs from the caecum low on the right.',
    tcm: 'Metal. Receives waste from the Small Intestine, reabsorbs fluid and excretes the stool.' },
  kidneys: { layer: 'organs', name: 'Kidneys', zh: '肾', py: 'Shen', kind: 'Zang organ', mers: ['KI'], color: '#7b6cff', view: 'back',
    anat: 'Two bean-shaped organs against the back wall of the abdomen, at about T12–L3; the right one sits a little lower, under the liver. BL23 lies over them, level with L2.',
    tcm: 'Water. Store the essence (jing) and govern birth, growth and reproduction, water and the reception of qi; control the bones and marrow and open into the ears.',
    caution: 'Deep perpendicular needling of the loin points (e.g. BL23, BL52) can reach the kidney.' },
  bladder: { layer: 'organs', name: 'Bladder', zh: '膀胱', py: 'Pangguang', kind: 'Fu organ', mers: ['BL'], color: '#2ed3c6', view: 'front',
    anat: 'Behind the pubic symphysis; as it fills it rises above it. The ureters bring urine down from the kidneys along the back wall of the abdomen.',
    tcm: 'Water. Stores and excretes urine with the help of Kidney qi.',
    caution: 'Ask the patient to empty the bladder before needling the lower abdomen (CV2–CV4, KI11–KI12, ST28).' },
  sanjiao: { layer: 'organs', name: 'Sanjiao (three burners)', zh: '三焦', py: 'Sanjiao', kind: 'Fu organ', mers: ['SJ'], color: '#c792ff', view: 'front', shell: true, onFocus: true,
    anat: 'Not one organ but a division of the trunk. Upper burner (above the diaphragm): Heart and Lungs. Middle burner (diaphragm to navel): Stomach, Spleen, Liver and Gall bladder. Lower burner (below the navel): Kidneys, Intestines, Bladder and Uterus. In TCM the Liver and Kidneys are usually counted in the lower burner.',
    tcm: 'Fire. Moves the original qi through the body and controls the waterways of all three regions.' },
  diaphragm: { layer: 'organs', name: 'Diaphragm', zh: '膈', py: 'Ge', kind: 'Muscle', mers: [], pts: ['BL17', 'BL46'], color: '#d9a1a1', view: 'front', shell: true,
    anat: 'A dome of muscle between the chest and the abdomen. It rises to about the 5th rib on the right (a little lower on the left) and is attached to the lower ribs and the lumbar spine.',
    tcm: 'BL17 (Geshu, "Diaphragm Shu") at the level of T7 is the Influential point of Blood; BL46 (Geguan, "Diaphragm Pass") lies lateral to it. Both treat hiccups and a stuck diaphragm.' },
  brain: { layer: 'organs', name: 'Brain & spinal cord', zh: '脑', py: 'Nao', kind: 'Extraordinary organ', mers: ['GV'], pts: ['GV20', 'GV16', 'GB39'], color: '#f2b6c6', view: 'side',
    anat: 'The cerebrum and cerebellum inside the skull, continuing as the brainstem and the spinal cord down the vertebral canal to about L1.',
    tcm: 'The "Sea of Marrow". The Governing Vessel enters the brain; GV20 and GV16 are the points of the Sea of Marrow (Ling Shu 33) and GB39 is the Influential point of Marrow.' },
  uterus: { layer: 'organs', name: 'Uterus', zh: '胞宫', py: 'Baogong', kind: 'Extraordinary organ', mers: ['CV'], pts: ['CV4', 'CV3', 'EX-CA1', 'SP6', 'KI13', 'BL32'], color: '#ffe3b8', view: 'front', sex: 'female',
    anat: 'In the pelvis between the bladder and the rectum, usually tilted forward over the bladder, with an ovary on either side.',
    tcm: 'The Bao: the Conception, Penetrating and Governing vessels all arise here. It depends on the Kidneys, Liver, Spleen and Heart.',
    caution: 'Several points are contraindicated in pregnancy: see the Pregnancy group in the Groups tab.' },
  prostate: { layer: 'organs', name: 'Prostate', zh: '前列腺', py: 'Qianliexian', kind: 'Gland', mers: ['CV'], pts: ['CV3', 'CV4', 'BL32', 'SP6'], color: '#ffe3b8', view: 'front', sex: 'male',
    anat: 'Below the bladder, around the urethra and in front of the rectum.',
    tcm: 'Not named in the classics; its disorders are treated through the Kidneys, the Bladder and the Conception vessel (lower burner).' },
  spine: { layer: 'skeleton', name: 'Spine', zh: '脊柱', py: 'Jizhu', kind: 'Bones (extraordinary organ)', mers: ['GV'], pts: ['EX-B2', 'BL11'], color: '#eadfc8', view: 'back',
    anat: '7 cervical, 12 thoracic and 5 lumbar vertebrae above the sacrum. The spinous processes locate the Back-Shu and Governing Vessel points: C7 is the most prominent at the base of the neck, T3 is level with the root of the scapular spine, T7 with the lower angle of the scapula and L4 with the top of the iliac crests.',
    tcm: 'Bones belong to the Kidneys, and the spine is the path of the Governing Vessel. The Jiaji points lie 0.5 cun beside each spinous process; BL11 is the Influential point of Bone.' },
  ribs: { layer: 'skeleton', name: 'Ribs & sternum', zh: '肋骨', py: 'Leigu', kind: 'Bones (extraordinary organ)', mers: [], pts: ['BL11', 'CV17', 'LR14', 'LR13', 'GB25'], color: '#eadfc8', view: 'front',
    anat: '12 pairs of ribs. Ribs 1–7 join the sternum through their costal cartilage, 8–10 form the costal margin and 11–12 are floating. The intercostal spaces locate many chest points: the nipple in the 4th (men), LR14 in the 6th; LR13 is at the free end of the 11th rib and GB25 at the end of the 12th.',
    tcm: 'BL11 is the Influential point of Bone; CV17, on the sternum level with the 4th intercostal space, is the Front-Mu of the Pericardium.' },
  girdle: { layer: 'skeleton', name: 'Collarbones & shoulder blades', zh: '锁骨 · 肩胛骨', py: 'Suogu · Jianjiagu', kind: 'Bones (extraordinary organ)', mers: ['SI'], pts: ['LU2', 'ST12', 'SI9', 'SI10', 'SI11', 'SI12', 'SI13', 'SI14', 'SI15', 'LI16', 'BL11'], color: '#eadfc8', view: 'back',
    anat: 'The clavicles at the front and the scapulae at the back. The scapula\'s spine, fossae and angles locate the Small Intestine points of the shoulder (SI9–SI15); LU2 sits in the fossa under the outer end of the clavicle and ST12 in the hollow above it.',
    tcm: 'Bones belong to the Kidneys; BL11 is the Influential point of Bone.' },
  pelvis: { layer: 'skeleton', name: 'Pelvis & sacrum', zh: '骨盆 · 骶骨', py: 'Gupen · Digu', kind: 'Bones (extraordinary organ)', mers: [], pts: ['BL31', 'BL32', 'BL33', 'BL34', 'GV3', 'CV2', 'GB30', 'BL11'], color: '#eadfc8', view: 'back',
    anat: 'The two hip bones and the sacrum. The tops of the iliac crests are level with L4 (GV3 is just below it); the four pairs of sacral foramina hold the Baliao points BL31–BL34; CV2 is on the upper border of the pubic symphysis.',
    tcm: 'Bones belong to the Kidneys; BL11 is the Influential point of Bone.' },
  arteries: { layer: 'vessels', name: 'Arteries', zh: '动脉', py: 'Dongmai', kind: 'Vessels (extraordinary organ)', mers: [], pts: ['LU9', 'ST9', 'ST12', 'SP12', 'ST30'], color: '#e0475a', view: 'front',
    anat: 'The aorta rises from the heart, arches over to the left and runs down in front of the spine, dividing at about L4 into the iliac arteries. The common carotid arteries run up the neck under ST9 and the subclavian arteries pass under the clavicle behind ST12. The femoral artery leaves the pelvis at the groin beside SP12.',
    tcm: 'The vessels are an extraordinary organ governed by the Heart; LU9 is the Influential point of the Vessels.',
    caution: 'Points over large arteries (ST9, ST12, SP11–SP12, HT1, LU9) are needled beside the pulse, never into it.' },
  veins: { layer: 'vessels', name: 'Veins', zh: '静脉', py: 'Jingmai', kind: 'Vessels (extraordinary organ)', mers: [], pts: ['BL17', 'BL40'], color: '#4f7fe0', view: 'front',
    anat: 'The venae cavae return blood to the right atrium of the heart: the superior one from the head and arms (jugular and subclavian veins), the inferior one up the right side of the spine from the legs and abdomen.',
    tcm: 'BL17 is the Influential point of Blood; BL40 and other points over superficial veins are used for bleeding.' },
};

// ------------------------------------------------------------------ build
export function buildAnatomy(M, { noFit = false } = {}) {
  const F = M.sex === 'female';
  const pieces = {}; // part id -> [{ g, margin, minScale, noSex }]
  const add = (id, g, opt = {}) => (pieces[id] = pieces[id] || []).push({ g, margin: 0.007, minScale: 0.8, ...opt });
  const pair = (fn) => { fn(1); fn(-1); };
  const sx = (a, s) => [a[0] * s, a[1], a[2]];

  // trunk cross-section from the midline torso ellipsoids (ignores pectorals and breasts),
  // so the rib cage keeps its shape on both bodies
  const core = M.P.filter((o) => o.g === 'torso' && o.t === 'el' && !o.s && Math.abs(o.c[0]) < 1e-6);
  const Z0 = -0.008;
  const coreR = (y, dir) => {
    let best = 0;
    for (const o of core) {
      const ox = -o.c[0] / o.r[0], oy = (y - o.c[1]) / o.r[1], oz = (Z0 - o.c[2]) / o.r[2];
      const dx = dir[0] / o.r[0], dz = dir[2] / o.r[2];
      const a = dx * dx + dz * dz, b = 2 * (ox * dx + oz * dz), c = ox * ox + oy * oy + oz * oz - 1;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      best = Math.max(best, (-b + Math.sqrt(disc)) / (2 * a));
    }
    return best;
  };
  const frontZ = (y) => Z0 + coreR(y, [0, 0, 1]);

  // ---------------------------------------------------------------- spine (from the back skin)
  const BONE = '#eadfc8', CART = '#a9bccb';
  const levels = [];
  for (let n = 1; n <= 7; n++) levels.push({ k: 'C', n, y: Tv(1) + (8 - n) * 0.0215, gap: 0.0215 });
  for (let n = 1; n <= 12; n++) levels.push({ k: 'T', n, y: Tv(n), gap: 0.0265 });
  for (let n = 1; n <= 5; n++) levels.push({ k: 'L', n, y: Lv(n), gap: 0.029 });
  const skinBack = (y) => { const p = M.entry([0, y, -0.5], [0, 0, 1]); return p ? p[2] : -0.09; };
  for (const L of levels) {
    const f = L.k === 'C' ? L.n / 7 : L.k === 'T' ? L.n / 12 : L.n / 5;
    L.rx = L.k === 'C' ? lerp(0.010, 0.013, f) : L.k === 'T' ? lerp(0.013, 0.018, f) : lerp(0.02, 0.023, f);
    L.rz = L.k === 'C' ? 0.008 : L.k === 'T' ? lerp(0.0105, 0.0145, f) : lerp(0.0155, 0.017, f);
    L.zs = skinBack(L.y);
    L.zb = L.zs + (L.k === 'C' ? 0.047 : L.k === 'T' ? 0.05 : 0.058);
    L.back = L.zb - L.rz; // back of the vertebral body
  }
  const spineAt = (y) => { // body centre z and front surface z at height y (for organs and vessels in front of the spine)
    let a = levels[0], b = levels[levels.length - 1];
    if (y >= a.y) return { zb: a.zb, front: a.zb + a.rz };
    if (y <= b.y) return { zb: b.zb, front: b.zb + b.rz };
    for (let i = 0; i < levels.length - 1; i++) if (y <= levels[i].y && y >= levels[i + 1].y) { a = levels[i]; b = levels[i + 1]; break; }
    const t = (a.y - y) / (a.y - b.y), zb = lerp(a.zb, b.zb, t);
    return { zb, front: zb + lerp(a.rz, b.rz, t) };
  };
  const sk = { noSex: true, minScale: 1, margin: 0.003 };
  for (let i = 0; i < levels.length; i++) {
    const L = levels[i], hy = L.gap * 0.36;
    add('spine', paint(ellipsoid([0, L.y, L.zb], [L.rx, hy, L.rz], { seg: 12 }), BONE), sk);
    const tipDrop = L.k === 'T' ? 0.016 : L.k === 'C' ? 0.005 : 0.004, tipIn = L.k === 'C' ? (L.n === 7 ? 0.01 : 0.02) : 0.011;
    const arch = L.back - 0.013;
    add('spine', tube([[-L.rx * 0.75, L.y, L.back + 0.003], [-0.008, L.y, arch + 0.002], [0, L.y, arch], [0.008, L.y, arch + 0.002], [L.rx * 0.75, L.y, L.back + 0.003]], 0.0022, { radial: 6, color: BONE }), sk);
    add('spine', tube([[0, L.y, arch], [0, L.y - tipDrop * 0.5, lerp(arch, L.zs + tipIn, 0.6)], [0, L.y - tipDrop, L.zs + tipIn]], 0.0028, { rh: L.k === 'L' ? 0.0055 : 0.0038, hint: [0, 1, 0], radial: 8, color: BONE }), sk);
    const tw = L.k === 'C' ? 0.01 : L.k === 'T' ? 0.018 : 0.022;
    L.tp = (s) => [s * (L.rx + tw), L.y + 0.002, L.back - (L.k === 'T' ? 0.009 : 0.005)];
    add('spine', tube([[-L.rx * 0.6, L.y, L.back - 0.004], [0, L.y, L.back - 0.006], [L.rx * 0.6, L.y, L.back - 0.004]], 0.002, { radial: 6, caps: false, color: BONE }), sk);
    pair((s) => add('spine', tube([[s * L.rx * 0.7, L.y, L.back - 0.004], L.tp(s)], 0.0026, { radial: 6, color: BONE }), sk));
    if (i < levels.length - 1) { // intervertebral disc
      const N = levels[i + 1], ym = (L.y + N.y) / 2;
      add('spine', paint(ellipsoid([0, ym, (L.zb + N.zb) / 2], [(L.rx + N.rx) / 2 * 0.95, (L.y - N.y) * 0.13, (L.rz + N.rz) / 2 * 0.95], { seg: 14 }), CART), sk);
    }
  }
  // sacrum and coccyx
  {
    const sp = [], wid = [0.05, 0.043, 0.034, 0.025, 0.016, 0.008];
    for (let n = 1; n <= 5; n++) { const y = Sv(n) + 0.012; sp.push([0, y, skinBack(y) + 0.022]); }
    const yc = Sv(5) - 0.02; sp.push([0, yc, skinBack(yc) + 0.018]);
    add('pelvis', tube(sp, [0.014, 0.012, 0.01, 0.008, 0.006, 0.004], { rh: wid, hint: [1, 0, 0], radial: 14, color: BONE }), sk);
  }
  // spinal cord in the canal, from the brainstem to L1
  {
    const cord = [[0, 1.665, -0.03], [0, 1.635, -0.038]];
    for (const L of levels) if (L.k !== 'L' || L.n === 1) cord.push([0, L.y, L.back - 0.0065]);
    add('brain', tube(cord, (t) => lerp(0.0085, 0.0038, Math.min(1, t * 3)) , { radial: 8 }), { noSex: true, minScale: 1, margin: 0.004 });
  }

  // ---------------------------------------------------------------- rib cage
  const ribEnds = [];
  {
    const caps = [0, 0.062, 0.09, 0.115, 0.135, 1, 1, 1, 1, 1, 1, 1, 1];
    const phiEnd = [0, 0.93, 0.93, 0.93, 0.93, 0.93, 0.93, 0.93, 0.86, 0.8, 0.73, 0.56, 0.44].map((x) => x * Math.PI);
    const yFront = (n) => (n <= 7 ? (ICS_Y[n - 1] + ICS_Y[n]) / 2 : [0, 0, 0, 0, 0, 0, 0, 0, 1.15, 1.118, 1.1, 1.11, 1.13][n]);
    const cartFrom = (n) => (n <= 7 ? 0.8 : n <= 10 ? 0.74 : 2);
    pair((s) => {
      for (let n = 1; n <= 12; n++) {
        const L = levels.find((l) => l.k === 'T' && l.n === n);
        const yB = L.y - 0.004, yF = yFront(n), p0 = 0.2 * Math.PI, p1 = phiEnd[n];
        const pts = [L.tp(s)];
        const N = 16;
        for (let i = 0; i <= N; i++) {
          const u = i / N, phi = lerp(p0, p1, u), y = lerp(yB, yF, Math.pow(u, 1.25));
          const dir = [s * Math.sin(phi), 0, -Math.cos(phi)];
          let r = coreR(y, dir);
          r = r ? r - lerp(0.024, 0.012, phi / Math.PI) : caps[n];
          r = Math.min(r, caps[n]);
          pts.push([dir[0] * r, y, Z0 + dir[2] * r]);
        }
        const cf = cartFrom(n);
        add('ribs', tube(pts, 0.0032, { rh: 0.0062, hint: [0, 1, 0], radial: 8, color: (t) => (t > cf ? CART : BONE) }), sk);
        if (s > 0) ribEnds[n] = pts[pts.length - 1];
      }
    });
    // costal margin: cartilage of ribs 8-10 rising to the 7th
    pair((s) => add('ribs', tube([7, 8, 9, 10].map((n) => sx(ribEnds[n], s)), 0.0035, { radial: 8, color: CART }), sk));
    // sternum: manubrium, body, xiphoid
    const st = (y, d = 0.009) => frontZ(y) - d;
    add('ribs', paint(ellipsoid([0, 1.418, st(1.418)], [0.024, 0.02, 0.006], { seg: 16 }), BONE), sk);
    add('ribs', tube([[0, 1.395, st(1.395)], [0, 1.33, st(1.33)], [0, 1.255, st(1.255)]], 0.0055, { rh: [0.015, 0.016, 0.014], hint: [1, 0, 0], radial: 12, color: BONE }), sk);
    add('ribs', tube([[0, 1.25, st(1.25)], [0, 1.228, st(1.228, 0.012)]], 0.003, { rh: 0.008, hint: [1, 0, 0], radial: 8, color: CART }), sk);
  }

  // ---------------------------------------------------------------- shoulder girdle
  pair((s) => {
    add('girdle', tube([[s * 0.022, 1.443, 0.026], [s * 0.07, 1.452, 0.028], [s * 0.115, 1.456, 0.012], [s * 0.152, 1.458, -0.006]], 0.0052, { rh: 0.0045, hint: [0, 1, 0], radial: 10, color: BONE }), sk);
    const ax = axesFrom([s * 0.28, 1, 0], [s * 0.38, 0, -1]);
    add('girdle', paint(ellipsoid([s * 0.075, 1.36, -0.068], [0.044, 0.062, 0.0045], { axes: ax, seg: 20 }), BONE), sk);
    add('girdle', tube([[s * 0.035, 1.385, -0.083], [s * 0.09, 1.41, -0.08], [s * 0.135, 1.432, -0.062], [s * 0.158, 1.447, -0.024], [s * 0.155, 1.452, -0.008]], 0.0035, { rh: 0.006, hint: [0, 1, 0], radial: 8, color: BONE }), sk);
  });

  // ---------------------------------------------------------------- pelvis
  {
    const hs = M.SK.H[0] / 0.087, H = M.SK.H;
    pair((s) => {
      const w = new V3(s * 0.6 * hs, 0, 0.8).normalize(), up = new V3(s * 0.28, 1, 0).normalize();
      const nrm = new V3().crossVectors(up, w).normalize(), w2 = new V3().crossVectors(nrm, up).normalize();
      add('pelvis', paint(ellipsoid([s * 0.075 * hs, 0.958, -0.02], [0.0065, 0.05, 0.066], { axes: [nrm.toArray(), up.toArray(), w2.toArray()], seg: 22 }), BONE), sk);
      const ac = [s * (H[0] - 0.012), H[1] + 0.004, H[2] + 0.004];
      add('pelvis', paint(ellipsoid(ac, [0.017, 0.017, 0.017], { seg: 14 }), BONE), sk); // acetabulum
      add('pelvis', paint(ellipsoid([s * H[0], H[1], H[2]], [0.02, 0.02, 0.02], { seg: 14 }), CART), sk); // head of femur
      add('pelvis', tube([ac, [s * 0.05 * hs, 0.9, 0.05], [s * 0.012, 0.893, 0.068], [s * 0.004, 0.884, 0.068]], 0.0065, { radial: 8, color: BONE }), sk); // superior pubic ramus
      add('pelvis', tube([[s * 0.004, 0.874, 0.064], [s * 0.025, 0.865, 0.05], [s * 0.05 * hs, 0.852, 0.0], [s * 0.058 * hs, 0.852, -0.03], [ac[0] * 0.95, H[1] - 0.012, -0.022], ac], 0.006, { radial: 8, color: BONE }), sk); // inferior ramus, ischium
    });
  }

  // ---------------------------------------------------------------- organs
  const O = { margin: 0.007, minScale: 0.9 };
  // lungs, trachea and bronchi
  pair((s) => {
    const lx = s > 0 ? 0.085 : 0.078; // the left lung leaves room for the heart
    add('lungs', ellipsoid([s * 0.064, 1.365, -0.012], [0.04, 0.072, 0.052], { seg: 26 }), O);
    add('lungs', ellipsoid([s * lx, 1.285, -0.012], [s > 0 ? 0.05 : 0.058, 0.086, 0.07], { seg: 26 }), O);
  });
  add('lungs', tube([[0, 1.54, 0.028], [0, 1.45, 0.022], [0, 1.37, 0.0]], 0.0075, { radial: 10 }), O);
  pair((s) => add('lungs', tube([[0, 1.372, 0.0], [s * 0.025, 1.355, -0.004], [s * 0.05, 1.335, -0.008]], 0.0055, { radial: 8 }), O));
  // heart inside the pericardium
  const hAxes = axesFrom([0.62, -0.58, 0.52], [0, 0, 1]);
  add('heart', ellipsoid([0.018, 1.283, 0.024], [0.042, 0.06, 0.04], { axes: hAxes, seg: 26 }), O);
  add('heart', ellipsoid([-0.004, 1.31, 0.004], [0.034, 0.028, 0.03], { seg: 20 }), O);
  add('pericardium', ellipsoid([0.014, 1.288, 0.02], [0.05, 0.072, 0.05], { axes: hAxes, seg: 28 }), O);
  // diaphragm dome
  {
    const y = 1.188, rx = coreR(y, [1, 0, 0]) - 0.014, rzf = coreR(y, [0, 0, 1]) - 0.014, rzb = coreR(y, [0, 0, -1]) - 0.016;
    const g = new THREE.SphereGeometry(1, 36, 12, 0, Math.PI * 2, 0, Math.PI / 2); g.deleteAttribute('uv');
    g.scale(rx, 0.058, (rzf + rzb) / 2); g.translate(0, y, Z0 + (rzf - rzb) / 2);
    const p = g.attributes.position; // the right dome sits higher than the left
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.max(0, -p.getX(i)) * 0.06 * smooth(y, y + 0.05, p.getY(i)));
    add('diaphragm', g, { margin: 0.01, minScale: 1 });
  }
  // liver and gall bladder
  add('liver', ellipsoid([-0.05, 1.17, 0.004], [0.072, 0.05, 0.066], { axes: [[Math.cos(-0.22), Math.sin(-0.22), 0], [-Math.sin(-0.22), Math.cos(-0.22), 0], [0, 0, 1]], seg: 28 }), O);
  add('liver', ellipsoid([0.03, 1.18, 0.036], [0.05, 0.026, 0.042], { axes: [[Math.cos(-0.18), Math.sin(-0.18), 0], [-Math.sin(-0.18), Math.cos(-0.18), 0], [0, 0, 1]], seg: 22 }), O);
  add('gallbladder', ellipsoid([-0.056, 1.118, 0.06], [0.011, 0.026, 0.011], { axes: axesFrom([-0.15, 1, -0.7]), seg: 16 }), { ...O, minScale: 0.9 });
  // oesophagus in front of the spine, stomach
  {
    const oes = [];
    for (const y of [1.5, 1.44, 1.38, 1.32, 1.26, 1.22]) oes.push([0.004 + (1.5 - y) * 0.06, y, spineAt(y).front + 0.008]);
    oes.push([0.03, 1.198, -0.012]);
    add('stomach', tube(oes, 0.0055, { radial: 8 }), { ...O, minScale: 1 });
    add('stomach', tube([[0.03, 1.198, -0.012], [0.058, 1.19, 0.006], [0.074, 1.158, 0.03], [0.062, 1.122, 0.05], [0.032, 1.108, 0.058], [0.002, 1.112, 0.054], [-0.022, 1.124, 0.042]], [0.012, 0.03, 0.034, 0.03, 0.024, 0.017, 0.011], { radial: 16, step: 0.004 }), O);
    add('stomach', ellipsoid([0.058, 1.198, -0.002], [0.028, 0.026, 0.026], { seg: 20 }), O);
  }
  // spleen and pancreas
  add('spleen', ellipsoid([0.098, 1.19, -0.048], [0.018, 0.048, 0.03], { axes: axesFrom([0.25, -0.5, 0.83], [1, 0, 0]), seg: 20 }), O);
  add('spleen', tube([[-0.036, 1.122, 0.012], [-0.01, 1.128, 0.006], [0.03, 1.138, -0.004], [0.07, 1.15, -0.024], [0.088, 1.162, -0.04]], [0.014, 0.011, 0.009, 0.008, 0.006], { rh: [0.01, 0.008, 0.007, 0.006, 0.005], hint: [0, 0, 1], radial: 10 }), { ...O, minScale: 1 });
  // small intestine: duodenum then coils, ending at the caecum
  {
    const pts = [[-0.022, 1.124, 0.042], [-0.038, 1.118, 0.026], [-0.044, 1.098, 0.016], [-0.03, 1.084, 0.012], [-0.004, 1.088, 0.012], [0.018, 1.094, 0.018]];
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const y = 1.082 - r * 0.021, dirx = r % 2 ? -1 : 1;
      for (let k = 0; k <= 5; k++) {
        const x = dirx * lerp(-0.056, 0.056, k / 5);
        pts.push([x, y + 0.006 * Math.sin(k * 1.9 + r), 0.04 + 0.018 * Math.sin(k * 2.3 + r * 1.7)]);
      }
    }
    pts.push([-0.07, 0.965, 0.032]);
    add('smallint', tube(pts, 0.0105, { radial: 10, step: 0.004, hint: [0, 1, 0] }), { ...O, minScale: 1, margin: 0.008 });
  }
  // large intestine with haustra, appendix
  {
    const pts = [[-0.078, 0.95, 0.03], [-0.086, 1.0, 0.03], [-0.088, 1.07, 0.024], [-0.078, 1.108, 0.03], [-0.04, 1.098, 0.064], [0, 1.086, 0.074], [0.04, 1.1, 0.064], [0.08, 1.135, 0.012], [0.09, 1.09, 0.0], [0.09, 1.02, 0.006], [0.084, 0.968, 0.018], [0.06, 0.942, 0.042], [0.025, 0.936, 0.034], [0.008, 0.93, 0.004], [0, 0.912, -0.036], [0, 0.885, -0.042], [0, 0.868, -0.032]];
    const base = radFn([0.022, 0.021, 0.02, 0.019, 0.018, 0.017, 0.017, 0.017, 0.016, 0.015, 0.014, 0.013, 0.012, 0.012, 0.016, 0.014, 0.008]);
    add('colon', tube(pts, (t) => base(t) * (t < 0.85 ? 1 + 0.12 * Math.sin(t * 150) : 1), { radial: 12, step: 0.003 }), { ...O, minScale: 1, margin: 0.008 });
    add('colon', tube([[-0.078, 0.95, 0.03], [-0.07, 0.932, 0.036], [-0.062, 0.928, 0.03]], 0.0035, { radial: 6 }), { ...O, minScale: 1 });
  }
  // kidneys, ureters, bladder
  pair((s) => {
    const y = s > 0 ? 1.133 : 1.118;
    add('kidneys', ellipsoid([s * 0.05, y, -0.048], [0.021, 0.048, 0.015], { axes: axesFrom([-s * 0.25, 1, 0.12], [s * 0.6, 0, 1]), seg: 22 }), O);
    add('bladder', tube([[s * 0.033, y - 0.006, -0.042], [s * 0.04, 1.04, -0.044], [s * 0.044, 0.96, -0.032], [s * 0.03, 0.912, 0.012], [s * 0.016, 0.902, 0.028]], 0.0026, { radial: 6 }), { ...O, minScale: 1, margin: 0.005 });
  });
  add('bladder', ellipsoid([0, 0.905, 0.045], [0.034, 0.027, 0.029], { seg: 22 }), O);
  if (F) {
    add('uterus', ellipsoid([0, 0.938, 0.018], [0.026, 0.034, 0.017], { axes: axesFrom([0, 1, 0.65]), seg: 22 }), O);
    add('uterus', tube([[0, 0.915, 0.002], [0, 0.9, -0.01]], 0.01, { radial: 10 }), O);
    pair((s) => {
      add('uterus', tube([[s * 0.02, 0.962, 0.032], [s * 0.04, 0.958, 0.02], [s * 0.055, 0.946, 0.0], [s * 0.05, 0.932, -0.008]], 0.0028, { radial: 6 }), { ...O, minScale: 1 });
      add('uterus', ellipsoid([s * 0.047, 0.934, 0.0], [0.011, 0.008, 0.009], { seg: 14 }), O);
    });
  } else add('prostate', ellipsoid([0, 0.874, 0.024], [0.017, 0.013, 0.014], { seg: 16 }), { ...O, minScale: 0.7 });
  // sanjiao: three bands of the trunk
  {
    const bands = [[1.2, 1.43, '#d6b0ff'], [1.064, 1.19, '#c792ff'], [0.872, 1.054, '#a874f0']];
    for (const [y0, y1, c] of bands) {
      const ym = (y0 + y1) / 2, rx = coreR(ym, [1, 0, 0]) - 0.012, rf = coreR(ym, [0, 0, 1]) - 0.012, rb = coreR(ym, [0, 0, -1]) - 0.012;
      // a rounded drum: lathe a rounded-rectangle profile, then make it elliptical
      const hh = (y1 - y0) / 2, cr = 0.016, prof = [new THREE.Vector2(0, -hh)];
      for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2); prof.push(new THREE.Vector2(1 - 0.22 + 0.22 * Math.cos(a), -hh + cr + cr * Math.sin(a))); }
      for (let i = 0; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); prof.push(new THREE.Vector2(1 - 0.22 + 0.22 * Math.cos(a), hh - cr + cr * Math.sin(a))); }
      prof.push(new THREE.Vector2(0, hh));
      const g = new THREE.LatheGeometry(prof, 40); g.deleteAttribute('uv');
      g.scale(rx, 1, (rf + rb) / 2); g.translate(0, ym, Z0 + (rf - rb) / 2);
      g.computeVertexNormals();
      add('sanjiao', paint(g, c), { margin: 0.01, minScale: 1, noSex: true });
    }
  }
  // brain
  {
    const B = { noSex: true, margin: 0.011, minScale: 0.92 };
    pair((s) => add('brain', ellipsoid([s * 0.03, 1.703, -0.014], [0.032, 0.048, 0.072], { seg: 40, bump: 0.035, freq: 13 }), B));
    add('brain', ellipsoid([0, 1.648, -0.062], [0.043, 0.021, 0.028], { seg: 28, bump: 0.03, freq: 22 }), B);
    add('brain', tube([[0, 1.69, -0.02], [0, 1.665, -0.03]], 0.0105, { radial: 10 }), B);
  }

  // ---------------------------------------------------------------- vessels (in front of the spine)
  const VS = { margin: 0.004, minScale: 1 };
  {
    const ao = [[0.006, 1.29, 0.026], [0.0, 1.335, 0.03], [0.004, 1.376, 0.012], [0.018, 1.372, -0.016]];
    for (const y of [1.33, 1.26, 1.19, 1.12, 1.075]) ao.push([0.018 - (1.33 - y) * 0.03, y, spineAt(y).front + 0.009]);
    add('arteries', tube(ao, [0.0115, 0.0115, 0.011, 0.0105, 0.0095, 0.009, 0.0085, 0.008, 0.0075], { radial: 12 }), VS);
    const bif = ao[ao.length - 1];
    pair((s) => add('arteries', tube([bif, [s * 0.04, 0.995, spineAt(0.995).front + 0.012], [s * 0.066, 0.93, 0.026], [s * 0.078, 0.885, 0.05]], [0.0068, 0.006, 0.0055, 0.005], { radial: 8 }), VS));
    // brachiocephalic trunk, carotids, subclavians
    add('arteries', tube([[-0.002, 1.378, 0.012], [-0.012, 1.405, 0.014]], 0.0065, { radial: 8 }), VS);
    pair((s) => {
      const o = s < 0 ? [-0.012, 1.405, 0.014] : [0.01, 1.38, 0.004];
      add('arteries', tube([o, [s * 0.022, 1.46, 0.016], [s * 0.026, 1.53, 0.018], [s * 0.033, 1.6, 0.002]], 0.0042, { radial: 8 }), VS);
      const o2 = s < 0 ? [-0.012, 1.405, 0.014] : [0.016, 1.378, -0.004];
      add('arteries', tube([o2, [s * 0.05, 1.438, 0.004], [s * 0.1, 1.44, -0.004], [s * 0.135, 1.432, -0.008]], 0.0042, { radial: 8 }), VS);
      add('arteries', tube([[s * 0.006, 1.128, spineAt(1.128).front + 0.012], [s * 0.031, 1.124, -0.04]], 0.0028, { radial: 6 }), VS); // renal
    });
    // veins: venae cavae, brachiocephalic, jugular, iliac
    const ivc = [[-0.012, 1.262, 0.012], [-0.02, 1.21, -0.012]];
    for (const y of [1.15, 1.1, 1.06]) ivc.push([-0.022 + (1.15 - y) * 0.06, y, spineAt(y).front + 0.012]);
    add('veins', tube(ivc, 0.011, { radial: 12 }), VS);
    const vb = ivc[ivc.length - 1];
    pair((s) => add('veins', tube([vb, [s * 0.036, 0.995, spineAt(0.995).front + 0.014], [s * 0.058, 0.93, 0.022], [s * 0.068, 0.885, 0.046]], [0.0075, 0.0068, 0.006, 0.0055], { radial: 8 }), VS));
    add('veins', tube([[-0.022, 1.398, 0.016], [-0.022, 1.34, 0.022], [-0.016, 1.298, 0.02]], 0.0085, { radial: 10 }), VS);
    pair((s) => {
      add('veins', tube([[s * 0.13, 1.428, 0.0], [s * 0.07, 1.426, 0.01], [s * 0.04, 1.42, 0.02], [-0.022, 1.398, 0.016]], 0.0055, { radial: 8 }), VS);
      add('veins', tube([[s * 0.036, 1.6, -0.004], [s * 0.036, 1.52, 0.012], [s * 0.04, 1.426, 0.01]], 0.0055, { radial: 8 }), VS);
      add('veins', tube([[s * 0.031, 1.11, -0.04], [s * 0.002 - 0.02, 1.112, spineAt(1.112).front + 0.014]], 0.003, { radial: 6 }), VS);
    });
  }

  // ---------------------------------------------------------------- assemble and fit
  const parts = [];
  const stats = {};
  for (const id in PART_INFO) {
    const info = PART_INFO[id];
    if (info.sex && info.sex !== M.sex) continue;
    const list = pieces[id];
    if (!list) continue;
    stats[id] = { scale: 1, pulled: 0 };
    const geos = list.map((pc, k) => {
      pc.g.userData = { piece: k };
      if (!pc.noSex) sexScale(pc.g, M.sex);
      const r = noFit ? { scale: 1, pulled: 0 } : fit(M, pc.g, pc.margin, pc.minScale);
      stats[id].scale = Math.min(stats[id].scale, r.scale); stats[id].pulled += r.pulled;
      return pc.g;
    });
    const hasColor = geos.some((g) => g.attributes.color);
    if (hasColor) geos.forEach((g) => { if (!g.attributes.color) paint(g, info.color); });
    const geo = mergeGeometries(geos.map((g) => (g.index ? g : g)));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    // label anchor: the centre of the biggest piece
    let first = null, vol = -1;
    for (const g of geos) { g.computeBoundingBox(); const sz = g.boundingBox.getSize(new V3()), v = sz.x * sz.y * sz.z; if (v > vol) { vol = v; first = g; } }
    parts.push({ id, ...info, geo, vertexColors: hasColor, center: geo.boundingBox.getCenter(new V3()), box: geo.boundingBox.clone(), anchor: first.boundingBox.getCenter(new V3()) });
  }
  return { parts, stats };
}
