export const DAYS_OF_WEEK = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

const ALL_INDONESIAN_DAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

export function toSafeNumber(value, fallback = 0) {
  if (value === '' || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function normalizePcsPerPack(pcsPerPack) {
  const parsed = Math.floor(toSafeNumber(pcsPerPack, 1));
  return parsed >= 1 ? parsed : 1;
}

export function calcPackFromPcs(pricePcs, pcsPerPack = 1) {
  const ppp = normalizePcsPerPack(pcsPerPack);
  return Math.round(Math.max(0, toSafeNumber(pricePcs)) * ppp);
}

export function calcPcsFromPack(pricePack, pcsPerPack = 1) {
  const ppp = normalizePcsPerPack(pcsPerPack);
  return Math.round((Math.max(0, toSafeNumber(pricePack)) / ppp) * 100) / 100;
}

export function syncSellingPrices({ field, value, pcsPerPack = 1 }) {
  const ppp = normalizePcsPerPack(pcsPerPack);
  const clean = Math.max(0, toSafeNumber(value));
  if (field === 'sellingPricePack') {
    return {
      sellingPricePack: Math.round(clean),
      sellingPricePcs: calcPcsFromPack(clean, ppp),
    };
  }
  return {
    sellingPricePack: calcPackFromPcs(clean, ppp),
    sellingPricePcs: Math.round(clean * 100) / 100,
  };
}

export function syncCostPrices({ field, value, pcsPerPack = 1 }) {
  const ppp = normalizePcsPerPack(pcsPerPack);
  const clean = Math.max(0, toSafeNumber(value));
  if (field === 'costPricePack') {
    return {
      costPricePack: Math.round(clean),
      costPricePcs: calcPcsFromPack(clean, ppp),
    };
  }
  return {
    costPricePack: calcPackFromPcs(clean, ppp),
    costPricePcs: Math.round(clean * 100) / 100,
  };
}

export function toTotalPcs({ packs = 0, pcs = 0, pcsPerPack = 1 }) {
  const ppp = normalizePcsPerPack(pcsPerPack);
  return Math.max(0, Math.round(toSafeNumber(packs) * ppp + toSafeNumber(pcs)));
}

export function fromTotalPcs(totalPcs, pcsPerPack = 1) {
  const ppp = normalizePcsPerPack(pcsPerPack);
  const safe = Math.max(0, Math.round(toSafeNumber(totalPcs)));
  return {
    packs: Math.floor(safe / ppp),
    pcs: safe % ppp,
    totalPcs: safe,
  };
}

export function formatPackPcs(totalPcs, pcsPerPack = 1) {
  const { packs, pcs } = fromTotalPcs(totalPcs, pcsPerPack);
  const parts = [];
  if (packs > 0) parts.push(`${packs} Pack`);
  if (pcs > 0 || parts.length === 0) parts.push(`${pcs} Pcs`);
  return parts.join(' ');
}

export function formatIDR(amount) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.round(toSafeNumber(amount)));
}

export function calcMargin({
  sellingPricePack = 0,
  sellingPricePcs = 0,
  costPricePack = 0,
  costPricePcs = 0,
  pcsPerPack = 1,
}) {
  const ppp = normalizePcsPerPack(pcsPerPack);
  const sellPack =
    toSafeNumber(sellingPricePack) > 0
      ? toSafeNumber(sellingPricePack)
      : calcPackFromPcs(sellingPricePcs, ppp);
  const sellPcs =
    toSafeNumber(sellingPricePcs) > 0
      ? toSafeNumber(sellingPricePcs)
      : calcPcsFromPack(sellPack, ppp);
  const costPack =
    toSafeNumber(costPricePack) > 0
      ? toSafeNumber(costPricePack)
      : calcPackFromPcs(costPricePcs, ppp);
  const costPcs =
    toSafeNumber(costPricePcs) > 0
      ? toSafeNumber(costPricePcs)
      : calcPcsFromPack(costPack, ppp);

  const profitPack = sellPack - costPack;
  const profitPcs = sellPcs - costPcs;
  const marginPercentPack = sellPack > 0 ? (profitPack / sellPack) * 100 : 0;
  const marginPercentPcs = sellPcs > 0 ? (profitPcs / sellPcs) * 100 : 0;

  return {
    profitPack: Math.round(profitPack),
    profitPcs: Math.round(profitPcs * 100) / 100,
    marginPercentPack: Math.round(marginPercentPack * 10) / 10,
    marginPercentPcs: Math.round(marginPercentPcs * 10) / 10,
  };
}

export function calcTransactionItemTotals({
  qtyPack = 0,
  qtyPcs = 0,
  pcsPerPack = 1,
  unitPricePcs = 0,
  unitCostPcs = 0,
}) {
  const totalPcs = toTotalPcs({ packs: qtyPack, pcs: qtyPcs, pcsPerPack });
  const subtotal = Math.round(totalPcs * Math.max(0, toSafeNumber(unitPricePcs)));
  const totalCost = Math.round(totalPcs * Math.max(0, toSafeNumber(unitCostPcs)));
  const profit = subtotal - totalCost;
  return { totalPcs, subtotal, totalCost, profit };
}

export function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDaysUntil(dateStr) {
  if (!dateStr) return 9999;
  const [y, m, d] = String(dateStr).split('-').map(Number);
  if (!y || !m || !d) return 9999;
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function getIndonesianDayName(date = new Date()) {
  return ALL_INDONESIAN_DAYS[date.getDay()];
}
