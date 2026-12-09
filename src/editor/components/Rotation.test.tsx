import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { isPartV2 } from '../../domain/migrateProject'
import { partAabb } from '../../geometry/aabb'
import { analyzePlacement } from '../../geometry/relations'
import { parseProjectV2, serializeProject } from '../../persistence/projectFile'
import { getFeedbackModel } from '../../scene/feedbackModel'
import { useCommittedCollision } from '../../scene/useCommittedCollision'
import { at, board, pickPart, project, unit } from '../../test/placementFixtures'
import { createCustomTemplateSnapshot, instantiateCustomTemplate } from '../../templates/customTemplates'
import { useEditorStore } from '../store'
import { CollisionNotice } from './CollisionNotice'
import { PropertiesPanel } from './PropertiesPanel'

it('edits rotation in degrees, preserves other axes and supports history and project files', () => {
  const part = board('Деталь', at(0, 100, 0), 120, 18, 80)
  const state = useEditorStore.getState
  state().replaceProject(project([part]))
  state().selectPart(part.id)
  render(<PropertiesPanel />)
  const field = screen.getByLabelText('Кут Z, °')
  fireEvent.change(field, { target: { value: '-90' } })
  fireEvent.blur(field)
  expect(state().project.looseParts[0].rotation).toEqual({ x: 0, y: 0, z: -90 })
  const loaded = parseProjectV2(serializeProject(state().project))
  expect(loaded.ok && loaded.project.looseParts[0].rotation).toEqual({ x: 0, y: 0, z: -90 })
  act(() => state().undo())
  expect(field).toHaveValue('0')
  act(() => state().redo())
  expect(field).toHaveValue('-90')
  expect(isPartV2({ ...part, rotation: { x: Infinity, y: 0, z: 0 } })).toBe(false)
})

it('rounds typed angles to tenths of a degree', () => {
  const state = useEditorStore.getState
  state().replaceProject(project([board('part', at(0, 100, 0), 120, 18, 80)]))
  state().selectPart('part')
  render(<PropertiesPanel />)
  const field = screen.getByLabelText('Кут Z, °')
  fireEvent.change(field, { target: { value: '-12.36' } })
  fireEvent.blur(field)
  expect(state().project.looseParts[0].rotation?.z).toBe(-12.4)
  expect(field).toHaveValue('-12.4')
})

it('selects a persistent edge and edits its opening angle numerically', () => {
  const part = board('door', at(0, 100, 0), 120, 180, 18)
  const state = useEditorStore.getState
  state().replaceProject(project([part]))
  state().selectPart(part.id)
  render(<PropertiesPanel />)
  const edge = screen.getByRole('combobox', { name: 'Вісь обертання' })
  fireEvent.click(edge)
  expect(within(screen.getByRole('listbox', { name: 'Вісь обертання' })).getAllByRole('option')).toHaveLength(13)
  fireEvent.click(screen.getByRole('option', { name: 'вертикальний край: ліворуч, спереду' }))
  expect(state().project.looseParts[0].rotationEdge).toEqual({ axis: 'y', first: 'min', second: 'max' })
  const angle = screen.getByLabelText('Кут навколо краю, °')
  fireEvent.change(angle, { target: { value: '75' } })
  fireEvent.blur(angle)
  expect(state().project.looseParts[0].edgeRotationAngle).toBe(75)
  const saved = parseProjectV2(serializeProject(state().project))
  expect(saved.ok && saved.project.looseParts[0].edgeRotationAngle).toBe(75)
  act(() => state().undo())
  expect(angle).toHaveValue('0')
})

it('previews a hovered rotation edge without editing the project or history', () => {
  const part = board('door', at(0, 100, 0), 120, 180, 18)
  const state = useEditorStore.getState
  state().replaceProject(project([part]))
  state().selectPart(part.id)
  const before = structuredClone(state().project)
  const undoCount = state().history.undoStack.length
  render(<PropertiesPanel />)
  const combo = screen.getByRole('combobox', { name: 'Вісь обертання' })
  fireEvent.click(combo)
  const option = screen.getByRole('option', { name: 'вертикальний край: ліворуч, спереду' })
  fireEvent.pointerEnter(option)
  expect(state().rotationEdgeHover).toEqual({ partId: part.id, edge: { axis: 'y', first: 'min', second: 'max' } })
  expect(state().project).toEqual(before)
  expect(state().history.undoStack).toHaveLength(undoCount)
  fireEvent.keyDown(combo, { key: 'Escape' })
  expect(state().rotationEdgeHover).toBeUndefined()
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
})

it('supports keyboard preview and selection in the rotation list', () => {
  const part = board('door', at(0, 100, 0), 120, 180, 18)
  const state = useEditorStore.getState
  state().replaceProject(project([part]))
  state().selectPart(part.id)
  render(<PropertiesPanel />)
  const combo = screen.getByRole('combobox', { name: 'Вісь обертання' })
  fireEvent.keyDown(combo, { key: 'ArrowDown' })
  expect(state().rotationEdgeHover?.edge).toEqual({ axis: 'x', first: 'min', second: 'min' })
  fireEvent.keyDown(combo, { key: 'Enter' })
  expect(state().project.looseParts[0].rotationEdge).toEqual({ axis: 'x', first: 'min', second: 'min' })
  expect(state().rotationEdgeHover).toBeUndefined()
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
})

it('rotates bounds about the part center and preserves rotation in templates', () => {
  const part = { ...board('Деталь', at(10, 100, 20), 120, 18, 80), rotation: { x: 0, y: 0, z: 90 } }
  const bounds = partAabb(part)
  expect(bounds.min.x).toBeCloseTo(1)
  expect(bounds.max.x).toBeCloseTo(19)
  expect(bounds.min.y).toBeCloseTo(40)
  expect(bounds.max.y).toBeCloseTo(160)
  const template = createCustomTemplateSnapshot('Мій шаблон', unit('Меблі', at(0, 0, 0), [part]))
  expect(instantiateCustomTemplate(project([]), template).units[0].parts[0].rotation).toEqual(part.rotation)
})

it('shows and clears the selected part collision after numeric rotation and undo', () => {
  const state = useEditorStore.getState
  state().replaceProject(project([board('moving', at(0, 0, 0), 100, 10, 20), board('target', at(0, 35, 0), 10, 10, 20)]))
  state().selectPart('moving')
  function Notice() { return <CollisionNotice collision={useCommittedCollision()} /> }
  render(<><PropertiesPanel /><Notice /></>)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  const field = screen.getByLabelText('Кут Z, °')
  fireEvent.change(field, { target: { value: '90' } })
  fireEvent.blur(field)
  expect(screen.getByRole('status')).toHaveTextContent('Перетин')
  act(() => state().undo())
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  act(() => state().redo())
  expect(screen.getByRole('status')).toHaveTextContent('Перетин')
})

it('provides collision feedback for rotation previews, cancellation and commit', () => {
  const state = useEditorStore.getState
  state().replaceProject(project([board('moving', at(0, 0, 0), 100, 10, 20), board('target', at(0, 35, 0), 10, 10, 20)]))
  state().selectPart('moving')
  const token = state().beginPreview('rotate')
  expect(state().updateSelected({ rotation: { x: 0, y: 0, z: 90 } }, token)).toBe(true)
  expect(state().preview?.hasChangedGeometry).toBe(true)
  expect(getFeedbackModel(analyzePlacement(state().project, pickPart('moving')))?.kind).toBe('interference')
  state().cancelPreview(token)
  expect(getFeedbackModel(analyzePlacement(state().project, pickPart('moving')))).toBeUndefined()

  const next = state().beginPreview('rotate')
  state().updateSelected({ rotation: { x: 0, y: 0, z: 90 } }, next)
  state().commitPreview(next)
  expect(state().collisionSelections).toEqual([pickPart('moving')])
  expect(getFeedbackModel(analyzePlacement(state().project, pickPart('moving')))?.kind).toBe('interference')
})
