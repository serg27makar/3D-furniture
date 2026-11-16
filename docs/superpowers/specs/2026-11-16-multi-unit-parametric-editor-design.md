# Multi-unit Parametric Furniture Editor Design

## Intent

Розширити редактор від одного набору плит до повноцінної сцени з багатьма меблевими одиницями. Користувач має додавати кілька екземплярів шаблонів, вибирати цілу одиницю або окрему деталь, зручно переміщувати й змінювати їх мишкою, отримувати точний snapping і попередження про виробничі помилки.

## Why

Редактор має бути корисним не лише для створення однієї тумбочки, а для компонування кількох меблів і подальшого розширення бібліотеки шаблонів. Дані повинні залишатися параметричними та придатними для майбутнього локального ШІ: агент має працювати з тими самими командами, що й UI.

## Goals

- Додавати необмежену кількість екземплярів одного або різних шаблонів.
- Показувати дерево сцени `меблева одиниця → деталі`.
- Вибирати одиницю або окрему деталь у дереві чи безпосередньо у 3D.
- Переміщувати одиниці й деталі тривісним gizmo.
- Змінювати габарити одиниці параметрично, перебудовуючи її деталі.
- Змінювати ширину й висоту окремої плити шестигранною resize-рамкою.
- Не дозволяти мишці змінювати товщину плити; товщина редагується лише input-полем.
- Використовувати крок миші 10 мм і точні input-поля для довільних значень.
- Примагнічувати грані, показувати зазор, контакт і перетин.
- Не блокувати перетини, але пропонувати безпечне автовиправлення.
- Підтримувати кромку на чотирьох торцях деталі з однією товщиною.
- Підтримувати Undo/Redo для всіх змін документа.
- Дублювати будь-яку відредаговану меблеву одиницю як незалежну копію.
- Зберігати поточну конструкцію як новий користувацький шаблон, не змінюючи вихідний.

## Non-goals

- Обертання меблів або деталей у першій версії цього етапу.
- Довільні полігональні деталі, фаски, криві чи отвори.
- Фізична симуляція, міцність, кріплення та петлі.
- Повний оптимізатор розкрою листів.
- Автоматичне виправлення, яке змінює геометрію інших невибраних об’єктів.
- Блокування оператора через колізії або модальні діалоги під час drag.

## Constraints

- Координати й розміри документа зберігаються у міліметрах.
- Деталі й меблеві одиниці залишаються axis-aligned; це дозволяє точну AABB-геометрію.
- Товщина плити й кромки змінюється лише через input.
- Мишка працює з кроком 10 мм.
- Face snap спрацьовує в радіусі 15 мм.
- Усі операції мають проходити через чисті доменні команди, а не напряму змінювати Three.js.
- Поточні проєкти формату version 1 мають відкриватися через міграцію.

## Approaches considered

1. **Selected: parameterized `FurnitureUnit` entities.** Одиниця зберігає шаблон, параметри, позицію та локальні деталі. Це підтримує точну перебудову, специфікації й майбутні ШІ-команди.
2. **Rejected: plain groups of parts.** Просте групове scale деформує товщину плит і кромку та руйнує виробничу семантику.
3. **Rejected: Three.js scene graph as document.** Ускладнює серіалізацію, тести, міграції, Undo/Redo та інтеграцію ШІ.

## Document model version 2

```ts
interface FurnitureProjectV2 {
  version: 2
  name: string
  units: FurnitureUnit[]
  looseParts: Part[]
}

interface FurnitureUnit {
  id: string
  name: string
  templateId: string
  templateVersion: number
  position: Position
  params: Record<string, number>
  parts: Part[]
}

interface Part {
  id: string
  role: string
  name: string
  kind: 'panel' | 'shelf' | 'board' | 'back'
  localPosition: Position
  dimensions: Dimensions
  thicknessAxis: 'x' | 'y' | 'z'
  material: Material
  edgeBanding: EdgeBanding
}

interface EdgeBanding {
  sides: Array<'minU' | 'maxU' | 'minV' | 'maxV'>
  thickness: number
  includedInFinishedSize: boolean
}
```

`U` and `V` are the two axes of the broad panel face; `thicknessAxis` identifies the axis a mouse resize must never modify. The UI maps semantic edges to human labels appropriate to panel orientation.

Loose parts remain supported for benches and fully custom builds. Their local position is interpreted directly in project/world space.

## Migration from version 1

- Version 1 data is recognized as a cabinet only when the complete required structural role set is present and consistent enough to infer nominal parameters without changing saved geometry.
- A recognized version 1 cabinet becomes one `FurnitureUnit`; its saved part positions and dimensions remain authoritative on first open.
- Unrecognized parts become `looseParts` without loss of dimensions, position, material or names.
- The original file is never overwritten during open; the user saves migrated data as version 2.

## Templates and instances

`TemplateDefinition` contains metadata, default parameters, validation and a pure `generate(params)` function. Adding a template creates a new unit with a unique ID and human name such as `Тумбочка 2`.

Library templates are immutable definitions. Adding one always creates a deep independent instance. Editing, deleting parts from, resizing or edge-banding an instance never mutates its source template. Adding the same source template again produces its original standard construction.

`Duplicate unit` deep-copies the current edited construction, assigns fresh IDs to the unit and every part, places it in the nearest free location and preserves all geometry, materials, edge banding and customizations.

`Save as template` snapshots the current edited unit into a new immutable user template. User templates:

- have a user-provided unique display name and generated immutable ID;
- appear in the template library beside built-in templates;
- create independent instances exactly like built-in templates;
- persist across app restarts and are available to every new project;
- are stored locally in IndexedDB with an explicit schema version;
- can be renamed or deleted from the library without affecting existing project instances.

Failure to persist a template displays an actionable error and never pretends the save succeeded.

New units are placed in the nearest free location beside existing furniture. Placement uses a deterministic grid/spiral search around the current scene bounds with 100 mm visual spacing. The new unit becomes selected and the camera target may pan to it without changing zoom.

## Parametric unit resize

- Unit width, height and depth represent the finished external envelope. Where `includedInFinishedSize` is enabled, regeneration compensates raw cut dimensions for outward edge banding; otherwise the finished outside size may grow by the applied band thickness as explicitly requested by that part setting.
- Unit resize handles edit template `width`, `height` and `depth` in 10 mm increments.
- Panel thickness is not exposed to mouse handles.
- Regeneration preserves the number of shelves and their proportional vertical positions.
- Material and edge-banding overrides survive regeneration by matching stable semantic `role` values.
- Each project instance owns its current construction. Deleted structural parts remain deleted, added parts remain present and manually repositioned shelves preserve their proportional height when the whole unit is resized.
- The source library template is never regenerated or mutated by instance edits.
- Input fields can set exact unit dimensions and panel thickness.

## Part resize cage

- Selecting a part in Resize mode shows six face handles around its bounding box.
- Handles on the two thickness faces are visible but disabled and display the tooltip `Товщина змінюється у властивостях`.
- Dragging any enabled face keeps the opposite face anchored, changes the appropriate dimension and shifts the part center by half the delta.
- The live preview snaps in 10 mm increments and writes one undoable command when pointer-up completes.
- Exact input changes remain live and update the same document commands.

## Translation gizmo

- Move mode uses axis arrows X/Y/Z and plane handles XY/XZ/YZ.
- The gizmo is attached to a transient Three.js proxy for the selected unit or part; proxy events are converted into domain commands.
- OrbitControls are disabled while the gizmo is dragging and restored on pointer-up/cancel.
- Unit translation updates only `FurnitureUnit.position`.
- Part translation updates `Part.localPosition` relative to its unit; loose parts use world coordinates.
- Translation snaps to 10 mm unless an exact value is entered in properties.

## Selection and scene tree

- Selection is `null | { type: 'unit'; unitId } | { type: 'part'; unitId?: string; partId }`.
- The left panel lists collapsible units and their parts. Loose parts appear in a separate `Окремі деталі` group.
- Clicking a unit row selects its complete bounding box. Clicking a child row or a mesh selects one part.
- A compact viewport switch shows `Одиниця / Деталь`, plus `Переміщення / Розмір`.
- Selection is always mirrored between tree, properties and 3D.

## Snapping and visual feedback

Two systems work together:

1. **Grid snap:** mouse transforms use 10 mm increments.
2. **Face snap:** within 15 mm, a moving/resizing face snaps exactly to a compatible target face.

During interaction, the nearest relevant relationship is shown:

- Green: `Впритул` for coincident faces.
- Yellow: `Зазор N мм` with a dimension line.
- Red: `Перетин N мм` with the overlapping region highlighted.

Snapping considers faces parallel to the active transform axis. It excludes the selected entity itself and disabled/hidden objects. It supports both opposing-face contact and coplanar alignment of same-facing planes such as the fronts of adjacent cabinets. Contact snap requires projected overlap; coplanar alignment may use corresponding outer faces of nearby units.

The behavior follows common face/edge snapping conventions while collision reporting distinguishes coincident faces from positive-volume interference.

## Collision detection

- Unit AABBs are broad-phase acceleration only. Final collision checks compare individual part AABBs, so a loose board may sit inside an empty cabinet compartment without being reported as colliding with the whole unit.
- Contact with zero overlap is valid.
- Positive overlap on all three axes is an interference.
- The operator is never blocked. Red feedback remains visible after pointer-up.
- Expected touching faces inside a generated template are valid and not warnings.
- The collision analyzer reports a selected part against siblings and foreign parts, and a selected unit's parts against parts outside that unit. It does not report a unit colliding with its own valid touching construction.

## Automatic correction

After a drag ends with interference, a non-modal notification offers `Виправити автоматично`.

- The solver generates candidate translations along the six face normals using the smallest separation distance first.
- Each candidate is snapped to the closest valid face/grid position.
- A candidate is accepted only if it removes every interference involving the selection and creates no new interference with any other non-selected entity. Partial fixes are not applied.
- For a selected unit, the whole unit moves; for a selected part, only that part moves.
- The solver never resizes geometry or changes other objects.
- If no safe nearby candidate exists, it reports `Безпечне автоматичне положення не знайдено` and changes nothing.
- Automatic correction searches candidates within 500 mm of the released position; it never teleports furniture across the scene.
- Accepting a correction creates one Undo entry.

## Edge banding

- Each rectangular part supports four optional broad-face perimeter edges: `minU`, `maxU`, `minV`, `maxV`.
- One thickness value applies to every enabled edge on that part.
- Thickness is editable only through a numeric input and must be finite and greater than zero.
- `includedInFinishedSize = false`: document dimensions are raw board dimensions and banding adds to the finished outside size.
- `includedInFinishedSize = true`: document dimensions are finished dimensions; raw cut size subtracts band thickness once for every banded side on the corresponding axis.
- Validation prevents a raw cut dimension from becoming zero or negative.
- 3D renders a subtle band strip without changing collision semantics: collision uses finished outside dimensions.
- The parts specification displays finished size, raw cut size, material, banded sides, band thickness and total band length.

## Undo/Redo

- Every domain mutation is represented as a command with forward and inverse state.
- A continuous mouse drag is one history entry, not one entry per frame.
- Live numeric typing is coalesced into one entry until blur, Enter or 500 ms idle.
- Template insertion, deletion, parameter regeneration, edge changes and automatic correction are undoable.
- History is capped at 100 entries and is not serialized into project files.

## User interface

- Left: searchable template library plus project object tree.
- Center toolbar: selection scope, Move/Resize mode, 10 mm grid snap and face snap state.
- Center viewport: persistent part outlines, gizmo/resize cage, snap dimensions and collision highlights.
- Right: properties for selected unit or part. Part properties include material, thickness and edge banding.
- Bottom-right non-modal notification: collisions and auto-fix action.
- Unit context actions: `Дублювати`, `Зберегти як шаблон`, `Видалити`.
- Template library management for user-created templates: add instance, rename and delete definition.
- Keyboard: `W` Move, `R` Resize, `Ctrl/Cmd+Z` Undo, `Ctrl/Cmd+Shift+Z` Redo, `Esc` cancel current drag.

## Domain commands

The implementation exposes pure commands suitable for UI and future AI:

- `addUnit(templateId, params)`
- `duplicateUnit(unitId)`
- `saveUnitAsTemplate(unitId, name)`
- `removeUnit(unitId)`
- `moveUnit(unitId, position)`
- `resizeUnit(unitId, params)`
- `movePart(selection, localPosition)`
- `resizePartFace(selection, face, delta)`
- `setPartThickness(selection, thickness)`
- `setEdgeBanding(selection, edgeBanding)`
- `analyzePlacement(selection, candidateTransform)`
- `findSafeCorrection(selection)`

## Testing and acceptance

- Domain tests cover migration, unique IDs, template insertion, parameter regeneration, preserved material/banding overrides and raw cut size calculations.
- Persistence tests cover custom template save/load/rename/delete and prove existing units are unaffected when a template definition changes or is removed.
- Geometry tests cover AABB contact, gaps, overlap depth, snapping tolerance, disabled thickness handles and safe correction candidates.
- Store tests cover unit/part selection, history coalescing, Undo/Redo and one-entry drag commits.
- Component tests cover tree selection, toolbar modes, thickness input-only behavior, banding controls and non-modal collision action.
- Three.js adapter tests cover proxy-to-domain unit conversion and OrbitControls disabling during drag.
- E2E flow: add two cabinets, select each in tree, move one, resize unit, resize a part face, trigger interference, auto-correct, apply edge banding, undo and save/reopen.

## Builder calls

- Use React Three Fiber/Drei `TransformControls` for translation only; build a custom resize cage for constrained face resizing.
- Use AABB geometry because rotation is out of scope.
- Keep geometry calculations in pure TypeScript modules without Three.js dependencies.
- Use stable semantic part roles to preserve overrides across template regeneration.
- Keep collision notifications non-modal to preserve operator flow.

