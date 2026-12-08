// usage: node table.js <static.json> <live.json>  -> markdown matrix
const fs=require('fs');const load=f=>{if(!fs.existsSync(f))return[];const j=JSON.parse(fs.readFileSync(f));return j.results||j};
const rows=[...load(process.argv[2]),...load(process.argv[3])];
const views=[...new Set(rows.map(r=>r.view))],states=[...new Set(rows.map(r=>r.state))].sort();
const cell=r=>{if(!r)return'—';const f=[];if(r.overflowX)f.push('overflow');if(r.overlapCount)f.push('overlap '+r.overlapCount);if(r.clippedX&&r.clippedX.length)f.push('clip '+r.clippedX.length);if(r.smallCount)f.push('small '+r.smallCount);
 if(r.primary&&(!r.primary.inView||r.primary.covered))f.push('action unreachable');if(r.nested)f.push('nested scroll');const ax=(r.axe||[]).map(v=>v.id);if(ax.length)f.push('axe: '+ax.join(','));if((r.consoleErrors||[]).length)f.push('console '+r.consoleErrors.length);return f.length?f.join('; '):'ok'};
let o='| viewport | '+states.join(' | ')+' |\n|'+'---|'.repeat(states.length+1)+'\n';
for(const v of views)o+='| '+v+' | '+states.map(s=>cell(rows.find(r=>r.view===v&&r.state===s))).join(' | ')+' |\n';
const n=rows.length,bad=rows.filter(r=>cell(r)!=='ok').length;o+=`\n${n} captures, ${n-bad} clean, ${bad} with findings.\n`;process.stdout.write(o);
