import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { getCabinetOpenings } from '../../domain/templates/cabinetFacades'
import { useEditorStore } from '../store'
import { CabinetContentsControls } from './CabinetContentsControls'

describe('CabinetContentsControls', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it('offers drawers and all supported door styles, then adds facades to separate openings', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const cabinet = useEditorStore.getState().project.units[0]
    const openings = getCabinetOpenings(cabinet)
    render(<CabinetContentsControls unit={cabinet} />)

    const type = screen.getByRole('combobox', { name: 'Що додати' })
    expect(type).toHaveDisplayValue('Шухляди')
    for (const label of ['Розпашні', 'Подвійні розпашні', 'Розсувні', 'Горизонтально-відкидні']) {
      expect(screen.getByRole('option', { name: label })).toBeInTheDocument()
    }

    const quantity = screen.getByRole('spinbutton', { name: 'Кількість шухляд' })
    await userEvent.clear(quantity)
    await userEvent.type(quantity, '4')
    await userEvent.click(screen.getByRole('button', { name: 'Додати шухляди' }))
    const updated = useEditorStore.getState().project.units[0]
    expect(updated.facadeModules).toMatchObject([{ kind: 'drawer-stack', count: 4 }])
    expect(updated.parts.filter(({ role }) => /^facade-.*drawer-\d+-front$/.test(role))).toHaveLength(4)
    expect(screen.getByRole('button', { name: /Видалити фасад.*Шухляди/i })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('combobox', { name: 'Відділення' }), { target: { value: openings[1].id } })
    await userEvent.selectOptions(type, 'sliding')
    expect(screen.getByRole('spinbutton', { name: 'Кількість стулок' })).toHaveValue(2)
    await userEvent.click(screen.getByRole('button', { name: 'Додати дверцята' }))
    expect(useEditorStore.getState().project.units[0].facadeModules?.map(({ kind }) => kind)).toEqual(['drawer-stack', 'sliding'])
  })

  it('keeps occupied openings visible but prevents adding an overlapping second module', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const cabinet = useEditorStore.getState().project.units[0]
    const [opening] = getCabinetOpenings(cabinet)
    store.addCabinetFacade('hinged-single', opening, 1)
    render(<CabinetContentsControls unit={cabinet} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Відділення' }), { target: { value: opening.id } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Що додати' }), { target: { value: 'hinged-single' } })
    expect(screen.getByRole('button', { name: 'Додати дверцята' })).toBeDisabled()
    expect(screen.getByText(/У цьому відділенні вже є фасад/)).toBeInTheDocument()
  })

  it('adds the requested number of shelves from the shared cabinet panel', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const cabinet = useEditorStore.getState().project.units[0]
    render(<CabinetContentsControls unit={cabinet} />)

    expect(screen.getByRole('group', { name: 'Наповнення шафи' })).toBeVisible()
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Кількість нових полиць' }))
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Кількість нових полиць' }), '2')
    await userEvent.click(screen.getByRole('button', { name: 'Додати полиці' }))

    const updated = useEditorStore.getState()
    expect(updated.project.units[0].parts.filter(({ kind }) => kind === 'shelf')).toHaveLength(3)
    expect(updated.selection).toMatchObject({ type: 'part', unitId: cabinet.id })
    expect(screen.getByRole('combobox', { name: 'Що додати' })).toBeVisible()
  })
})
