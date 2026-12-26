// The same two-second samples are copied to the clipboard and plotted here.
// Subtract nested timings so each millisecond appears in exactly one band.
const bands = [
  ['Before scene','#8594ae'], ['3D scene','#699df7'], ['Ground Markers','#f3ba57'],
  ['NPC Indicators¹','#f48076'], ['Other scene hooks','#b799ee'],
  ['Widgets & remaining UI','#62c6b6'], ['Final draw','#bad36b']
]
export function frame(sample) {
  const match = sample.match(/(\d+) FPS · ([\d.]+) ms \(before scene ([\d.]+), scene ([\d.]+).*after scene ([\d.]+), final draw ([\d.]+), p95 ([\d.]+).*wave (\d+) (\w+) #(\d+)/)
  if (!match) return
  const [,fps,total,before,scene,after,draw,p95,wave,phase,id] = match
  const cost = key => Number(sample.match(new RegExp(key+' ([0-9.]+)'))?.[1] || 0)
  const hooks = cost('scene hooks'), ground = cost('GroundMarkerOverlay'), npc = cost('NpcOverlay')
  const values = [+before,+scene,ground,npc,Math.max(0,hooks-ground-npc),Math.max(0,after-hooks),+draw]
  const cache = sample.match(/Tile cache (\d+)\/(\d+)/)
  const camera = sample.match(/Camera moved (\d+\/\d+)/)
  const slow = sample.match(/Frame median ([\d.]+) ms, max ([\d.]+) ms, >=100 ms (\d+\/\d+)/)
  const browser = sample.match(/Page timer delay ([\d.]+) ms, longest task ([\d.]+ ms|unavailable)/)
  const heap = sample.match(/JS heap (\d+)\/(\d+) MiB/)
  return {fps,total:+total,p95,wave,phase,id,values,cache,slow,browser,heap,camera}
}

export function frameChart(panel, history) {
  let selected
  const plot = panel.querySelector('.plot')
  const details = panel.querySelector('.costs')
  const label = panel.querySelector('.summary')
  const live = panel.querySelector('.live')
  live.onclick = () => { selected = null; update() }
  function update() {
    if (!panel.matches(':popover-open')) return
    const data = history.map(frame).filter(Boolean)
    if (!data.length) return
    const current = data.find(d=>d.id===selected) || data.at(-1)
    const max = Math.max(50,...data.map(d=>d.total))*1.06
    live.disabled = selected !== current.id
    live.textContent = live.disabled ? 'Live' : 'Resume live'
    label.textContent = 'Wave '+current.wave+' · '+current.phase+' #'+current.id
    panel.querySelector('.numbers').textContent = current.fps+' FPS   ·   '+current.total.toFixed(1)+' ms   ·   p95 '+current.p95+' ms'
    const pauses = panel.querySelector('.pauses')
    const {slow,browser} = current
    pauses.textContent = slow ? 'Median '+slow[1]+' ms · Max '+slow[2]+' ms'
      +'\n'+slow[3]+' frames ≥ 100 ms' : ''
    if (browser) pauses.textContent += '\nTimer delay '+browser[1]+' ms · Task '+browser[2]
    if (current.heap) pauses.textContent += '\nJS heap '+current.heap[1]+' / '+current.heap[2]+' MiB'
    if (current.camera) pauses.textContent += '\nCamera moved in '+current.camera[1]+' frames'
    const bars = data.map(item=>{
      const bar = document.createElement('button')
      bar.title = '#'+item.id+' '+item.phase+' · '+item.fps+' FPS · '+item.total.toFixed(1)+' ms'
      if (item.slow && parseInt(item.slow[3]) > 0) {
        bar.className = 'slow'
        bar.title += ' · '+item.slow[3]+' frames ≥ 100 ms'
      }
      bar.setAttribute('aria-label',bar.title)
      bar.setAttribute('aria-pressed',item===current)
      bar.onclick = ()=>{ selected=item.id; update(); plot.querySelector('[aria-pressed=true]').focus() }
      item.values.forEach((v,i)=>{
        const part = document.createElement('span')
        part.style.background = bands[i][1]
        part.style.height = v/max*100+'%'
        bar.append(part)
      })
      return bar
    })
    plot.replaceChildren(...bars)
    for (const fps of [30,60]) {
      const line = document.createElement('small')
      line.style.bottom = 100000/fps/max+'%'
      // Keep both labels legible when a slow frame stretches the scale.
      const caption = document.createElement('span')
      caption.textContent = fps+' FPS'
      caption.style.position = 'relative'
      const gap = plot.clientHeight * 1000 / 60 / max
      caption.style.top = -(fps===60 ? Math.max(0,5-gap) : Math.max(0,19-2*gap))+'px'
      line.append(caption)
      plot.append(line)
    }
    details.replaceChildren(...bands.map(([name,color],i)=>{
      const row=document.createElement('div')
      row.style.setProperty('--band',color)
      row.style.setProperty('--share',current.values[i]/current.total*100+'%')
      const value=document.createElement('b')
      value.textContent=current.values[i].toFixed(1)+' ms'
      row.append(name,value)
      return row
    }))
    panel.querySelector('.reuse').textContent = current.cache
      ? 'Tile draws reused  '+current.cache[1]+' / '+current.cache[2] : ''
  }
  panel.addEventListener('toggle',update)
  return update
}

// Wall-clock delays in the page between status reports. Independent of the
// Java frame loop, so a stalled client need not cause a late page timer.
export function monitorPage() {
  const period = 50
  let last = performance.now(), delay = 0, longest = 0
  function record(entries) {
    for (const entry of entries) longest = Math.max(longest,entry.duration)
  }
  let observer
  if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
    observer = new PerformanceObserver(list=>record(list.getEntries()))
    observer.observe({type:'longtask'})
  }
  function tick() {
    const now = performance.now()
    delay = Math.max(delay,now-last-period)
    last = now
  }
  setInterval(tick,period)
  return () => {
    // The status callback can run before an overdue timer gets a turn.
    delay = Math.max(delay,performance.now()-last-period)
    last = performance.now()
    if (observer) record(observer.takeRecords())
    const summary = ' · Page timer delay '+delay.toFixed(1)+' ms, longest task '
      +(observer ? longest.toFixed(1)+' ms' : 'unavailable')
    delay = longest = 0
    return summary
  }
}
