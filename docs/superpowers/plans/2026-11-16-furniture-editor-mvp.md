# Furniture Editor MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Побудувати локальний браузерний MVP 3D-редактора меблів із шаблоном тумбочки, редагуванням параметричних деталей, локальним збереженням і специфікацією.

**Architecture:** Серіалізована TypeScript-модель проєкту є єдиним джерелом правди; Zustand керує командами редагування, а React Three Fiber проєктує модель у 3D. UI не змінює Three.js-об'єкти напряму, завдяки чому майбутня ШІ-модель зможе викликати ті самі доменні команди.

**Tech Stack:** React 19, TypeScript, Vite, Three.js, `@react-three/fiber`, `@react-three/drei`, Zustand, Vitest, React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-16-furniture-editor-design.md`

## Global Constraints

- Проєкт розміщується у `D:\progects\3D furniture`.
- Всі розміри зберігаються в міліметрах; 3D-адаптер сам масштабує їх для сцени.
- Інтерфейс MVP українською.
- Кожна деталь є прямокутною плитою; довільні полігони поза MVP.
- ШІ, голос, CNC, розкрій і фотореалізм не реалізуються в цьому плані.
- Production-код пишеться через red-green-refactor; кожна поведінка спершу має падати в тесті.

## Review Focus

- Нульові, від'ємні, `NaN` та нескінченні розміри відхиляються без псування документа.
- Зміна габаритів шаблону не створює від'ємних внутрішніх розмірів.
- Видалення вже відсутньої деталі не руйнує стан.
- Пошкоджений або несумісний JSON не замінює поточний проєкт.
- Точні міліметри не губляться під час масштабування моделі у 3D.

---

### Task 1: Project shell and domain primitives

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`
- Create: `src/main.tsx`, `src/App.tsx`, `src/styles.css`
- Create: `src/domain/types.ts`, `src/domain/validation.ts`
- Test: `src/domain/validation.test.ts`

**Interfaces:**
- Produces: `Dimensions`, `Position`, `Material`, `Part`, `FurnitureProject`; `validateDimensions(value): ValidationResult`.

- [ ] Write tests proving positive finite dimensions pass and zero, negative, `NaN`, and infinity fail.
- [ ] Run `npm test -- src/domain/validation.test.ts` and verify the expected missing-module failure.
- [ ] Scaffold Vite/Vitest and implement domain types plus minimal validation.
- [ ] Run the focused test and full `npm test`; expect all green.
- [ ] Commit: `chore: scaffold furniture editor domain`.

### Task 2: Parametric cabinet template

**Files:**
- Create: `src/domain/templates/cabinet.ts`
- Test: `src/domain/templates/cabinet.test.ts`

**Interfaces:**
- Consumes: domain primitives from Task 1.
- Produces: `createCabinetTemplate(params: CabinetParams): FurnitureProject` and `CabinetParams { width, height, depth, panelThickness, shelfCount }`.

- [ ] Write tests for the default cabinet's six structural parts plus one shelf and exact 800×900×420 mm envelope.
- [ ] Add tests that shelf count changes predictably and impossible inner dimensions are rejected.
- [ ] Run the focused tests and verify failure because the template is absent.
- [ ] Implement the minimum deterministic part generator with stable IDs and evenly spaced shelves.
- [ ] Run focused and full suites; expect all green.
- [ ] Commit: `feat: add parametric cabinet template`.

### Task 3: Editor store and commands

**Files:**
- Create: `src/editor/store.ts`, `src/editor/commands.ts`
- Test: `src/editor/commands.test.ts`, `src/editor/store.test.ts`

**Interfaces:**
- Consumes: `FurnitureProject`, `Part`, `createCabinetTemplate`.
- Produces: `addPart`, `updatePart`, `removePart`, `replaceProject` pure commands and `useEditorStore` actions with `selectedPartId`.

- [ ] Write failing command tests for add, numeric update, remove, missing remove, invalid dimensions, and selection cleanup.
- [ ] Run tests and verify feature-missing failures.
- [ ] Implement immutable commands and the minimal Zustand store.
- [ ] Run focused and full suites; expect all green.
- [ ] Commit: `feat: add editor state and part commands`.

### Task 4: 3D viewport and selection

**Files:**
- Create: `src/scene/EditorCanvas.tsx`, `src/scene/PartMesh.tsx`, `src/scene/units.ts`
- Test: `src/scene/units.test.ts`, `src/scene/PartMesh.test.tsx`

**Interfaces:**
- Consumes: store project parts and selection action.
- Produces: `millimetersToSceneUnits(value: number): number`, selectable rendered part meshes, orbit controls, grid and lights.

- [ ] Write failing tests pinning `1000 mm === 1 scene unit` and preserving proportional dimensions.
- [ ] Write a component test proving a mesh click selects the matching part ID.
- [ ] Run tests and verify expected failures.
- [ ] Implement units adapter, mesh renderer and canvas with camera, grid and orbit controls.
- [ ] Run focused and full suites; expect all green.
- [ ] Commit: `feat: render selectable furniture in 3d`.

### Task 5: Library and property editor

**Files:**
- Create: `src/editor/components/LibraryPanel.tsx`
- Create: `src/editor/components/PropertiesPanel.tsx`
- Create: `src/editor/components/NumberField.tsx`
- Test: `src/editor/components/LibraryPanel.test.tsx`, `src/editor/components/PropertiesPanel.test.tsx`

**Interfaces:**
- Consumes: template creator and store actions.
- Produces: buttons for cabinet template, board/plywood parts, shelf add/remove; validated fields for dimensions, position and material.

- [ ] Write failing interaction tests for loading the cabinet, adding a board, adding a shelf, editing width, and rejecting zero width.
- [ ] Run focused tests and verify missing-component failures.
- [ ] Implement the panels and accessible Ukrainian form controls.
- [ ] Run focused and full suites; expect all green.
- [ ] Commit: `feat: add furniture library and property editor`.

### Task 6: Local project persistence

**Files:**
- Create: `src/persistence/projectFile.ts`
- Create: `src/editor/components/TopBar.tsx`
- Test: `src/persistence/projectFile.test.ts`, `src/editor/components/TopBar.test.tsx`

**Interfaces:**
- Consumes: `FurnitureProject`, `replaceProject`.
- Produces: `serializeProject(project): string`, `parseProject(json): ParseResult`, browser download and file-open UI.

- [ ] Write failing tests for round-trip serialization, corrupt JSON, unsupported version and invalid dimensions.
- [ ] Run tests and verify feature-missing failures.
- [ ] Implement validated parsing that never mutates current state on failure.
- [ ] Add save/open buttons with Ukrainian status and error messaging.
- [ ] Run focused and full suites; expect all green.
- [ ] Commit: `feat: save and open local furniture projects`.

### Task 7: Parts specification and integrated layout

**Files:**
- Create: `src/editor/components/PartsListDialog.tsx`
- Modify: `src/App.tsx`, `src/styles.css`
- Test: `src/editor/components/PartsListDialog.test.tsx`, `src/App.test.tsx`

**Interfaces:**
- Consumes: current project and all editor components.
- Produces: desktop editor shell matching the approved layout and a modal parts table with name, dimensions, thickness and material.

- [ ] Write failing tests for one row per part, exact millimeter values, dialog keyboard close, and visible editor regions.
- [ ] Run tests and verify expected failures.
- [ ] Implement the table dialog and responsive three-panel application layout.
- [ ] Run focused and full suites; expect all green.
- [ ] Commit: `feat: assemble furniture editor workspace`.

### Task 8: End-to-end smoke flow and documentation

**Files:**
- Create: `e2e/editor.spec.ts`, `playwright.config.ts`, `README.md`
- Modify: `package.json`

**Interfaces:**
- Consumes: completed application.
- Produces: reproducible smoke scenario and local startup instructions.

- [ ] Write a failing browser test that opens the cabinet, adds a shelf, changes width to 900 mm, selects a part and opens the parts list.
- [ ] Run `npm run test:e2e` and verify it fails before missing integration details are completed.
- [ ] Add only the accessibility hooks and integration fixes needed for the scenario.
- [ ] Run `npm test`, `npm run test:e2e`, `npm run build`, and `npm run lint`; expect zero failures and warnings.
- [ ] Commit: `test: cover furniture editing smoke flow`.

