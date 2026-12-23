export function formatRupiah(value) {
  const num = Number(value || 0);
  return 'Rp' + Math.round(num).toLocaleString('id-ID');
}

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const MONTHS_SHORT_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

export function formatDateID(dateStr, short = false) {
  if (!dateStr) return '-';
  const clean = String(dateStr).slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const monthName = short ? MONTHS_SHORT_ID[m - 1] : MONTHS_ID[m - 1];
  return `${d} ${monthName} ${y}`;
}

export function formatDateTimeID(dtStr) {
  if (!dtStr) return '-';
  const d = new Date(dtStr);
  if (Number.isNaN(d.getTime())) return dtStr;
  const day = d.getDate();
  const mon = MONTHS_SHORT_ID[d.getMonth()];
  const yr = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${yr}, ${hh}:${mm}`;
}

export function calculateTotalDays(startDateStr, endDateStr) {
  if (!startDateStr || !endDateStr) return 0;
  const start = new Date(`${startDateStr}T00:00:00Z`);
  const end = new Date(`${endDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  const diff = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return diff > 0 ? diff : 0;
}

export function normalizeWhatsApp(phone) {
  if (!phone) return '';
  let digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (!digits.startsWith('62') && digits.length >= 9) {
    digits = '62' + digits;
  }
  return digits;
}

export const DEFAULT_WA_MESSAGE =
  'Yth. Bapak/Ibu, terima kasih telah mengajukan pemesanan bus pariwisata PO TAM. Kami sedang melakukan pengecekan ketersediaan armada dan jadwal perjalanan Anda. Tim kami akan segera menghubungi kembali.';

export function buildWhatsAppUrl(phone, message = DEFAULT_WA_MESSAGE) {
  const num = normalizeWhatsApp(phone);
  return `https://wa.me/${num}?text=${encodeURIComponent(message)}`;
}
