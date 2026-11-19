// @vitest-environment node
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { migrateProject } from '../domain/migrateProject'
import { builtInTemplates } from '../domain/templates/registry'
import type { FurnitureProjectV2, PartV2, Position } from '../domain/types'
import { addUnit, projectEntityIds } from '../domain/units'
import { getFinishedUnitBounds } from '../domain/edgeBanding'
import { translateBounds } from '../domain/validation'
import { parseProjectV2, serializeProject } from '../persistence/projectFile'
import type { CustomTemplateRepository } from './CustomTemplateRepository'
import { instantiateCustomTemplate } from './customTemplates'
import { createIndexedDbRepository } from './indexedDbRepository'

const emptyProject: FurnitureProjectV2 = { version: 2, name: 'Проєкт', units: [], looseParts: [] }
const databaseName = 'test-custom-template-library'

function editedUnit() {
  const [unit] = addUnit(emptyProject, 'cabinet').units
  unit.id = 'existing-unit-42'
  unit.position = { x: 2200, y: 600, z: -4800 }
  unit.parts = unit.parts.filter((part) => part.role !== 'top')
  const firstPanel = unit.parts[0]
  firstPanel.name = 'Змінена боковина'
  firstPanel.dimensions.height = 850
  firstPanel.material.color = '#637ea2'
  firstPanel.localPosition.y = 430
  firstPanel.edgeBanding = { sides: ['minU', 'maxV'], thickness: 2, includedInFinishedSize: true }
  unit.parts.push({
    id: 'existing-part-18',
    name: 'Додана полиця',
    kind: 'shelf',
    role: 'custom-shelf',
    localPosition: { x: 20, y: 500, z: 0 },
    dimensions: { width: 650, height: 25, depth: 380 },
    material: { id: 'birch', name: 'Береза', color: '#cab19c', thickness: 25 },
    thicknessAxis: 'y',
    edgeBanding: { sides: ['maxU'], thickness: 1.5, includedInFinishedSize: false },
  })
  Object.assign(unit, { projectId: 'project-42' })
  Object.assign(firstPanel.material, { projectId: 'project-42' })
  return unit
}

function placementBoard(localPosition: Position, width: number, depth: number): PartV2 {
  const unit = editedUnit()
  return {
    ...unit.parts[0],
    id: 'test-board',
    name: 'Дошка',
    kind: 'board',
    localPosition,
    thicknessAxis: 'y',
    dimensions: { width, height: 18, depth },
    edgeBanding: { sides: [], thickness: 1, includedInFinishedSize: false },
  }
}

function openDatabase(factory: IDBFactory, version: number, upgrade?: (db: IDBDatabase) => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(databaseName, version)
    request.onupgradeneeded = () => upgrade?.(request.result)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function insertRawRecord(factory: IDBFactory, value: unknown) {
  const db = await openDatabase(factory, 1)
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('templates', 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      transaction.objectStore('templates').add(value)
    })
  } finally {
    db.close()
  }
}

async function readRawRecords(factory: IDBFactory): Promise<unknown[]> {
  const db = await openDatabase(factory, 1)
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('templates', 'readonly')
      const request = transaction.objectStore('templates').getAll()
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

let indexedDB: IDBFactory
let repository: CustomTemplateRepository

beforeEach(() => {
  indexedDB = new IDBFactory()
  repository = createIndexedDbRepository({ indexedDB, databaseName })
})

afterEach(() => vi.restoreAllMocks())

describe('custom template repository contract', () => {
  it('rejects stale rename and delete operations inside their write transactions', async () => {
    const first = await repository.saveSnapshot('Первісна назва', editedUnit())
    const otherTab = createIndexedDbRepository({ indexedDB, databaseName })
    await otherTab.rename(first.id, 'Нова назва')
    await expect(repository.rename(first.id, 'Застаріле редагування', first.name)).rejects.toMatchObject({ code: 'stale' })
    await expect(repository.delete(first.id, first.name)).rejects.toMatchObject({ code: 'stale' })
    expect(await repository.list()).toEqual([{ ...first, name: 'Нова назва' }])
    await expect(repository.delete(first.id, 'Нова назва')).resolves.toBeUndefined()
    await expect(repository.list()).resolves.toEqual([])
  })

  it('persists the selected edited construction in a new repository', async () => {
    const unit = editedUnit()
    const pendingSave = repository.saveSnapshot('  Полиця   для кухні ', unit)
    unit.parts[0].dimensions.height = 1
    unit.parts[0].edgeBanding.sides.length = 0
    unit.params.width = 2000
    const saved = await pendingSave

    const reopened = createIndexedDbRepository({ indexedDB, databaseName })
    const [loaded] = await reopened.list()
    expect(loaded).toEqual(saved)
    expect(loaded).toMatchObject({
      name: 'Полиця для кухні',
      params: { width: 800 },
    })
    expect(loaded).not.toHaveProperty('position')
    expect(loaded).not.toHaveProperty('projectId')
    expect(loaded.id).not.toBe('existing-unit-42')
    expect(loaded.parts.some((part) => part.role === 'top')).toBe(false)
    expect(loaded.parts[0]).toMatchObject({
      name: 'Змінена боковина',
      dimensions: { height: 850 },
      material: { color: '#637ea2' },
      localPosition: { y: 430 },
      edgeBanding: { sides: ['minU', 'maxV'], thickness: 2, includedInFinishedSize: true },
    })
    expect(loaded.parts[0].material).not.toHaveProperty('projectId')
    expect(loaded.parts.at(-1)).toMatchObject({
      role: 'custom-shelf',
      dimensions: { width: 650, height: 25, depth: 380 },
      material: { id: 'birch', thickness: 25 },
      edgeBanding: { sides: ['maxU'], thickness: 1.5, includedInFinishedSize: false },
    })
    expect(loaded.parts.every((part) => !Object.hasOwn(part, 'id'))).toBe(true)
  })

  it('returns isolated, frozen snapshots from both writes and reads', async () => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    const listed = await repository.list()
    const [loaded] = listed
    expect(Object.isFrozen(listed)).toBe(true)
    for (const snapshot of [saved, loaded]) {
      expect(Reflect.set(snapshot, 'name', 'Зміна')).toBe(false)
      expect(Reflect.set(snapshot.params, 'width', 1800)).toBe(false)
      expect(Reflect.set(snapshot.parts, 0, undefined)).toBe(false)
      expect(Reflect.set(snapshot.parts[0], 'role', 'other')).toBe(false)
      expect(Reflect.set(snapshot.parts[0].dimensions, 'height', 0)).toBe(false)
      expect(Reflect.set(snapshot.parts[0].material, 'color', '#ffffff')).toBe(false)
      expect(Reflect.set(snapshot.parts[0].localPosition, 'x', 0)).toBe(false)
      expect(Reflect.set(snapshot.parts[0].edgeBanding.sides, 0, 'maxU')).toBe(false)
    }
    expect((await repository.list())[0]).toEqual(saved)
    expect(loaded).not.toBe(saved)
    expect(loaded.parts[0].material).not.toBe(saved.parts[0].material)
  })

  it('prevents concurrent Unicode-equivalent saves from overwriting each other', async () => {
    const secondRepository = createIndexedDbRepository({ indexedDB, databaseName })
    const outcomes = await Promise.allSettled([
      repository.saveSnapshot('  Cafe\u0301\u00a0\tМодуль  ', editedUnit()),
      secondRepository.saveSnapshot('CAFÉ модуль', editedUnit()),
    ])
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(outcomes).toContainEqual(expect.objectContaining({
      status: 'rejected',
      reason: expect.objectContaining({ code: 'duplicate-name' }),
    }))
    expect(await repository.list()).toHaveLength(1)
    expect((await repository.list())[0].name.normalize('NFC').toLowerCase()).toBe('café модуль')
  })

  it('orders the list by normalized name and keeps the snapshot when renaming', async () => {
    const unit = editedUnit()
    const z = await repository.saveSnapshot('  z  ', unit)
    const a = await repository.saveSnapshot('A', unit)
    const accented = await repository.saveSnapshot('é', unit)
    expect((await repository.list()).map(({ id }) => id)).toEqual([a.id, z.id, accented.id])

    const renamed = await repository.rename(accented.id, '  B\t ПОЛИЦЯ ')
    expect(renamed).toEqual({ ...accented, name: 'B ПОЛИЦЯ' })
    expect(await repository.rename(z.id, '  Z ')).toEqual({ ...z, name: 'Z' })
    expect((await repository.list()).map(({ id }) => id)).toEqual([a.id, accented.id, z.id])
    await expect(repository.rename(z.id, 'b полиця')).rejects.toMatchObject({ code: 'duplicate-name' })
    expect((await repository.list()).at(-1)?.name).toBe('Z')
  })

  it('keeps a racing rename and save atomic across repository instances', async () => {
    const original = await repository.saveSnapshot('Початкова', editedUnit())
    const secondRepository = createIndexedDbRepository({ indexedDB, databaseName })
    const outcomes = await Promise.allSettled([
      repository.rename(original.id, 'Кінцева'),
      secondRepository.saveSnapshot('кінцева', editedUnit()),
    ])
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(outcomes).toContainEqual(expect.objectContaining({
      status: 'rejected',
      reason: expect.objectContaining({ code: 'duplicate-name' }),
    }))
    const loaded = await repository.list()
    expect(loaded.filter(({ name }) => name.toLowerCase() === 'кінцева')).toHaveLength(1)
    expect(loaded.find(({ id }) => id === original.id)?.parts).toEqual(original.parts)
  })

  it('does not resurrect a deleted record when renaming from another repository', async () => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    const secondRepository = createIndexedDbRepository({ indexedDB, databaseName })
    await Promise.allSettled([repository.delete(saved.id), secondRepository.rename(saved.id, 'Зміна')])
    expect(await repository.list()).toEqual([])
    await expect(repository.rename(saved.id, 'Зміна')).rejects.toMatchObject({ code: 'not-found' })
    await expect(repository.delete(saved.id)).rejects.toMatchObject({ code: 'not-found' })
    expect((await repository.saveSnapshot('Зразок', editedUnit())).id).not.toBe(saved.id)
  })

  it('protects built-in names and definitions from custom template mutations', async () => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    await expect(repository.saveSnapshot(' \t ТУМБОЧКА ', editedUnit())).rejects.toMatchObject({ code: 'built-in' })
    await expect(repository.rename(saved.id, 'Тумбочка')).rejects.toMatchObject({ code: 'built-in' })
    await expect(repository.rename('cabinet', 'Моя шафа')).rejects.toMatchObject({ code: 'built-in' })
    await expect(repository.delete('cabinet')).rejects.toMatchObject({ code: 'built-in' })
    expect(await repository.list()).toEqual([saved])
    expect(builtInTemplates[0].name).toBe('Тумбочка')
  })

  it('rejects blank names and structurally invalid snapshots before writing', async () => {
    const unit = editedUnit()
    await expect(repository.saveSnapshot(' \t\u00a0', unit)).rejects.toMatchObject({ code: 'invalid-name' })
    const saved = await repository.saveSnapshot('Зразок', unit)
    await expect(repository.rename(saved.id, '  ')).rejects.toMatchObject({ code: 'invalid-name' })
    unit.parts[0].edgeBanding.thickness = 850
    await expect(repository.saveSnapshot('Некоректна', unit)).rejects.toMatchObject({ code: 'invalid-snapshot' })
    expect(await repository.list()).toEqual([saved])
  })

  it('instantiates independent project units with fresh IDs and nearest free placement', async () => {
    const unit = editedUnit()
    const source: FurnitureProjectV2 = { ...emptyProject, units: [unit] }
    const saved = await repository.saveSnapshot('Готова шафа', unit)
    const populated = instantiateCustomTemplate(source, saved)
    const withTwo = instantiateCustomTemplate(populated, saved)
    const [, first, second] = withTwo.units
    const elsewhere = instantiateCustomTemplate(emptyProject, saved).units[0]

    const totalIds = withTwo.units.reduce((count, current) => count + current.parts.length + 1, 0)
    const ids = projectEntityIds(withTwo)
    expect(ids.size).toBe(totalIds)
    expect(ids.has(elsewhere.id)).toBe(false)
    expect(elsewhere.parts.every((part) => !ids.has(part.id))).toBe(true)
    expect(first.name).toBe('Готова шафа')
    expect(second.name).toBe('Готова шафа 2')
    expect(first.templateId).toBe(saved.id)
    expect(first.position.y).toBe(0)
    expect(elsewhere.position).toEqual({ x: 0, y: 0, z: 0 })
    expect(first.position).not.toEqual(second.position)
    const firstBounds = getFinishedUnitBounds(first.parts)!
    const secondBounds = getFinishedUnitBounds(second.parts)!
    const separation = (['x', 'z'] as const).flatMap((axis) => [
      firstBounds.min[axis] + first.position[axis] - (secondBounds.max[axis] + second.position[axis]),
      secondBounds.min[axis] + second.position[axis] - (firstBounds.max[axis] + first.position[axis]),
    ])
    expect(Math.max(...separation)).toBeGreaterThanOrEqual(100)
    expect(first.parts).toEqual(saved.parts.map((part, index) => ({ ...part, id: first.parts[index].id })))
    first.parts[0].dimensions.height = 800
    first.parts[0].edgeBanding.sides.pop()
    expect(second.parts[0].dimensions.height).toBe(850)
    expect(second.parts[0].edgeBanding.sides).toEqual(['minU', 'maxV'])
    expect(saved.parts[0].dimensions.height).toBe(850)
    expect(saved.parts[0].edgeBanding.sides).toEqual(['minU', 'maxV'])
    expect(migrateProject(JSON.parse(JSON.stringify(withTwo)))).toEqual(withTwo)

    const renamed = await repository.rename(saved.id, 'Перейменована шафа')
    expect(instantiateCustomTemplate(emptyProject, renamed).units[0].name).toBe('Перейменована шафа')
    await repository.delete(saved.id)
    expect(await repository.list()).toEqual([])
    expect(first.name).toBe('Готова шафа')
    expect(second.name).toBe('Готова шафа 2')
    expect(second.parts[0].dimensions.height).toBe(850)
  })

  it.each(['loose part', 'translated unit'] as const)('keeps the placement reopenable near a %s at extreme finite coordinates', async (obstacle) => {
    const origin = { x: 0, y: 0, z: 0 }
    const sourcePart = placementBoard({ x: 1.6e308, y: 0, z: 0 }, 2e307, 10)
    const unit = { ...editedUnit(), position: origin, parts: [sourcePart] }
    const source = { ...emptyProject, units: [unit] }
    expect(parseProjectV2(serializeProject(source))).toEqual({ ok: true, project: source })
    const saved = await repository.saveSnapshot('Дальня дошка', unit)

    const owner = obstacle === 'loose part' ? origin : { x: 4e307, y: 0, z: 0 }
    const blocker = placementBoard({ x: obstacle === 'loose part' ? 1.6e308 : 1.2e308, y: 0, z: 0 }, 2e307, 10)
    const destination = obstacle === 'loose part'
      ? { ...emptyProject, looseParts: [blocker] }
      : { ...emptyProject, units: [{ ...editedUnit(), position: owner, parts: [blocker] }] }
    expect(parseProjectV2(serializeProject(destination))).toEqual({ ok: true, project: destination })
    const before = structuredClone(destination)
    const next = instantiateCustomTemplate(destination, saved)
    expect(parseProjectV2(serializeProject(next))).toEqual({ ok: true, project: next })
    expect(destination).toEqual(before)
    const placed = next.units.at(-1)!
    expect(placed.parts[0].localPosition).toEqual(sourcePart.localPosition)
    const occupied = translateBounds(getFinishedUnitBounds([blocker])!, owner)
    const inserted = translateBounds(getFinishedUnitBounds(placed.parts)!, placed.position)
    expect(
      inserted.min.x >= occupied.max.x || inserted.max.x <= occupied.min.x
      || inserted.min.z >= occupied.max.z || inserted.max.z <= occupied.min.z,
    ).toBe(true)
  })

  it('reports unavailable placement when the free offsets cannot represent the translated finished bounds', async () => {
    const origin = { x: 0, y: 0, z: 0 }
    const oversized = placementBoard(origin, Number.MAX_VALUE, Number.MAX_VALUE)
    const source = { ...editedUnit(), position: origin, parts: [oversized] }
    const destination = { ...emptyProject, looseParts: [oversized] }
    expect(parseProjectV2(serializeProject(destination))).toEqual({ ok: true, project: destination })
    const saved = await repository.saveSnapshot('Широка дошка', source)
    const before = structuredClone(destination)
    expect(() => instantiateCustomTemplate(destination, saved)).toThrow(/вільне місце/)
    expect(destination).toEqual(before)
  })

  it('validates the whole V2 project after placing custom parts', async () => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    const snapshot = { ...saved, params: { width: Number.NaN } }
    expect(() => instantiateCustomTemplate(emptyProject, snapshot)).toThrow(/некоректн/)
    expect(emptyProject.units).toEqual([])
  })
})

describe('IndexedDB custom template adapter', () => {
  it('upgrades a new database and rejects a newer database version', async () => {
    expect(await repository.list()).toEqual([])
    const created = await openDatabase(indexedDB, 1)
    expect(created.objectStoreNames.contains('templates')).toBe(true)
    created.close()

    const upgraded = await openDatabase(indexedDB, 2)
    upgraded.close()
    await expect(repository.list()).rejects.toMatchObject({ code: 'unsupported-version' })
  })

  it('surfaces a mismatched database schema', async () => {
    const wrongSchema = await openDatabase(indexedDB, 1, (db) => db.createObjectStore('templates', { keyPath: 'id' }))
    wrongSchema.close()
    await expect(repository.list()).rejects.toMatchObject({ code: 'unsupported-version' })
  })

  it('rejects a corrupt stored payload instead of returning a partial catalog', async () => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    await insertRawRecord(indexedDB, {
      ...saved,
      id: 'custom-corrupt',
      name: 'Пошкоджений',
      nameKey: 'пошкоджений',
      parts: [{ ...saved.parts[0], dimensions: { width: 0, height: 5, depth: 10 } }],
    })
    const before = await readRawRecords(indexedDB)
    await expect(repository.list()).rejects.toMatchObject({ code: 'invalid-snapshot' })
    await expect(repository.saveSnapshot('Новий', editedUnit())).rejects.toMatchObject({ code: 'invalid-snapshot' })
    await expect(repository.rename(saved.id, 'Виправлений')).rejects.toMatchObject({ code: 'invalid-snapshot' })
    await expect(repository.rename('custom-corrupt', 'Виправлений')).rejects.toMatchObject({ code: 'invalid-snapshot' })
    await expect(repository.delete('custom-corrupt')).rejects.toMatchObject({ code: 'invalid-snapshot' })
    expect(await readRawRecords(indexedDB)).toEqual(before)
  })

  it('preserves future-version data when listing and mutating the catalog', async () => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    await insertRawRecord(indexedDB, {
      ...saved,
      id: 'custom-future',
      name: 'Майбутній',
      nameKey: 'майбутній',
      schemaVersion: 2,
    })
    const before = await readRawRecords(indexedDB)
    await expect(repository.list()).rejects.toMatchObject({ code: 'unsupported-version' })
    await expect(repository.saveSnapshot('Новий', editedUnit())).rejects.toMatchObject({ code: 'unsupported-version' })
    await expect(repository.rename(saved.id, 'Зміна')).rejects.toMatchObject({ code: 'unsupported-version' })
    await expect(repository.rename('custom-future', 'Зміна')).rejects.toMatchObject({ code: 'unsupported-version' })
    await expect(repository.delete('custom-future')).rejects.toMatchObject({ code: 'unsupported-version' })
    expect(await readRawRecords(indexedDB)).toEqual(before)
  })

  it.each(['duplicate', 'incorrect-index-key'])('reports corrupt name metadata before checking the requested name %s', async (name) => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    await insertRawRecord(indexedDB, {
      ...saved,
      id: 'custom-mismatched-index',
      name: 'Duplicate',
      nameKey: 'incorrect-index-key',
    })
    const before = await readRawRecords(indexedDB)
    await expect(repository.list()).rejects.toMatchObject({ code: 'invalid-snapshot' })
    await expect(repository.saveSnapshot(name, editedUnit())).rejects.toMatchObject({ code: 'invalid-snapshot' })
    await expect(repository.rename(saved.id, name)).rejects.toMatchObject({ code: 'invalid-snapshot' })
    await expect(repository.delete('custom-mismatched-index')).rejects.toMatchObject({ code: 'invalid-snapshot' })
    expect(await readRawRecords(indexedDB)).toEqual(before)
  })

  it('keeps a v1 custom name that predates the corner bench reservation editable', async () => {
    const unrelated = await repository.saveSnapshot('Зразок', editedUnit())
    const suffix = await repository.saveSnapshot('Кутова лавка 2', editedUnit())
    const legacy = { ...unrelated, id: 'custom-original-bench', name: 'КУТОВА лавка' }
    await insertRawRecord(indexedDB, { ...legacy, nameKey: 'кутова лавка' })
    const before = await readRawRecords(indexedDB)

    await expect(repository.list()).resolves.toEqual([unrelated, legacy, suffix])
    expect(await readRawRecords(indexedDB)).toEqual(before)
    await expect(repository.saveSnapshot('  кутова   ЛАВКА ', editedUnit())).rejects.toMatchObject({ code: 'built-in' })
    await expect(repository.rename(unrelated.id, 'кутова ЛАВКА')).rejects.toMatchObject({ code: 'built-in' })
    await expect(repository.rename(legacy.id, suffix.name, legacy.name)).rejects.toMatchObject({ code: 'duplicate-name' })
    const newTemplate = await repository.saveSnapshot('Новий', editedUnit())
    await expect(repository.rename(suffix.id, 'Лавка 2', suffix.name)).resolves.toEqual({ ...suffix, name: 'Лавка 2' })
    await expect(repository.rename(legacy.id, 'Моя лавка', legacy.name)).resolves.toEqual({ ...legacy, name: 'Моя лавка' })
    await expect(repository.list()).resolves.toEqual([unrelated, { ...suffix, name: 'Лавка 2' }, { ...legacy, name: 'Моя лавка' }, newTemplate])
  })

  it('rejects a stored custom snapshot impersonating a built-in name', async () => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    await insertRawRecord(indexedDB, {
      ...saved,
      id: 'custom-duplicate-built-in',
      name: 'ТУМБОЧКА',
      nameKey: 'тумбочка',
    })
    await expect(repository.list()).rejects.toMatchObject({ code: 'invalid-snapshot' })
  })

  it('rejects a blocked open and permits a later retry', async () => {
    const open = IDBFactory.prototype.open
    vi.spyOn(indexedDB, 'open').mockImplementationOnce((...args) => {
      const request = open.apply(indexedDB, args)
      queueMicrotask(() => request.onblocked?.(new Event('blocked') as IDBVersionChangeEvent))
      return request
    })
    await expect(repository.list()).rejects.toMatchObject({ code: 'blocked' })
    expect(await repository.list()).toEqual([])
  })

  it('does not report success if the transaction aborts after the add request completes', async () => {
    const add = IDBObjectStore.prototype.add
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(function (this: IDBObjectStore, ...args) {
      const request = add.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    })
    await expect(repository.saveSnapshot('Відхилений', editedUnit())).rejects.toMatchObject({ code: 'aborted' })
    expect(await repository.list()).toEqual([])
    expect((await repository.saveSnapshot('Відхилений', editedUnit())).name).toBe('Відхилений')
  })

  it('reports quota errors without modifying the stored catalog', async () => {
    const saved = await repository.saveSnapshot('Зразок', editedUnit())
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('Storage is full', 'QuotaExceededError')
    })
    await expect(repository.rename(saved.id, 'Відхилений')).rejects.toMatchObject({ code: 'quota' })
    expect(await repository.list()).toEqual([saved])
  })
})
