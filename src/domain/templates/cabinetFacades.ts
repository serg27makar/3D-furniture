import { getFinishedPartBounds } from '../edgeBanding'
import type { CabinetFacadeKind, CabinetFacadeModule, CabinetOpening, FurnitureUnit, PartV2 } from '../types'

type FacadePart = Omit<PartV2, 'id'>

const reveal = 2
const maxFacadeCount = 8
const facadeKinds: CabinetFacadeKind[] = ['drawer-stack', 'hinged-single', 'hinged-double', 'sliding', 'horizontal-lift']

export function isCabinetFacadeModule(value: unknown): value is CabinetFacadeModule {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const module = value as CabinetFacadeModule
  if (typeof module.id !== 'string' || !/^[\w-]+$/.test(module.id) || !facadeKinds.includes(module.kind)
    || !Number.isSafeInteger(module.count) || module.count < 1 || module.count > maxFacadeCount
    || typeof module.opening !== 'object' || module.opening === null) return false
  const { id, minY, maxY } = module.opening
  if (typeof id !== 'string' || !/^opening-[1-9]\d*$/.test(id)
    || !Number.isFinite(minY) || !Number.isFinite(maxY) || maxY <= minY) return false
  if (module.kind === 'hinged-single' && module.count !== 1) return false
  if ((module.kind === 'hinged-double' || module.kind === 'sliding') && module.count !== 2) return false
  return true
}

function partBounds(unit: FurnitureUnit, role: string) {
  const part = unit.parts.find((candidate) => candidate.role === role)
  return part ? getFinishedPartBounds(part) : undefined
}

export function getCabinetOpenings(unit: FurnitureUnit): CabinetOpening[] {
  if (unit.templateId !== 'cabinet') return []
  const left = partBounds(unit, 'left')
  const right = partBounds(unit, 'right')
  const bottom = partBounds(unit, 'bottom')
  const top = partBounds(unit, 'top')
  if (!left || !right || !bottom || !top) return []

  const minX = left.max.x
  const maxX = right.min.x
  const minY = Math.max(bottom.max.y, partBounds(unit, 'plinth')?.max.y ?? -Infinity)
  const maxY = top.min.y
  if (!(maxX > minX) || !(maxY > minY)) return []

  const shelves = unit.parts.filter((part) => part.kind === 'shelf')
    .map((part) => getFinishedPartBounds(part))
    .filter((bounds) => bounds.max.x > minX && bounds.min.x < maxX && bounds.max.y > minY && bounds.min.y < maxY)
    .sort((a, b) => a.min.y - b.min.y)

  const openings: CabinetOpening[] = []
  let cursor = minY
  for (const shelf of shelves) {
    if (shelf.min.y > cursor) openings.push({ id: `opening-${openings.length + 1}`, minY: cursor, maxY: shelf.min.y })
    cursor = Math.max(cursor, shelf.max.y)
  }
  if (maxY > cursor) openings.push({ id: `opening-${openings.length + 1}`, minY: cursor, maxY })
  return openings
}

function validateModule(unit: FurnitureUnit, module: CabinetFacadeModule): CabinetOpening {
  if (!isCabinetFacadeModule(module)) throw new Error('Некоректні параметри фасаду')

  const opening = getCabinetOpenings(unit).find((candidate) => candidate.id === module.opening.id
    && candidate.minY === module.opening.minY && candidate.maxY === module.opening.maxY)
  if (!opening) throw new Error('Обраний отвір більше не доступний')
  return opening
}

function getGeometry(unit: FurnitureUnit, opening: CabinetOpening) {
  const left = partBounds(unit, 'left')!
  const right = partBounds(unit, 'right')!
  const front = Math.max(partBounds(unit, 'left')!.max.z, partBounds(unit, 'right')!.max.z,
    partBounds(unit, 'top')!.max.z, partBounds(unit, 'bottom')!.max.z)
  const back = partBounds(unit, 'back')?.max.z ?? (front - unit.params.depth + unit.params.panelThickness)
  const thickness = unit.params.panelThickness
  return { minX: left.max.x, maxX: right.min.x, minY: opening.minY, maxY: opening.maxY, front, back, thickness }
}

function createPart(
  module: CabinetFacadeModule,
  name: string,
  role: string,
  kind: PartV2['kind'],
  thicknessAxis: PartV2['thicknessAxis'],
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  thickness: number,
  material: PartV2['material'],
): FacadePart {
  if (![x, y, z, width, height, depth].every(Number.isFinite) || width <= 0 || height <= 0 || depth <= 0) {
    throw new Error('Фасад не вміщується у вибраний отвір')
  }
  return {
    role: `facade-${module.id}-${role}`,
    name,
    kind,
    localPosition: { x, y, z },
    dimensions: { width, height, depth },
    thicknessAxis,
    material: { ...material, thickness },
    edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
  }
}

function createDoorParts(unit: FurnitureUnit, module: CabinetFacadeModule, opening: CabinetOpening): FacadePart[] {
  const geometry = getGeometry(unit, opening)
  const { minX, maxX, minY, maxY, front, thickness: t } = geometry
  const width = maxX - minX
  const height = maxY - minY
  const xCenter = minX / 2 + maxX / 2
  const rows = module.kind === 'horizontal-lift' ? module.count : 1
  const columns = module.kind === 'hinged-double' || module.kind === 'sliding' ? 2 : 1
  const rowHeight = (height - (rows + 1) * reveal) / rows
  const columnWidth = module.kind === 'sliding'
    ? width / 2 + 12
    : (width - (columns + 1) * reveal) / columns
  if (rowHeight <= 0 || columnWidth <= 0) throw new Error('Фасад не вміщується у вибраний отвір')

  const parts: FacadePart[] = []
  for (let row = 0; row < rows; row += 1) {
    const y = minY + reveal + row * (rowHeight + reveal) + rowHeight / 2
    for (let column = 0; column < columns; column += 1) {
      const x = module.kind === 'sliding'
        ? xCenter + (column === 0 ? -width / 4 : width / 4)
        : minX + reveal + column * (columnWidth + reveal) + columnWidth / 2
      const name = module.kind === 'horizontal-lift'
        ? `Горизонтальні дверцята ${row + 1}` : `Дверцята ${row * columns + column + 1}`
      parts.push(createPart(module, name, `door-${row + 1}-${column + 1}`, 'panel', 'z', x, y, front + t / 2,
        columnWidth, rowHeight, t, t, unit.parts.find(({ role }) => role === 'left')!.material))
    }
  }
  return parts
}

function createDrawerParts(unit: FurnitureUnit, module: CabinetFacadeModule, opening: CabinetOpening): FacadePart[] {
  const geometry = getGeometry(unit, opening)
  const { minX, maxX, minY, maxY, front, back, thickness: t } = geometry
  const openingWidth = maxX - minX
  const openingHeight = maxY - minY
  const drawerWidth = openingWidth - reveal * 2
  const rowHeight = (openingHeight - (module.count + 1) * reveal) / module.count
  const sideHeight = rowHeight - 2 * reveal - t
  const backZ = back + reveal
  const frontZ = front - t - reveal
  const drawerDepth = frontZ - backZ
  if (drawerWidth <= 2 * t || sideHeight <= 0 || drawerDepth <= t) throw new Error('Шухляда не вміщується у вибраний отвір')

  const material = unit.parts.find(({ role }) => role === 'left')!.material
  const parts: FacadePart[] = []
  for (let index = 0; index < module.count; index += 1) {
    const rowMin = minY + reveal + index * (rowHeight + reveal)
    const centerY = rowMin + rowHeight / 2
    const centerZ = backZ / 2 + frontZ / 2
    const drawerPrefix = `drawer-${index + 1}`
    parts.push(createPart(module, `Фасад шухляди ${index + 1}`, `${drawerPrefix}-front`, 'panel', 'z',
      minX / 2 + maxX / 2, centerY, front + t / 2, openingWidth - reveal * 2, rowHeight, t, t, material))
    parts.push(createPart(module, `Ліва стінка шухляди ${index + 1}`, `${drawerPrefix}-left`, 'board', 'x',
      minX + reveal + t / 2, centerY, centerZ, t, sideHeight, drawerDepth, t, material))
    parts.push(createPart(module, `Права стінка шухляди ${index + 1}`, `${drawerPrefix}-right`, 'board', 'x',
      maxX - reveal - t / 2, centerY, centerZ, t, sideHeight, drawerDepth, t, material))
    parts.push(createPart(module, `Дно шухляди ${index + 1}`, `${drawerPrefix}-bottom`, 'board', 'y',
      minX / 2 + maxX / 2, rowMin + reveal + t / 2, centerZ, drawerWidth - 2 * t, t, drawerDepth - t, t, material))
    parts.push(createPart(module, `Задня стінка шухляди ${index + 1}`, `${drawerPrefix}-back`, 'back', 'z',
      minX / 2 + maxX / 2, centerY, backZ + t / 2, drawerWidth - 2 * t, sideHeight, t, t, material))
  }
  return parts
}

export function generateCabinetFacadeParts(unit: FurnitureUnit, module: CabinetFacadeModule): FacadePart[] {
  const opening = validateModule(unit, module)
  if (module.kind === 'drawer-stack') return createDrawerParts(unit, module, opening)
  return createDoorParts(unit, module, opening)
}
