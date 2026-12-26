import { getDaysUntil, formatPackPcs } from './unitConversion.js';

export function normalizeWaPhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8')) {
    digits = `62${digits}`;
  }
  return digits;
}

export function buildWaUrl(phone, message) {
  const clean = normalizeWaPhone(phone);
  if (!clean) return '';
  return `https://wa.me/${clean}?text=${encodeURIComponent(message || '')}`;
}

export function buildRecipientOptions({ store, profile }) {
  const options = [];

  if (profile?.phone) {
    options.push({
      id: 'self',
      role: 'Diri Sendiri',
      name: profile.displayName || 'Saya',
      phone: profile.phone,
    });
  }
  if (store?.picPhone) {
    options.push({
      id: 'pic',
      role: 'PIC / Kepala Toko',
      name: store.picName || 'PIC Toko',
      phone: store.picPhone,
    });
  }
  if (store?.salesAB2Phone) {
    options.push({
      id: 'ab2',
      role: 'Sales Divisi AB2',
      name: store.salesAB2Name || 'Sales AB2',
      phone: store.salesAB2Phone,
    });
  }
  if (store?.salesAB3Phone) {
    options.push({
      id: 'ab3',
      role: 'Sales Divisi AB3',
      name: store.salesAB3Name || 'Sales AB3',
      phone: store.salesAB3Phone,
    });
  }
  if (profile?.supervisorPhone) {
    options.push({
      id: 'supervisor',
      role: 'Supervisor',
      name: profile.supervisorName || 'Supervisor',
      phone: profile.supervisorPhone,
    });
  }

  return options;
}

export function buildExpiryWaMessage({ store, batches }) {
  const lines = [
    `*PENGINGAT EXPIRED H-14*`,
    `Toko: *${store?.name || '-'}*`,
    store?.address ? `Alamat: ${store.address}` : null,
    ``,
    `Daftar barang mendekati/lewat expired:`,
  ].filter(Boolean);

  batches.forEach((b, idx) => {
    const days = getDaysUntil(b.expiryDate);
    const label =
      days < 0
        ? `LEWAT ${Math.abs(days)} hari`
        : days === 0
        ? `HARI INI`
        : `H-${days}`;
    const qtyText = formatPackPcs(b.qtyPcs || 0, b.pcsPerPack || 1);
    lines.push(
      `${idx + 1}. ${b.productName || '-'} | ${qtyText} | ED: ${b.expiryDate} (${label})`
    );
    if (b.batchNote) {
      lines.push(`   Catatan: ${b.batchNote}`);
    }
    if (b.photoUrl) {
      lines.push(`   Foto: ${b.photoUrl}`);
    }
  });

  lines.push(``);
  lines.push(`Mohon tindak lanjut retur/diskon/display FEFO. Terima kasih.`);
  return lines.join('\n');
}

export function buildOrderRecapWaMessage({ store, visitDate, items, notes }) {
  const lines = [
    `*REKAPAN ORDER TOKO*`,
    `Toko: *${store?.name || '-'}*`,
    `Tanggal: ${visitDate}`,
    ``,
  ];

  items.forEach((it, idx) => {
    const qtyText = formatPackPcs(it.totalPcs || 0, it.pcsPerPack || 1);
    lines.push(`${idx + 1}. ${it.productName} - ${qtyText}`);
  });

  if (notes) {
    lines.push(``);
    lines.push(`Catatan: ${notes}`);
  }
  lines.push(``);
  lines.push(`Terima kasih.`);
  return lines.join('\n');
}

export async function triggerWebhook({ url, payload }) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return { ok: false, skipped: true };
  try {
    const res = await fetch(trimmed, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal kirim webhook' };
  }
}
