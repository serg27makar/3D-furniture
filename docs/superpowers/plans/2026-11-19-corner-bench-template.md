# Corner Bench Template Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Додати вбудований параметричний шаблон повністю редагованої Г-подібної кутової лавки за затвердженим референсом.

**Architecture:** Новий `TemplateDefinition` генерує одну `FurnitureUnit` із трьох прямокутних секцій без дублювання кутової зони: X-крило, Z-крило і кут. Каркас, сидіння та спинки залишаються звичайними `PartV2`, тому автоматично використовують наявні selection, transforms, collision, Undo/Redo, specification, save/open і custom-template flows.

**Tech Stack:** TypeScript, React, Zustand, React Three Fiber, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-19-corner-bench-template-design.md`

## Global Constraints

- Default wall lengths are 1320 mm and 1400 mm; depth 500 mm; seat height 500 mm; total height 950 mm.
- Leg clearance is 220 mm; plinth recess is 330 mm; panel thickness is 18 mm.
- Every part is axis-aligned. Reference slopes and 12–15° panels are represented as straight vertical or horizontal parts.
- Upholstered seats and backs are independent editable rectangular parts with a shared fabric material.
- The inner corner contains no positive-volume duplicate parts.
- Resizing an instance never mutates the built-in definition and preserves deleted stock parts and added custom parts.

## Review Focus

- Minimum valid arm dimensions still leave positive corner, seat and support geometry.
- The X and Z arms meet at the corner without overlapping seat bases, cushions or back panels.
- Two added benches receive unique unit and part IDs and do not share nested material or banding objects.
- Parametric resizing keeps the finished L footprint and seat/back heights exact while retaining custom/deleted parts.
- Extreme but finite parameters are rejected before they create nonfinite positioned bounds.

---

### Task 1: Parametric corner-bench domain template

**Files:**
- Create: `src/domain/templates/cornerBench.ts`
- Create: `src/domain/templates/cornerBench.test.ts`
- Modify: `src/domain/templates/registry.ts`
- Modify: `src/domain/units.test.ts`

**Interfaces:**
- Produces: `cornerBenchName`, `cornerBenchDefaultParams`, `validateCornerBenchParams(params)`, `generateCornerBenchParts(params)`, `resizeCornerBench(unit, params)`.
- Produces built-in registry ID `corner-bench`, version `1`.

- [ ] **Step 1: Write failing literal geometry tests**

  Test defaults: `leftLength=1320`, `rightLength=1400`, `depth=500`, `seatHeight=500`, `totalHeight=950`, `legClearance=220`, `plinthRecess=330`, `panelThickness=18`, `cushionThickness=80`, `backThickness=80`.

  Assert the finished footprint is exactly 1400 × 1320 mm, the seat tops are 500 mm, back tops are 950 mm, and roles are unique. Assert pairwise positive-volume overlap is absent between the three stock seat bases and between the three stock seat cushions.

- [ ] **Step 2: Run focused tests and observe RED**

  Run: `npm.cmd test -- src/domain/templates/cornerBench.test.ts --configLoader runner --no-cache`

  Expected: FAIL because the module and registry entry do not exist.

- [ ] **Step 3: Implement the generator**

  Use local Y as vertical. Build the L footprint as three disjoint rectangles: a 500 × 500 corner, an X arm of `(rightLength - depth) × depth`, and a Z arm of `depth × (leftLength - depth)`. Center the overall 1400 × 1320 bounds around the unit origin.

  Generate stable stock roles for:
  - three seat-base panels;
  - three upholstered seat cushions;
  - straight wall-side back panels and upholstered back cushions;
  - straight front, end and intermediate support panels;
  - straight recessed plinth panels.

  Wood uses the existing natural wood material conventions. Upholstery uses `{ id: 'fabric-light', name: 'Світла тканина', color: '#c9b9aa' }` with thickness equal to the corresponding cushion/back thickness. Edge banding starts disabled on upholstery.

- [ ] **Step 4: Add parameter validation tests and implementation**

  Reject nonfinite values; lengths not greater than depth plus panel clearance; nonpositive thicknesses; seat height that cannot contain leg clearance, base and cushion; total height not greater than seat height; plinth recess outside the footprint; and any derived/positioned nonfinite bounds.

- [ ] **Step 5: Add resize preservation tests and implementation**

  Assert `resizeCornerBench` regenerates only stock roles that still exist, leaves a deleted stock role deleted, retains custom roles/IDs/material/banding unchanged, and moves retained stock sections to their new generated role geometry. Assert the source unit is not mutated.

- [ ] **Step 6: Register the immutable template and test independent additions**

  Add `corner-bench` to `builtInTemplates`. Test two `addUnit(project, 'corner-bench')` calls for unique IDs, independent nested values, correct nearest-free placement and V2 round-trip.

- [ ] **Step 7: Run verification and commit**

  Run focused template/unit tests, then `npm.cmd test -- --configLoader runner --no-cache`, `npm.cmd run lint`, and `npm.cmd run build`.

  Commit: `feat: add parametric corner bench template`

### Task 2: Built-in library card and end-to-end editor flow

**Files:**
- Modify: `src/editor/components/LibraryPanel.tsx`
- Modify: `src/editor/components/TemplateLibrary.test.tsx`
- Modify: `src/editor/components/PropertiesPanel.tsx` only if parameter labels need explicit Ukrainian names.
- Modify: `src/styles.css`
- Modify: `e2e/editor.spec.ts`

**Interfaces:**
- Consumes: registry definition `corner-bench` and the existing `store.addUnit(templateId, params)` / `store.resizeUnit` paths.
- Produces: searchable built-in library card «Кутова лавка» and the full editor workflow.

- [ ] **Step 1: Write failing library tests**

  Assert the library renders both built-ins, search finds «Кутова лавка», the card announces `1320 × 1400 × 950 мм`, and activating it calls `addUnit('corner-bench', cornerBenchDefaultParams)` once. Cabinet size controls remain scoped to the cabinet card.

- [ ] **Step 2: Run component tests and observe RED**

  Run: `npm.cmd test -- src/editor/components/TemplateLibrary.test.tsx --configLoader runner --no-cache`

- [ ] **Step 3: Render built-ins from the registry**

  Replace cabinet-only built-in filtering with registry-backed cards. Keep the cabinet's existing editable creation dimensions. Give the corner bench a distinct L-shaped CSS icon and its default-dimension caption. Preserve normalized search, keyboard focus and custom catalog behavior.

- [ ] **Step 4: Verify unit property editing**

  Add Ukrainian labels for `leftLength`, `rightLength`, `seatHeight`, `totalHeight`, `legClearance`, `plinthRecess`, `cushionThickness` and `backThickness` if the generic properties UI currently exposes raw parameter keys. Test live/idle exact input, Undo/Redo and an invalid parameter retaining the last valid unit.

- [ ] **Step 5: Add Chromium end-to-end flow**

  Add the bench from search; verify a single unit and expected stock roles; resize both arm lengths and seat/total height; select and edit one cushion; duplicate the full bench; verify independent IDs; save/open the project; save the edited bench as a custom template and instantiate it without changing the built-in card. Assert no stock seat/cushion pair has positive-volume interference.

- [ ] **Step 6: Run full verification and commit**

  Run: `npm.cmd test -- --configLoader runner --no-cache`, `npm.cmd run lint`, `npm.cmd run build`, `npm.cmd run test:e2e`.

  Commit: `feat: expose corner bench template in library`

## Self-review

- Spec coverage: dimensions, straight replacements, editable upholstery, unit/part editing, immutable built-in, custom-template compatibility and save/open are each owned by a task.
- Type consistency: Task 2 consumes the exact `corner-bench` registry ID and default params produced by Task 1.
- Review focus coverage: minimum geometry, overlap-free corner, ID independence, resize preservation and numeric overflow each have explicit Task 1 or Task 2 tests.
- Non-goals remain excluded: arbitrary rotations, sloped parts, rounded cushions, fabric physics and hardware.
