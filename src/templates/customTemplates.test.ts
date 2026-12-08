import { describe, expect, it } from 'vitest'
import { addUnit } from '../domain/units'
import { generateCabinetFacadeParts, getCabinetOpenings } from '../domain/templates/cabinetFacades'
import type { FurnitureProjectV2 } from '../domain/types'
import { createCustomTemplateSnapshot, instantiateCustomTemplate } from './customTemplates'

const empty: FurnitureProjectV2 = { version: 2, name: 'Test', units: [], looseParts: [] }

describe('custom templates with cabinet facade modules', () => {
  it('saves and restores module definitions and their editable parts', () => {
    const source = addUnit(empty, 'cabinet').units[0]
    const [opening] = getCabinetOpenings(source)
    const facadeModule = { id: 'saved-sliding', kind: 'sliding' as const, opening, count: 2 }
    const facadeParts = generateCabinetFacadeParts(source, facadeModule)
    const edited = {
      ...source,
      facadeModules: [facadeModule],
      parts: [...source.parts, ...facadeParts.map((part, index) => ({ ...part, id: `saved-part-${index + 1}` }))],
    }

    const snapshot = createCustomTemplateSnapshot('Шафа з фасадом', edited)
    const restored = instantiateCustomTemplate(empty, snapshot).units[0]

    expect(restored.facadeModules).toEqual([facadeModule])
    expect(restored.parts.filter(({ role }) => role.startsWith('facade-saved-sliding-'))).toHaveLength(2)
  })
})
