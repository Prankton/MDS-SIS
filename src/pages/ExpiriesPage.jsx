import React, { useMemo, useState } from 'react';
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import {
  Plus,
  Bell,
  MessageCircle,
  Trash2,
  CheckCircle2,
  Camera,
  X,
  Send,
} from 'lucide-react';
import { db, commitWrite, serverTimestamp } from '../firebase.js';
import {
  getDaysUntil,
  formatPackPcs,
  toTotalPcs,
  getLocalDateString,
} from '../utils/unitConversion.js';
import { uploadPhotoWithQueue } from '../utils/storageAdapter.js';
import {
  buildRecipientOptions,
  buildExpiryWaMessage,
  buildWaUrl,
  triggerWebhook,
} from '../utils/waHelper.js';
import QueuedImage from '../components/QueuedImage.jsx';

export default function ExpiriesPage({ user, profile, stores, products, expiries }) {
  const [filterMode, setFilterMode] = useState('h14');
  const [modalOpen, setModalOpen] = useState(false);
  const [storeId, setStoreId] = useState('');
  const [productId, setProductId] = useState('');
  const [qtyPack, setQtyPack] = useState(0);
  const [qtyPcs, setQtyPcs] = useState(1);
  const [expiryDate, setExpiryDate] = useState(getLocalDateString());
  const [batchNote, setBatchNote] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [saving, setSaving] = useState(false);

  const [waModal, setWaModal] = useState(null);
  const [customPhone, setCustomPhone] = useState('');
  const [webhookStatus, setWebhookStatus] = useState('');

  const enriched = useMemo(() => {
    return expiries
      .map((b) => ({
        ...b,
        daysUntil: getDaysUntil(b.expiryDate),
      }))
      .filter((b) => {
        if (filterMode === 'h14') return b.status !== 'resolved' && b.daysUntil <= 14;
        if (filterMode === 'active') return b.status !== 'resolved';
        if (filterMode === 'resolved') return b.status === 'resolved';
        return true;
      })
      .sort((a, b) => a.daysUntil - b.daysUntil);
  }, [expiries, filterMode]);

  const groupedByStore = useMemo(() => {
    const map = {};
    enriched.forEach((b) => {
      if (!map[b.storeId]) {
        map[b.storeId] = {
          store: stores.find((s) => s.id === b.storeId) || {
            id: b.storeId,
            name: b.storeName || 'Toko',
          },
          batches: [],
        };
      }
      map[b.storeId].batches.push(b);
    });
    return Object.values(map);
  }, [enriched, stores]);

  function openAdd() {
    setStoreId(stores[0]?.id || '');
    setProductId(products[0]?.id || '');
    setQtyPack(0);
    setQtyPcs(1);
    setExpiryDate(getLocalDateString());
    setBatchNote('');
    setPhotoFile(null);
    setModalOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    const store = stores.find((s) => s.id === storeId);
    const product = products.find((p) => p.id === productId);
    if (!store || !product) return;

    const totalPcs = toTotalPcs({
      packs: qtyPack,
      pcs: qtyPcs,
      pcsPerPack: product.pcsPerPack || 1,
    });
    if (totalPcs <= 0) return;

    setSaving(true);
    try {
      const writeRes = await commitWrite(
        addDoc(collection(db, 'expired_batches'), {
          ownerId: user.uid,
          storeId: store.id,
          storeName: store.name,
          productId: product.id,
          productName: product.name,
          pcsPerPack: product.pcsPerPack || 1,
          qtyPack: Number(qtyPack) || 0,
          qtyPcs: totalPcs,
          expiryDate,
          batchNote: batchNote.trim(),
          status: 'active',
          photoUrl: '',
          photoStatus: photoFile ? 'queued' : 'none',
          photoQueueId: null,
          remindedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      if (photoFile && writeRes?.value?.id) {
        await uploadPhotoWithQueue({
          file: photoFile,
          ownerId: user.uid,
          folder: 'expiries',
          collectionName: 'expired_batches',
          docId: writeRes.value.id,
        });
      }

      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleResolve(batch) {
    await commitWrite(
      updateDoc(doc(db, 'expired_batches', batch.id), {
        status: batch.status === 'resolved' ? 'active' : 'resolved',
        updatedAt: serverTimestamp(),
      })
    );
  }

  async function handleDelete(batch) {
    if (!window.confirm('Hapus catatan expired ini?')) return;
    await commitWrite(deleteDoc(doc(db, 'expired_batches', batch.id)));
  }

  async function handleRequestBrowserNotif() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      alert('Browser ini tidak mendukung notifikasi PWA.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      const h14Count = expiries.filter(
        (b) => b.status !== 'resolved' && getDaysUntil(b.expiryDate) <= 14
      ).length;
      new Notification('MerchTrack - Pengingat Expired H-14', {
        body: `Terdapat ${h14Count} batch barang mendekati atau melewati tanggal expired.`,
        icon: '/icon.svg',
      });
    }
  }

  function openWaReminder(group) {
    const message = buildExpiryWaMessage({
      store: group.store,
      batches: group.batches,
    });
    const recipients = buildRecipientOptions({ store: group.store, profile });
    setCustomPhone('');
    setWebhookStatus('');
    setWaModal({ store: group.store, batches: group.batches, message, recipients });
  }

  async function markBatchesReminded(batches) {
    await Promise.all(
      batches.map((b) =>
        commitWrite(
          updateDoc(doc(db, 'expired_batches', b.id), {
            remindedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      )
    );
  }

  async function handleSendWebhook() {
    if (!profile?.webhookUrl || !waModal) return;
    setWebhookStatus('Mengirim...');
    const res = await triggerWebhook({
      url: profile.webhookUrl,
      payload: {
        type: 'expiry_h14_reminder',
        store: waModal.store.name,
        message: waModal.message,
        recipients: waModal.recipients,
        batches: waModal.batches.map((b) => ({
          productName: b.productName,
          expiryDate: b.expiryDate,
          qtyPcs: b.qtyPcs,
        })),
      },
    });
    if (res.ok) {
      setWebhookStatus('Webhook terkirim.');
      await markBatchesReminded(waModal.batches);
    } else {
      setWebhookStatus(`Gagal webhook: ${res.error || res.status}`);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Expired H-14 & Retur</h2>
          <p className="text-xs text-slate-500">
            Pengingat otomatis per toko dengan foto & WhatsApp
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleRequestBrowserNotif}
            className="p-2 bg-white border border-slate-200 rounded-xl text-teal-700 hover:bg-teal-50"
            title="Aktifkan Notifikasi PWA"
          >
            <Bell className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={openAdd}
            disabled={stores.length === 0 || products.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-600 text-white rounded-xl text-sm font-semibold hover:bg-teal-700 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Batch
          </button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {[
          { id: 'h14', label: 'Alert H-14' },
          { id: 'active', label: 'Semua Aktif' },
          { id: 'resolved', label: 'Selesai' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterMode(tab.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
              filterMode === tab.id
                ? 'bg-teal-600 text-white'
                : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="space-y-4">
        {groupedByStore.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center text-sm text-slate-500">
            Tidak ada batch expired pada filter ini.
          </div>
        ) : (
          groupedByStore.map((group) => (
            <div
              key={group.store.id}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-b border-slate-200">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    {group.store.name}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {group.batches.length} batch tercatat
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openWaReminder(group)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-700"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Kirim WA
                </button>
              </div>

              <div className="divide-y divide-slate-100">
                {group.batches.map((b) => {
                  const badgeColor =
                    b.status === 'resolved'
                      ? 'bg-slate-100 text-slate-600'
                      : b.daysUntil <= 0
                      ? 'bg-rose-100 text-rose-700'
                      : b.daysUntil <= 14
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-50 text-emerald-700';

                  const badgeText =
                    b.status === 'resolved'
                      ? 'Selesai'
                      : b.daysUntil < 0
                      ? `Lewat ${Math.abs(b.daysUntil)}h`
                      : b.daysUntil === 0
                      ? 'Hari Ini'
                      : `H-${b.daysUntil}`;

                  return (
                    <div key={b.id} className="p-3.5 flex gap-3">
                      <div className="w-20 shrink-0">
                        <QueuedImage
                          src={b.photoUrl}
                          queueId={b.photoQueueId}
                          alt={b.productName}
                          className="w-20 h-20 object-cover rounded-xl"
                          fallbackText="No foto"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-slate-900 truncate">
                              {b.productName}
                            </p>
                            <p className="text-xs text-slate-600">
                              {formatPackPcs(b.qtyPcs || 0, b.pcsPerPack || 1)} · ED:{' '}
                              <span className="font-mono">{b.expiryDate}</span>
                            </p>
                            {b.batchNote && (
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {b.batchNote}
                              </p>
                            )}
                          </div>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-semibold shrink-0 ${badgeColor}`}
                          >
                            {badgeText}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 mt-2">
                          <button
                            type="button"
                            onClick={() => handleResolve(b)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {b.status === 'resolved' ? 'Buka Lagi' : 'Tandai Selesai'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(b)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">Catat Barang Expired</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Toko *
                </label>
                <select
                  required
                  value={storeId}
                  onChange={(e) => setStoreId(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Barang *
                </label>
                <select
                  required
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (1 Pack = {p.pcsPerPack || 1} Pcs)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Jumlah Pack
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={qtyPack}
                    onChange={(e) => setQtyPack(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Jumlah Pcs
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={qtyPcs}
                    onChange={(e) => setQtyPcs(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Tanggal Expired *
                </label>
                <input
                  type="date"
                  required
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Catatan (Batch / Rak / Tindak Lanjut)
                </label>
                <input
                  value={batchNote}
                  onChange={(e) => setBatchNote(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600 mb-1">
                  <Camera className="w-4 h-4 text-teal-600" />
                  Foto Bukti Expired
                </label>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                  className="w-full text-xs border border-slate-300 rounded-xl p-2"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-teal-600 text-white rounded-xl font-semibold text-sm hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Batch'}
              </button>
            </form>
          </div>
        </div>
      )}

      {waModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Pengingat WA: {waModal.store.name}</h3>
              <button
                type="button"
                onClick={() => setWaModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <pre className="text-[11px] bg-slate-50 border border-slate-200 rounded-xl p-3 whitespace-pre-wrap max-h-48 overflow-y-auto">
              {waModal.message}
            </pre>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">Pilih Penerima (wa.me):</p>
              {waModal.recipients.map((rec) => (
                <a
                  key={rec.id}
                  href={buildWaUrl(rec.phone, waModal.message)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => markBatchesReminded(waModal.batches)}
                  className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                >
                  <span>
                    {rec.role}: {rec.name}
                  </span>
                  <MessageCircle className="w-4 h-4" />
                </a>
              ))}

              <div className="flex gap-2 pt-1">
                <input
                  type="tel"
                  value={customPhone}
                  onChange={(e) => setCustomPhone(e.target.value)}
                  placeholder="Nomor WA lain (08...)"
                  className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                />
                <a
                  href={buildWaUrl(customPhone, waModal.message) || '#'}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    if (!customPhone.trim()) e.preventDefault();
                    else markBatchesReminded(waModal.batches);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-semibold"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Kirim
                </a>
              </div>

              {profile?.webhookUrl && (
                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <button
                    type="button"
                    onClick={handleSendWebhook}
                    className="w-full flex items-center justify-center gap-1.5 py-2 bg-teal-600 text-white rounded-xl text-xs font-semibold hover:bg-teal-700"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Kirim via Webhook Otomatis
                  </button>
                  {webhookStatus && (
                    <p className="text-[11px] text-center text-slate-600">{webhookStatus}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
