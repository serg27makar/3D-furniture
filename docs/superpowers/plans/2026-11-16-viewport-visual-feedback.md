# Viewport and Live Editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Заповнити редактором всю висоту viewport, зробити межі кожної 3D-деталі читабельними та застосовувати валідні числові зміни одразу під час введення.

**Architecture:** CSS відповідає за повноекранну геометрію застосунку; `PartMesh` локально рендерить контур і слабкий selected-state без підміни матеріалу; `NumberField` відокремлює текстовий draft від authoritative числового значення та надсилає кожне валідне значення в Zustand store.

**Tech Stack:** React 19, TypeScript, React Three Fiber, Drei `Edges`, Zustand, Vitest, React Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-16-viewport-visual-feedback-design.md`

## Global Constraints

- Інтерфейс залишається українською.
- Колір матеріалу не замінюється у selected-state.
- Порожнє або невалідне поле ніколи не змінює документ.
- Новий postprocessing pipeline або залежності не додаються.

## Review Focus

- `0`, від'ємні значення, порожній draft та `NaN` не потрапляють у store.
- Валідне значення потрапляє у store до `blur`.
- Зміна authoritative value не залишає stale draft.
- Контури не перехоплюють pointer events вибору mesh.
- Повноекранна верстка не створює overflow нижче viewport.

---

### Task 1: Live numeric editing

**Files:**
- Modify: `src/editor/components/NumberField.tsx`
- Modify: `src/App.test.tsx`
- Test: `src/editor/components/NumberField.test.tsx`

**Interfaces:**
- Consumes: `value`, optional `min`, `onCommit(value)`.
- Produces: live valid commits with invalid drafts isolated from the model.

- [ ] Write failing tests proving valid input calls `onCommit` before blur, invalid input does not, and blur restores the authoritative value.
- [ ] Run focused tests and verify behavior failures.
- [ ] Implement live validation in `onChange` while preserving draft behavior.
- [ ] Run focused and full unit suites; expect green.
- [ ] Commit: `feat: update furniture dimensions live`.

### Task 2: Part outlines and restrained selection

**Files:**
- Modify: `src/scene/PartMesh.tsx`
- Test: `src/scene/PartMesh.test.tsx`

**Interfaces:**
- Consumes: `part.material.color`, `selected`.
- Produces: stable material color, subtle emissive selection, permanent `Edges` overlay.

- [ ] Write failing render tests proving selected and unselected states retain the material color and include an edge overlay.
- [ ] Run focused test and verify failure.
- [ ] Add Drei `Edges`, low emissive intensity, and selected outline styling without pointer interception.
- [ ] Run focused and full unit suites; expect green.
- [ ] Commit: `feat: clarify furniture part boundaries`.

### Task 3: Full-height workspace

**Files:**
- Modify: `src/styles.css`
- Modify: `e2e/editor.spec.ts`

**Interfaces:**
- Produces: `html`, `body`, `#root`, `.app-shell`, `.workspace`, `.scene`, and side panels constrained to viewport height.

- [ ] Extend the E2E test with viewport-edge assertions and observe it fail on the current layout.
- [ ] Update CSS height/min-height/overflow rules using `100dvh` and `min-height: 0`.
- [ ] Run unit, E2E, lint and production build; expect zero failures.
- [ ] Commit: `fix: fill viewport with editor workspace`.

