// Local envelope. WorldSession translates stat, varp and item records for revision 243.
// The desktop worker appends appearance, movement and other state as needed.
export function login(x:number,y:number) {
  const body = new Uint8Array(4608)
  // Plane 0 and 14 bits per axis, then 2046 empty remote player regions.
  new DataView(body.buffer).setUint32(0, ((1792+6+x)<<16) | ((3072+60-y)<<2))
  return body
}

// UPDATE_INV_FULL with no bound widget. This loadout has one item per occupied slot.
export function container(id:number,items:number[]) {
  const data = new Uint8Array(8+3*items.length)
  const view = new DataView(data.buffer)
  view.setInt32(0,-1)
  view.setUint16(4,id)
  view.setUint16(6,items.length)
  for (const [slot,item] of items.entries()) {
    view.setUint16(8+slot*3,item ? item+1 : 0,true)
    data[10+slot*3] = item ? 127 : 128
  }
  return data
}

// The client numbers the perimeter of the 3x3 walk and 5x5 run squares
// from SW to NE, in rows. On a run the inner 3x3 square is skipped.
function movement(dx:number,dy:number) {
  const steps = Math.max(Math.abs(dx),Math.abs(dy))
  if (steps === 0) return 0
  if (steps === 1) {
    const index = (1+dy)*3+dx+1
    return 0x90 | ((index>4 ? index-1 : index)<<1)
  }
  if (steps !== 2) throw Error('Invalid local movement')
  const direction = dy===-2 ? dx+2 : dy===2 ? dx+13 : 5+2*(dy+1)+Number(dx===2)
  return 0xa0 | direction
}

export function update(dx:number,dy:number,hp:number,prayer:number,protect:boolean,inventory:number[],teleport=false) {
  const body = new Uint8Array(2*7 + 6 + 8 + 28*3 + (teleport ? 7 : 3))
  const view = new DataView(body.buffer)
  let i = 0
  function stat(skill:number,value:number) {
    view.setUint32(i,13034431,true) // level 99
    i+=4
    body[i++]=128+99
    body[i++]=-skill
    body[i++]=-value
  }
  stat(3,hp)
  stat(5,prayer)
  // VARP_LARGE. Varbit 4118 is bit 14 of varp 83 in the local cache.
  body.set([83+128,0,0,0,0,protect?64:0],i)
  i+=6
  body.set(container(93,inventory),i)
  // PLAYER_INFO. Local movement followed by a skip over 2046 remote slots.
  if (teleport) {
    // Long local teleport (10111) with the update bit initially clear,
    // unchanged plane and two 14-bit relative coordinates, byte aligned.
    const delta = ((dx & 16383) << 14) | (dy & 16383)
    body.set([0xb8 | (delta >>> 27),delta >>> 19,delta >>> 11,delta >>> 3,delta << 5,0x7f,0xf4],112)
  } else body.set([movement(dx,dy),0x7f,0xf4],112)
  return body
}
