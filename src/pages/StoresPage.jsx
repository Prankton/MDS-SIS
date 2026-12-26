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
  Edit3,
  Trash2,
  ClipboardCheck,
  MessageCircle,
  X,
  Camera,
  CheckCircle2,
  Search,
} from 'lucide-react';
import { db, commitWrite, serverTimestamp } from '../firebase.js';
import {
  DAYS_OF_WEEK,
  getIndonesianDayName,
  getLocalDateString,
  toTotalPcs,
} from '../utils/unitConversion.js';
import { uploadPhotoWithQueue } from '../utils/storageAdapter.js';
import {
  buildRecipientOptions,
  buildOrderRecapWaMessage,
  buildWaUrl,
} from '../utils/waHelper.js';
import QueuedImage from '../components/QueuedImage.jsx';

const emptyStore = {
  name: '',
  code: '',
  address: '',
  visitDays: [],
  picName: '',
  picPhone: '',
  salesAB2Name: '',
  salesAB2Phone: '',
  salesAB3Name: '',
  salesAB3Phone: '',
  notes: '',
};

export default function StoresPage({ user, profile, stores, products, visits, orders }) {
  const todayStr = getLocalDateString();
  const todayDay = getIndonesianDayName();

  const [filterMode, setFilterMode] = useState('today');
  const [searchTerm, setSearchTerm] = useState('');
  const [storeModal, setStoreModal] = useState(false);
  const [editingStore, setEditingStore] = useState(null);
  const [storeForm, setStoreForm] = useState(emptyStore);
  const [saving, setSaving] = useState(false);

  const [visitModalStore, setVisitModalStore] = useState(null);
  const [visitNotes, setVisitNotes] = useState('');
  const [visitPhoto, setVisitPhoto] = useState(null);
  const [orderItems, setOrderItems] = useState([]);
  const [orderNotes, setOrderNotes] = useState('');
  const [waLinksModal, setWaLinksModal] = useState(null);

  const filteredStores = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stores
      .filter((s) => {
        if (filterMode === 'today') {
          return Array.isArray(s.visitDays) && s.visitDays.includes(todayDay);
        }
        if (DAYS_OF_WEEK.includes(filterMode)) {
          return Array.isArray(s.visitDays) && s.visitDays.includes(filterMode);
        }
        return true;
      })
      .filter(
        (s) =>
          !q ||
          String(s.name || '').toLowerCase().includes(q) ||
          String(s.address || '').toLowerCase().includes(q)
      )
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [stores, filterMode, todayDay, searchTerm]);

  const visitedTodayMap = useMemo(() => {
    const map = {};
    visits
      .filter((v) => v.visitDate === todayStr)
      .forEach((v) => {
        map[v.storeId] = v;
      });
    return map;
  }, [visits, todayStr]);

  function openAddStore() {
    setEditingStore(null);
    setStoreForm(emptyStore);
    setStoreModal(true);
  }

  function openEditStore(store) {
    setEditingStore(store);
    setStoreForm({
      name: store.name || '',
      code: store.code || '',
      address: store.address || '',
      visitDays: Array.isArray(store.visitDays) ? store.visitDays : [],
      picName: store.picName || '',
      picPhone: store.picPhone || '',
      salesAB2Name: store.salesAB2Name || '',
      salesAB2Phone: store.salesAB2Phone || '',
      salesAB3Name: store.salesAB3Name || '',
      salesAB3Phone: store.salesAB3Phone || '',
      notes: store.notes || '',
    });
    setStoreModal(true);
  }

  function toggleVisitDay(day) {
    setStoreForm((prev) => {
      const exists = prev.visitDays.includes(day);
      return {
        ...prev,
        visitDays: exists
          ? prev.visitDays.filter((d) => d !== day)
          : [...prev.visitDays, day],
      };
    });
  }

  async function handleSaveStore(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: storeForm.name.trim(),
        code: storeForm.code.trim(),
        address: storeForm.address.trim(),
        visitDays: storeForm.visitDays,
        picName: storeForm.picName.trim(),
        picPhone: storeForm.picPhone.trim(),
        salesAB2Name: storeForm.salesAB2Name.trim(),
        salesAB2Phone: storeForm.salesAB2Phone.trim(),
        salesAB3Name: storeForm.salesAB3Name.trim(),
        salesAB3Phone: storeForm.salesAB3Phone.trim(),
        notes: storeForm.notes.trim(),
        updatedAt: serverTimestamp(),
      };

      if (editingStore) {
        await commitWrite(updateDoc(doc(db, 'stores', editingStore.id), payload));
      } else {
        await commitWrite(
          addDoc(collection(db, 'stores'), {
            ...payload,
            ownerId: user.uid,
            createdAt: serverTimestamp(),
          })
        );
      }
      setStoreModal(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteStore(store) {
    if (!window.confirm(`Hapus toko "${store.name}"?`)) return;
    await commitWrite(deleteDoc(doc(db, 'stores', store.id)));
  }

  function openVisitModal(store) {
    setVisitModalStore(store);
    setVisitNotes('');
    setVisitPhoto(null);
    setOrderItems([]);
    setOrderNotes('');
  }

  function addOrderRow() {
    const first = products[0];
    if (!first) return;
    setOrderItems((prev) => [
      ...prev,
      {
        productId: first.id,
        productName: first.name,
        pcsPerPack: first.pcsPerPack || 1,
        qtyPack: 1,
        qtyPcs: 0,
      },
    ]);
  }

  function updateOrderRow(idx, patch) {
    setOrderItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (patch.productId) {
          const p = products.find((item) => item.id === patch.productId);
          return {
            ...row,
            productId: patch.productId,
            productName: p?.name || '',
            pcsPerPack: p?.pcsPerPack || 1,
          };
        }
        return { ...row, ...patch };
      })
    );
  }

  async function handleSaveVisitAndOrder(e) {
    e.preventDefault();
    if (!visitModalStore) return;
    setSaving(true);
    try {
      const visitRef = doc(collection(db, 'visits'));
      const visitId = visitRef.id;
      const storeRefSnapshot = visitModalStore;

      await commitWrite(
        addDoc(collection(db, 'visits'), {
          ownerId: user.uid,
          storeId: storeRefSnapshot.id,
          storeName: storeRefSnapshot.name,
          visitDate: todayStr,
          notes: visitNotes.trim(),
          photoUrl: '',
          photoStatus: visitPhoto ? 'queued' : 'none',
          photoQueueId: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).then((docRef) => docRef)
      ).then(async (res) => {
        const realVisitId = res?.value?.id || visitId;
        if (visitPhoto && res?.value?.id) {
          await uploadPhotoWithQueue({
            file: visitPhoto,
            ownerId: user.uid,
            folder: 'visits',
            collectionName: 'visits',
            docId: realVisitId,
          });
        }
      });

      const validOrders = orderItems
        .map((it) => ({
          ...it,
          totalPcs: toTotalPcs({
            packs: it.qtyPack,
            pcs: it.qtyPcs,
            pcsPerPack: it.pcsPerPack,
          }),
        }))
        .filter((it) => it.totalPcs > 0);

      if (validOrders.length > 0) {
        await commitWrite(
          addDoc(collection(db, 'orders'), {
            ownerId: user.uid,
            storeId: storeRefSnapshot.id,
            storeName: storeRefSnapshot.name,
            orderDate: todayStr,
            items: validOrders,
            notes: orderNotes.trim(),
            status: 'recapped',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );

        const message = buildOrderRecapWaMessage({
          store: storeRefSnapshot,
          visitDate: todayStr,
          items: validOrders,
          notes: orderNotes.trim(),
        });
        const recipients = buildRecipientOptions({ store: storeRefSnapshot, profile });
        setWaLinksModal({ store: storeRefSnapshot, message, recipients });
      }

      setVisitModalStore(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Data Toko & Kunjungan</h2>
          <p className="text-xs text-slate-500">
            Total {stores.length} toko · Jadwal 2x/minggu
          </p>
        </div>
        <button
          type="button"
          onClick={openAddStore}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-600 text-white rounded-xl text-sm font-semibold hover:bg-teal-700"
        >
          <Plus className="w-4 h-4" />
          Toko
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setFilterMode('today')}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
            filterMode === 'today'
              ? 'bg-teal-600 text-white'
              : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          Hari Ini ({todayDay})
        </button>
        <button
          type="button"
          onClick={() => setFilterMode('all')}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
            filterMode === 'all'
              ? 'bg-teal-600 text-white'
              : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          Semua ({stores.length})
        </button>
        {DAYS_OF_WEEK.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setFilterMode(d)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
              filterMode === d
                ? 'bg-teal-600 text-white'
                : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {d}
          </button>
        ))}
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Cari nama toko atau alamat..."
          className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-teal-500"
        />
      </div>

      <div className="space-y-3">
        {filteredStores.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center text-sm text-slate-500">
            Belum ada toko pada filter ini.
          </div>
        ) : (
          filteredStores.map((store) => {
            const todayVisit = visitedTodayMap[store.id];
            const storeOrderCount = orders.filter((o) => o.storeId === store.id).length;
            return (
              <div
                key={store.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-slate-900">{store.name}</h3>
                      {store.code && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                          {store.code}
                        </span>
                      )}
                      {todayVisit && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3 h-3" />
                          Dikunjungi
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{store.address || '-'}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {(store.visitDays || []).map((d) => (
                        <span
                          key={d}
                          className="text-[10px] px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 font-medium"
                        >
                          {d}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => openEditStore(store)}
                      className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStore(store)}
                      className="p-2 rounded-lg text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] bg-slate-50 rounded-xl p-2.5 text-slate-600">
                  <div>
                    <span className="font-semibold text-slate-700">PIC:</span>{' '}
                    {store.picName || '-'} {store.picPhone ? `(${store.picPhone})` : ''}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700">Sales AB2:</span>{' '}
                    {store.salesAB2Name || '-'}{' '}
                    {store.salesAB2Phone ? `(${store.salesAB2Phone})` : ''}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700">Sales AB3:</span>{' '}
                    {store.salesAB3Name || '-'}{' '}
                    {store.salesAB3Phone ? `(${store.salesAB3Phone})` : ''}
                  </div>
                </div>

                {todayVisit && (todayVisit.photoUrl || todayVisit.photoQueueId) && (
                  <QueuedImage
                    src={todayVisit.photoUrl}
                    queueId={todayVisit.photoQueueId}
                    alt={`Kunjungan ${store.name}`}
                    className="w-full h-28 object-cover rounded-xl"
                  />
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500">
                    Riwayat order: {storeOrderCount}x
                  </span>
                  <button
                    type="button"
                    onClick={() => openVisitModal(store)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 text-white rounded-xl text-xs font-semibold hover:bg-teal-700"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    Kunjungan & Order
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {storeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl">
            <div className="sticky top-0 bg-white flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">
                {editingStore ? 'Edit Toko' : 'Tambah Toko Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setStoreModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveStore} className="p-4 space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nama Toko *
                  </label>
                  <input
                    required
                    value={storeForm.name}
                    onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Kode
                  </label>
                  <input
                    value={storeForm.code}
                    onChange={(e) => setStoreForm({ ...storeForm, code: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Alamat
                </label>
                <input
                  value={storeForm.address}
                  onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Hari Kunjungan (2x/minggu)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS_OF_WEEK.map((day) => {
                    const active = storeForm.visitDays.includes(day);
                    return (
                      <button
                        type="button"
                        key={day}
                        onClick={() => toggleVisitDay(day)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                          active
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-white text-slate-600 border-slate-300'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nama PIC / Kepala Toko
                  </label>
                  <input
                    value={storeForm.picName}
                    onChange={(e) => setStoreForm({ ...storeForm, picName: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    WA PIC / Kepala Toko
                  </label>
                  <input
                    type="tel"
                    value={storeForm.picPhone}
                    onChange={(e) => setStoreForm({ ...storeForm, picPhone: e.target.value })}
                    placeholder="08..."
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Sales Divisi AB2
                  </label>
                  <input
                    value={storeForm.salesAB2Name}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, salesAB2Name: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    WA Sales AB2
                  </label>
                  <input
                    type="tel"
                    value={storeForm.salesAB2Phone}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, salesAB2Phone: e.target.value })
                    }
                    placeholder="08..."
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Sales Divisi AB3
                  </label>
                  <input
                    value={storeForm.salesAB3Name}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, salesAB3Name: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    WA Sales AB3
                  </label>
                  <input
                    type="tel"
                    value={storeForm.salesAB3Phone}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, salesAB3Phone: e.target.value })
                    }
                    placeholder="08..."
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Catatan Toko
                </label>
                <textarea
                  rows={2}
                  value={storeForm.notes}
                  onChange={(e) => setStoreForm({ ...storeForm, notes: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-teal-600 text-white rounded-xl font-semibold text-sm hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Toko'}
              </button>
            </form>
          </div>
        </div>
      )}

      {visitModalStore && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl">
            <div className="sticky top-0 bg-white flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <div>
                <h3 className="font-bold text-slate-900">Kunjungan & Rekapan Order</h3>
                <p className="text-xs text-slate-500">{visitModalStore.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setVisitModalStore(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveVisitAndOrder} className="p-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Catatan Kunjungan
                </label>
                <textarea
                  rows={2}
                  value={visitNotes}
                  onChange={(e) => setVisitNotes(e.target.value)}
                  placeholder="Kondisi display, rak, stok kosong..."
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600 mb-1">
                  <Camera className="w-4 h-4 text-teal-600" />
                  Foto Kunjungan / Display (Opsional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => setVisitPhoto(e.target.files?.[0] || null)}
                  className="w-full text-xs border border-slate-300 rounded-xl p-2"
                />
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Rekapan Order ke Sales (Opsional)
                  </span>
                  <button
                    type="button"
                    onClick={addOrderRow}
                    disabled={products.length === 0}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Item
                  </button>
                </div>

                {orderItems.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-1.5 items-end bg-slate-50 p-2 rounded-xl"
                  >
                    <div className="col-span-6">
                      <label className="block text-[10px] text-slate-500">Barang</label>
                      <select
                        value={row.productId}
                        onChange={(e) => updateOrderRow(idx, { productId: e.target.value })}
                        className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[10px] text-slate-500">Pack</label>
                      <input
                        type="number"
                        min={0}
                        value={row.qtyPack}
                        onChange={(e) =>
                          updateOrderRow(idx, { qtyPack: Number(e.target.value) })
                        }
                        className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[10px] text-slate-500">Pcs</label>
                      <input
                        type="number"
                        min={0}
                        value={row.qtyPcs}
                        onChange={(e) =>
                          updateOrderRow(idx, { qtyPcs: Number(e.target.value) })
                        }
                        className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setOrderItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="col-span-2 py-1.5 text-rose-500 flex justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                {orderItems.length > 0 && (
                  <input
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="Catatan order untuk sales..."
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs"
                  />
                )}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-teal-600 text-white rounded-xl font-semibold text-sm hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Kunjungan'}
              </button>
            </form>
          </div>
        </div>
      )}

      {waLinksModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Kirim Rekapan Order via WA</h3>
              <button
                type="button"
                onClick={() => setWaLinksModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <pre className="text-[11px] bg-slate-50 border border-slate-200 rounded-xl p-3 whitespace-pre-wrap max-h-48 overflow-y-auto">
              {waLinksModal.message}
            </pre>
            <div className="space-y-2">
              {waLinksModal.recipients.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Belum ada nomor WA tersimpan pada toko/profil ini.
                </p>
              ) : (
                waLinksModal.recipients.map((rec) => (
                  <a
                    key={rec.id}
                    href={buildWaUrl(rec.phone, waLinksModal.message)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                  >
                    <span>
                      {rec.role}: {rec.name}
                    </span>
                    <MessageCircle className="w-4 h-4" />
                  </a>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
