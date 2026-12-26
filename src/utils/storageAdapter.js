import { doc, updateDoc } from 'firebase/firestore';
import {
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject,
} from 'firebase/storage';
import { db, storage, commitWrite, serverTimestamp } from '../firebase.js';
import {
  compressImageFile,
  generateMediaId,
  queueMediaBlob,
  getAllQueuedMedia,
  removeQueuedMedia,
  markMediaFailed,
} from './offlineMediaQueue.js';

let isFlushing = false;

export function buildStoragePath({ ownerId, folder, docId, ext = 'jpg' }) {
  const safeFolder = String(folder || 'uploads').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeDocId = String(docId || 'item').replace(/[^a-zA-Z0-9_-]/g, '');
  return `users/${ownerId}/${safeFolder}/${safeDocId}_${Date.now()}.${ext}`;
}

function withTimeout(promise, ms = 12000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Waktu unggah habis')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export async function uploadPhotoWithQueue({
  file,
  ownerId,
  folder,
  collectionName,
  docId,
  fieldName = 'photoUrl',
  statusField = 'photoStatus',
  queueIdField = 'photoQueueId',
}) {
  const compressedBlob = await compressImageFile(file);
  const path = buildStoragePath({ ownerId, folder, docId, ext: 'jpg' });
  const queueId = generateMediaId(folder);

  await queueMediaBlob({
    id: queueId,
    blob: compressedBlob,
    path,
    contentType: 'image/jpeg',
    collectionName,
    docId,
    fieldName,
    statusField,
    queueIdField,
    ownerId,
  });

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (collectionName && docId && db) {
      await commitWrite(
        updateDoc(doc(db, collectionName, docId), {
          [statusField]: 'queued',
          [queueIdField]: queueId,
          updatedAt: serverTimestamp(),
        })
      );
    }
    return { url: '', queueId, status: 'queued' };
  }

  try {
    const fileRef = ref(storage, path);
    await withTimeout(
      uploadBytes(fileRef, compressedBlob, { contentType: 'image/jpeg' }),
      12000
    );
    const url = await withTimeout(getDownloadURL(fileRef), 8000);

    if (collectionName && docId && db) {
      await commitWrite(
        updateDoc(doc(db, collectionName, docId), {
          [fieldName]: url,
          [statusField]: 'uploaded',
          [queueIdField]: null,
          updatedAt: serverTimestamp(),
        })
      );
    }

    await removeQueuedMedia(queueId);
    return { url, queueId: null, status: 'uploaded' };
  } catch (err) {
    await markMediaFailed(queueId, err?.message || 'Gagal upload');
    if (collectionName && docId && db) {
      await commitWrite(
        updateDoc(doc(db, collectionName, docId), {
          [statusField]: 'queued',
          [queueIdField]: queueId,
          updatedAt: serverTimestamp(),
        })
      );
    }
    return { url: '', queueId, status: 'queued' };
  }
}

export async function flushMediaQueue({ ownerId, onProgress } = {}) {
  if (isFlushing) return { uploaded: 0, remaining: 0, busy: true };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const rows = await getAllQueuedMedia(ownerId);
    return { uploaded: 0, remaining: rows.length, offline: true };
  }
  if (!storage || !db) return { uploaded: 0, remaining: 0 };

  isFlushing = true;
  let uploaded = 0;
  try {
    const items = await getAllQueuedMedia(ownerId);
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item?.blob || !item?.path) {
        await removeQueuedMedia(item.id);
        continue;
      }
      try {
        const fileRef = ref(storage, item.path);
        await withTimeout(
          uploadBytes(fileRef, item.blob, {
            contentType: item.contentType || 'image/jpeg',
          }),
          15000
        );
        const url = await withTimeout(getDownloadURL(fileRef), 8000);

        if (item.collectionName && item.docId) {
          await commitWrite(
            updateDoc(doc(db, item.collectionName, item.docId), {
              [item.fieldName || 'photoUrl']: url,
              [item.statusField || 'photoStatus']: 'uploaded',
              [item.queueIdField || 'photoQueueId']: null,
              updatedAt: serverTimestamp(),
            })
          );
        }

        await removeQueuedMedia(item.id);
        uploaded += 1;
        if (onProgress) onProgress({ uploaded, total: items.length });
      } catch (err) {
        await markMediaFailed(item.id, err?.message || 'Sinkronisasi gagal');
      }
    }
    const left = await getAllQueuedMedia(ownerId);
    return { uploaded, remaining: left.length };
  } finally {
    isFlushing = false;
  }
}

export async function deletePhotoSafe(storageUrl) {
  if (!storageUrl || !storage) return;
  try {
    const fileRef = ref(storage, storageUrl);
    await deleteObject(fileRef);
  } catch {
    // ignore missing or unauthorized object
  }
}
