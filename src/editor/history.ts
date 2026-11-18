import type { FurnitureProjectV2, Selection } from '../domain/types'

export interface DocumentSnapshot {
  project: FurnitureProjectV2
  selection: Selection
  collisionSelections: readonly NonNullable<Selection>[]
}

interface HistoryEntry {
  before: DocumentSnapshot
  after: DocumentSnapshot
}

export interface History {
  undoStack: readonly HistoryEntry[]
  redoStack: readonly HistoryEntry[]
}

const historyLimit = 100
export const emptyHistory: History = { undoStack: [], redoStack: [] }

export function recordChange(history: History, before: DocumentSnapshot, after: DocumentSnapshot): History {
  if (before.project === after.project) return history
  return {
    undoStack: [...history.undoStack, { before, after }].slice(-historyLimit),
    redoStack: [],
  }
}

export function undo(history: History): { snapshot: DocumentSnapshot; history: History } | undefined {
  const entry = history.undoStack.at(-1)
  if (!entry) return
  return {
    snapshot: entry.before,
    history: { undoStack: history.undoStack.slice(0, -1), redoStack: [...history.redoStack, entry] },
  }
}

export function redo(history: History): { snapshot: DocumentSnapshot; history: History } | undefined {
  const entry = history.redoStack.at(-1)
  if (!entry) return
  return {
    snapshot: entry.after,
    history: { undoStack: [...history.undoStack, entry], redoStack: history.redoStack.slice(0, -1) },
  }
}
