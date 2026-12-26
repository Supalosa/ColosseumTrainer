// Run after compare.cjs to create a self-contained comparison in BENCH_DIR.
const fs = require('node:fs')
const out = process.env.BENCH_DIR || '/tmp/fortis-software'
const raw = fs.readFileSync(out+'/reports.json')
const runs = JSON.parse(raw)
// Optional previous compare.cjs run, with the same settings and order.
const baseline = process.env.BASELINE_DIR &&
  JSON.parse(fs.readFileSync(process.env.BASELINE_DIR+'/reports.json'))
const hardware=runs.every(r=>[...r.setup,...r.combat].every(line=>/RTX 5090/i.test(line)))
const title=hardware?'RTX 5090':'Software WebGL'
const adapter=hardware?'Chrome · NVIDIA GeForce RTX 5090 · D3D11':'Chromium SwiftShader'
const labels = {stock:'Native GPU', webgl:'GPU (WebGL)'}
function measure(lines) {
  let frames=0, total=0, slow=0, draw=0
  for (const line of lines) {
    const ms = Number(line.match(/· ([\d.]+) ms/)[1])
    const n = Number(line.match(/(\d+) frames/)[1])
    frames+=n
    slow+=Number(line.match(/>=100 ms (\d+)/)[1])
    total+=ms*n
    draw+=Number(line.match(/final draw ([\d.]+)/)[1])*n
  }
  return {fps:(1000*frames/total).toFixed(2), ms:(total/frames).toFixed(1), frames, slow, draw:(draw/frames).toFixed(1)}
}
function row(name,group) {
  const phases = ['setup','combat'].map(key=>measure(group.flatMap(r=>r[key])))
  console.log(name,...phases)
  return '<tr><th>'+name+'</th>'+phases.map(m=>
    '<td><b>'+m.fps+' FPS</b> &nbsp; '+m.ms+' ms (draw '+m.draw+' ms) &nbsp; · &nbsp; '+m.slow+'/'+m.frames+' ≥100 ms</td>').join('')+'</tr>'
}
function combatRow(name,group) {
  const samples=group.flatMap(r=>r.combat)
  const sum=f=>samples.reduce((acc,s)=>acc+f(s),0)
  const count=s=>Number(s.match(/(\d+) frames/)[1])
  const mean=prefix=>(sum(s=>count(s)*parseFloat(s.split(prefix)[1]))/sum(count)).toFixed(2)
  const tails=samples.map(s=>parseFloat(s.split('p95 ')[1]))
  return '<tr><th>'+name+'</th>'+['· ',', scene ','incl. models ','widget pass ','final draw ']
    .map(prefix=>'<td>'+mean(prefix)+'</td>').join('')+
    '<td>'+Math.min(...tails)+'–'+Math.max(...tails)+'</td></tr>'
}
function diagnostics(runs) {
  if (!runs.every(r=>r.before && r.combat.every(s=>s.includes('client ticks ')))) return ''
  const stages=Object.keys(labels).map(m=>{
    const group=runs.filter(r=>r.mode===m)
    const samples=group.flatMap(r=>r.combat)
    const sum=f=>samples.reduce((a,s)=>a+f(s),0)
    const count=s=>Number(s.match(/(\d+) frames/)[1])
    const avg=k=>sum(s=>parseFloat(s.split(k)[1])*count(s))/sum(count)
    const values=['before scene ','client ticks ','tick hooks ','frame prep ','between callbacks ','Model submit ']
    return '<tr><th>'+labels[m]+'</th>'+values.map(k=>'<td>'+(isFinite(avg(k))?avg(k).toFixed(2):'—')+'</td>').join('')+'</tr>'
  })
  const reads=runs.every(r=>Number.isFinite(r.archiveReads))
    ? '<p>Local archive reads from start click through combat, in run order · '+runs.map(r=>r.archiveReads).join(' / ')+'</p>'
    : ''
  const web=runs.filter(r=>r.mode==='webgl')
  const delta=(k,section='stats')=>web.reduce((n,r)=>n+r[section][k]-r.before[section][k],0)
  const wait=delta('waitMs','pacing')/delta('swaps','pacing')
  const transport=group=>{
    const sum=k=>group.filter(r=>r.mode==='webgl').reduce((a,r)=>a+r.stats[k]-r.before.stats[k],0)
    return (sum('modelBytes')/sum('frames')/1024).toFixed(1)
  }
  return `<h2>Client and model timings · ms per combat frame</h2>
  <table><thead><tr><th>Renderer</th><th>Before scene</th><th>Client ticks</th><th>Of which tick hooks</th><th>Frame prep</th><th>Other gaps</th><th>Model submit</th></tr></thead>
  <tbody>${stages.join('')}</tbody></table>
  <p>Tick time includes both RuneLite tick callbacks. Frame prep starts at the frame callback. Model submission is part of scene time.</p>
  ${reads}
  <h2>GPU (WebGL) · Start click through combat</h2>
  <p>Java model data per frame averaged ${transport(runs)} KiB${baseline?.every(r=>r.before)?' (previously '+transport(baseline)+' KiB)':''}. The browser averaged ${wait.toFixed(2)} ms of scheduling delay per swap callback. These counters include the spawn countdown.</p>
  <p>${delta('poseRefs')} pose references · ${delta('poseHits')} GPU buffer reuses · ${delta('poseUploads')} buffer uploads · ${delta('widgetDraws')} panel draws</p>`
}
function sustained() {
  if (!fs.existsSync(out+'/sustained.json')) return ''
  const fights=JSON.parse(fs.readFileSync(out+'/sustained.json'))
  const row=(label,lines)=>{
    const m=measure(lines)
    const windows=lines.map(s=>+measure([s]).fps)
    const tails=lines.map(s=>parseFloat(s.split('p95 ')[1]))
    return '<tr><th>'+label+'</th><td>'+(m.frames/m.fps).toFixed(1)+' s</td><td>'+m.fps+
      '</td><td>'+Math.min(...windows)+'–'+Math.max(...windows)+'</td><td>'+Math.min(...tails)+'–'+Math.max(...tails)+
      ' ms</td><td>'+m.slow+' / '+m.frames+'</td></tr>'
  }
  return '<h2>GPU (WebGL) · Extended combat with 7 NPCs</h2>'+
    '<p>Each fight runs until defeat or six complete two-second samples. Only complete combat samples count.</p>'+
    '<table><thead><tr><th>Fight</th><th>Time</th><th>FPS</th><th>Window FPS</th><th>Window p95</th><th>Frames ≥100 ms</th></tr></thead><tbody>'+
    fights.map((lines,i)=>row(i+1,lines)).join('')+'</tbody><tfoot>'+row('Overall',fights.flat())+'</tfoot></table>'
}
function shot(name,mode) {
  return '<figure><figcaption>'+labels[mode]+(typeof name==='number'?' · Run '+name:'')+
    '</figcaption><img alt="'+labels[mode]+'" src="data:image/png;base64,'+
    fs.readFileSync(out+'/'+name+'.png').toString('base64')+'"></figure>'
}
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Wave 10 · ${title}</title>
<style>
body{background:#10151d;color:#f2f5f9;font:16px system-ui;margin:24px auto;padding:0 20px;max-width:1546px}
h1{font-size:26px;margin:0}p,td{color:#acbacc}b,th{color:#f2f5f9}
section{display:grid;grid-template-columns:1fr 1fr;gap:16px}
section[hidden]{display:none}figure{margin:0}img{display:block;width:100%}
figcaption{padding:10px 0;font-weight:600;color:#fbb96c}figure+figure figcaption,a{color:#6cdace}
button{background:#232f41;color:white;padding:8px 16px;border:0;border-radius:6px;cursor:pointer;font:inherit}
button[aria-pressed=true]{background:#cee3ff;color:#10151d}
table{border-collapse:collapse;width:100%;margin-top:12px;text-align:left;font-variant-numeric:tabular-nums}
td,th{padding:7px 12px;border-bottom:1px solid #304055}tfoot{background:#1c2635}
@media(max-width:800px){section{grid-template-columns:1fr}body{font-size:13px;padding:0 6px}td,th{padding:5px}}
</style>
<h1>Wave 10 · ${title}</h1>
<p>${adapter} · WasmGC · 765 × 503 · Draw distance 70 · AA off · Seer preset</p>
<button aria-pressed="true">Combat 1</button> <button>Combat 2</button> <button>Setup</button>
<section>${shot(1,'stock')}${shot(2,'webgl')}</section>
<section hidden>${shot(4,'stock')}${shot(3,'webgl')}</section>
<section hidden>${shot('stock','stock')}${shot('webgl','webgl')}</section>
<table><thead><tr><th>Run order</th><th>Setup · 0 NPCs</th><th>Combat · 7 NPCs</th></tr></thead>
<tbody>${runs.map(r=>row(r.index+' · '+labels[r.mode],[r])).join('')}</tbody>
<tfoot>${Object.keys(labels).map(m=>row(labels[m]+' overall',runs.filter(r=>r.mode===m))).join('')}</tfoot></table>
${baseline ? `<h2>Before and after</h2>
<table><thead><tr><th>Renderer</th><th>Setup · 0 NPCs</th><th>Combat · 7 NPCs</th></tr></thead>
<tbody>${Object.keys(labels).map(m=>
  row(labels[m]+' before',baseline.filter(r=>r.mode===m))+
  row(labels[m]+' after',runs.filter(r=>r.mode===m))).join('')}</tbody></table>` : ''}
<h2>Combat frame time · ms</h2>
<table><thead><tr><th>Renderer</th><th>Frame</th><th>Scene</th><th>Of which models</th><th>Widgets</th><th>Final draw</th><th>Window p95 range</th></tr></thead>
<tbody>${Object.keys(labels).map(m=>
  (baseline ? combatRow(labels[m]+' before',baseline.filter(r=>r.mode===m)) : '')+
  combatRow(labels[m]+(baseline?' after':''),runs.filter(r=>r.mode===m))).join('')}</tbody></table>
<p>Means are weighted by frame count. The last column shows the range of 95th percentile frame times across the two-second samples.</p>
${sustained()}
${diagnostics(runs)}
<p>Both renderers warmed in one tab. FPS uses total frames divided by sampled time. Draw is mean final draw time, included in frame time. Images were captured outside timed windows, at different animation ticks. <a download="reports.json" href="data:application/json;base64,${raw.toString('base64')}">Raw timings</a></p>
<script>
const buttons=document.querySelectorAll('button')
buttons.forEach((button,i)=>button.onclick=()=>{
  buttons.forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
  document.querySelectorAll('section').forEach((s,j)=>s.hidden=i!==j)
})
</script>`
fs.writeFileSync(out+'/comparison.html',html)
