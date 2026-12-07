export type PendingPhotoUpload = {
  id: string
  orderId: string
  file: Blob
  fileName: string
  mimeType: string
  sizeBytes: number
  checksumSha256: string
  photoId: string | null
  uploadToken: string | null
  nextByte: number
  createdAt: string
  lastError: string | null
}

const DATABASE = 'oficio-motor-photo-queue'
const STORE = 'uploads'
const VERSION = 1

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Não foi possível abrir a fila local de fotos.'))
    request.onblocked = () => reject(new Error('Feche outras abas do Ofício do Motor para atualizar a fila local.'))
  })
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Falha ao salvar a fila local.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Operação da fila local cancelada.'))
  })
}

export async function savePendingPhotoUpload(item: PendingPhotoUpload): Promise<void> {
  const db = await openDatabase()
  try {
    const transaction = db.transaction(STORE, 'readwrite')
    transaction.objectStore(STORE).put(item)
    await waitForTransaction(transaction)
  } finally {
    db.close()
  }
}

export async function getPendingPhotoUpload(id: string): Promise<PendingPhotoUpload | null> {
  const db = await openDatabase()
  try {
    const transaction = db.transaction(STORE, 'readonly')
    const request = transaction.objectStore(STORE).get(id)
    const result = await new Promise<PendingPhotoUpload | null>((resolve, reject) => {
      request.onsuccess = () => resolve((request.result as PendingPhotoUpload | undefined) ?? null)
      request.onerror = () => reject(request.error ?? new Error('Não foi possível ler a fila local.'))
    })
    await waitForTransaction(transaction)
    return result
  } finally {
    db.close()
  }
}

export async function listPendingPhotoUploads(orderId: string): Promise<PendingPhotoUpload[]> {
  const db = await openDatabase()
  try {
    const transaction = db.transaction(STORE, 'readonly')
    const request = transaction.objectStore(STORE).getAll()
    const result = await new Promise<PendingPhotoUpload[]>((resolve, reject) => {
      request.onsuccess = () => resolve((request.result as PendingPhotoUpload[]).filter((item) => item.orderId === orderId))
      request.onerror = () => reject(request.error ?? new Error('Não foi possível listar a fila local.'))
    })
    await waitForTransaction(transaction)
    return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  } finally {
    db.close()
  }
}

export async function deletePendingPhotoUpload(id: string): Promise<void> {
  const db = await openDatabase()
  try {
    const transaction = db.transaction(STORE, 'readwrite')
    transaction.objectStore(STORE).delete(id)
    await waitForTransaction(transaction)
  } finally {
    db.close()
  }
}