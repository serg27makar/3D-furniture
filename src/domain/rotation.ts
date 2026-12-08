export function roundAngle(value: number): number {
  const rounded = Number(value.toFixed(1))
  return rounded === 0 ? 0 : rounded
}