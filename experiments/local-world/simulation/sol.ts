import type {EquipmentTypes} from '../../../../osrs-sdk/src/sdk/Equipment'
import type {Region} from '../../../../osrs-sdk/src/sdk/Region'

// The SDK temporarily replaces the equipment panel's default click action
// during a grapple. Restore normal removal when the parry window ends.
let parry: ((slot: EquipmentTypes) => void) | undefined
export const EquipmentControls = {instance: {
  addEquipmentInteraction(callback: (slot: EquipmentTypes) => void) { parry = callback },
  resetEquipmentInteractions() { parry = undefined }
}}
export function parryClick(slot: EquipmentTypes) {
  if (!parry) return false
  parry(slot)
  return true
}

// The client owns the playback lifetime. Keep the offsets from the SDK constructor.
export class GraphicsObject {
  constructor(readonly region: Region, readonly location: {x:number,y:number},
    readonly spotAnimId:number, readonly options:{height?:number,delay?:number}) {}
}
