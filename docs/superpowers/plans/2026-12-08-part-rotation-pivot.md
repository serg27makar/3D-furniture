# Part Rotation Pivot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a furniture part rotate around any of its twelve edges, with matching mouse and numeric behavior and a saved per-part axis.

**Architecture:** A domain rotation helper owns edge identifiers, finished-edge midpoint, full orientation, pivot compensation, and angle extraction. Scene rendering, gizmo, physical bounds, and properties consume that helper. Legacy center rotation remains the default.

**Tech Stack:** TypeScript, React, Three.js, React Three Fiber, Drei TransformControls, Zustand, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-part-rotation-pivot-design.md`

## Global Constraints

- No new runtime dependencies.
- Old projects without a pivot keep center rotation.
- All twelve rectangular edges are selectable for any individual part; group rotation stays unchanged.
- Board thickness remains input-only.

## Review Focus

- Already rotated on multiple axes: changing the pivot preserves pose, and the selected ring follows the actual tilted edge (Task 1, 3).
- Banding changes finished bounds: pivot stays on the finished edge (Task 1).
- A rejected malformed pivot or nonfinite resulting bounds does not corrupt saved projects (Task 2).
- Cancelled mouse drag and undo/redo restore angle and position (Task 3).
- Legacy saved project and duplication preserve expected default/selected pivot (Task 2, 4).

---

### Task 1: Rotation model and physical geometry

**Files:** `src/domain/types.ts`, `src/domain/rotation.ts`, `src/geometry/aabb.ts`, `src/domain/groupTransforms.ts`; tests in `src/domain/rotation.test.ts`, `src/geometry/aabb.test.ts`, `src/domain/groupTransforms.test.ts`.

**Interfaces:** `RotationEdge = { axis: Axis; first: 'min'|'max'; second: 'min'|'max' }`, where first/second follow the other two axes in X/Y/Z order. `getPivotOffset(part: PartV2): Position`, `getPartOrientation(part: PartV2): Quaternion`, `changePartPivot(part: PartV2, edge?: RotationEdge): PartV2`; optional `PartV2.rotationEdge` and `PartV2.edgeRotationAngle`.

- [ ] Write tests for 12 unique edge midpoints, finished-size/banding offsets, 90° door sweep, multi-axis pivot change preserving transformed corners, and group rotation preserving appearance of edge-rotated parts.
- [ ] Run targeted Vitest tests and confirm expected failures.
- [ ] Implement shared pivot/orientation/compensation helpers; make `partAabb` and group rotation use them.
- [ ] Run targeted tests and confirm pass.
- [ ] Commit model and geometry changes.

### Task 2: Persistence and store transaction

**Files:** `src/domain/migrateProject.ts`, `src/editor/store.ts`; tests in `src/domain/migrateProject.test.ts`, `src/editor/store.test.ts` or focused new tests.

**Interfaces:** `setSelectedRotationEdge(edge?: RotationEdge): boolean` store action, using `changePartPivot` so axis and compensated position form one undo entry. Validate optional edge and finite angle; reject angle without edge and invalid resulting geometry.

- [ ] Write failing tests for legacy load, valid/invalid edge JSON, one-step undo/redo, duplicate/template preservation.
- [ ] Run targeted tests and confirm failures.
- [ ] Implement validation and store action using existing history path.
- [ ] Run targeted tests and confirm pass.
- [ ] Commit persistence/store changes.

### Task 3: Scene and mouse interaction

**Files:** `src/scene/PartMesh.tsx`, `src/scene/SelectionProxy.tsx`, `src/scene/MoveGizmo.tsx`, `src/scene/transformAdapter.ts`, optional focused `src/scene/RotationEdgeHandles.tsx`; tests in `src/scene/PartMesh.test.ts`, `src/scene/rotationDrag.test.ts`, and scene interaction tests.

**Interfaces:** Render `getPartOrientation` around `getPivotOffset`; place rotate proxy at the world pivot while move proxy keeps old position; constrain TransformControls to selected local edge axis; handle edge click by `setSelectedRotationEdge`.

- [ ] Write failing tests for rendered pivot placement, ring visibility/orientation, edge selection, mouse preview/cancel/commit and undo.
- [ ] Run targeted tests and confirm failures.
- [ ] Implement mesh hierarchy, edge marker/hit targets, constrained gizmo, and adapter angle updates.
- [ ] Run targeted tests and confirm pass.
- [ ] Commit scene interaction changes.

### Task 4: Properties and end-to-end verification

**Files:** `src/editor/components/PropertiesPanel.tsx`, associated component tests, `tests/*.spec.ts` if a relevant browser test exists.

**Interfaces:** Show center + 12 edge choices; show one edge angle when an edge is selected and X/Y/Z center fields otherwise. Numeric changes commit through existing history.

- [ ] Write failing UI tests for all choices, numeric edge angle, center fallback, keyboard access, and undo/redo.
- [ ] Run targeted tests and confirm failures.
- [ ] Implement property controls and concise Ukrainian labels.
- [ ] Run targeted tests, then `npm test`, `npm run lint`, `npm run build`, and relevant `npm run test:e2e`.
- [ ] Review final diff against spec, fix discrepancies, and commit.

## Execution

The user approved the design and explicitly said to implement it. Continue natively in this session; no additional execution approval is needed.
