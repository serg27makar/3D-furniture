# Текстури деталей Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Додати готові й власні текстури для деталей та переносити зображення окремими файлами у ZIP-проєкті.

**Architecture:** Опис текстури є необов'язковим полем матеріалу. Застосування до вибраної деталі проходить через наявну команду редагування й історію. ZIP містить `project.json` та дедупліковані зображення у `textures/`; старий JSON лишається доступним для імпорту.

**Tech Stack:** React, TypeScript, Three.js, Zustand, fflate, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-part-textures-design.md`

## Global Constraints

- Працювати у наявному `master`, як користувач раніше визначив для цього проєкту.
- Вбудовані шаблони й інші екземпляри не змінюються при редагуванні деталі.
- Зберігати зображення окремими файлами всередині ZIP; відкривати старі JSON.

## Review Focus

- ZIP із відсутнім зображенням відхиляється без заміни відкритого проєкту.
- Власна текстура в користувацькому шаблоні переживає видалення початкової одиниці.
- Невалідне або надто велике зображення відхиляється з повідомленням.
- Зміна розміру деталі змінює повторення текстури, а обертання не змінює її локальну орієнтацію.
- Скасування й повторення відновлюють вибір текстури.

---

### Task 1: Модель текстури й команди

**Files:** `src/domain/types.ts`, `src/domain/migrateProject.ts`, `src/editor/store.ts`, `src/editor/factories.ts`, `src/templates/customTemplates.ts`, відповідні `*.test.ts`.

**Interfaces:** `Material.texture?: { kind: 'builtin' | 'custom'; id: string; tileMm: number; dataUrl?: string }`; `setSelectedTexture(texture?: Material['texture']): void`.

- [x] Написати тести на валідацію, зміну/undo/redo, дублювання та збереження у користувацькому шаблоні; виконати й побачити очікувані падіння.
- [x] Додати типи, валідацію, копіювання в шаблон і команду редактора; виконати адресні тести до зеленого стану.
- [x] Підготувати зміни до підсумкового коміту.

### Task 2: ZIP-файл і власні зображення

**Files:** `src/persistence/projectArchive.ts`, `src/persistence/projectArchive.test.ts`, `src/App.tsx`, `src/App.test.tsx`, `package.json`, `package-lock.json`.

**Interfaces:** `exportProjectArchive(project): Uint8Array`; `parseProjectArchive(bytes): ParseResultV2`; для JSON зберегти `parseProjectV2`.

- [x] Написати тести на ZIP round-trip, дедуплікацію, пошкоджений архів, відсутній актив і старий JSON; виконати й побачити падіння.
- [x] Додати `fflate`, серіалізацію з файлами у `textures/`, безпечний імпорт і перемикання кнопок відкриття/збереження; виконати адресні тести.
- [x] Підготувати зміни до підсумкового коміту.

### Task 3: Інтерфейс і сцена

**Files:** `src/editor/components/PropertiesPanel.tsx`, новий компонент вибору текстури, `src/scene/PartMesh.tsx`, модуль UV/повторення, відповідні тести, локальні вбудовані SVG/растрові активи.

**Interfaces:** завантаження PNG/JPEG/WebP із перевіркою; бібліотека готових текстур; `PartMesh` застосовує карту до основної поверхні, не прибираючи контури й підсвітку.

- [x] Написати тести на вибір, імпорт, видалення й масштаб; виконати й побачити падіння.
- [x] Реалізувати UI та 3D-відображення; виконати адресні тести.
- [x] Підготувати зміни до підсумкового коміту.

### Task 4: Наскрізна перевірка

**Files:** `tests/` або наявні Playwright сценарії, `README.md`.

- [x] Перевірити сценарій застосування текстури, збереження/відкриття, undo/redo, шаблон і legacy JSON у браузері.
- [x] Виконати `npm test`, `npm run lint`, `npm run build`, `npm run test:e2e`; усунути лише виявлені проблеми.
- [x] Оновити документацію, переглянути diff, зафіксувати завершення.
