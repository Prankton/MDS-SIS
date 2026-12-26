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
  Trash2,
  ScanBarcode,
  CheckCircle2,
  Scale,
  Wallet,
  ShoppingBag,
  X,
} from 'lucide-react';
import { db, commitWrite, serverTimestamp } from '../firebase.js';
import {
  calcTransactionItemTotals,
  formatIDR,
  formatPackPcs,
  getLocalDateString,
  toSafeNumber,
  toTotalPcs,
} from '../utils/unitConversion.js';
import BarcodeScannerModal from '../components/BarcodeScannerModal.jsx';

export default function SalesPage({
  user,
  stores,
  products,
  dailyLoads,
  salesTransactions,
}) {
  const todayStr = getLocalDateString();
  const [activeTab, setActiveTab] = useState('transactions');
  const [channelFilter, setChannelFilter] = useState('all');

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txDate, setTxDate] = useState(todayStr);
  const [txChannel, setTxChannel] = useState('spreading');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('lunas');
  const [paidAmount, setPaidAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [txItems, setTxItems] = useState([]);
  const [txNotes, setTxNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [loadModalOpen, setLoadModalOpen] = useState(false);
  const [loadDate, setLoadDate] = useState(todayStr);
  const [loadChannel, setLoadChannel] = useState('spreading');
  const [loadItems, setLoadItems] = useState([]);
  const [loadNotes, setLoadNotes] = useState('');

  const filteredTx = useMemo(() => {
    return salesTransactions
      .filter((t) => channelFilter === 'all' || t.channel === channelFilter)
      .sort((a, b) => String(b.txDate || '').localeCompare(String(a.txDate || '')));
  }, [salesTransactions, channelFilter]);

  const txTotals = useMemo(() => {
    let totalRevenue = 0;
    let totalCost = 0;
    txItems.forEach((it) => {
      const calc = calcTransactionItemTotals(it);
      totalRevenue += calc.subtotal;
      totalCost += calc.totalCost;
    });
    return {
      totalRevenue,
      totalCost,
      totalProfit: totalRevenue - totalCost,
    };
  }, [txItems]);

  const financeSummary = useMemo(() => {
    const calcGroup = (rows) => {
      const revenue = rows.reduce((a, b) => a + toSafeNumber(b.totalRevenue), 0);
      const cost = rows.reduce((a, b) => a + toSafeNumber(b.totalCost), 0);
      const profit = revenue - cost;
      const collected = rows.reduce((a, b) => a + toSafeNumber(b.paidAmount), 0);
      const receivables = rows.reduce(
        (a, b) =>
          b.paymentStatus === 'tempo'
            ? a + Math.max(0, toSafeNumber(b.totalRevenue) - toSafeNumber(b.paidAmount))
            : a,
        0
      );
      const marginPct = revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0;
      return { revenue, cost, profit, collected, receivables, marginPct, count: rows.length };
    };

    const spreading = salesTransactions.filter((t) => t.channel === 'spreading');
    const pasar = salesTransactions.filter((t) => t.channel === 'pasar_sabtu');
    return {
      all: calcGroup(salesTransactions),
      spreading: calcGroup(spreading),
      pasar: calcGroup(pasar),
    };
  }, [salesTransactions]);

  function openNewTx() {
    setTxDate(todayStr);
    setTxChannel('spreading');
    setCustomerName('');
    setCustomerPhone('');
    setPaymentStatus('lunas');
    setPaidAmount('');
    setDueDate('');
    setTxNotes('');
    if (products.length > 0) {
      const p = products[0];
      setTxItems([
        {
          productId: p.id,
          productName: p.name,
          pcsPerPack: p.pcsPerPack || 1,
          qtyPack: 1,
          qtyPcs: 0,
          unitPricePcs: toSafeNumber(p.sellingPricePcs),
          unitCostPcs: toSafeNumber(p.costPricePcs),
        },
      ]);
    } else {
      setTxItems([]);
    }
    setTxModalOpen(true);
  }

  function addTxLine(product = products[0]) {
    if (!product) return;
    setTxItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id);
      if (idx >= 0) {
        return prev.map((row, i) =>
          i === idx ? { ...row, qtyPcs: toSafeNumber(row.qtyPcs) + 1 } : row
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          pcsPerPack: product.pcsPerPack || 1,
          qtyPack: 0,
          qtyPcs: 1,
          unitPricePcs: toSafeNumber(product.sellingPricePcs),
          unitCostPcs: toSafeNumber(product.costPricePcs),
        },
      ];
    });
  }

  function updateTxLine(idx, patch) {
    setTxItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (patch.productId) {
          const p = products.find((item) => item.id === patch.productId);
          return {
            ...row,
            productId: patch.productId,
            productName: p?.name || '',
            pcsPerPack: p?.pcsPerPack || 1,
            unitPricePcs: toSafeNumber(p?.sellingPricePcs),
            unitCostPcs: toSafeNumber(p?.costPricePcs),
          };
        }
        return { ...row, ...patch };
      })
    );
  }

  function handleBarcodeAdd(code) {
    const found = products.find(
      (p) => String(p.barcode || '').trim() === String(code).trim()
    );
    if (found) {
      addTxLine(found);
    } else {
      alert(`Produk dengan barcode "${code}" tidak ditemukan.`);
    }
  }

  async function handleSaveTx(e) {
    e.preventDefault();
    const cleanedItems = txItems
      .map((it) => {
        const calc = calcTransactionItemTotals(it);
        return {
          productId: it.productId,
          productName: it.productName,
          pcsPerPack: it.pcsPerPack || 1,
          qtyPack: toSafeNumber(it.qtyPack),
          qtyPcs: toSafeNumber(it.qtyPcs),
          totalPcs: calc.totalPcs,
          unitPricePcs: toSafeNumber(it.unitPricePcs),
          unitCostPcs: toSafeNumber(it.unitCostPcs),
          subtotal: calc.subtotal,
          totalCost: calc.totalCost,
          profit: calc.profit,
        };
      })
      .filter((it) => it.totalPcs > 0);

    if (cleanedItems.length === 0) return;

    const totalRevenue = cleanedItems.reduce((a, b) => a + b.subtotal, 0);
    const totalCost = cleanedItems.reduce((a, b) => a + b.totalCost, 0);
    const totalProfit = totalRevenue - totalCost;
    const finalPaid =
      paymentStatus === 'lunas'
        ? totalRevenue
        : Math.min(totalRevenue, Math.max(0, toSafeNumber(paidAmount)));

    setSaving(true);
    try {
      await commitWrite(
        addDoc(collection(db, 'sales_transactions'), {
          ownerId: user.uid,
          txDate,
          channel: txChannel,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          paymentStatus,
          paidAmount: finalPaid,
          dueDate: paymentStatus === 'tempo' ? dueDate : '',
          items: cleanedItems,
          totalRevenue,
          totalCost,
          totalProfit,
          notes: txNotes.trim(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      setTxModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleSettleTempo(tx) {
    await commitWrite(
      updateDoc(doc(db, 'sales_transactions', tx.id), {
        paymentStatus: 'lunas',
        paidAmount: toSafeNumber(tx.totalRevenue),
        updatedAt: serverTimestamp(),
      })
    );
  }

  async function handleDeleteTx(tx) {
    if (!window.confirm('Hapus transaksi penjualan ini?')) return;
    await commitWrite(deleteDoc(doc(db, 'sales_transactions', tx.id)));
  }

  function openNewLoad() {
    setLoadDate(todayStr);
    setLoadChannel('spreading');
    setLoadNotes('');
    setLoadItems(
      products.length > 0
        ? [
            {
              productId: products[0].id,
              productName: products[0].name,
              pcsPerPack: products[0].pcsPerPack || 1,
              loadedPack: 1,
              loadedPcs: 0,
              returnedPack: 0,
              returnedPcs: 0,
            },
          ]
        : []
    );
    setLoadModalOpen(true);
  }

  function addLoadRow() {
    const p = products[0];
    if (!p) return;
    setLoadItems((prev) => [
      ...prev,
      {
        productId: p.id,
        productName: p.name,
        pcsPerPack: p.pcsPerPack || 1,
        loadedPack: 1,
        loadedPcs: 0,
        returnedPack: 0,
        returnedPcs: 0,
      },
    ]);
  }

  function updateLoadRow(idx, patch) {
    setLoadItems((prev) =>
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

  async function handleSaveLoad(e) {
    e.preventDefault();
    const cleaned = loadItems
      .map((it) => {
        const loadedTotalPcs = toTotalPcs({
          packs: it.loadedPack,
          pcs: it.loadedPcs,
          pcsPerPack: it.pcsPerPack,
        });
        const returnedTotalPcs = toTotalPcs({
          packs: it.returnedPack,
          pcs: it.returnedPcs,
          pcsPerPack: it.pcsPerPack,
        });
        return {
          productId: it.productId,
          productName: it.productName,
          pcsPerPack: it.pcsPerPack || 1,
          loadedTotalPcs,
          returnedTotalPcs,
        };
      })
      .filter((it) => it.loadedTotalPcs > 0);

    if (cleaned.length === 0) return;

    setSaving(true);
    try {
      await commitWrite(
        addDoc(collection(db, 'daily_loads'), {
          ownerId: user.uid,
          loadDate,
          channel: loadChannel,
          items: cleaned,
          notes: loadNotes.trim(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      setLoadModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteLoad(load) {
    if (!window.confirm('Hapus data muatan ini?')) return;
    await commitWrite(deleteDoc(doc(db, 'daily_loads', load.id)));
  }

  function getSoldPcsForLoad(loadDateStr, channel, productId) {
    return salesTransactions
      .filter((t) => t.txDate === loadDateStr && t.channel === channel)
      .reduce((acc, tx) => {
        const match = (tx.items || []).filter((i) => i.productId === productId);
        return acc + match.reduce((s, m) => s + toSafeNumber(m.totalPcs), 0);
      }, 0);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Spreading & Pasar Sabtu
          </h2>
          <p className="text-xs text-slate-500">
            Transaksi multi-produk, muatan harian, laba & tempo
          </p>
        </div>
        {activeTab === 'loads' ? (
          <button
            type="button"
            onClick={openNewLoad}
            disabled={products.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-600 text-white rounded-xl text-sm font-semibold hover:bg-teal-700 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Muatan
          </button>
        ) : (
          <button
            type="button"
            onClick={openNewTx}
            disabled={products.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-600 text-white rounded-xl text-sm font-semibold hover:bg-teal-700 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Transaksi
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl">
        {[
          { id: 'transactions', label: 'Transaksi', icon: ShoppingBag },
          { id: 'loads', label: 'Rekonsiliasi', icon: Scale },
          { id: 'finance', label: 'Keuangan', icon: Wallet },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition ${
                activeTab === t.id
                  ? 'bg-white text-teal-700 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'transactions' && (
        <>
          <div className="flex gap-2">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'spreading', label: 'Spreading' },
              { id: 'pasar_sabtu', label: 'Pasar Sabtu' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setChannelFilter(f.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                  channelFilter === f.id
                    ? 'bg-teal-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {filteredTx.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center text-sm text-slate-500">
                Belum ada transaksi tercatat.
              </div>
            ) : (
              filteredTx.map((tx) => {
                const sisa = Math.max(
                  0,
                  toSafeNumber(tx.totalRevenue) - toSafeNumber(tx.paidAmount)
                );
                return (
                  <div
                    key={tx.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm">
                            {tx.customerName || 'Pembeli Umum'}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 font-semibold">
                            {tx.channel === 'pasar_sabtu' ? 'Pasar Sabtu' : 'Spreading'}
                          </span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                              tx.paymentStatus === 'lunas'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {tx.paymentStatus === 'lunas' ? 'Lunas' : `Tempo`}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {tx.txDate}
                          {tx.dueDate ? ` · Jatuh tempo: ${tx.dueDate}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteTx(tx)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-1 text-xs text-slate-600 bg-slate-50 rounded-xl p-2.5">
                      {(tx.items || []).map((it, i) => (
                        <div key={i} className="flex justify-between gap-2">
                          <span className="truncate">
                            {it.productName} (
                            {formatPackPcs(it.totalPcs || 0, it.pcsPerPack || 1)})
                          </span>
                          <span className="font-medium shrink-0">
                            {formatIDR(it.subtotal)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <div className="space-x-3">
                        <span>
                          Omzet: <strong>{formatIDR(tx.totalRevenue)}</strong>
                        </span>
                        <span className="text-emerald-700">
                          Laba: <strong>{formatIDR(tx.totalProfit)}</strong>
                        </span>
                      </div>
                      {tx.paymentStatus === 'tempo' && sisa > 0 && (
                        <button
                          type="button"
                          onClick={() => handleSettleTempo(tx)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[11px] font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Lunasi ({formatIDR(sisa)})
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {activeTab === 'loads' && (
        <div className="space-y-3">
          {dailyLoads.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center text-sm text-slate-500">
              Belum ada muatan harian. Klik tombol <strong>+ Muatan</strong> untuk mulai rekonsiliasi stok.
            </div>
          ) : (
            dailyLoads
              .slice()
              .sort((a, b) => String(b.loadDate || '').localeCompare(String(a.loadDate || '')))
              .map((load) => (
                <div
                  key={load.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-bold text-slate-900 text-sm">
                        {load.loadDate} ·{' '}
                        {load.channel === 'pasar_sabtu' ? 'Pasar Sabtu' : 'Spreading'}
                      </p>
                      {load.notes && (
                        <p className="text-xs text-slate-500">{load.notes}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteLoad(load)}
                      className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2">
                    {(load.items || []).map((it, idx) => {
                      const soldPcs = getSoldPcsForLoad(
                        load.loadDate,
                        load.channel,
                        it.productId
                      );
                      const expectedReturn =
                        toSafeNumber(it.loadedTotalPcs) - soldPcs;
                      const diff = toSafeNumber(it.returnedTotalPcs) - expectedReturn;
                      return (
                        <div
                          key={idx}
                          className="bg-slate-50 rounded-xl p-2.5 text-xs space-y-1"
                        >
                          <div className="flex justify-between font-semibold text-slate-800">
                            <span>{it.productName}</span>
                            <span
                              className={
                                diff === 0
                                  ? 'text-emerald-700'
                                  : diff < 0
                                  ? 'text-rose-600'
                                  : 'text-amber-700'
                              }
                            >
                              {diff === 0
                                ? 'Pas'
                                : diff < 0
                                ? `Kurang ${Math.abs(diff)} Pcs`
                                : `Lebih ${diff} Pcs`}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1 text-[11px] text-slate-600">
                            <span>
                              Muat: {formatPackPcs(it.loadedTotalPcs, it.pcsPerPack)}
                            </span>
                            <span>
                              Terjual: {formatPackPcs(soldPcs, it.pcsPerPack)}
                            </span>
                            <span>
                              Kembali: {formatPackPcs(it.returnedTotalPcs, it.pcsPerPack)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
          )}
        </div>
      )}

      {activeTab === 'finance' && (
        <div className="space-y-3">
          {[
            { label: 'Gabungan (Spreading + Pasar Sabtu)', data: financeSummary.all },
            { label: 'Spreading', data: financeSummary.spreading },
            { label: 'Pasar Sabtu', data: financeSummary.pasar },
          ].map((section) => (
            <div
              key={section.label}
              className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-900">{section.label}</h3>
                <span className="text-[11px] text-slate-500">
                  {section.data.count} transaksi
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <p className="text-slate-500">Modal</p>
                  <p className="font-bold text-slate-900">
                    {formatIDR(section.data.cost)}
                  </p>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl">
                  <p className="text-slate-500">Omzet</p>
                  <p className="font-bold text-teal-700">
                    {formatIDR(section.data.revenue)}
                  </p>
                </div>
                <div className="bg-emerald-50 p-2.5 rounded-xl">
                  <p className="text-emerald-700">Laba ({section.data.marginPct}%)</p>
                  <p className="font-bold text-emerald-800">
                    {formatIDR(section.data.profit)}
                  </p>
                </div>
                <div className="bg-amber-50 p-2.5 rounded-xl">
                  <p className="text-amber-700">Piutang Tempo</p>
                  <p className="font-bold text-amber-900">
                    {formatIDR(section.data.receivables)}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {txModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl">
            <div className="sticky top-0 bg-white flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">Transaksi Penjualan Baru</h3>
              <button
                type="button"
                onClick={() => setTxModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveTx} className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Kanal
                  </label>
                  <select
                    value={txChannel}
                    onChange={(e) => setTxChannel(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
                  >
                    <option value="spreading">Spreading</option>
                    <option value="pasar_sabtu">Pasar Sabtu</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nama Pembeli / Warung
                  </label>
                  <input
                    list="store-suggestions"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Umum / nama toko"
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                  <datalist id="store-suggestions">
                    {stores.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    No. WA Pembeli
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="08..."
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-2 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Daftar Barang
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setScannerOpen(true)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-lg"
                    >
                      <ScanBarcode className="w-3.5 h-3.5" />
                      Scan
                    </button>
                    <button
                      type="button"
                      onClick={() => addTxLine()}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-600"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Baris
                    </button>
                  </div>
                </div>

                {txItems.map((row, idx) => {
                  const calc = calcTransactionItemTotals(row);
                  return (
                    <div
                      key={idx}
                      className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2"
                    >
                      <div className="flex gap-2">
                        <select
                          value={row.productId}
                          onChange={(e) =>
                            updateTxLine(idx, { productId: e.target.value })
                          }
                          className="flex-1 border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setTxItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-500 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <div>
                          <label className="block text-[10px] text-slate-500">Pack</label>
                          <input
                            type="number"
                            min={0}
                            value={row.qtyPack}
                            onChange={(e) =>
                              updateTxLine(idx, { qtyPack: e.target.value })
                            }
                            className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500">Pcs</label>
                          <input
                            type="number"
                            min={0}
                            value={row.qtyPcs}
                            onChange={(e) =>
                              updateTxLine(idx, { qtyPcs: e.target.value })
                            }
                            className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500">
                            Harga / Pcs
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={row.unitPricePcs}
                            onChange={(e) =>
                              updateTxLine(idx, { unitPricePcs: e.target.value })
                            }
                            className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex justify-between text-[11px] text-slate-600">
                        <span>Total: {calc.totalPcs} Pcs</span>
                        <span>
                          Subtotal: <strong>{formatIDR(calc.subtotal)}</strong>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="bg-teal-50 border border-teal-200 rounded-xl p-3 flex justify-between text-xs">
                <div>
                  <p className="text-teal-700">Omzet: {formatIDR(txTotals.totalRevenue)}</p>
                  <p className="text-slate-600">Modal: {formatIDR(txTotals.totalCost)}</p>
                </div>
                <div className="text-right">
                  <p className="text-emerald-700 font-bold text-sm">
                    Laba {formatIDR(txTotals.totalProfit)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Pembayaran
                  </label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
                  >
                    <option value="lunas">Lunas</option>
                    <option value="tempo">Tempo / Piutang</option>
                  </select>
                </div>
                {paymentStatus === 'tempo' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      DP / Dibayar
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value)}
                      placeholder="0"
                      className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                )}
              </div>

              {paymentStatus === 'tempo' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Jatuh Tempo
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              )}

              <input
                value={txNotes}
                onChange={(e) => setTxNotes(e.target.value)}
                placeholder="Catatan transaksi (opsional)..."
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
              />

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-teal-600 text-white rounded-xl font-semibold text-sm hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Transaksi'}
              </button>
            </form>
          </div>
        </div>
      )}

      {loadModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl">
            <div className="sticky top-0 bg-white flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">Input Muatan & Sisa Harian</h3>
              <button
                type="button"
                onClick={() => setLoadModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveLoad} className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    required
                    value={loadDate}
                    onChange={(e) => setLoadDate(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Kanal
                  </label>
                  <select
                    value={loadChannel}
                    onChange={(e) => setLoadChannel(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
                  >
                    <option value="spreading">Spreading</option>
                    <option value="pasar_sabtu">Pasar Sabtu</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-700">Barang Muatan</span>
                  <button
                    type="button"
                    onClick={addLoadRow}
                    className="text-xs font-semibold text-teal-600"
                  >
                    + Tambah Baris
                  </button>
                </div>
                {loadItems.map((row, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2"
                  >
                    <div className="flex gap-2">
                      <select
                        value={row.productId}
                        onChange={(e) =>
                          updateLoadRow(idx, { productId: e.target.value })
                        }
                        className="flex-1 border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setLoadItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-rose-500 p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      <div>
                        <label className="block text-[10px] text-slate-500">Muat Pack</label>
                        <input
                          type="number"
                          min={0}
                          value={row.loadedPack}
                          onChange={(e) =>
                            updateLoadRow(idx, { loadedPack: e.target.value })
                          }
                          className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Muat Pcs</label>
                        <input
                          type="number"
                          min={0}
                          value={row.loadedPcs}
                          onChange={(e) =>
                            updateLoadRow(idx, { loadedPcs: e.target.value })
                          }
                          className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Sisa Pack</label>
                        <input
                          type="number"
                          min={0}
                          value={row.returnedPack}
                          onChange={(e) =>
                            updateLoadRow(idx, { returnedPack: e.target.value })
                          }
                          className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Sisa Pcs</label>
                        <input
                          type="number"
                          min={0}
                          value={row.returnedPcs}
                          onChange={(e) =>
                            updateLoadRow(idx, { returnedPcs: e.target.value })
                          }
                          className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <input
                value={loadNotes}
                onChange={(e) => setLoadNotes(e.target.value)}
                placeholder="Catatan muatan/rekonsiliasi..."
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
              />

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-teal-600 text-white rounded-xl font-semibold text-sm hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan Rekonsiliasi'}
              </button>
            </form>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeAdd}
      />
    </div>
  );
}
