import {keybinds, bindingCode, keyNames} from './keybinds.mjs'
import {fortisPreset} from './preset.mjs'
import {readProfile,hubNames,suggested,available} from './profile.mjs'

const layouts = {FIXED_MODE:'Fixed · Classic', CLASSIC:'Resizable · Classic', MODERN:'Resizable · Modern'}
// Original trainer tabs, indexed by the native grid in Keybinds.java.
const tabs = [
  {name:'Inventory',slot:9,icon:'inventory'},
  {name:'Spellbook',slot:4,icon:'spellbook'},
  {name:'Equipment',slot:12,icon:'equipment'},
  {name:'Prayer',slot:1,icon:'prayer'},
  {name:'Combat',slot:0,icon:'style'}
]
const defaults = [5,3,0, 0,2,0, 0,0,0, 4,0,0, 1,0]
const saved = 'fortis.setup.v1'
const xpStorage = 'fortis.xpGrouping.v1'
const pending = 'fortis.transfer.v1'

export async function setup({titleOnly,skip,mode}) {
  let layout = 'FIXED_MODE', entries = [], configured = false, groupXp = false
  if (titleOnly) return {layout,entries,groupXp}
  try {
    groupXp = localStorage.getItem(xpStorage)==='combined'
    const value = localStorage.getItem(saved)
    if (Object.hasOwn(layouts,value)) {
      configured = true
      layout = value
    }
    const transfer = sessionStorage.getItem(pending)
    sessionStorage.removeItem(pending)
    if (transfer && mode !== 'none') entries = JSON.parse(transfer)
  } catch { /* A private window may block storage. Skip still works. */ }

  const dialog = document.querySelector('#setup')
  const find = selector => dialog.querySelector(selector)
  const sections = dialog.querySelectorAll('section')
  const file = find('[type=file]')
  const search = find('[type=search]')
  const next = find('#next')
  const error = find('[role=alert]')
  const hint = find('#binding-hint')
  const instructions = hint.textContent
  let bindings, listening = -1
  const buttons = tabs.map(({name,icon},index) => {
    const button = document.createElement('button')
    button.innerHTML = '<img alt="" width="33" height="36" src="./desktop/tabs/'+icon+'.png"><span>'+name+'</span><kbd></kbd>'
    button.setAttribute('aria-describedby',hint.id)
    button.onclick = () => {
      button.focus()
      if (listening === index) return renderKeys()
      renderKeys('Press a key for '+name+'. Delete clears the binding. Click again to cancel.',index)
    }
    button.onblur = () => { if (listening === index) renderKeys() }
    find('#bindings').append(button)
    return button
  })
  function renderKeys(message = instructions, active = -1) {
    listening = active
    hint.textContent = message
    buttons.forEach((button,i)=>{
      button.setAttribute('aria-pressed',String(i===active))
      button.querySelector('kbd').textContent = i===active ? 'Press key…' : keyNames[bindings[i]]
    })
  }
  function setKeys(keys) {
    bindings = tabs.map(({slot})=>keys[slot])
    renderKeys()
  }
  // Capture before browser shortcuts or the running client can consume the key.
  window.addEventListener('keydown',event=>{
    if (!dialog.open || event.key==='Tab') return
    if (event.repeat && buttons.includes(event.target)) {
      event.preventDefault()
      return
    }
    if (listening<0) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const key = bindingCode(event)
    if (key<0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
      hint.textContent = 'Try a letter, number, arrow, Space, F1–F12 or Esc without modifiers.'
      return
    }
    const previous = bindings.indexOf(key)
    const name = tabs[listening].name
    let message = key ? keyNames[key]+' assigned to '+name+'.' : name+' cleared.'
    if (key && previous>=0 && previous!==listening) {
      bindings[previous] = 0
      message = keyNames[key]+' moved from '+tabs[previous].name+' to '+name+'.'
    }
    bindings[listening] = key
    renderKeys(message)
  },true)
  find('#defaults').onclick = () => setKeys(defaults)
  for (const [id,name] of Object.entries(layouts)) {
    const label = document.createElement('label')
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = 'layout'
    radio.value = id
    const preview = document.createElement('img')
    preview.className = 'preview'
    preview.alt = ''
    preview.src = './desktop/layouts/'+(id==='FIXED_MODE'?'fixed':id.toLowerCase())+'.png'
    label.append(preview,radio,name)
    find('#layouts').append(label)
  }

  let stage, restarting, finish, plugins = [], ignored = 0, request = 0
  const importing = () => find('[name=path]:checked').value === 'import'
  const others = find('#others')
  const keep = find('#keep')
  const priority = find('#priority')
  const usePreset = () => !gpuOnly && !importing() && !keep.checked
  const xpChoice = () => find('[name=xp]:checked').value
  const selected = () => importing() ? plugins.filter(p=>p.box.checked) : []
  function refresh() {
    find('#preset').hidden = !usePreset()
    find('#import').hidden = !importing()
    find('#picker').hidden = !plugins.length
    const count = selected().length
    const extra = plugins.filter(p=>!p.suggested && !p.row.hidden)
    const skipped = extra.filter(p=>!p.box.checked).length
    find('#suggestions').hidden = !plugins.some(p=>p.suggested && !p.row.hidden)
    others.hidden = !extra.length
    others.querySelector('summary').textContent = 'Other plugins · '+skipped+' of '+extra.length+' skipped'
    find('#no-matches').hidden = plugins.some(p=>!p.row.hidden)
    find('#count').textContent = count+' of '+plugins.length+' selected · '+(plugins.length-count)+' skipped'
    next.disabled = stage === 1 && importing() && !count
  }
  dialog.onchange = refresh
  search.oninput = () => {
    const query = search.value.toLowerCase().trim()
    for (const p of plugins) p.row.hidden = !p.name.toLowerCase().includes(query)
    others.open = Boolean(query)
    refresh()
  }
  find('#all').onclick = () => {
    for (const p of plugins) if (!p.row.hidden && (p.suggested || others.open)) p.box.checked = true
    refresh()
  }
  find('#enabled').onclick = () => {
    for (const p of plugins) p.box.checked = p.enabled
    refresh()
  }
  find('#recommended').onclick = () => {
    for (const p of plugins) if (p.suggested) p.box.checked = true
    refresh()
  }
  find('#none').onclick = () => {
    for (const p of plugins) p.box.checked = false
    refresh()
  }
  function resetProfile() {
    request++
    plugins = []
    ignored = 0
    search.value = ''
    find('#recommended-list').replaceChildren()
    find('#other-list').replaceChildren()
    others.open = false
    find('#result').textContent = ''
    refresh()
  }
  file.onchange = async () => {
    resetProfile()
    const source = file.files[0]
    if (!source) return
    const id = request
    const result = find('#result')
    if (source.size > 16*1024*1024) {
      result.textContent = 'Choose a profile smaller than 16 MiB.'
      return
    }
    result.textContent = 'Reading preferences…'
    try {
      const [text,catalog] = await Promise.all([source.text(),fetch('./desktop/plugins.json').then(r=>r.json())])
      if (id !== request) return
      const profile = readProfile(text,catalog,mode)
      ignored = profile.ignored
      plugins = profile.plugins.map(plugin=>{
        const row = document.createElement('label')
        const box = document.createElement('input')
        box.type = 'checkbox'
        const state = plugin.entries.find(([group])=>group==='runelite')
        const detail = document.createElement('span')
        const recommend = suggested(plugin.name,catalog,mode)
        const labels = []
        if (!available(plugin.name,catalog,mode)) labels.push(catalog[plugin.name].mode==='combat'?'Combat or Full':'Full only')
        if (hubNames.has(plugin.name)) labels.push('Plugin Hub')
        const markers = plugin.entries.find(([,key])=>key==='region_7216' || key==='markers')
        const tags = plugin.entries.filter(([,key])=>key.startsWith('tag_')).length
        if (markers) labels.push(JSON.parse(markers[2]).length+' Fortis markers')
        else if (tags) labels.push(tags+' item tags')
        else if (plugin.entries.some(([,key])=>key==='npcToHighlight')) labels.push('NPC list')
        else labels.push(plugin.entries.length+' settings')
        if (plugin.name==='GPU') labels.push('Always on')
        else if (state) labels.push(state[2]==='true'?'On':'Off')
        detail.textContent = labels.join(' · ')
        row.append(box,plugin.name,detail)
        find(recommend?'#recommended-list':'#other-list').append(row)
        return {...plugin,row,box,suggested:recommend,inactive:!available(plugin.name,catalog,mode),
          enabled:plugin.name==='GPU' || state?.[2]==='true'}
      })
      result.textContent = plugins.length
        ? ignored+' unrelated or unsupported entries skipped. Only Fortis markers are included.'
          +(plugins.some(p=>hubNames.has(p.name))?' Hub preferences are saved separately. Install the plugins to use all features.':'')
        : 'No compatible preferences found. Choose a RuneLite .properties export or use Preset.'
      refresh()
    } catch {
      if (id === request) result.textContent = 'Could not read the profile or plugin list. Try again or use Preset.'
    }
  }

  const gpuOnly = mode === 'none'
  function show(index) {
    stage = index
    sections.forEach((section,i)=>section.hidden=i!==stage)
    find('#step').textContent = 'TRAINER SETUP  /  '+(gpuOnly ? (stage===0?'1 OF 2':'2 OF 2') : (stage+1)+' OF 3')
    find('h1').textContent = ['In-game settings','RuneLite plugins','Review setup'][stage]
    find('#back').hidden = stage===0
    error.textContent = ''
    next.textContent = stage===2 ? (restarting?'Apply and restart':'Start training') : stage===1?'Review':'Continue'
    if (stage===2) {
      const keys = bindings.flatMap((key,i)=>key?[tabs[i].name+' '+keyNames[key]]:[])
      find('#summary').textContent = layouts[find('[name=layout]:checked').value]+' · '+(xpChoice()==='combined'?'Combined':'Split')+' XP drops — '+(keys.join(', ') || 'No keybinds')
      find('#transfer').textContent = importing()
        ? 'Replace matching settings for '+selected().map(p=>p.name).join(', ')+'. '+ignored+' unsupported entries skipped.'
        : gpuOnly ? 'Only the GPU renderer will load.' : usePreset()
          ? 'Fortis preset with GPU, Stretched Mode, true-tile outlines and Custom Menu Swaps. '+priority.selectedOptions[0].textContent+'. This replaces the trainer’s NPC list and swap rules.'
          : 'Keep current plugin settings.'
      const skipped = plugins.filter(p=>!p.box.checked).map(p=>p.name)
      find('#skipped').hidden = !importing() || skipped.length===0
      find('#skipped summary').textContent = skipped.length+' plugins skipped · Go back to include them'
      find('#skipped p').textContent = skipped.join(', ')
      if (selected().some(p=>p.name==='Customizable XP Drops'))
        find('#transfer').textContent += ' Customizable XP Drops will use the grouping selected in Stage 1.'
      if (selected().some(p=>p.inactive))
        find('#transfer').textContent += ' Plugins outside this mode will use these settings when loaded in a compatible mode.'
      if (selected().some(p=>hubNames.has(p.name)))
        find('#transfer').textContent += ' Plugin Hub settings will be saved without installing plugins.'
      if (selected().some(p=>p.entries.some(([,key])=>key==='markers' || key==='region_7216')))
        find('#transfer').textContent += ' Selected marker lists replace the corresponding lists in this trainer.'
      find('#restart').textContent = restarting?'Restarting ends your current run.':'You can reopen this wizard from Settings.'
    }
    refresh()
    find('h1').focus()
  }
  function open(restart) {
    restarting = restart
    find('[value="'+layout+'"]').checked = true
    find(groupXp?'[value=combined]':'[value=split]').checked = true
    find('#keep-row').hidden = !restart
    if (restart) keep.checked = true
    else find('[value=preset]').checked = true
    priority.value = 'berserker'
    setKeys(keybinds.load() ?? defaults)
    find('#cancel').textContent = restart?'Cancel':'Skip setup'
    dialog.showModal()
    show(0)
  }
  dialog.onclose = () => {
    file.value = ''
    resetProfile()
    finish?.({layout,entries,groupXp})
    finish = undefined
  }
  find('#cancel').onclick = () => dialog.close()
  find('#back').onclick = () => show(gpuOnly ? 0 : stage-1)
  next.onclick = () => {
    if (stage<2) return show(gpuOnly ? 2 : stage+1)
    const choice = find('[name=layout]:checked').value
    const transfer = usePreset() ? fortisPreset(priority.value) : selected().flatMap(p=>p.entries)
    const combined = xpChoice()==='combined'
    if (selected().some(p=>p.name==='Customizable XP Drops')) {
      const key = transfer.findIndex(([g,k])=>g==='CustomizableXPDrops' && k==='grouped')
      const entry = ['CustomizableXPDrops','grouped',String(combined)]
      if (key<0) transfer.push(entry)
      else transfer[key] = entry
    }
    // Keep other in-game bindings unless their key was reassigned here.
    const keys = keybinds.load() ?? defaults.slice()
    bindings.forEach((key,i)=>{
      if (key && keys.includes(key)) keys[keys.indexOf(key)] = 0
      keys[tabs[i].slot] = key
    })
    if (keys.filter(key=>key && key!==13).length>12) {
      error.textContent = 'The game supports 12 tab shortcuts plus Esc. Clear a binding or use Esc.'
      return
    }
    try {
      if (restarting && transfer.length) sessionStorage.setItem(pending,JSON.stringify(transfer))
      localStorage.setItem(xpStorage,xpChoice())
      localStorage.setItem(saved,choice)
      keybinds.save(null,keys)
    } catch {
      try { sessionStorage.removeItem(pending) } catch {}
      error.textContent = 'Browser storage is unavailable. Enable site storage or cancel setup.'
      return
    }
    groupXp = combined
    layout = choice
    entries = transfer
    dialog.close()
    if (restarting) location.reload()
  }
  document.querySelector('#configure').onclick = () => open(true)
  if (configured || skip) return {layout,entries,groupXp}
  return new Promise(resolve=>{ finish = resolve; open(false) })
}
