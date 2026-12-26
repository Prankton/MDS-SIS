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
  ScanBarcode,
  Search,
  X,
  Package,
} from 'lucide-react';
import { db, commitWrite, deleteField, serverTimestamp } from '../firebase.js';
import {
  normalizePcsPerPack,
  syncSellingPrices,
  syncCostPrices,
  calcMargin,
  formatIDR,
  formatPackPcs,
  toSafeNumber,
} from '../utils/unitConversion.js';
import BarcodeScannerModal from '../components/BarcodeScannerModal.jsx';

const emptyProduct = {
  name: '',
  brand: '',
  division: 'AB2',
  barcode: '',
  pcsPerPack: 1,
  costPricePack: '',
  costPricePcs: '',
  sellingPricePack: '',
  sellingPricePcs: '',
  stockPcs: 0,
  active: true,
};

export default function ProductsPage({ user, products }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyProduct);
  const [saving, setSaving] = useState(false);
  const [scannerTarget, setScannerTarget] = useState(null);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products
      .filter(
        (p) =>
          !q ||
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.brand || '').toLowerCase().includes(q) ||
          String(p.barcode || '').toLowerCase().includes(q)
      )
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [products, searchTerm]);

  const liveMargin = useMemo(
    () =>
      calcMargin({
        sellingPricePack: form.sellingPricePack,
        sellingPricePcs: form.sellingPricePcs,
        costPricePack: form.costPricePack,
        costPricePcs: form.costPricePcs,
        pcsPerPack: form.pcsPerPack,
      }),
    [form]
  );

  function openAdd() {
    setEditing(null);
    setForm(emptyProduct);
    setModalOpen(true);
  }

  function openEdit(product) {
    setEditing(product);
    setForm({
      name: product.name || '',
      brand: product.brand || '',
      division: product.division || 'AB2',
      barcode: product.barcode || '',
      pcsPerPack: normalizePcsPerPack(product.pcsPerPack),
      costPricePack: product.costPricePack ?? '',
      costPricePcs: product.costPricePcs ?? '',
      sellingPricePack: product.sellingPricePack ?? '',
      sellingPricePcs: product.sellingPricePcs ?? '',
      stockPcs: toSafeNumber(product.stockPcs),
      active: product.active !== false,
    });
    setModalOpen(true);
  }

  function handlePcsPerPackChange(val) {
    const ppp = normalizePcsPerPack(val);
    setForm((prev) => {
      const nextCost =
        prev.costPricePack !== ''
          ? syncCostPrices({
              field: 'costPricePack',
              value: prev.costPricePack,
              pcsPerPack: ppp,
            })
          : prev.costPricePcs !== ''
          ? syncCostPrices({
              field: 'costPricePcs',
              value: prev.costPricePcs,
              pcsPerPack: ppp,
            })
          : { costPricePack: '', costPricePcs: '' };

      const nextSell =
        prev.sellingPricePack !== ''
          ? syncSellingPrices({
              field: 'sellingPricePack',
              value: prev.sellingPricePack,
              pcsPerPack: ppp,
            })
          : prev.sellingPricePcs !== ''
          ? syncSellingPrices({
              field: 'sellingPricePcs',
              value: prev.sellingPricePcs,
              pcsPerPack: ppp,
            })
          : { sellingPricePack: '', sellingPricePcs: '' };

      return { ...prev, pcsPerPack: ppp, ...nextCost, ...nextSell };
    });
  }

  function handleSellingChange(field, value) {
    if (value === '') {
      setForm((prev) => ({
        ...prev,
        sellingPricePack: '',
        sellingPricePcs: '',
      }));
      return;
    }
    const synced = syncSellingPrices({
      field,
      value,
      pcsPerPack: form.pcsPerPack,
    });
    setForm((prev) => ({
      ...prev,
      sellingPricePack:
        field === 'sellingPricePack' ? value : synced.sellingPricePack,
      sellingPricePcs:
        field === 'sellingPricePcs' ? value : synced.sellingPricePcs,
    }));
  }

  function handleCostChange(field, value) {
    if (value === '') {
      setForm((prev) => ({
        ...prev,
        costPricePack: '',
        costPricePcs: '',
      }));
      return;
    }
    const synced = syncCostPrices({
      field,
      value,
      pcsPerPack: form.pcsPerPack,
    });
    setForm((prev) => ({
      ...prev,
      costPricePack: field === 'costPricePack' ? value : synced.costPricePack,
      costPricePcs: field === 'costPricePcs' ? value : synced.costPricePcs,
    }));
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const ppp = normalizePcsPerPack(form.pcsPerPack);
      const costSynced = syncCostPrices({
        field: form.costPricePack !== '' ? 'costPricePack' : 'costPricePcs',
        value: form.costPricePack !== '' ? form.costPricePack : form.costPricePcs,
        pcsPerPack: ppp,
      });
      const sellSynced = syncSellingPrices({
        field:
          form.sellingPricePack !== '' ? 'sellingPricePack' : 'sellingPricePcs',
        value:
          form.sellingPricePack !== ''
            ? form.sellingPricePack
            : form.sellingPricePcs,
        pcsPerPack: ppp,
      });

      const payload = {
        name: form.name.trim(),
        brand: form.brand.trim(),
        division: form.division,
        barcode: form.barcode.trim(),
        pcsPerPack: ppp,
        costPricePack: costSynced.costPricePack,
        costPricePcs: costSynced.costPricePcs,
        sellingPricePack: sellSynced.sellingPricePack,
        sellingPricePcs: sellSynced.sellingPricePcs,
        stockPcs: Math.max(0, Math.round(toSafeNumber(form.stockPcs))),
        active: Boolean(form.active),
        updatedAt: serverTimestamp(),
      };

      if (editing) {
        await commitWrite(
          updateDoc(doc(db, 'products', editing.id), {
            ...payload,
            sku: deleteField(),
          })
        );
      } else {
        await commitWrite(
          addDoc(collection(db, 'products'), {
            ...payload,
            ownerId: user.uid,
            createdAt: serverTimestamp(),
          })
        );
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(product) {
    if (!window.confirm(`Hapus barang "${product.name}"?`)) return;
    await commitWrite(deleteDoc(doc(db, 'products', product.id)));
  }

  function handleBarcodeDetected(code) {
    if (scannerTarget === 'search') {
      setSearchTerm(code);
    } else if (scannerTarget === 'form') {
      setForm((prev) => ({ ...prev, barcode: code }));
    }
    setScannerTarget(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Master Barang</h2>
          <p className="text-xs text-slate-500">
            {products.length} item · Harga jual Pack & Pcs otomatis
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-600 text-white rounded-xl text-sm font-semibold hover:bg-teal-700"
        >
          <Plus className="w-4 h-4" />
          Barang
        </button>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama, brand, atau barcode..."
            className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
        <button
          type="button"
          onClick={() => setScannerTarget('search')}
          className="px-3 bg-white border border-slate-200 rounded-xl text-teal-700 hover:bg-teal-50"
          title="Scan barcode cari"
        >
          <ScanBarcode className="w-5 h-5" />
        </button>
      </div>

      <div className="space-y-3">
        {filteredProducts.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center text-sm text-slate-500">
            Belum ada barang yang cocok.
          </div>
        ) : (
          filteredProducts.map((product) => {
            const margin = calcMargin(product);
            return (
              <div
                key={product.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 rounded-xl bg-teal-50 text-teal-600 mt-0.5">
                      <Package className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900">{product.name}</h3>
                      <p className="text-xs text-slate-500">
                        {product.brand || '-'} · Divisi {product.division || '-'} · 1 Pack ={' '}
                        {product.pcsPerPack || 1} Pcs
                      </p>
                      {product.barcode && (
                        <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                          Barcode: {product.barcode}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(product)}
                      className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(product)}
                      className="p-2 rounded-lg text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-slate-50 rounded-xl p-2.5">
                  <div>
                    <p className="text-[10px] text-slate-500">Modal Pack / Pcs</p>
                    <p className="font-semibold text-slate-700">
                      {formatIDR(product.costPricePack)} / {formatIDR(product.costPricePcs)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500">Jual Pack / Pcs</p>
                    <p className="font-semibold text-teal-700">
                      {formatIDR(product.sellingPricePack)} /{' '}
                      {formatIDR(product.sellingPricePcs)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500">Margin / Pack</p>
                    <p
                      className={`font-semibold ${
                        margin.profitPack >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {formatIDR(margin.profitPack)} ({margin.marginPercentPack}%)
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500">Stok</p>
                    <p className="font-semibold text-slate-800">
                      {formatPackPcs(product.stockPcs || 0, product.pcsPerPack || 1)}
                    </p>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl">
            <div className="sticky top-0 bg-white flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">
                {editing ? 'Edit Barang' : 'Tambah Barang Baru'}
              </h3>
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
                  Nama Barang *
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Brand
                  </label>
                  <input
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Divisi
                  </label>
                  <select
                    value={form.division}
                    onChange={(e) => setForm({ ...form, division: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
                  >
                    <option value="AB2">AB2</option>
                    <option value="AB3">AB3</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Barcode
                </label>
                <div className="flex gap-2">
                  <input
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    placeholder="899xxxxxxxxxx"
                    className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('form')}
                    className="px-3 bg-teal-50 text-teal-700 border border-teal-200 rounded-xl"
                  >
                    <ScanBarcode className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Isi per Pack (Pcs) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.pcsPerPack}
                    onChange={(e) => handlePcsPerPackChange(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Stok (Total Pcs)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.stockPcs}
                    onChange={(e) => setForm({ ...form, stockPcs: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Harga Modal / Pack
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.costPricePack}
                    onChange={(e) => handleCostChange('costPricePack', e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Harga Modal / Pcs
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.costPricePcs}
                    onChange={(e) => handleCostChange('costPricePcs', e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Harga Jual / Pack
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.sellingPricePack}
                    onChange={(e) => handleSellingChange('sellingPricePack', e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Harga Jual / Pcs
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.sellingPricePcs}
                    onChange={(e) => handleSellingChange('sellingPricePcs', e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-600">Estimasi Laba / Margin:</span>
                <span
                  className={`font-bold ${
                    liveMargin.profitPack >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {formatIDR(liveMargin.profitPack)}/Pack · {formatIDR(liveMargin.profitPcs)}
                  /Pcs ({liveMargin.marginPercentPack}%)
                </span>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-teal-600 text-white rounded-xl font-semibold text-sm hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Barang'}
              </button>
            </form>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={Boolean(scannerTarget)}
        onClose={() => setScannerTarget(null)}
        onDetected={handleBarcodeDetected}
      />
    </div>
  );
}
