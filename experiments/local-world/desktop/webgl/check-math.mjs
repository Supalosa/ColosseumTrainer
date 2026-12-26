import assert from 'node:assert/strict'
import {projection,drawRanges} from '../../out/desktop/webgl.mjs'

// Mat4.scale -> projection -> rotateX -> rotateY -> translate from the
// pinned GpuPlugin.preSceneDrawToplevel, evaluated by the Java Mat4 class.
const f=Math.fround
const actual=projection(new Float32Array(16),765,503,512,5302.875,-540.25,7541.5,
  f(f(0.45)+f(0.02)),f(0.191))
const expected=new Float32Array([
   1.3142202,-0.17502928,0,-0.16925605, 0,-1.8150415,0,0.45288628,
   0.2541137,0.9052129,0,0.875355, -8885.544,-6879.081,100,-5459.2744
])
assert.deepEqual(actual,expected)
const zone={levels:[30,90,120,120],roofs:[[],[
  {id:10,start:30,end:45},{id:20,start:45,end:75}
],[],[]]}
function ranges(min,level,max,...hidden) {
  const result=[]
  drawRanges(zone,min,level,max,new Set(hidden),(a,n)=>result.push([a,n]))
  return result
}
assert.deepEqual(ranges(0,0,3),[[0,24]])
assert.deepEqual(ranges(0,0,3,10),[[0,6],[9,15]])
assert.deepEqual(ranges(0,0,3,20),[[0,9],[15,9]])
assert.deepEqual(ranges(1,0,1,10,20),[[15,3]])
assert.deepEqual(ranges(1,1,2,10,20),[[6,18]])
assert.deepEqual(ranges(3,3,3),[])
