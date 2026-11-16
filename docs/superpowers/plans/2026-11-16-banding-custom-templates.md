# Edge Banding and Custom Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Додати виробничу модель кромки, специфікацію заготовок і постійну локальну бібліотеку користувацьких шаблонів.

**Architecture:** Pure banding calculations derive finished/raw dimensions. Custom templates are immutable snapshots stored behind an IndexedDB repository interface, leaving built-ins and existing units untouched.

**Tech Stack:** TypeScript, IndexedDB, React, Zustand, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-16-multi-unit-parametric-editor-design.md`

## Global Constraints

- Four optional edges per panel; one thickness for enabled edges.
- Band thickness is input-only.
- Raw cut size must stay positive.
- User templates persist across restarts and projects.
- Rename/delete template never mutates existing units.

## Review Focus

- One/two banded sides subtract correct thickness by axis.
- `includedInFinishedSize=false` grows the finished envelope correctly.
- IndexedDB failure is visible and does not report false success.
- Snapshot IDs are replaced on each created instance.
- Built-in templates cannot be overwritten or deleted.

---

### Task 1: Edge banding domain and specification

**Files:**
- Create: `src/domain/edgeBanding.ts`
- Modify: `src/domain/types.ts`, `src/editor/components/PropertiesPanel.tsx`, `src/editor/components/PartsListDialog.tsx`
- Test: `src/domain/edgeBanding.test.ts`, component tests.

**Interfaces:**
- Produces: `calculateRawCutSize(part)`, `calculateFinishedSize(part)`, `calculateBandLength(part)`.

- [ ] Write failing literal tests for every side combination, include toggle and invalid raw dimensions.
- [ ] Implement calculations and domain validation.
- [ ] Add four side controls, one thickness input and include toggle.
- [ ] Extend specification with finished/raw sizes and total band length.
- [ ] Run full suite.
- [ ] Commit: `feat: add panel edge banding`.

### Task 2: Custom template repository

**Files:**
- Create: `src/templates/CustomTemplateRepository.ts`, `src/templates/indexedDbRepository.ts`, `src/templates/customTemplates.ts`
- Test: repository contract and fake IndexedDB tests.

**Interfaces:**
- Produces: `list`, `saveSnapshot`, `rename`, `delete`; versioned IndexedDB schema.

- [ ] Write repository contract tests for persistence, duplicate names, rename/delete and errors.
- [ ] Implement immutable snapshot serialization and IndexedDB adapter.
- [ ] Ensure loading snapshots generates fresh unit/part IDs.
- [ ] Run full suite.
- [ ] Commit: `feat: persist custom furniture templates`.

### Task 3: Template library UX and final flow

**Files:**
- Modify: `src/editor/components/LibraryPanel.tsx`, `src/editor/components/ObjectTree.tsx`, `src/editor/store.ts`
- Create: `src/editor/components/SaveTemplateDialog.tsx`, `src/editor/components/TemplateMenu.tsx`
- Test: component tests and `e2e/editor.spec.ts`.

**Interfaces:**
- Produces: `Зберегти як шаблон`, custom template add/rename/delete and failure notices.

- [ ] Write failing tests proving source templates remain unchanged and existing instances survive template deletion.
- [ ] Implement save dialog and user-template management.
- [ ] E2E full flow: customize unit, save template, reload page, instantiate template, duplicate, band edge, save/open project.
- [ ] Run lint, unit, E2E and production build.
- [ ] Commit: `feat: manage reusable custom templates`.

