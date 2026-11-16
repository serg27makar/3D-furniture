# Snapping and Collision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Додати grid/face snapping, gap/contact/interference feedback і безпечне optional auto-correction.

**Architecture:** Pure TypeScript AABB geometry computes broad-phase unit candidates and exact part-level relations. Interaction adapters ask the geometry service for preview transform and feedback; collision UI never blocks operator input.

**Tech Stack:** TypeScript geometry modules, React Three Fiber overlays, Zustand, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-16-multi-unit-parametric-editor-design.md`

## Global Constraints

- Grid step 10 mm; face capture tolerance 15 mm.
- Unit AABB is broad phase only; final collision uses part AABBs.
- Zero-volume contact is valid; positive overlap on all axes is interference.
- Auto-fix must clear every selection conflict, create none and move at most 500 mm.

## Review Focus

- Empty cabinet compartments accept non-overlapping loose parts.
- Self and valid touching template parts do not warn.
- Coplanar front alignment differs from opposite-face contact.
- Several simultaneous overlaps never receive a partial fix.
- Preview feedback uses the same transform ultimately committed.

---

### Task 1: AABB relations and snapping

**Files:**
- Create: `src/geometry/aabb.ts`, `src/geometry/relations.ts`, `src/geometry/snapping.ts`
- Test: matching `.test.ts` files.

**Interfaces:**
- Produces: `gap`, `contact`, `interferenceDepth`, `snapTransform` and compatible-face candidates.

- [ ] Write table-driven failing tests for gap/contact/overlap, broad phase, projected overlap, coplanar alignment and 15 mm tolerance.
- [ ] Implement exact axis-aligned geometry with literal expected fixtures.
- [ ] Run full suite.
- [ ] Commit: `feat: calculate furniture spatial relations`.

### Task 2: Interaction feedback

**Files:**
- Create: `src/scene/SnapFeedback.tsx`, `src/scene/CollisionHighlight.tsx`
- Modify: move/resize adapters and `ViewportToolbar.tsx`
- Test: `src/scene/feedbackModel.test.ts`, component tests.

**Interfaces:**
- Produces: green contact, yellow gap dimension and red interference preview.

- [ ] Write failing tests mapping relations to labels/colors/dimensions.
- [ ] Integrate grid and face snapping into live move/resize preview.
- [ ] Add face-snap toolbar toggle and persistent post-drag warning.
- [ ] Run full suite and visual E2E assertions.
- [ ] Commit: `feat: show snapping and interference feedback`.

### Task 3: Safe automatic correction

**Files:**
- Create: `src/geometry/autoCorrect.ts`, `src/editor/components/CollisionNotice.tsx`
- Modify: `src/editor/store.ts`, `src/editor/history.ts`
- Test: `src/geometry/autoCorrect.test.ts`, component and E2E tests.

**Interfaces:**
- Produces: `findSafeCorrection(selection, project): CorrectionResult`.

- [ ] Write failing tests for nearest safe face-normal move, multi-overlap rejection, new-collision rejection and 500 mm cap.
- [ ] Implement deterministic candidate solver.
- [ ] Add non-modal `Виправити автоматично` action and one-entry Undo.
- [ ] Run full verification.
- [ ] Commit: `feat: auto-correct safe furniture placement`.

