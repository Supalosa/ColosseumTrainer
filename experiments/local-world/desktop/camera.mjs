// CheerpJ's X11 bridge drops the middle button. The supplied client treats
// Alt + primary drag as the same camera button (4). Forward that gesture
// to the game canvas and let the client's own camera code handle rotation.
export function enableMiddleDrag(screen) {
  let drag
  function forward(event, type) {
    const moving = type === 'pointermove'
    const {canvas, pointerId} = drag
    if (type === 'pointerup') drag = null
    canvas.dispatchEvent(new PointerEvent(type, {
      bubbles:true, cancelable:true, composed:true, view:window,
      pointerId, pointerType:'mouse', isPrimary:true, altKey:true,
      button:moving ? -1 : 0, buttons:drag ? 1 : 0,
      clientX:event.clientX, clientY:event.clientY,
      screenX:event.screenX, screenY:event.screenY
    }))
  }
  function handle(event) {
    if (!event.isTrusted || event.pointerType !== 'mouse') return
    if (event.type === 'pointerdown') {
      if (event.button !== 1 || drag) return
      const canvas = event.target
      if (!(canvas instanceof HTMLCanvasElement) || !screen.contains(canvas)) return
      // The Swing window, plugin sidebar and menus use separate surfaces.
      const gameSurface = canvas.parentElement.querySelector(':scope > #fortis-webgl, :scope > canvas.cjSwapped + canvas')
      if (!gameSurface && (canvas.clientWidth !== 765 || canvas.clientHeight !== 503)) return
      drag = {canvas, pointerId:event.pointerId}
      canvas.setPointerCapture(event.pointerId)
    }
    if (!drag || drag.pointerId !== event.pointerId) return
    event.preventDefault()
    event.stopImmediatePropagation()
    drag.last = event
    forward(event, event.buttons & 4 ? event.type : 'pointerup')
  }
  for (const type of ['pointerdown','pointermove','pointerup','pointercancel'])
    window.addEventListener(type,handle,true)
  window.addEventListener('blur',()=>{ if (drag) forward(drag.last,'pointerup') })
}
