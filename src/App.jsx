import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  LayoutDashboard,
  Store,
  Package,
  AlertTriangle,
  ShoppingBag,
  LogOut,
  WifiOff,
} from 'lucide-react';
import { auth, db, isFirebaseConfigured } from './firebase.js';
import {
  countQueuedMedia,
  MEDIA_QUEUE_EVENT,
} from './utils/offlineMediaQueue.js';
import { flushMediaQueue } from './utils/storageAdapter.js';
import AuthGate from './components/AuthGate.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import StoresPage from './pages/StoresPage.jsx';
import ProductsPage from './pages/ProductsPage.jsx';
import ExpiriesPage from './pages/ExpiriesPage.jsx';
import SalesPage from './pages/SalesPage.jsx';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Beranda', icon: LayoutDashboard },
  { id: 'stores', label: 'Toko', icon: Store },
  { id: 'products', label: 'Barang', icon: Package },
  { id: 'expiries', label: 'Expired', icon: AlertTriangle },
  { id: 'sales', label: 'Jual', icon: ShoppingBag },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingMediaCount, setPendingMediaCount] = useState(0);

  const [profile, setProfile] = useState(null);
  const [stores, setStores] = useState([]);
  const [products, setProducts] = useState([]);
  const [visits, setVisits] = useState([]);
  const [expiries, setExpiries] = useState([]);
  const [orders, setOrders] = useState([]);
  const [dailyLoads, setDailyLoads] = useState([]);
  const [salesTransactions, setSalesTransactions] = useState([]);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthLoading(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  const refreshQueueCount = useCallback(async (uid) => {
    if (!uid) {
      setPendingMediaCount(0);
      return;
    }
    const c = await countQueuedMedia(uid);
    setPendingMediaCount(c);
  }, []);

  const handleSyncMedia = useCallback(async () => {
    if (!user?.uid) return;
    await flushMediaQueue({ ownerId: user.uid });
    await refreshQueueCount(user.uid);
  }, [user, refreshQueueCount]);

  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      if (user?.uid) {
        flushMediaQueue({ ownerId: user.uid }).then(() =>
          refreshQueueCount(user.uid)
        );
      }
    }
    function handleOffline() {
      setIsOnline(false);
    }
    function handleQueueChange() {
      if (user?.uid) refreshQueueCount(user.uid);
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(MEDIA_QUEUE_EVENT, handleQueueChange);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(MEDIA_QUEUE_EVENT, handleQueueChange);
    };
  }, [user, refreshQueueCount]);

  useEffect(() => {
    if (!user?.uid || !db) {
      setProfile(null);
      setStores([]);
      setProducts([]);
      setVisits([]);
      setExpiries([]);
      setOrders([]);
      setDailyLoads([]);
      setSalesTransactions([]);
      setPendingMediaCount(0);
      return;
    }

    const uid = user.uid;
    refreshQueueCount(uid);
    if (navigator.onLine) {
      flushMediaQueue({ ownerId: uid }).then(() => refreshQueueCount(uid));
    }

    const onErr = (label) => (err) => {
      console.warn(`Snapshot error [${label}]:`, err?.message || err);
    };

    const unsubs = [
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => setProfile(snap.exists() ? snap.data() : null),
        onErr('users')
      ),
      onSnapshot(
        query(collection(db, 'stores'), where('ownerId', '==', uid)),
        (snap) => setStores(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onErr('stores')
      ),
      onSnapshot(
        query(collection(db, 'products'), where('ownerId', '==', uid)),
        (snap) => setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onErr('products')
      ),
      onSnapshot(
        query(collection(db, 'visits'), where('ownerId', '==', uid)),
        (snap) => setVisits(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onErr('visits')
      ),
      onSnapshot(
        query(collection(db, 'expired_batches'), where('ownerId', '==', uid)),
        (snap) => setExpiries(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onErr('expired_batches')
      ),
      onSnapshot(
        query(collection(db, 'orders'), where('ownerId', '==', uid)),
        (snap) => setOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onErr('orders')
      ),
      onSnapshot(
        query(collection(db, 'daily_loads'), where('ownerId', '==', uid)),
        (snap) => setDailyLoads(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onErr('daily_loads')
      ),
      onSnapshot(
        query(collection(db, 'sales_transactions'), where('ownerId', '==', uid)),
        (snap) =>
          setSalesTransactions(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        onErr('sales_transactions')
      ),
    ];

    return () => unsubs.forEach((fn) => fn());
  }, [user, refreshQueueCount]);

  function renderPage() {
    switch (activeTab) {
      case 'stores':
        return (
          <StoresPage
            user={user}
            profile={profile}
            stores={stores}
            products={products}
            visits={visits}
            orders={orders}
          />
        );
      case 'products':
        return <ProductsPage user={user} products={products} />;
      case 'expiries':
        return (
          <ExpiriesPage
            user={user}
            profile={profile}
            stores={stores}
            products={products}
            expiries={expiries}
          />
        );
      case 'sales':
        return (
          <SalesPage
            user={user}
            stores={stores}
            products={products}
            dailyLoads={dailyLoads}
            salesTransactions={salesTransactions}
          />
        );
      default:
        return (
          <DashboardPage
            user={user}
            profile={profile}
            stores={stores}
            products={products}
            visits={visits}
            expiries={expiries}
            salesTransactions={salesTransactions}
            pendingMediaCount={pendingMediaCount}
            isOnline={isOnline}
            onSyncMedia={handleSyncMedia}
            onNavigate={setActiveTab}
          />
        );
    }
  }

  return (
    <AuthGate user={user} loading={authLoading}>
      <div className="min-h-screen flex flex-col bg-slate-50 md:flex-row">
        <aside className="hidden md:flex md:flex-col md:w-60 bg-white border-r border-slate-200 p-4 shrink-0">
          <div className="mb-6">
            <h1 className="text-lg font-extrabold text-teal-700">MerchTrack</h1>
            <p className="text-[11px] text-slate-500">FMCG PWA v1.2</p>
          </div>
          <nav className="space-y-1 flex-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                    active
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="w-4 h-4" />
            Keluar
          </button>
        </aside>

        <div className="flex-1 flex flex-col min-w-0">
          <header className="md:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between">
            <div>
              <h1 className="text-base font-extrabold text-teal-700 leading-none">
                MerchTrack
              </h1>
              <span className="text-[10px] text-slate-400">FMCG PWA v1.2</span>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
              title="Keluar"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </header>

          {!isOnline && (
            <div className="bg-amber-500 text-white text-xs font-semibold px-4 py-1.5 flex items-center justify-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5" />
              Mode Offline — perubahan & foto masuk antrean sinkronisasi
            </div>
          )}

          <main className="flex-1 max-w-3xl w-full mx-auto p-4 pb-24 md:pb-6">
            {renderPage()}
          </main>

          <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 safe-pb">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center justify-center py-2 text-[10px] font-semibold ${
                    active ? 'text-teal-700' : 'text-slate-500'
                  }`}
                >
                  <Icon className="w-5 h-5 mb-0.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </AuthGate>
  );
}
