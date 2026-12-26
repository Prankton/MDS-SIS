const DB_NAME = 'merchtrack_media_queue';
const STORE_NAME = 'pending_photos';
const DB_VERSION = 1;

export const MEDIA_QUEUE_EVENT = 'merchtrack:media-queue-changed';

function emitQueueChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MEDIA_QUEUE_EVENT));
  }
}

function openQueueDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di perangkat ini'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('ownerId', 'ownerId', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function generateMediaId(prefix = 'img') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function queueMediaBlob({
  id,
  blob,
  path,
  contentType = 'image/jpeg',
  collectionName,
  docId,
  fieldName = 'photoUrl',
  statusField = 'photoStatus',
  queueIdField = 'photoQueueId',
  ownerId,
  meta = {},
}) {
  const db = await openQueueDb();
  const record = {
    id: id || generateMediaId(),
    blob,
    path,
    contentType,
    collectionName,
    docId,
    fieldName,
    statusField,
    queueIdField,
    ownerId,
    meta,
    attempts: 0,
    lastError: null,
    createdAt: Date.now(),
  };

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  db.close();
  emitQueueChange();
  return record;
}

export async function getQueuedMedia(id) {
  if (!id) return null;
  try {
    const db = await openQueueDb();
    const result = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function getAllQueuedMedia(ownerId = null) {
  try {
    const db = await openQueueDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows
      .filter((r) => !ownerId || r.ownerId === ownerId)
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function removeQueuedMedia(id) {
  if (!id) return;
  try {
    const db = await openQueueDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    emitQueueChange();
  } catch {
    // ignore
  }
}

export async function countQueuedMedia(ownerId = null) {
  const rows = await getAllQueuedMedia(ownerId);
  return rows.length;
}

export async function markMediaFailed(id, errorMessage) {
  const existing = await getQueuedMedia(id);
  if (!existing) return;
  const db = await openQueueDb();
  const updated = {
    ...existing,
    attempts: (existing.attempts || 0) + 1,
    lastError: String(errorMessage || 'Upload gagal'),
  };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  emitQueueChange();
}

export function compressImageFile(file, maxWidth = 1024, quality = 0.72) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('File foto kosong'));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Gagal mengompres gambar'));
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => reject(new Error('Format gambar tidak valid'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
    reader.readAsDataURL(file);
  });
}
