import React from 'react';

export function PaymentStatusBadge({ status }) {
  const styles = {
    'BELUM PANJAR': 'bg-red-50 text-red-700 border-red-200',
    'SUDAH PANJAR': 'bg-amber-50 text-amber-800 border-amber-200',
    LUNAS: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    PEMBATALAN: 'bg-rose-100 text-rose-800 border-rose-300 font-bold',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${styles[status] || 'bg-stone-100 text-stone-700 border-stone-200'}`}>
      {status || 'BELUM PANJAR'}
    </span>
  );
}

export function ValidationStatusBadge({ status }) {
  const map = {
    BARU: { label: 'Baru', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
    MENUNGGU_PEMERIKSAAN: { label: 'Menunggu Pemeriksaan', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
    DISETUJUI: { label: 'Disetujui (ACC)', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    DITOLAK: { label: 'Ditolak', cls: 'bg-red-50 text-red-700 border-red-200' },
    DIBATALKAN: { label: 'Dibatalkan', cls: 'bg-rose-100 text-rose-800 border-rose-300' },
    MINTA_PERUBAHAN_JADWAL: { label: 'Minta Ubah Jadwal', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  };
  const info = map[status] || { label: status, cls: 'bg-stone-100 text-stone-700 border-stone-200' };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${info.cls}`}>
      {info.label}
    </span>
  );
}

export function FleetStatusBadge({ status }) {
  const map = {
    READY: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    BEROPERASIONAL: 'bg-red-50 text-red-700 border-red-200',
    MAINTENANCE: 'bg-stone-200 text-stone-700 border-stone-300',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${map[status] || 'bg-stone-100 text-stone-700 border-stone-200'}`}>
      {status}
    </span>
  );
}

export function ProofStatusBadge({ status }) {
  const map = {
    'MENUNGGU VERIFIKASI': 'bg-amber-50 text-amber-800 border-amber-200',
    DIVERIFIKASI: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    DITOLAK: 'bg-red-50 text-red-700 border-red-200',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${map[status] || 'bg-stone-100 text-stone-700 border-stone-200'}`}>
      {status}
    </span>
  );
}
