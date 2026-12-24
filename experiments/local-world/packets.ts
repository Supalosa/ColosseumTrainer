// Local envelope. Each tick carries four revision-241 packet bodies in order.
// The server only models one walking player and one non-stackable food type.
export function login(x:number,y:number) {
  const body = new Uint8Array(4608)
  // Plane 0 and 14 bits per axis, then 2046 empty remote player regions.
  new DataView(body.buffer).setUint32(0, ((1792+6+x)<<16) | ((3072+60-y)<<2))
  return body
}

export function update(dx:number,dy:number,hp:number,prayer:number,protect:boolean,inventory:boolean[]) {
  const body = new Uint8Array(2*7 + 6 + 8 + 28*3 + 3)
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
  // UPDATE_INV_FULL, no bound interface yet. Wire item IDs are one-based.
  view.setInt32(i,-1)
  view.setUint16(i+4,93)
  view.setUint16(i+6,28)
  i+=8
  for(let slot=0;slot<28;slot++){
    view.setUint16(i,inventory[slot]?386:0,true)
    i+=2
    body[i++]=128-Number(inventory[slot])
  }
  // PLAYER_INFO. One local step in compass order, followed by a skip run
  // over the 2046 other slots. Each of the two nonempty passes byte-aligns.
  if(Math.abs(dx)>1 || Math.abs(dy)>1) throw Error('Only walking is supported')
  const direction=(1+dy)*3+dx+1
  body[i++]=direction===4 ? 0 : 0x90 | ((direction>4?direction-1:direction)<<1)
  body[i++]=0x7f
  body[i++]=0xf4
  return body
}
