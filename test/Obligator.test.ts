import { thrustDamage, thrustMultiplier } from "../experiments/local-world/simulation/thrust";

test.each([[1, 0], [-1, 0], [0, 1], [0, -1]])(
  "Obligator counts occupied tiles along (%i, %i)",
  (dx, dy) => {
    // Place the nearest edge at distance d, including the far corner on the line.
    const multiplier = (d: number, size: number, offset = 0) =>
      thrustMultiplier(0, 0, dx, dy, {
        location: {
          x: dx * d - (dx < 0 ? size - 1 : 0) + Math.abs(dy) * offset,
          y: dy * d + (dy > 0 ? size - 1 : 0) - Math.abs(dx) * offset,
        },
        size,
      });

    expect(multiplier(1, 1)).toBe(1);
    expect(multiplier(1, 2)).toBe(1.2);
    expect(multiplier(1, 5)).toBe(1.4);
    expect(multiplier(2, 3)).toBe(1.2);
    expect(multiplier(3, 3)).toBe(1);
    expect(multiplier(4, 3)).toBe(0);
    expect(multiplier(1, 3, 1)).toBe(0);
    expect(multiplier(0, 1)).toBe(0);
    expect(multiplier(-1, 1)).toBe(0);
  },
);

test.each([
  [10, 10, 2],
  [11, 9, 3],
  [9, 11, 3],
  [11, 11, 4],
])("Thrust against stab %i and slash %i uses %i rolls", (stab, slash, count) => {
  const rolls = [8, 2, 13, 11];
  let index = 0;
  const damage = thrustDamage({ stab, slash, crush: 10 }, () => rolls[index++]);
  expect(index).toBe(count);
  expect(damage).toBe(Math.max(...rolls.slice(0, count)));
});

test("an accurate Thrust deals at least one damage", () => {
  expect(thrustDamage({ stab: 0, slash: 0, crush: 0 }, () => 0)).toBe(1);
});
