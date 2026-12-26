// Keep the keybind grid local to this origin, shared by waves and free roam.
const storageKey = 'fortis.keybinds.v1'
let bound = new Set([1,2,3,4,5])

// 0–13 are native game choices. Other values are java.awt.event.KeyEvent
// virtual key codes, translated only while the game has keyboard focus.
export const keyNames = ['None',...Array.from({length:12},(_,i)=>'F'+(i+1)),'Esc']
for (const char of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789,-./;=[\\]') keyNames[char.charCodeAt(0)] = char
Object.assign(keyNames,{32:'Space',37:'←',38:'↑',39:'→',40:'↓',192:'`',222:"'"})
for (let i=0;i<10;i++) keyNames[96+i] = 'Num '+i

export function bindingCode(event) {
  if (event.key==='Escape') return 13
  if (event.key==='Delete' || event.key==='Backspace') return 0
  if (/^Numpad[0-9]$/.test(event.code) && /^\d$/.test(event.key)) return 96+Number(event.key)
  const label = new Map([[' ','Space'],['ArrowLeft','←'],['ArrowUp','↑'],['ArrowRight','→'],['ArrowDown','↓']])
  return keyNames.indexOf(label.get(event.key) ?? event.key.toUpperCase())
}

export const keybinds = {
  load() {
    try {
      const keys = JSON.parse(localStorage.getItem(storageKey))
      if (!Array.isArray(keys) || keys.length !== 14 ||
          !keys.every(key => Number.isInteger(key) && Object.hasOwn(keyNames,key))) return null
      const assigned = keys.filter(Boolean)
      if (assigned.filter(key=>key!==13).length>12 || new Set(assigned).size !== assigned.length) return null
      bound = new Set(assigned)
      return Int32Array.from(keys)
    } catch {
      return null
    }
  },
  save(lib, values) {
    const keys = Array.from(values)
    bound = new Set(keys)
    try {
      localStorage.setItem(storageKey, JSON.stringify(keys))
    } catch (error) {
      console.warn('Keybinds are available for this session only.', error)
    }
  },
  handles(key) {
    return /^F(?:[1-9]|1[0-2])$/.test(key) && bound.has(Number(key.slice(1)))
  }
}
