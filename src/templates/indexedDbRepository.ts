import { getTemplate } from '../domain/templates/registry'
import { CustomTemplateError, type CustomTemplate, type CustomTemplateRepository } from './CustomTemplateRepository'
import { createCustomTemplateSnapshot, normalizeTemplateName, readCustomTemplate, validateTemplateName } from './customTemplates'

const databaseVersion = 1
const templatesStore = 'templates'
const nameIndex = 'by-name'

interface IndexedDbRepositoryOptions {
  indexedDB?: IDBFactory
  databaseName?: string
}

function storageError(cause: unknown): CustomTemplateError {
  if (cause instanceof CustomTemplateError) return cause
  switch ((cause as { name?: string } | null)?.name) {
    case 'ConstraintError': return new CustomTemplateError('duplicate-name', cause)
    case 'QuotaExceededError': return new CustomTemplateError('quota', cause)
    case 'VersionError': return new CustomTemplateError('unsupported-version', cause)
    case 'AbortError': return new CustomTemplateError('aborted', cause)
    case 'SecurityError':
    case 'NotSupportedError': return new CustomTemplateError('unavailable', cause)
    default: return new CustomTemplateError('storage', cause)
  }
}

function openDatabase(factory: IDBFactory, databaseName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(databaseName, databaseVersion)
    let blocked = false
    let upgradeError: unknown
    request.onblocked = () => {
      blocked = true
      reject(new CustomTemplateError('blocked'))
    }
    request.onupgradeneeded = (event) => {
      if (blocked) {
        request.transaction?.abort()
        return
      }
      try {
        if (event.oldVersion !== 0) throw new CustomTemplateError('unsupported-version')
        const store = request.result.createObjectStore(templatesStore, { keyPath: 'id' })
        store.createIndex(nameIndex, 'nameKey', { unique: true })
      } catch (error) {
        upgradeError = error
        request.transaction?.abort()
      }
    }
    request.onerror = () => reject(storageError(upgradeError ?? request.error))
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      if (blocked) database.close()
      else resolve(database)
    }
  })
}

function validateStore(store: IDBObjectStore) {
  if (store.keyPath !== 'id' || store.autoIncrement || !store.indexNames.contains(nameIndex)) {
    throw new CustomTemplateError('unsupported-version')
  }
  const index = store.index(nameIndex)
  if (index.keyPath !== 'nameKey' || !index.unique || index.multiEntry) {
    throw new CustomTemplateError('unsupported-version')
  }
}

function readStoredTemplate(value: unknown): { snapshot: CustomTemplate; nameKey: string } {
  const snapshot = readCustomTemplate(value, true)
  const { nameKey } = normalizeTemplateName(snapshot.name)
  if ((value as { nameKey?: unknown }).nameKey !== nameKey) throw new CustomTemplateError('invalid-snapshot')
  return { snapshot, nameKey }
}

function assertCustomTemplateId(id: string) {
  if (getTemplate(id)) throw new CustomTemplateError('built-in')
}

type WatchRequest = <T>(request: IDBRequest<T>, accept: (result: T) => void) => void

export function createIndexedDbRepository({
  indexedDB, databaseName = 'furniture-editor-custom-templates',
}: IndexedDbRepositoryOptions = {}): CustomTemplateRepository {
  async function transact<T>(
    mode: 'readwrite' | 'readonly',
    work: (store: IDBObjectStore, complete: (result: T) => void, watch: WatchRequest) => void,
  ): Promise<T> {
    let database: IDBDatabase | undefined
    try {
      const factory = indexedDB ?? globalThis.indexedDB
      if (!factory) throw new CustomTemplateError('unavailable')
      database = await openDatabase(factory, databaseName)
      if (!database.objectStoreNames.contains(templatesStore)) throw new CustomTemplateError('unsupported-version')
      const transaction = database.transaction(templatesStore, mode)
      const store = transaction.objectStore(templatesStore)
      validateStore(store)
      return await new Promise<T>((resolve, reject) => {
        let result: T
        let failure: CustomTemplateError | undefined
        const abort = (cause: unknown) => {
          failure = storageError(cause)
          transaction.abort()
        }
        transaction.onabort = () => reject(failure ?? (
          transaction.error ? storageError(transaction.error) : new CustomTemplateError('aborted')
        ))
        // An individual request may succeed before its transaction rolls back.
        transaction.oncomplete = () => resolve(result)
        const watch: WatchRequest = (request, accept) => {
          request.onsuccess = () => {
            try {
              accept(request.result)
            } catch (error) {
              abort(error)
            }
          }
        }
        try {
          work(store, (value) => { result = value }, watch)
        } catch (error) {
          abort(error)
        }
      })
    } catch (cause) {
      throw storageError(cause)
    } finally {
      database?.close()
    }
  }

  return {
    list: () => transact('readonly', (store, complete, watch) => {
      watch(store.getAll(), (values) => {
        const sorted = values.map(readStoredTemplate).sort((left, right) => {
          if (left.nameKey === right.nameKey) return 0
          return left.nameKey < right.nameKey ? -1 : 1
        })
        complete(Object.freeze(sorted.map(({ snapshot }) => snapshot)))
      })
    }),
    async saveSnapshot(rawName, unit) {
      const { name, nameKey } = validateTemplateName(rawName)
      const snapshot = createCustomTemplateSnapshot(name, unit)
      return transact('readwrite', (store, complete, watch) => {
        watch(store.getAll(), (values) => {
          // Validate persisted names before the unique index can interpret a bad key as a conflict.
          values.forEach(readStoredTemplate)
          store.add({ ...snapshot, nameKey })
          complete(snapshot)
        })
      })
    },
    async rename(id, rawName, expectedName) {
      assertCustomTemplateId(id)
      const { name, nameKey } = validateTemplateName(rawName)
      return transact('readwrite', (store, complete, watch) => {
        watch(store.getAll(), (values) => {
          const stored = values.map(readStoredTemplate).find(({ snapshot }) => snapshot.id === id)
          if (!stored) throw new CustomTemplateError('not-found')
          if (expectedName !== undefined && stored.snapshot.name !== expectedName) throw new CustomTemplateError('stale')
          const renamed = Object.freeze({ ...stored.snapshot, name })
          store.put({ ...renamed, nameKey })
          complete(renamed)
        })
      })
    },
    async delete(id, expectedName) {
      assertCustomTemplateId(id)
      return transact('readwrite', (store, complete, watch) => {
        watch<unknown>(store.get(id), (value) => {
          if (value === undefined) throw new CustomTemplateError('not-found')
          const { snapshot } = readStoredTemplate(value)
          if (expectedName !== undefined && snapshot.name !== expectedName) throw new CustomTemplateError('stale')
          store.delete(id)
          complete(undefined)
        })
      })
    },
  }
}
