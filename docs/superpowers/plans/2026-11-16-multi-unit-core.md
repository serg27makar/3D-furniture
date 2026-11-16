# Multi-unit Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Перевести документ на version 2, підтримати багато незалежних меблевих одиниць, дерево сцени, додавання та дублювання шаблонів.

**Architecture:** `FurnitureProjectV2` зберігає `units` і `looseParts`; кожна одиниця має локальні деталі й позицію у світі. Чисті доменні команди керують екземплярами, а Three.js лише відображає derived world transforms.

**Tech Stack:** TypeScript, React, Zustand, React Three Fiber, Vitest, React Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-16-multi-unit-parametric-editor-design.md`

## Global Constraints

- Міліметри є одиницею документа.
- Built-in шаблони незмінні; екземпляри мають незалежні deep copies.
- Всі unit/part ID унікальні.
- Старі version 1 файли відкриваються без втрати даних.

## Review Focus

- Неповний version 1 cabinet не групується помилково.
- Дублювання не повторює жодного ID.
- Видалення/редагування екземпляра не змінює шаблон або іншу одиницю.
- Локальні координати правильно перетворюються у світові.
- Збереження/open round-trip зберігає всі одиниці й loose parts.

---

### Task 1: Version 2 document and migration

**Files:**
- Modify: `src/domain/types.ts`, `src/persistence/projectFile.ts`
- Create: `src/domain/migrateProject.ts`, `src/domain/projectV2.test.ts`, `src/domain/migrateProject.test.ts`

**Interfaces:**
- Produces: `FurnitureProjectV2`, `FurnitureUnit`, `Selection`; `migrateProject(value): FurnitureProjectV2`.

- [ ] Write failing tests for valid V2, complete V1 cabinet migration, incomplete V1 fallback and corrupt input preservation.
- [ ] Run focused tests; verify failures are migration/schema-related.
- [ ] Implement V2 types, validation and conservative migration.
- [ ] Run focused and full suites; expect green.
- [ ] Commit: `feat: add multi-unit document model`.

### Task 2: Template registry and unit commands

**Files:**
- Create: `src/domain/templates/registry.ts`, `src/domain/units.ts`
- Modify: `src/domain/templates/cabinet.ts`, `src/editor/store.ts`
- Test: `src/domain/units.test.ts`, `src/editor/store.test.ts`

**Interfaces:**
- Produces: `addUnit`, `removeUnit`, `duplicateUnit`, `moveUnit`, `resizeUnit`; stable semantic roles.

- [ ] Write failing tests for two cabinets, immutable template definitions, fresh deep-copy IDs, nearest-free placement and preserved instance customization.
- [ ] Implement registry and pure unit commands; cabinet generator emits local positions and `thicknessAxis`.
- [ ] Connect store actions and typed unit/part selection.
- [ ] Run full suite; expect green.
- [ ] Commit: `feat: manage independent furniture units`.

### Task 3: Scene projection and object tree

**Files:**
- Modify: `src/scene/EditorCanvas.tsx`, `src/scene/PartMesh.tsx`, `src/editor/components/LibraryPanel.tsx`, `src/editor/components/PropertiesPanel.tsx`
- Create: `src/editor/components/ObjectTree.tsx`, `src/scene/UnitGroup.tsx`
- Test: `src/editor/components/ObjectTree.test.tsx`, `src/scene/unitsProjection.test.ts`

**Interfaces:**
- Consumes: V2 document and `Selection`.
- Produces: synchronized unit/part tree and 3D selection.

- [ ] Write failing tests for tree expansion, unit/part selection, loose parts and local-to-world projection.
- [ ] Implement `UnitGroup` and the collapsible project tree.
- [ ] Add unit actions `Дублювати` and `Видалити`.
- [ ] Run unit, E2E, lint and build.
- [ ] Commit: `feat: add project object tree`.

