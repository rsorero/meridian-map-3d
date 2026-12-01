// Validates src/protocols.js against the point data, and the inner anatomy (src/anatomy.js)
// against the channels and both bodies. Run: node check.js
const esbuild = require('esbuild');
const entry = `
import { LU, LI, ST, SP } from './data1.js';
import { HT, SI, BL, KI } from './data2.js';
import { PC, SJ, GB, LR } from './data3.js';
import { CV, GV, EX } from './data4.js';
import { PROTOCOLS, TRADITIONS, SCHOOLS, METHODS, REFS, GROUPS } from './protocols.js';
import { MERIDIANS, CATEGORIES } from './meta.js';
import { createModel } from './body.js';
import { buildAnatomy, PART_INFO } from './anatomy.js';
const RAW = { LU, LI, ST, SP, HT, SI, BL, KI, PC, SJ, GB, LR, CV, GV };
const codes = new Set(EX.map((x) => x.code));
for (const id in RAW) for (const r of RAW[id]) codes.add(id + r.n);
const spec = (code) => { for (const id in RAW) for (const r of RAW[id]) if (id + r.n === code) return r.sp; return null; };
module.exports = { codes, PROTOCOLS, TRADITIONS, SCHOOLS, METHODS, REFS, GROUPS, MERIDIANS, CATEGORIES, createModel, buildAnatomy, PART_INFO, spec };`;
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: __dirname + '/src', loader: 'js' }, bundle: true, format: 'cjs', platform: 'node', write: false });
const mod = { exports: {} };
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require);
const { codes, PROTOCOLS, TRADITIONS, SCHOOLS, METHODS, REFS, GROUPS, MERIDIANS, CATEGORIES, createModel, buildAnatomy, PART_INFO, spec } = mod.exports;

const errors = [];
const ids = new Set();
const conds = {};
const err = (p, msg) => errors.push(`${p.id || '?'}: ${msg}`);
const checkPts = (p, list, where) => {
  if (!Array.isArray(list)) return err(p, `${where} is not a list`);
  for (const e of list) {
    if (!Array.isArray(e) || typeof e[0] !== 'string') { err(p, `${where}: bad entry ${JSON.stringify(e)}`); continue; }
    if (!codes.has(e[0])) err(p, `${where}: unknown point ${e[0]}`);
    if (typeof e[1] !== 'string' || !e[1].length || [...e[1]].some((c) => !METHODS[c])) err(p, `${where}: ${e[0]} has unknown method "${e[1]}"`);
  }
};
for (const p of PROTOCOLS) {
  if (!p.id || ids.has(p.id)) err(p, 'missing or duplicate id');
  ids.add(p.id);
  if (!/^[a-z0-9-]+$/.test(p.id || '')) err(p, 'id must be lowercase letters, digits and hyphens');
  if (!p.name) err(p, 'missing name');
  if (!TRADITIONS[p.tradition]) err(p, `tradition must be one of ${Object.keys(TRADITIONS).join('/')}`);
  if (p.school && !SCHOOLS[p.school]) err(p, `unknown school ${p.school}`);
  if (p.school && p.tradition !== 'classical') err(p, 'only Classical protocols have a school');
  if (!GROUPS.includes(p.group)) err(p, `unknown group ${p.group}`);
  if (!Array.isArray(p.conditions)) err(p, 'conditions must be a list');
  else for (const c of p.conditions) { if (c !== c.toLowerCase().trim()) err(p, `condition "${c}" should be lower case`); conds[c] = (conds[c] || 0) + 1; }
  for (const r of p.refs || []) if (!REFS[r]) err(p, `unknown ref ${r}`);
  if (p.sets) {
    if (p.pts) err(p, 'has both pts and sets');
    if (!p.sets.length) err(p, 'empty sets');
    p.sets.forEach((s, i) => { if (!s.name) err(p, `set ${i} has no name`); if (!s.pts || !s.pts.length) err(p, `set ${i} has no points`); else checkPts(p, s.pts, `set "${s.name}"`); });
  } else if (!p.pts || !p.pts.length) err(p, 'has no points');
  else checkPts(p, p.pts, 'pts');
  if (p.add) checkPts(p, p.add, 'add');
}

const by = (t) => PROTOCOLS.filter((p) => p.tradition === t).length;
console.log(`${PROTOCOLS.length} protocols (${by('tcm')} TCM, ${by('classical')} Classical), ${Object.keys(conds).length} distinct conditions`);
if (process.argv.includes('--conditions')) {
  for (const [c, n] of Object.entries(conds).sort((a, b) => a[0].localeCompare(b[0]))) console.log(`  ${String(n).padStart(2)}  ${c}`);
} else console.log('(run with --conditions to list every condition and spot spelling variants)');
if (errors.length) { console.error(`\n${errors.length} problem(s):\n  ` + errors.join('\n  ')); process.exit(1); }
console.log('protocols OK');

// ------------------------------------------------------------------ inner anatomy
const mers = new Set(MERIDIANS.map((m) => m.id));
const aerr = [];
for (const id in PART_INFO) {
  const p = PART_INFO[id];
  for (const m of p.mers) if (!mers.has(m)) aerr.push(`${id}: unknown channel ${m}`);
  for (const c of p.pts || []) if (!codes.has(c)) aerr.push(`${id}: unknown point ${c}`);
  if (!['organs', 'skeleton', 'vessels'].includes(p.layer)) aerr.push(`${id}: unknown layer ${p.layer}`);
}
const rows = [];
for (const sex of ['male', 'female']) {
  const M = createModel(sex);
  const t0 = Date.now();
  const { parts } = buildAnatomy(M);
  const ms = Date.now() - t0;
  let verts = 0;
  for (const p of parts) {
    const P = p.geo.attributes.position;
    verts += P.count;
    let out = 0;
    for (let i = 0; i < P.count; i++) if (M.sdfTrunk([P.getX(i), P.getY(i), P.getZ(i)]) > 0.0005) out++;
    if (out) aerr.push(`${sex} ${p.id}: ${out} vertices outside the skin`);
    // distance from the organ to its Front-Mu and Back-Shu points
    if (p.layer === 'organs' && !p.shell) for (const m of p.mers) for (const k of ['mu', 'shu']) {
      const code = Object.keys(CATEGORIES[k].map).find((c) => CATEGORIES[k].map[c] === m);
      if (!code) continue;
      const q = M.place(spec(code)).p;
      let d = Infinity;
      for (const x of [1, -1]) for (let i = 0; i < P.count; i += 3) d = Math.min(d, Math.hypot(P.getX(i) - q[0] * x, P.getY(i) - q[1], P.getZ(i) - q[2]));
      // Back-Shu points sit on the back: compare their level with the organ's height range instead
      const lv = q[1] > p.box.max.y ? q[1] - p.box.max.y : q[1] < p.box.min.y ? p.box.min.y - q[1] : 0;
      rows.push({ sex, id: p.id, code, k, d, lv });
    }
  }
  console.log(`${sex}: ${parts.length} anatomy parts, ${verts} vertices, built in ${ms} ms`);
}
const far = rows.filter((r) => r.k === 'mu' && r.d > 0.08);
if (process.argv.includes('--organs')) for (const r of rows) console.log(`  ${r.sex.padEnd(6)} ${r.id.padEnd(12)} ${r.k === 'mu' ? 'Front-Mu' : 'Back-Shu'} ${r.code.padEnd(5)} ${(r.d * 100).toFixed(1).padStart(5)} cm away${r.k === 'shu' ? `, ${r.lv ? (r.lv * 100).toFixed(1) + ' cm above/below the organ' : 'level with the organ'}` : ''}`);
else console.log('(run with --organs to list how far each organ is from its Front-Mu and Back-Shu points)');
for (const r of far) console.warn(`  note: ${r.sex} ${r.id} is ${(r.d * 100).toFixed(1)} cm from its Front-Mu ${r.code}`);
if (aerr.length) { console.error(`\n${aerr.length} anatomy problem(s):\n  ` + aerr.join('\n  ')); process.exit(1); }
console.log('anatomy OK');
