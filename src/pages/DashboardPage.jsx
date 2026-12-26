import React, { useMemo, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import {
  Store,
  AlertTriangle,
  Wallet,
  CloudUpload,
  RefreshCw,
  Settings,
  X,
  TrendingUp,
  CheckCircle2,
} from 'lucide-react';
import { db, commitWrite, serverTimestamp } from '../firebase.js';
import {
  formatIDR,
  getDaysUntil,
  getIndonesianDayName,
  getLocalDateString,
  toSafeNumber,
} from '../utils/unitConversion.js';

export default function DashboardPage({
  user,
  profile,
  stores,
  products,
  visits,
  expiries,
  salesTransactions,
  pendingMediaCount,
  isOnline,
  onSyncMedia,
  onNavigate,
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [form, setForm] = useState({
    displayName: '',
    phone: '',
    supervisorName: '',
    supervisorPhone: '',
    webhookUrl: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);

  const todayStr = getLocalDateString();
  const todayDayName = getIndonesianDayName();
  const currentMonthPrefix = todayStr.slice(0, 7);

  const stats = useMemo(() => {
    const scheduledToday = stores.filter((s) =>
      Array.isArray(s.visitDays) ? s.visitDays.includes(todayDayName) : false
    );
    const visitedTodayStoreIds = new Set(
      visits.filter((v) => v.visitDate === todayStr).map((v) => v.storeId)
    );
    const visitedScheduledCount = scheduledToday.filter((s) =>
      visitedTodayStoreIds.has(s.id)
    ).length;

    const h14Active = expiries.filter(
      (b) => b.status !== 'resolved' && getDaysUntil(b.expiryDate) <= 14
    );
    const alreadyExpired = h14Active.filter((b) => getDaysUntil(b.expiryDate) <= 0);

    const monthSales = salesTransactions.filter((tx) =>
      String(tx.txDate || '').startsWith(currentMonthPrefix)
    );
    const monthRevenue = monthSales.reduce((a, b) => a + toSafeNumber(b.totalRevenue), 0);
    const monthCost = monthSales.reduce((a, b) => a + toSafeNumber(b.totalCost), 0);
    const monthProfit = monthRevenue - monthCost;
    const totalReceivables = salesTransactions.reduce((a, tx) => {
      if (tx.paymentStatus !== 'tempo') return a;
      return a + Math.max(0, toSafeNumber(tx.totalRevenue) - toSafeNumber(tx.paidAmount));
    }, 0);

    return {
      scheduledToday,
      visitedTodayStoreIds,
      visitedScheduledCount,
      h14Active,
      alreadyExpired,
      monthRevenue,
      monthCost,
      monthProfit,
      totalReceivables,
    };
  }, [stores, visits, expiries, salesTransactions, todayStr, todayDayName, currentMonthPrefix]);

  function openSettings() {
    setForm({
      displayName: profile?.displayName || user?.displayName || '',
      phone: profile?.phone || '',
      supervisorName: profile?.supervisorName || '',
      supervisorPhone: profile?.supervisorPhone || '',
      webhookUrl: profile?.webhookUrl || '',
    });
    setSettingsOpen(true);
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await commitWrite(
        setDoc(
          doc(db, 'users', user.uid),
          {
            uid: user.uid,
            email: user.email || '',
            displayName: form.displayName.trim(),
            phone: form.phone.trim(),
            supervisorName: form.supervisorName.trim(),
            supervisorPhone: form.supervisorPhone.trim(),
            webhookUrl: form.webhookUrl.trim(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        )
      );
      setSettingsOpen(false);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleManualSync() {
    setSyncing(true);
    try {
      await onSyncMedia();
    } finally {
      setSyncing(false);
    }
  }

  const targetCount = stats.scheduledToday.length || 6;
  const progressPct = Math.min(
    100,
    Math.round((stats.visitedScheduledCount / Math.max(1, targetCount)) * 100)
  );

  return (
    <div className="space-y-4">
      <div className="bg-gradient-to-br from-teal-700 to-teal-900 text-white rounded-2xl p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-teal-100">
              {todayDayName}, {todayStr}
            </p>
            <h2 className="text-xl font-bold mt-0.5">
              Halo, {profile?.displayName || user?.displayName || 'Merchandiser'}
            </h2>
            <p className="text-xs text-teal-100 mt-1">
              {stores.length} toko terdaftar · {products.length} produk aktif
            </p>
          </div>
          <button
            type="button"
            onClick={openSettings}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition"
            title="Pengaturan Profil & WA"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span>Kunjungan Hari Ini ({todayDayName})</span>
            <span className="font-semibold">
              {stats.visitedScheduledCount} / {stats.scheduledToday.length || 6} Toko
            </span>
          </div>
          <div className="w-full h-2.5 bg-white/20 rounded-full overflow-hidden">
            <div
              className="h-full bg-teal-300 rounded-full transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {pendingMediaCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CloudUpload className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-amber-900">
                {pendingMediaCount} foto menunggu sinkronisasi
              </p>
              <p className="text-xs text-amber-700">
                {isOnline ? 'Koneksi aktif, siap diunggah.' : 'Perangkat sedang offline.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!isOnline || syncing}
            onClick={handleManualSync}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 text-white text-xs font-semibold rounded-xl disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Sync
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('expiries')}
          className="text-left bg-white border border-slate-200 rounded-2xl p-4 hover:border-teal-300 transition"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="p-2 rounded-xl bg-rose-50 text-rose-600">
              <AlertTriangle className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-medium text-rose-600">
              {stats.alreadyExpired.length} ED
            </span>
          </div>
          <p className="text-2xl font-bold text-slate-900">{stats.h14Active.length}</p>
          <p className="text-xs text-slate-500 mt-0.5">Batch Expired H-14</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('stores')}
          className="text-left bg-white border border-slate-200 rounded-2xl p-4 hover:border-teal-300 transition"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="p-2 rounded-xl bg-teal-50 text-teal-600">
              <Store className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-medium text-teal-700">{todayDayName}</span>
          </div>
          <p className="text-2xl font-bold text-slate-900">{stats.scheduledToday.length}</p>
          <p className="text-xs text-slate-500 mt-0.5">Jadwal Toko Hari Ini</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sales')}
          className="text-left bg-white border border-slate-200 rounded-2xl p-4 hover:border-teal-300 transition"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <TrendingUp className="w-4 h-4" />
            </span>
            <span className="text-[11px] text-slate-400">Bulan Ini</span>
          </div>
          <p className="text-lg font-bold text-slate-900">{formatIDR(stats.monthProfit)}</p>
          <p className="text-xs text-slate-500 mt-0.5">Laba Spreading/Pasar</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sales')}
          className="text-left bg-white border border-slate-200 rounded-2xl p-4 hover:border-teal-300 transition"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Wallet className="w-4 h-4" />
            </span>
            <span className="text-[11px] text-slate-400">Tempo</span>
          </div>
          <p className="text-lg font-bold text-slate-900">
            {formatIDR(stats.totalReceivables)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Total Piutang</p>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-900">
            Rute Kunjungan {todayDayName}
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('stores')}
            className="text-xs font-semibold text-teal-600 hover:underline"
          >
            Kelola Toko
          </button>
        </div>

        {stats.scheduledToday.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Belum ada jadwal toko untuk hari {todayDayName}. Tambahkan hari kunjungan di menu Toko.
          </p>
        ) : (
          <div className="space-y-2">
            {stats.scheduledToday.map((store) => {
              const done = stats.visitedTodayStoreIds.has(store.id);
              return (
                <div
                  key={store.id}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{store.name}</p>
                    <p className="text-xs text-slate-500">{store.address || '-'}</p>
                  </div>
                  {done ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Selesai
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate('stores')}
                      className="px-2.5 py-1 rounded-full bg-teal-600 text-white text-[11px] font-semibold"
                    >
                      Kunjungi
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h3 className="font-bold text-slate-900">Profil & Pengaturan WA</h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveSettings} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nama Tampilan
                </label>
                <input
                  type="text"
                  value={form.displayName}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  No. WhatsApp Diri Sendiri
                </label>
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="08xxxxxxxxxx"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nama Supervisor
                  </label>
                  <input
                    type="text"
                    value={form.supervisorName}
                    onChange={(e) => setForm({ ...form, supervisorName: e.target.value })}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    No. WA Supervisor
                  </label>
                  <input
                    type="tel"
                    value={form.supervisorPhone}
                    onChange={(e) => setForm({ ...form, supervisorPhone: e.target.value })}
                    placeholder="08xxxxxxxxxx"
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Webhook / WA Gateway URL (Opsional)
                </label>
                <input
                  type="url"
                  value={form.webhookUrl}
                  onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="w-full py-2.5 bg-teal-600 text-white rounded-xl font-semibold text-sm hover:bg-teal-700 disabled:opacity-60"
              >
                {savingProfile ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
