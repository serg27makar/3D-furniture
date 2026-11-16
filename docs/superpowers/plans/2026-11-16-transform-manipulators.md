# Transform Manipulators Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Додати user-friendly mouse gizmo для переміщення одиниць/деталей, resize cage без зміни товщини та Undo/Redo.

**Architecture:** Drei `TransformControls` керує transient proxy й конвертує preview у доменні міліметри. Custom resize cage працює з face handles і чистою геометрією. Drag preview локальний, а pointer-up створює одну history command.

**Tech Stack:** React Three Fiber, Drei TransformControls, Three.js, Zustand, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-16-multi-unit-parametric-editor-design.md`

## Global Constraints

- Мишка рухається кроком 10 мм.
- Товщина плити ніколи не змінюється gizmo або resize cage.
- Один drag дорівнює одному Undo entry.
- OrbitControls вимикається лише на час drag.

## Review Focus

- Scene units правильно конвертуються назад у міліметри.
- Cancel/Escape не залишає partial transform.
- Disabled thickness handles не змінюють модель.
- Multi-digit live input не губляє focus або цифри.
- Undo/Redo відновлює unit і part transforms точно.

---

### Task 1: History and transform commands

**Files:**
- Create: `src/editor/history.ts`, `src/domain/transforms.ts`
- Modify: `src/editor/store.ts`
- Test: `src/editor/history.test.ts`, `src/domain/transforms.test.ts`

**Interfaces:**
- Produces: `beginPreview`, `commitPreview`, `cancelPreview`, `undo`, `redo`, bounded 100-entry history.

- [ ] Write failing tests for unit move, local part move, face resize anchoring, disabled thickness axis and history coalescing.
- [ ] Implement immutable transforms and history.
- [ ] Run full suite; expect green.
- [ ] Commit: `feat: add undoable transform commands`.

### Task 2: Move gizmo

**Files:**
- Create: `src/scene/SelectionProxy.tsx`, `src/scene/MoveGizmo.tsx`, `src/editor/components/ViewportToolbar.tsx`
- Modify: `src/scene/EditorCanvas.tsx`
- Test: `src/scene/transformAdapter.test.ts`, `src/editor/components/ViewportToolbar.test.tsx`

**Interfaces:**
- Produces: `TransformMode = 'move' | 'resize'`; proxy-to-mm adapter.

- [ ] Write failing adapter tests for axis and plane translation with 10 mm snapping.
- [ ] Implement Move gizmo and disable OrbitControls during drag.
- [ ] Add W shortcut and toolbar mode.
- [ ] Run tests and build.
- [ ] Commit: `feat: move selections with 3d gizmo`.

### Task 3: Resize cage and live properties

**Files:**
- Create: `src/scene/ResizeCage.tsx`, `src/scene/ResizeHandle.tsx`
- Modify: `src/editor/components/PropertiesPanel.tsx`, `src/editor/components/NumberField.tsx`
- Test: `src/scene/resizeCage.test.ts`, `src/App.test.tsx`, `e2e/editor.spec.ts`

**Interfaces:**
- Produces: six face handles with thickness faces disabled; unit parameter resize and part face resize.

- [ ] Write failing tests for opposite-face anchoring, proportional shelf positions, retained custom parts and input-only thickness.
- [ ] Implement unit and part resize adapters.
- [ ] Add R shortcut, disabled-handle tooltip and exact live inputs.
- [ ] E2E: add two units, move unit, resize unit and resize one part.
- [ ] Run full verification.
- [ ] Commit: `feat: resize furniture with face handles`.

