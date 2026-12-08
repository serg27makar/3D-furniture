import type { CabinetFacadeModule, EdgeBanding, FurnitureUnit, PartV2 } from '../domain/types'

export type TemplatePart = Readonly<Omit<PartV2, 'id' | 'dimensions' | 'material' | 'localPosition' | 'edgeBanding'>> & {
  readonly dimensions: Readonly<PartV2['dimensions']>
  readonly material: Readonly<PartV2['material']>
  readonly localPosition: Readonly<PartV2['localPosition']>
  readonly edgeBanding: Readonly<Omit<EdgeBanding, 'sides'>> & { readonly sides: readonly EdgeBanding['sides'][number][] }
}

export interface CustomTemplate {
  readonly schemaVersion: 1
  readonly id: string
  readonly name: string
  readonly params: Readonly<Record<string, number>>
  readonly parts: readonly TemplatePart[]
  readonly facadeModules?: readonly CabinetFacadeModule[]
}

export interface CustomTemplateRepository {
  /** Lists frozen snapshots in normalized name order. */
  list(): Promise<readonly CustomTemplate[]>
  /** Captures the current parts in unit-local coordinates and commits them under a unique name. */
  saveSnapshot(name: string, unit: FurnitureUnit): Promise<CustomTemplate>
  /** Optionally compare the caller's displayed name in the same write transaction. */
  rename(id: string, name: string, expectedName?: string): Promise<CustomTemplate>
  delete(id: string, expectedName?: string): Promise<void>
}

const messages = {
  'invalid-name': 'Введіть назву шаблону',
  'duplicate-name': 'Шаблон із такою назвою вже існує',
  'built-in': 'Вбудований шаблон і його назву зарезервовано',
  'not-found': 'Користувацький шаблон не знайдено',
  stale: 'Назва шаблону змінилася. Виберіть шаблон в оновленому списку.',
  'invalid-snapshot': 'Дані користувацького шаблону пошкоджені або некоректні',
  'unsupported-version': 'Версія сховища шаблонів не підтримується',
  unavailable: 'Локальне сховище шаблонів недоступне',
  blocked: 'Сховище шаблонів заблоковано іншою вкладкою. Закрийте її та спробуйте ще раз',
  quota: 'У локальному сховищі шаблонів бракує місця',
  aborted: 'Операцію зі сховищем шаблонів перервано',
  storage: 'Не вдалося виконати операцію зі сховищем шаблонів',
} as const

export class CustomTemplateError extends Error {
  constructor(readonly code: keyof typeof messages, cause?: unknown) {
    super(messages[code], { cause })
    this.name = 'CustomTemplateError'
  }
}
