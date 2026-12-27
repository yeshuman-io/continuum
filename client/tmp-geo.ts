import { readFileSync } from 'node:fs';
import { decodeGenome, phenotypeAt, layout, ADULT } from '@sim';
import { bodyGeometry } from './src/bodies';
const rows = JSON.parse(readFileSync('/tmp/genome.json','utf8'))[0].rows as any[];
const dna = rows[0].findIndex((x:any)=>typeof x==='string');
const byRole: Record<string,number> = {}; let tris=0, verts=0, ms=0; const parts:number[]=[]; const spans:number[]=[];
for (const r of rows){ const g=decodeGenome(r[dna]); const t=performance.now(); const geo=bodyGeometry(g); ms+=performance.now()-t; tris+=geo.index!.count/3; verts+=geo.attributes.position.count;
 const ps=layout(g,ADULT); parts.push(ps.length); for(const p of ps) byRole[p.role]=(byRole[p.role]??0)+1; spans.push(geo.boundingSphere!.radius)}
parts.sort((a,b)=>a-b); spans.sort((a,b)=>a-b);
console.log(rows.length,{tris:tris/rows.length,verts:verts/rows.length,ms:ms/rows.length,parts:[parts[0],parts[parts.length>>1],parts.at(-1)],reach:[spans[spans.length>>1],spans.at(-1)]},byRole);
