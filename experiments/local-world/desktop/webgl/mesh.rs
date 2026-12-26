/*!
 * Copyright (c) 2018, Adam <Adam@sigterm.info>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

// Fast path for sorted model packets with the default UV triangle.
// All storage stays in a single synchronous Wasm instance. Input is a
// copy of one WebGLModels packet. Output uses RuneLite's six-word vertices.
#![no_std]
use core::arch::wasm32::unreachable;
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    unreachable()
}

const V: usize = 6500;
const F: usize = 8192;
const D: usize = 6000;
const N: usize = 96 * 1024;
type Stream = [u32; F * 18];
static mut INPUT: [u32; N] = [0; N];
static mut OPAQUE: Stream = [0; F * 18];
static mut ALPHA: Stream = [0; F * 18];
static mut CLIP: [f32; 16] = [0.; 16];

#[no_mangle]
pub fn input() -> *mut u32 {
    (&raw mut INPUT).cast()
}
#[no_mangle]
pub fn opaque() -> *mut u32 {
    (&raw mut OPAQUE).cast()
}
#[no_mangle]
pub fn alpha() -> *mut u32 {
    (&raw mut ALPHA).cast()
}
#[no_mangle]
pub fn clip() -> *mut f32 {
    (&raw mut CLIP).cast()
}

#[derive(Clone, Copy, Default)]
struct Vertex {
    x: f32,
    y: f32,
    z: f32,
    px: f32,
    py: f32,
    depth: i32,
}
#[derive(Clone, Copy)]
struct Face {
    idx: usize,
    depth: usize,
}

struct Scratch {
    vertices: [Vertex; V],
    faces: [Face; F],
    bucket: [u16; D],
    ordered: [Face; F],
    grouped: [Face; F],
}
static mut SCRATCH: Scratch = unsafe { core::mem::zeroed() };

#[inline(always)]
fn emit(dst: &mut Stream, index: usize, v: Vertex, color: u32, tex: u32, a: u32, b: u32) {
    dst[index] = v.x.to_bits();
    dst[index + 1] = v.y.to_bits();
    dst[index + 2] = v.z.to_bits();
    dst[index + 3] = color;
    dst[index + 4] = tex | a << 16;
    dst[index + 5] = b;
}

// The JS bridge makes no reentrant calls and copies the result before
// starting the next mesh. The input and each output are disjoint statics.
#[no_mangle]
pub fn upload(
    x: f32,
    y: f32,
    z: f32,
    sin: f32,
    cos: f32,
    cx: f32,
    cy: f32,
    cz: f32,
    sy: f32,
    cyaw: f32,
    sp: f32,
    cp: f32,
    clip_enabled: bool,
) -> i32 {
    let (m, s, solid, blend, clip) = unsafe {
        (
            &*(&raw const INPUT),
            &mut *(&raw mut SCRATCH),
            &mut *(&raw mut OPAQUE),
            &mut *(&raw mut ALPHA),
            &*(&raw const CLIP),
        )
    };
    let nv = m[0] as usize;
    let nf = m[1] as usize;
    let flags = m[3];
    let diameter = m[12] as usize;
    let radius = m[13] as i32;
    if nv > V || nf > F || diameter >= D || flags & 66 != 2 || m[18] as i32 > 0 {
        return -2;
    }
    let mut planes = if clip_enabled { 15 } else { 0 };
    let mut near = false;
    let zero = (((z - cz) * cyaw - (x - cx) * sy) * cp + (y - cy) * sp) as i32;
    for i in 0..nv {
        let a = f32::from_bits(m[19 + i]);
        let b = f32::from_bits(m[19 + nv + i]);
        let c = f32::from_bits(m[19 + nv * 2 + i]);
        let v = &mut s.vertices[i];
        v.x = x + (c * sin + a * cos);
        v.y = y + b;
        v.z = z + (c * cos - a * sin);
        if planes != 0 {
            let dot = |k: usize| {
                v.x as f64 * clip[k] as f64
                    + v.y as f64 * clip[k + 4] as f64
                    + v.z as f64 * clip[k + 8] as f64
                    + clip[k + 12] as f64
            };
            let w = dot(3) + 1.;
            let u = dot(0);
            let t = dot(1);
            planes &= (u < -w) as u32
                | ((u > w) as u32) << 1
                | ((t < -w) as u32) << 2
                | ((t > w) as u32) << 3;
        }
        let (dx, dy, dz) = (v.x - cx, v.y - cy, v.z - cz);
        let z1 = dz * cyaw - dx * sy;
        let d = z1 * cp + dy * sp;
        v.depth = d as i32 - zero;
        v.px = if d < 50. {
            -5000.
        } else {
            (dx * cyaw + dz * sy) / d
        };
        v.py = (dy * cp - z1 * sp) / d;
        near |= v.px == -5000.;
    }
    if planes != 0 && nv > 0 {
        return -1;
    }
    let start = 19 + 3 * nv;
    let vertex = |i: usize| s.vertices[m[start + i] as usize];
    let colors = start + 3 * nf;
    let textures = colors + 3 * nf;
    let trans = textures + if flags & 32 != 0 { (nf + 1) / 2 } else { 0 };
    let bias = trans + if flags & 4 != 0 { (nf + 3) / 4 } else { 0 };
    let priorities = bias + if flags & 8 != 0 { (nf + 3) / 4 } else { 0 };
    let byte = |base: usize, i: usize| (m[base + i / 4] >> ((i % 4) * 8)) & 255;
    let priority = |i: usize| byte(priorities, i) as usize;
    let grouped = flags & 17 == 17;
    let mut counts = [0usize; 12];
    let mut sums = [0usize; 12];

    // Stable counting sort by decreasing depth. Compact the visible
    // faces without branching on triangle winding.
    let mut count = 0;
    s.bucket[..diameter].fill(0);
    for i in 0..nf {
        let a = vertex(i);
        let b = vertex(i + nf);
        let c = vertex(i + nf * 2);
        let area = (a.px - b.px) * (c.py - b.py) - (c.px - b.px) * (a.py - b.py);
        let clipped = near && (a.px == -5000. || b.px == -5000. || c.px == -5000.);
        s.faces[count] = Face {
            idx: i,
            depth: (radius + (a.depth + b.depth + c.depth) / 3) as usize,
        };
        count += ((m[colors + 2 * nf + i] != (-2i32 as u32)) & (clipped | !(area <= 0.))) as usize;
    }
    for face in &s.faces[..count] {
        if face.depth >= diameter {
            return -2;
        }
        s.bucket[face.depth] += 1;
        if grouped {
            let p = priority(face.idx);
            counts[p] += 1;
            sums[p] += face.depth;
        }
    }
    let mut next = 0;
    for b in s.bucket[..diameter].iter_mut().rev() {
        let n = *b;
        *b = next;
        next += n;
    }
    for face in &s.faces[..count] {
        let dst = &mut s.bucket[face.depth];
        s.ordered[*dst as usize] = *face;
        *dst += 1;
    }
    if grouped {
        let mut ends = [0usize; 12];
        for i in 1..12 {
            ends[i] = ends[i - 1] + counts[i - 1]
        }
        for face in &s.ordered[..count] {
            let dst = &mut ends[priority(face.idx)];
            s.grouped[*dst] = *face;
            *dst += 1;
        }
        // Priorities 10 and 11 share a queue. Interleave them with
        // normal priorities at RuneLite's three average-depth thresholds.
        let mut special = ends[9];
        let mut out = 0;
        for p in 0..=10 {
            if matches!(p, 0 | 3 | 5 | 10) {
                let (a, b) = match p {
                    0 => (1, 2),
                    3 => (3, 4),
                    _ => (6, 8),
                };
                let avg = (sums[a] + sums[b]) / (counts[a] + counts[b]).max(1);
                while special < count && (p == 10 || s.grouped[special].depth > avg) {
                    s.ordered[out] = s.grouped[special];
                    special += 1;
                    out += 1;
                }
            }
            if p < 10 {
                for j in ends[p] - counts[p]..ends[p] {
                    s.ordered[out] = s.grouped[j];
                    out += 1;
                }
            }
        }
    }
    let mut opaque = 0;
    let mut alpha = 0;
    let transparency = m[14] & 255;
    for face in &s.ordered[..count] {
        let i = face.idx;
        let c1 = m[colors + i];
        let mut c2 = m[colors + i + nf];
        let mut c3 = m[colors + i + 2 * nf];
        if c3 == u32::MAX {
            c2 = c1;
            c3 = c1;
        }
        let mut opacity = if flags & 4 != 0 { byte(trans, i) } else { 0 };
        if transparency == 255 {
            opacity = 255
        } else if opacity < 253 {
            opacity += ((253 - opacity) * transparency) >> 8;
        }
        let attr = opacity << 24
            | if flags & 8 != 0 {
                byte(bias, i) << 16
            } else {
                0
            };
        let tex = if flags & 32 != 0 {
            ((m[textures + i / 2] >> ((i % 2) * 16)) + 1) & 65535
        } else {
            0
        };
        let (dst, offset) = if (attr | c1) >> 24 != 0 {
            alpha += 1;
            (&mut *blend, (alpha - 1) * 18)
        } else {
            opaque += 1;
            (&mut *solid, (opaque - 1) * 18)
        };
        emit(dst, offset, vertex(i), attr | c1, tex, 0, 0);
        emit(dst, offset + 6, vertex(i + nf), attr | c2, tex, 256, 0);
        emit(dst, offset + 12, vertex(i + 2 * nf), attr | c3, tex, 0, 256);
    }
    (opaque | alpha << 16) as i32
}
