import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X, ScanBarcode, Keyboard } from 'lucide-react';

export default function BarcodeScannerModal({ open, onClose, onDetected }) {
  const rawId = useId();
  const containerId = `scanner_${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const scannerRef = useRef(null);
  const [cameraError, setCameraError] = useState('');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (!open) return;
    let active = true;
    setCameraError('');

    async function startScanner() {
      try {
        const scanner = new Html5Qrcode(containerId);
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 150 } },
          (decodedText) => {
            if (!active) return;
            const code = String(decodedText || '').trim();
            if (code) {
              onDetected(code);
              onClose();
            }
          },
          () => {}
        );
      } catch (err) {
        if (active) {
          setCameraError(
            err?.message || 'Kamera tidak tersedia atau izin ditolak. Gunakan input manual.'
          );
        }
      }
    }

    startScanner();

    return () => {
      active = false;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        instance
          .stop()
          .catch(() => {})
          .finally(() => {
            try {
              instance.clear();
            } catch {
              // ignore
            }
          });
      }
    };
  }, [open, containerId, onDetected, onClose]);

  if (!open) return null;

  function handleManualSubmit(e) {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!trimmed) return;
    onDetected(trimmed);
    setManualCode('');
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <ScanBarcode className="w-5 h-5 text-teal-600" />
            <span>Pindai Barcode</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="rounded-xl overflow-hidden bg-slate-900 min-h-[220px] flex items-center justify-center">
            <div id={containerId} className="w-full" />
          </div>

          {cameraError && (
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
              {cameraError}
            </div>
          )}

          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <Keyboard className="w-3.5 h-3.5" />
              Atau masukkan kode barcode manual
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="899xxxxxxxxxx"
                className="flex-1 border border-slate-300 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-teal-600 text-white rounded-xl text-sm font-medium hover:bg-teal-700"
              >
                Pakai
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
