// Full Fortis floor, before Sol's inner walls are raised. These inclusive
// extents are the reachable interior of WavesRegion.ts's perimeter and gates.
// Rows use trainer coordinates, starting at y=10. The end gates are separate.
const arenaRows = [
  [19, 34], [17, 36], [16, 38], [15, 38], // 10–13
  [13, 40], [13, 40], [12, 41], [12, 41],
  [11, 42], [11, 42], [11, 41], [11, 40],
  [10, 40], [10, 40], [11, 40], [11, 40],
  [11, 40], [11, 40], [10, 40], [10, 40],
  [11, 40], [11, 41], [11, 42], [11, 42],
  [12, 41], [12, 41], [13, 40], [13, 40],
  [15, 38], [15, 38], [17, 36], [19, 34], // 38–41
]

// The scene exporter places the center of trainer tile (24, 24) at (0, 0).
self.spawn = [1, -6]
self.walkable = (x, z) => {
  if (!Number.isInteger(x) || !Number.isInteger(z)) return false
  const col = x + 24
  const row = z + 24
  if (row === 9 || row === 42) return col === 23 || col === 24 || col === 29 || col === 30
  const bounds = arenaRows[row - 10]
  if (!bounds || col < bounds[0] || col > bounds[1]) return false

  return !self.pillar(x,z)
}

self.pillar = (x,z) => {
  const col = x + 24, row = z + 24
  // Four solid 3×3 pillars, centered at (19 or 34, 18 or 33).
  const pillarColumn = Math.abs(col - 19) <= 1 || Math.abs(col - 34) <= 1
  const pillarRow = Math.abs(row - 18) <= 1 || Math.abs(row - 33) <= 1
  return pillarColumn && pillarRow
}
