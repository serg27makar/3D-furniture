import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { getCabinetOpenings } from '../../domain/templates/cabinetFacades'
import { useEditorStore } from '../store'
import { CabinetFacadeControls } from './CabinetFacadeControls'

describe('CabinetFacadeControls', () => {
  beforeEach(() => useEditorStore.getState().newProject())

  it('offers drawers and all supported door styles, then adds facades to separate openings', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const cabinet = useEditorStore.getState().project.units[0]
    const openings = getCabinetOpenings(cabinet)
    render(<CabinetFacadeControls unit={cabinet} />)

    const type = screen.getByRole('combobox', { name: 'Тип фасаду' })
    expect(type).toHaveDisplayValue('Шухляди')
    for (const label of ['Розпашні', 'Подвійні розпашні', 'Розсувні', 'Горизонтально-відкидні']) {
      expect(screen.getByRole('option', { name: label })).toBeInTheDocument()
    }

    const quantity = screen.getByRole('spinbutton', { name: 'Кількість шухляд' })
    await userEvent.clear(quantity)
    await userEvent.type(quantity, '2')
    await userEvent.click(screen.getByRole('button', { name: 'Додати фасад' }))
    expect(useEditorStore.getState().project.units[0].facadeModules).toHaveLength(1)
    expect(screen.getByRole('button', { name: /Видалити фасад.*Шухляди/i })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('combobox', { name: 'Відділення' }), { target: { value: openings[1].id } })
    await userEvent.selectOptions(type, 'sliding')
    expect(screen.getByRole('spinbutton', { name: 'Кількість стулок' })).toHaveValue(2)
    await userEvent.click(screen.getByRole('button', { name: 'Додати фасад' }))
    expect(useEditorStore.getState().project.units[0].facadeModules?.map(({ kind }) => kind)).toEqual(['drawer-stack', 'sliding'])
  })

  it('keeps occupied openings visible but prevents adding an overlapping second module', async () => {
    const store = useEditorStore.getState()
    store.addUnit('cabinet')
    const cabinet = useEditorStore.getState().project.units[0]
    const [opening] = getCabinetOpenings(cabinet)
    store.addCabinetFacade('hinged-single', opening, 1)
    render(<CabinetFacadeControls unit={cabinet} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Відділення' }), { target: { value: opening.id } })
    expect(screen.getByRole('button', { name: 'Додати фасад' })).toBeDisabled()
    expect(screen.getByText(/У цьому відділенні вже є фасад/)).toBeInTheDocument()
  })
})
