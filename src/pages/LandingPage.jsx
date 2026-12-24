import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AirVent,
  Armchair,
  Bus,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileImage,
  Images,
  LogIn,
  Luggage,
  Mail,
  MapPin,
  Menu,
  Music,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import TamLogo from '../components/TamLogo';
import BusSeatMap from '../components/BusSeatMap';
import { api } from '../lib/api';
import { buildWhatsAppUrl, calculateTotalDays, formatDateID, formatRupiah } from '../lib/format';

const INITIAL_FORM = {
  full_name: '',
  whatsapp_number: '',
  address_or_institution: '',
  start_date: '',
  end_date: '',
  pickup_point: '',
  destination: '',
  route: '',
  passenger_count: '',
  bus_count: '1',
  category_id: '',
  trip_purpose: '',
  notes: '',
  transfer_amount: '',
  transfer_date: '',
  payment_notes: '',
};

export default function LandingPage() {
  const [catalog, setCatalog] = useState([]);
  const [settings, setSettings] = useState({});
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [mobileMenu, setMobileMenu] = useState(false);

  // Auto-sliding 3-card catalog carousel state
  const [slideIndex, setSlideIndex] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);

  // Catalog detail modal state (photos, interior gallery & seat configuration)
  const [catalogModal, setCatalogModal] = useState(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [photoFilter, setPhotoFilter] = useState('ALL');

  const [form, setForm] = useState(INITIAL_FORM);
  const [proofFile, setProofFile] = useState(null);
  const [proofPreview, setProofPreview] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bookingResult, setBookingResult] = useState(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Public Booking Status Tracker state
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackCode, setTrackCode] = useState('');
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackResult, setTrackResult] = useState(null);

  useEffect(() => {
    Promise.all([
      api.get('/api/public/catalog', { skipAuth: true }),
      api.get('/api/public/settings', { skipAuth: true }),
    ])
      .then(([catData, setData]) => {
        setCatalog(catData || []);
        setSettings(setData || {});
      })
      .catch(() => {})
      .finally(() => setLoadingCatalog(false));
  }, []);

  const totalDays = useMemo(
    () => calculateTotalDays(form.start_date, form.end_date),
    [form.start_date, form.end_date]
  );

  const selectedCatalogItem = useMemo(
    () => catalog.find((c) => String(c.id) === String(form.category_id)),
    [catalog, form.category_id]
  );

  const estimatedBusCount = useMemo(() => {
    const pax = Number(form.passenger_count || 0);
    const cap = Number(selectedCatalogItem?.seat_capacity || 0);
    if (pax <= 0 || cap <= 0) return 1;
    return Math.max(1, Math.ceil(pax / cap));
  }, [form.passenger_count, selectedCatalogItem]);

  // Auto-update bus_count whenever passenger_count or category changes
  useEffect(() => {
    if (form.passenger_count && selectedCatalogItem) {
      setForm((prev) => ({ ...prev, bus_count: String(estimatedBusCount) }));
    }
  }, [estimatedBusCount, form.passenger_count, form.category_id]);

  async function handleCopyCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      const el = document.createElement('textarea');
      el.value = code;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    }
  }

  async function handleTrackSubmit(e) {
    e.preventDefault();
    if (!trackCode.trim()) return;
    setTrackLoading(true);
    setTrackError('');
    setTrackResult(null);
    try {
      const res = await api.get(`/api/public/track?code=${encodeURIComponent(trackCode.trim())}`, {
        skipAuth: true,
      });
      setTrackResult(res);
    } catch (err) {
      setTrackError(err.message || 'Kode booking tidak ditemukan.');
    } finally {
      setTrackLoading(false);
    }
  }

  // Auto-advance catalog carousel every 4 seconds
  useEffect(() => {
    if (catalog.length <= 3 || carouselPaused) return;
    const timer = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % catalog.length);
    }, 4000);
    return () => clearInterval(timer);
  }, [catalog.length, carouselPaused]);

  const visibleCatalogCards = useMemo(() => {
    if (catalog.length <= 3) return catalog;
    return [0, 1, 2].map((offset) => catalog[(slideIndex + offset) % catalog.length]);
  }, [catalog, slideIndex]);

  function prevSlide() {
    if (catalog.length <= 1) return;
    setSlideIndex((prev) => (prev - 1 + catalog.length) % catalog.length);
  }

  function nextSlide() {
    if (catalog.length <= 1) return;
    setSlideIndex((prev) => (prev + 1) % catalog.length);
  }

  function buildCatalogPhotos(item) {
    const isMedium = Number(item.seat_capacity || 48) < 40 || /medium/i.test(item.name || '');
    const mainUrl = item.photo_url || (isMedium ? '/images/medium-bus.jpg' : '/images/big-bus.jpg');
    const customGallery = Array.isArray(item.gallery_photos) ? item.gallery_photos : [];

    const exteriorPhotos = [{ url: mainUrl, label: 'Eksterior Bus', category: 'exterior' }];
    const interiorPhotos = [];

    for (const g of customGallery) {
      const url = typeof g === 'string' ? g : g?.url;
      if (!url) continue;
      const rawLabel = typeof g === 'object' ? g?.label || '' : '';
      const cat =
        typeof g === 'object' && (g?.category === 'exterior' || g?.category === 'interior')
          ? g.category
          : /eksterior|exterior/i.test(rawLabel)
          ? 'exterior'
          : 'interior';

      if (cat === 'exterior') {
        if (!exteriorPhotos.some((p) => p.url === url)) {
          exteriorPhotos.push({ url, label: rawLabel || 'Eksterior Bus', category: 'exterior' });
        }
      } else {
        if (!interiorPhotos.some((p) => p.url === url)) {
          interiorPhotos.push({ url, label: rawLabel || 'Interior Kabin', category: 'interior' });
        }
      }
    }

    // Number generic exterior labels if there are multiple exterior photos
    if (exteriorPhotos.length > 1) {
      exteriorPhotos.forEach((p, idx) => {
        if (p.label === 'Eksterior Bus') p.label = `Eksterior ${idx + 1}`;
      });
    }

    // Fallback default interior photo if admin hasn't uploaded any interior photos yet
    if (interiorPhotos.length === 0) {
      interiorPhotos.push({
        url: isMedium ? '/images/interior-medium-bus.jpg' : '/images/interior-big-bus.jpg',
        label: 'Interior Kabin & Kursi',
        category: 'interior',
      });
    } else if (interiorPhotos.length > 1) {
      interiorPhotos.forEach((p, idx) => {
        if (p.label === 'Interior Kabin') p.label = `Interior ${idx + 1}`;
      });
    }

    return [...exteriorPhotos, ...interiorPhotos];
  }

  function openCatalogDetail(item) {
    const photos = buildCatalogPhotos(item);
    setPhotoFilter('ALL');
    setActivePhotoIdx(0);
    setCatalogModal({ category: item, photos });
  }

  function handleChange(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  }

  function handleSelectCategory(catId) {
    setForm((prev) => ({ ...prev, category_id: String(catId) }));
    document.getElementById('booking')?.scrollIntoView({ behavior: 'smooth' });
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/jpg', 'image/png'].includes(file.type)) {
      setErrorMsg('Format bukti transfer harus JPG, JPEG, atau PNG.');
      return;
    }
    setErrorMsg('');
    setProofFile(file);
    setProofPreview(URL.createObjectURL(file));
  }

  function clearProof() {
    if (proofPreview) URL.revokeObjectURL(proofPreview);
    setProofFile(null);
    setProofPreview(null);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg('');

    if (totalDays <= 0) {
      setErrorMsg('Tanggal selesai penyewaan harus sama atau setelah tanggal mulai.');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v !== '' && v !== null && v !== undefined) fd.append(k, v);
      });
      if (proofFile) {
        fd.append('payment_proof', proofFile);
      }

      const res = await api.post('/api/public/bookings', fd, {
        isFormData: true,
        skipAuth: true,
      });

      setBookingResult(res);
      setForm(INITIAL_FORM);
      clearProof();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengirim permintaan pemesanan.');
    } finally {
      setSubmitting(false);
    }
  }

  const navLinks = [
    { label: 'Beranda', href: '#beranda' },
    { label: 'Katalog Armada', href: '#katalog' },
    { label: 'Fasilitas', href: '#fasilitas' },
    { label: 'Cara Pemesanan', href: '#cara-pemesanan' },
    { label: 'Kontak Kami', href: '#kontak' },
  ];

  const facilities = [
    { icon: AirVent, title: 'Full AC Ducting Dingin', desc: 'Sirkulasi udara kabin sejuk merata di seluruh baris kursi sepanjang perjalanan.' },
    { icon: Armchair, title: 'Reclining Seat Ergonomis', desc: 'Kursi empuk dengan legroom lega yang dapat direbahkan untuk kenyamanan ekstra.' },
    { icon: Music, title: 'LED TV & Audio Karaoke', desc: 'Hiburan multimedia modern untuk menemani kebersamaan rombongan Anda.' },
    { icon: Luggage, title: 'Bagasi Kabin & Bawah Luas', desc: 'Ruang penyimpanan koper dan perlengkapan rombongan yang aman dan lapang.' },
    { icon: ShieldCheck, title: 'Armada Terawat & Aman', desc: 'Inspeksi teknis berkala sebelum keberangkatan oleh tim mekanik profesional.' },
    { icon: Users, title: 'Driver & Kru Berpengalaman', desc: 'Pengemudi ramah, santun, dan berpengalaman di rute pariwisata Nusantara.' },
  ];

  const steps = [
    { num: '01', title: 'Pilih Kategori Armada', desc: 'Tentukan kapasitas bus sesuai jumlah peserta rombongan pada katalog resmi PO TAM.' },
    { num: '02', title: 'Isi Formulir Booking', desc: 'Lengkapi data penyewa, tanggal mulai hingga selesai, titik jemput, dan tujuan.' },
    { num: '03', title: 'Validasi Tim Marketing', desc: 'Tim kami memeriksa ketersediaan jadwal armada dan menghubungi Anda via WhatsApp.' },
    { num: '04', title: 'Konfirmasi & Berangkat', desc: 'Setelah ACC & pembayaran terverifikasi, armada siap menjemput rombongan Anda.' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Modern Glassmorphic Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
          <a href="#beranda">
            <TamLogo />
          </a>

          <nav className="hidden items-center gap-7 lg:flex">
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="text-sm font-semibold text-slate-600 transition hover:text-blue-700"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <button
              type="button"
              onClick={() => setTrackOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm font-bold text-blue-700 transition hover:bg-blue-100"
            >
              <Search className="h-4 w-4" />
              Cek Status
            </button>
            <Link
              to="/admin/login"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
            >
              <LogIn className="h-4 w-4 text-blue-600" />
              Login
            </Link>
            <a
              href="#booking"
              className="rounded-xl bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 px-5 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-600/25 transition hover:brightness-110"
            >
              Booking Sekarang
            </a>
             <a
                  href={buildWhatsAppUrl(
                    settings.company_whatsapp || '6281234567890',
                    'Halo Tim Marketing PO TAM, saya ingin berkonsultasi mengenai penyewaan bus pariwisata.'
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 font-semibold text-white transition hover:bg-emerald-500"
                >
                  Chat WhatsApp Marketing
                </a>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenu(!mobileMenu)}
            className="rounded-xl border border-slate-200 p-2 text-slate-700 md:hidden"
            aria-label="Toggle menu"
          >
            {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenu && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 shadow-lg md:hidden">
            <div className="flex flex-col gap-2">
              {navLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenu(false)}
                  className="rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                >
                  {item.label}
                </a>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileMenu(false);
                  setTrackOpen(true);
                }}
                className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-bold text-blue-700"
              >
                <Search className="h-4 w-4" />
                Cek Status Booking
              </button>
              <Link
                to="/admin/login"
                onClick={() => setMobileMenu(false)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700"
              >
                <LogIn className="h-4 w-4 text-blue-600" />
                Login Admin / Marketing
              </Link>
              <a
                href="#booking"
                onClick={() => setMobileMenu(false)}
                className="rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-4 py-2.5 text-center text-sm font-bold text-white"
              >
                Booking Sekarang
              </a>
            </div>
          </div>
        )}
      </header>

      {/* Modern Hero Banner (Midnight Navy + Electric Blue Glow) */}
      <section id="beranda" className="relative overflow-hidden bg-[#0B1120]">
        <div className="absolute inset-0">
          <img
            src="/images/hero-bus.jpg"
            alt="Bus Pariwisata PO TAM - PT Tunas Antarnusa Muda"
            className="h-full w-full object-cover object-center opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0B1120] via-[#0F172A]/90 to-blue-950/50" />
          <div className="pointer-events-none absolute -top-24 right-1/4 h-96 w-96 rounded-full bg-blue-600/25 blur-3xl" />
        </div>

        <div className="relative mx-auto max-w-7xl px-4 py-24 sm:px-6 sm:py-32 lg:px-8">
          <div className="max-w-2xl">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-blue-950/70 px-4 py-1.5 text-xs font-bold tracking-wider text-sky-300 backdrop-blur-md">
              <Sparkles className="h-3.5 w-3.5 text-sky-400" />
              PT TUNAS ANTARNUSA MUDA — BUS PARIWISATA EKSEKUTIF
            </div>
            <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl leading-[1.08]">
              PERJALANAN NYAMAN{' '}
              <span className="bg-gradient-to-r from-sky-400 to-blue-400 bg-clip-text text-transparent">
                BERSAMA PO TAM
              </span>
            </h1>
            <p className="mt-6 text-base leading-relaxed text-slate-300 sm:text-lg">
              Solusi transportasi pariwisata untuk perjalanan keluarga, wisata, study tour, gathering, ziarah, dan berbagai kebutuhan perjalanan Anda.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <a
                href="#booking"
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 px-7 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-600/30 transition hover:brightness-110"
              >
                Booking Sekarang
                <ChevronRight className="h-4 w-4" />
              </a>
              <a
                href="#katalog"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-600/80 bg-white/5 px-6 py-3.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:border-sky-400 hover:bg-white/10"
              >
                Lihat Katalog Armada
              </a>
            </div>

            {/* Modern Trust Strip */}
            <div className="mt-12 grid grid-cols-3 gap-4 border-t border-slate-800/80 pt-7 sm:max-w-lg">
              <div>
                <div className="text-xl font-extrabold text-white">5+ Tipe</div>
                <div className="text-xs text-slate-400">Big & Medium Bus</div>
              </div>
              <div>
                <div className="text-xl font-extrabold text-sky-400">100%</div>
                <div className="text-xs text-slate-400">Armada Terawat</div>
              </div>
              <div>
                <div className="text-xl font-extrabold text-white">Online</div>
                <div className="text-xs text-slate-400">Respon Cepat Marketing</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Catalog Section (Auto-Sliding 3-Card Carousel + Click to View Fleet Units) */}
      <section id="katalog" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-bold tracking-wider text-blue-700 uppercase">
              Pilihan Kategori Bus
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Katalog Armada PO TAM
            </h2>
            <p className="mt-2 text-sm text-slate-500 sm:text-base">
              Klik kartu katalog untuk melihat foto bus, interior kabin, dan konfigurasi denah kursi, atau pilih langsung untuk mengajukan booking.
            </p>
          </div>

          {catalog.length > 3 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={prevSlide}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs transition hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700"
                aria-label="Slide sebelumnya"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={nextSlide}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs transition hover:border-blue-500 hover:bg-blue-50 hover:text-blue-700"
                aria-label="Slide berikutnya"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>

        {loadingCatalog ? (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-96 animate-pulse rounded-2xl bg-slate-200" />
            ))}
          </div>
        ) : (
          <div
            className="mt-10"
            onMouseEnter={() => setCarouselPaused(true)}
            onMouseLeave={() => setCarouselPaused(false)}
          >
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {visibleCatalogCards.map((item) => (
                <div
                  key={item.id}
                  onClick={() => openCatalogDetail(item)}
                  className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-blue-400 hover:shadow-xl hover:shadow-blue-900/10"
                >
                  <div className="relative h-56 overflow-hidden bg-slate-900">
                    <img
                      src={item.photo_url || '/images/big-bus.jpg'}
                      alt={item.name}
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />
                    <div className="absolute top-3 left-3 flex flex-wrap gap-2">
                      <span className="rounded-lg bg-blue-700/95 px-2.5 py-1 text-xs font-bold text-white shadow-sm backdrop-blur-sm">
                        {item.seat_capacity} Seat
                      </span>
                      <span
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold backdrop-blur-sm ${
                          item.has_toilet
                            ? 'bg-sky-400 text-slate-950'
                            : 'bg-white/95 text-slate-800'
                        }`}
                      >
                        {item.toilet_label}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col p-6">
                    <h3 className="text-lg font-bold tracking-tight text-slate-900 transition group-hover:text-blue-700">
                      {item.name}
                    </h3>
                    <div className="mt-2 flex items-center gap-4 text-xs font-medium text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-blue-600" />
                        Kapasitas {item.seat_capacity} Penumpang
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                        {item.toilet_label}
                      </span>
                    </div>
                    <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-600 line-clamp-3">
                      {item.description}
                    </p>
                    <div className="mt-5 flex gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCatalogDetail(item);
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                      >
                        <Images className="h-3.5 w-3.5 text-blue-600" />
                        Foto & Denah
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectCategory(item.id);
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-blue-700 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-800"
                      >
                        Booking
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Carousel Dots */}
            {catalog.length > 3 && (
              <div className="mt-7 flex items-center justify-center gap-2">
                {catalog.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSlideIndex(idx)}
                    aria-label={`Slide ${idx + 1}`}
                    className={`h-2 rounded-full transition-all ${
                      slideIndex === idx
                        ? 'w-8 bg-blue-600'
                        : 'w-2 bg-slate-300 hover:bg-blue-400'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Facilities Section */}
      <section id="fasilitas" className="border-y border-slate-200/80 bg-white py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-bold tracking-wider text-blue-700 uppercase">
              Standar Layanan
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Fasilitas & Kenyamanan Armada
            </h2>
          </div>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {facilities.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="group rounded-2xl border border-slate-200/90 bg-slate-50/50 p-6 transition hover:border-blue-300 hover:bg-white hover:shadow-lg hover:shadow-blue-900/5"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow-md shadow-blue-600/20">
                    <Icon className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-slate-900">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How to Order Section */}
      <section id="cara-pemesanan" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-bold tracking-wider text-blue-700 uppercase">
            Proses Cepat & Transparan
          </span>
          <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Cara Pemesanan Bus PO TAM
          </h2>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s) => (
            <div
              key={s.num}
              className="relative rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-blue-300 hover:shadow-md"
            >
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-sm font-extrabold text-blue-700">
                {s.num}
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-900">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Consumer Booking Form Section */}
      <section id="booking" className="relative overflow-hidden bg-gradient-to-b from-[#0B1120] to-[#0F172A] py-20 text-white">
        <div className="pointer-events-none absolute top-0 left-1/2 h-72 w-2/3 -translate-x-1/2 rounded-full bg-blue-600/20 blur-3xl" />

        <div className="relative mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <span className="inline-flex items-center rounded-full border border-sky-400/30 bg-blue-950/70 px-3.5 py-1 text-xs font-bold tracking-wider text-sky-300 uppercase">
              Formulir Pemesanan Online
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Ajukan Permintaan Booking Armada
            </h2>
            <p className="mt-3 text-sm text-slate-300">
              Isi formulir di bawah ini dengan lengkap. Tim marketing PO TAM akan segera memeriksa jadwal dan menghubungi Anda.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            className="mt-10 rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:p-10"
          >
            {errorMsg && (
              <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                {errorMsg}
              </div>
            )}

            {/* A. Informasi Penyewa */}
            <div>
              <h3 className="flex items-center gap-2.5 border-b border-slate-200 pb-3 text-sm font-bold tracking-wide text-slate-900 uppercase">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-700 text-xs font-bold text-white">A</span>
                Informasi Penyewa
              </h3>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Nama Lengkap <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    name="full_name"
                    required
                    value={form.full_name}
                    onChange={handleChange}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm transition focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Nomor WhatsApp Aktif <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="tel"
                    name="whatsapp_number"
                    required
                    value={form.whatsapp_number}
                    onChange={handleChange}
                    placeholder="Contoh: 081234567890"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm transition focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Alamat atau Instansi (Opsional)
                  </label>
                  <input
                    type="text"
                    name="address_or_institution"
                    value={form.address_or_institution}
                    onChange={handleChange}
                    placeholder="Contoh: SMA Negeri 1 Jakarta / Jl. Merdeka No. 10"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm transition focus:bg-white"
                  />
                </div>
              </div>
            </div>

            {/* B. Informasi Perjalanan */}
            <div className="mt-8">
              <h3 className="flex items-center gap-2.5 border-b border-slate-200 pb-3 text-sm font-bold tracking-wide text-slate-900 uppercase">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-700 text-xs font-bold text-white">B</span>
                Informasi Perjalanan
              </h3>

              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Tanggal Mulai Penyewaan <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    name="start_date"
                    required
                    value={form.start_date}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Tanggal Selesai Penyewaan <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    name="end_date"
                    required
                    min={form.start_date || undefined}
                    value={form.end_date}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Total Hari Penyewaan (Otomatis)
                  </label>
                  <div className="flex h-[42px] items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-4 text-sm font-bold text-blue-900">
                    <span className="inline-flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-blue-600" />
                      {totalDays > 0 ? `${totalDays} Hari` : '-'}
                    </span>
                    <span className="text-[11px] font-semibold text-blue-600">Inklusif</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Titik Penjemputan <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    name="pickup_point"
                    required
                    value={form.pickup_point}
                    onChange={handleChange}
                    placeholder="Contoh: Halaman Parkir Kantor Pusat, Bekasi"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Alamat Tujuan <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    name="destination"
                    required
                    value={form.destination}
                    onChange={handleChange}
                    placeholder="Contoh: Yogyakarta (Malioboro & Prambanan)"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Rute Perjalanan
                  </label>
                  <input
                    type="text"
                    name="route"
                    value={form.route}
                    onChange={handleChange}
                    placeholder="Contoh: Jakarta - Tol Trans Jawa - Yogyakarta - Borobudur - Jakarta"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Kategori Bus yang Diinginkan <span className="text-rose-600">*</span>
                  </label>
                  <select
                    name="category_id"
                    required
                    value={form.category_id}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  >
                    <option value="">-- Pilih Kategori Bus --</option>
                    {catalog.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Jumlah Penumpang <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    name="passenger_count"
                    min="1"
                    max="500"
                    required
                    value={form.passenger_count}
                    onChange={handleChange}
                    placeholder="Contoh: 95"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Jumlah Unit Bus <span className="text-rose-600">*</span>{' '}
                    <span className="font-normal text-blue-600">(Otomatis menyesuaikan penumpang, bisa diubah)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      name="bus_count"
                      min="1"
                      max="20"
                      required
                      value={form.bus_count}
                      onChange={handleChange}
                      className="w-28 rounded-xl border border-blue-300 bg-blue-50/70 px-4 py-2.5 text-sm font-extrabold text-blue-900 focus:bg-white"
                    />
                    <span className="text-xs font-semibold text-slate-600">
                      Unit Bus
                      {selectedCatalogItem && (
                        <> (Total kapasitas: <strong>{Number(form.bus_count || 1) * selectedCatalogItem.seat_capacity} Seat</strong>)</>
                      )}
                    </span>
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Keperluan Perjalanan
                  </label>
                  <select
                    name="trip_purpose"
                    value={form.trip_purpose}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  >
                    <option value="">-- Pilih Keperluan --</option>
                    <option value="Wisata / Liburan">Wisata / Liburan</option>
                    <option value="Study Tour / Sekolah">Study Tour / Sekolah</option>
                    <option value="Gathering Perusahaan">Gathering Perusahaan</option>
                    <option value="Ziarah">Ziarah</option>
                    <option value="Acara Keluarga / Pernikahan">Acara Keluarga / Pernikahan</option>
                    <option value="Perjalanan Dinas">Perjalanan Dinas</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Catatan Tambahan
                  </label>
                  <input
                    type="text"
                    name="notes"
                    value={form.notes}
                    onChange={handleChange}
                    placeholder="Jam jemput atau permintaan khusus"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
              </div>
            </div>

            {/* C. Upload Bukti Transfer / DP (Opsional) */}
            <div className="mt-8">
              <h3 className="flex items-center gap-2.5 border-b border-slate-200 pb-3 text-sm font-bold tracking-wide text-slate-900 uppercase">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-600 text-xs font-bold text-white">C</span>
                Upload Bukti Transfer / DP (Opsional)
              </h3>
              <p className="mt-2.5 text-xs text-slate-500">
                Pengunggahan bukti transfer <strong>tidak wajib</strong>. Anda tetap dapat mengirim permintaan booking meskipun belum melakukan pembayaran. Bukti transfer yang diunggah akan diverifikasi terlebih dahulu oleh admin PO TAM.
              </p>
              {settings.bank_accounts && (
                <div className="mt-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
                  <strong>Rekening Resmi PO TAM:</strong> {settings.bank_accounts}
                </div>
              )}

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Upload Gambar Bukti Transfer (JPG, JPEG, PNG)
                  </label>
                  {!proofPreview ? (
                    <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-200 bg-slate-50/70 px-4 py-6 text-center transition hover:border-blue-400 hover:bg-blue-50/40">
                      <Upload className="h-7 w-7 text-blue-600" />
                      <span className="mt-2 text-sm font-semibold text-slate-800">
                        Klik untuk memilih file bukti transfer
                      </span>
                      <span className="mt-1 text-xs text-slate-500">Format JPG, JPEG, atau PNG (maks. 8 MB)</span>
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>
                  ) : (
                    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-center gap-4">
                        <img
                          src={proofPreview}
                          alt="Preview Bukti Transfer"
                          className="h-24 w-24 rounded-lg object-cover border border-slate-200"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 truncate">
                            <FileImage className="h-4 w-4 text-blue-600 shrink-0" />
                            <span className="truncate">{proofFile?.name}</span>
                          </div>
                          <p className="mt-1 text-xs text-amber-700">
                            Status: Menunggu verifikasi admin setelah booking dikirim.
                          </p>
                          <button
                            type="button"
                            onClick={clearProof}
                            className="mt-2 text-xs font-semibold text-rose-600 hover:underline"
                          >
                            Hapus gambar
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Nominal Transfer (Opsional)
                  </label>
                  <input
                    type="number"
                    name="transfer_amount"
                    min="0"
                    value={form.transfer_amount}
                    onChange={handleChange}
                    placeholder="Contoh: 2000000"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Tanggal Transfer (Opsional)
                  </label>
                  <input
                    type="date"
                    name="transfer_date"
                    value={form.transfer_date}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Catatan Pembayaran (Opsional)
                  </label>
                  <input
                    type="text"
                    name="payment_notes"
                    value={form.payment_notes}
                    onChange={handleChange}
                    placeholder="Contoh: DP awal via BCA atas nama Budi"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:bg-white"
                  />
                </div>
              </div>
            </div>

            <div className="mt-8">
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 px-6 py-4 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-blue-600/25 transition hover:brightness-110 disabled:opacity-60"
              >
                {submitting ? 'MENGIRIM PERMINTAAN BOOKING...' : 'BOOKING SEKARANG'}
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Contact & Footer */}
      <footer id="kontak" className="bg-[#0B1120] text-slate-300 border-t border-slate-800/80">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="grid gap-10 md:grid-cols-3">
            <div>
              <TamLogo light />
              <p className="mt-4 text-sm leading-relaxed text-slate-400">
                Layanan transportasi bus pariwisata profesional di bawah naungan PT Tunas Antarnusa Muda (PO TAM). Mengutamakan keselamatan, ketepatan waktu, dan kenyamanan perjalanan Anda.
              </p>
            </div>

            <div>
              <h4 className="text-xs font-bold tracking-widest text-sky-400 uppercase">Kontak Kami</h4>
              <ul className="mt-4 space-y-3 text-sm">
                <li className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                  <span>{settings.company_address || 'Jl. Raya Pariwisata No. 88, Jakarta Timur'}</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 shrink-0 text-sky-400" />
                  <span>{settings.company_phone || '(021) 8890-1234'}</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 shrink-0 text-sky-400" />
                  <span>{settings.company_email || 'marketing@potam.co.id'}</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4 shrink-0 text-sky-400" />
                  <span>Layanan Marketing: Senin – Minggu, 08.00 – 21.00 WIB</span>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-bold tracking-widest text-sky-400 uppercase">Akses Cepat</h4>
              <div className="mt-4 flex flex-col gap-2.5 text-sm">
                <a
                  href={buildWhatsAppUrl(
                    settings.company_whatsapp || '6281234567890',
                    'Halo Tim Marketing PO TAM, saya ingin berkonsultasi mengenai penyewaan bus pariwisata.'
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 font-semibold text-white transition hover:bg-emerald-500"
                >
                  Chat WhatsApp Marketing
                </a>
                <Link
                  to="/admin/login"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 font-semibold text-sky-300 transition hover:border-blue-500 hover:bg-slate-800"
                >
                  Masuk Panel Admin & Marketing
                </Link>
              </div>
            </div>
          </div>

          <div className="mt-12 border-t border-slate-800 pt-6 text-center text-xs text-slate-500">
            © {new Date().getFullYear()} PT Tunas Antarnusa Muda (PO TAM). Seluruh hak cipta dilindungi.
          </div>
        </div>
      </footer>

      {/* Catalog Fleet Showcase Modal */}
      {catalogModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onClick={() => setCatalogModal(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between bg-[#0B1120] px-6 py-4 text-white">
              <div>
                <div className="text-xs font-semibold text-sky-400">Galeri Foto, Interior & Konfigurasi Seat</div>
                <div className="text-lg font-bold">{catalogModal.category.name}</div>
              </div>
              <button
                type="button"
                onClick={() => setCatalogModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] items-start">
                {/* Left: Bus & Interior Photo Gallery + Specs */}
                <div className="min-w-0 space-y-4">
                  {/* Main Photo Viewer */}
                  {(() => {
                    const allPhotos = catalogModal.photos || [];
                    const exteriorCount = allPhotos.filter((p) => p.category === 'exterior').length;
                    const interiorCount = allPhotos.filter((p) => p.category === 'interior').length;
                    const photos =
                      photoFilter === 'ALL'
                        ? allPhotos
                        : allPhotos.filter((p) => p.category === photoFilter);
                    const safeIdx = Math.min(activePhotoIdx, Math.max(0, photos.length - 1));
                    const current = photos[safeIdx] || allPhotos[0];

                    return (
                      <>
                        {/* Category Filter Tabs */}
                        <div className="flex flex-wrap items-center gap-2">
                          {[
                            { key: 'ALL', label: `Semua (${allPhotos.length})` },
                            { key: 'exterior', label: `Eksterior (${exteriorCount})` },
                            { key: 'interior', label: `Interior (${interiorCount})` },
                          ].map((tab) => (
                            <button
                              key={tab.key}
                              type="button"
                              onClick={() => {
                                setPhotoFilter(tab.key);
                                setActivePhotoIdx(0);
                              }}
                              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                                photoFilter === tab.key
                                  ? tab.key === 'interior'
                                    ? 'bg-sky-600 text-white shadow-sm'
                                    : 'bg-blue-700 text-white shadow-sm'
                                  : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>

                        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 aspect-[16/10]">
                          {current && (
                            <img
                              src={current.url}
                              alt={`${catalogModal.category.name} - ${current.label}`}
                              className="h-full w-full object-contain"
                            />
                          )}
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent px-4 py-3 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded-lg px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide ${
                                  current?.category === 'interior'
                                    ? 'bg-sky-500 text-white'
                                    : 'bg-blue-600 text-white'
                                }`}
                              >
                                {current?.category === 'interior' ? 'Interior' : 'Eksterior'}
                              </span>
                              <span className="rounded-lg bg-white/95 px-2.5 py-1 text-xs font-bold text-slate-900 shadow-xs">
                                {current?.label || 'Foto Bus'}
                              </span>
                            </div>
                            {photos.length > 1 && (
                              <span className="rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm tabular-nums">
                                {safeIdx + 1} / {photos.length}
                              </span>
                            )}
                          </div>

                          {photos.length > 1 && (
                            <>
                              <button
                                type="button"
                                onClick={() => setActivePhotoIdx((prev) => (Math.min(prev, photos.length - 1) - 1 + photos.length) % photos.length)}
                                className="absolute top-1/2 left-3 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/65 text-white backdrop-blur-sm transition hover:bg-blue-600"
                                aria-label="Foto sebelumnya"
                              >
                                <ChevronLeft className="h-5 w-5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setActivePhotoIdx((prev) => (Math.min(prev, photos.length - 1) + 1) % photos.length)}
                                className="absolute top-1/2 right-3 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/65 text-white backdrop-blur-sm transition hover:bg-blue-600"
                                aria-label="Foto berikutnya"
                              >
                                <ChevronRight className="h-5 w-5" />
                              </button>
                            </>
                          )}
                        </div>

                        {/* Thumbnail Switcher */}
                        {photos.length > 1 && (
                          <div className="flex gap-2.5 overflow-x-auto pb-1">
                            {photos.map((p, idx) => (
                              <button
                                key={`${p.url}-${idx}`}
                                type="button"
                                onClick={() => setActivePhotoIdx(idx)}
                                className={`group relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                                  safeIdx === idx
                                    ? p.category === 'interior'
                                      ? 'border-sky-600 ring-2 ring-sky-500/30'
                                      : 'border-blue-600 ring-2 ring-blue-500/30'
                                    : 'border-slate-200 opacity-75 hover:opacity-100'
                                }`}
                              >
                                <img src={p.url} alt={p.label} className="h-full w-full object-cover" />
                                <div className="absolute inset-x-0 bottom-0 bg-slate-950/65 px-1.5 py-0.5 text-[9px] font-semibold text-white truncate">
                                  {p.label}
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* Specs & Description */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-800">
                        <Users className="h-3.5 w-3.5" /> {catalogModal.category.seat_capacity} Penumpang
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700">
                        <Armchair className="h-3.5 w-3.5 text-blue-600" /> Formasi Seat 2–2
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
                          catalogModal.category.has_toilet
                            ? 'bg-sky-100 text-sky-800 border border-sky-200'
                            : 'bg-white border border-slate-200 text-slate-700'
                        }`}
                      >
                        <Sparkles className="h-3.5 w-3.5" /> {catalogModal.category.toilet_label}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700">
                        <AirVent className="h-3.5 w-3.5 text-blue-600" /> Full AC & Karaoke
                      </span>
                    </div>
                    {catalogModal.category.description && (
                      <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">
                        {catalogModal.category.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Right: Catalog Seat Configuration Map */}
                <div className="min-w-0 h-full">
                  <BusSeatMap
                    mode="catalog"
                    unitName={catalogModal.category.name}
                    seatCapacity={catalogModal.category.seat_capacity}
                    hasToilet={Boolean(catalogModal.category.has_toilet)}
                  />
                </div>
              </div>
            </div>

            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-5 py-4 sm:px-6">
              <p className="text-xs text-slate-500">
                Penentuan unit aktual dilakukan oleh tim operasional PO TAM sesuai jadwal keberangkatan Anda.
              </p>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setCatalogModal(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const catId = catalogModal.category.id;
                    setCatalogModal(null);
                    handleSelectCategory(catId);
                  }}
                  className="rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 px-5 py-2.5 text-xs font-bold text-white shadow hover:brightness-110"
                >
                  Booking Kategori Ini
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Booking Success Modal (with Copy Code + Quick Track button) */}
      {bookingResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-2xl">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-10 w-10" />
            </div>
            <h3 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
              Permintaan Booking Berhasil Dikirim
            </h3>
            <div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50/70 p-4">
              <div className="text-xs font-bold tracking-wider text-blue-700 uppercase">
                Nomor Referensi Booking Anda
              </div>
              <div className="mt-1.5 flex items-center justify-center gap-2.5">
                <span className="text-2xl font-extrabold tracking-wider text-slate-900 tabular-nums">
                  {bookingResult.booking_number}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyCode(bookingResult.booking_number)}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    copiedCode
                      ? 'bg-emerald-600 text-white'
                      : 'border border-blue-300 bg-white text-blue-700 hover:bg-blue-100'
                  }`}
                >
                  {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCode ? 'Tersalin' : 'Salin Kode'}
                </button>
              </div>
              <div className="mt-2 text-xs text-slate-600">
                <strong>{bookingResult.bus_count || 1} Unit</strong> × {bookingResult.category_name} • {bookingResult.total_days} Hari
                {bookingResult.proof_uploaded ? ' • Bukti transfer terlampir (Menunggu Verifikasi)' : ''}
              </div>
            </div>
            <p className="mt-5 text-sm leading-relaxed text-slate-600">
              {bookingResult.message}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2.5">
              <a
                href={buildWhatsAppUrl(
                  settings.company_whatsapp || '6281234567890',
                  `Halo Tim Marketing PO TAM, saya telah mengajukan pemesanan ${bookingResult.bus_count || 1} unit ${bookingResult.category_name} dengan Nomor Booking ${bookingResult.booking_number}. Mohon informasi pengecekan jadwal.`
                )}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
              >
                Konfirmasi via WhatsApp
              </a>
              <button
                type="button"
                onClick={() => {
                  const code = bookingResult.booking_number;
                  setBookingResult(null);
                  setTrackCode(code);
                  setTrackOpen(true);
                }}
                className="rounded-xl border border-blue-300 bg-blue-50 px-4 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
              >
                Cek Status Booking
              </button>
              <button
                type="button"
                onClick={() => setBookingResult(null)}
                className="rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-800"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Public Cek Status Booking Modal */}
      {trackOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onClick={() => setTrackOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between bg-gradient-to-r from-[#0B1120] via-[#0F172A] to-blue-950 px-6 py-4 text-white">
              <div>
                <div className="text-xs font-semibold text-sky-400">Lacak Pemesanan Online</div>
                <h3 className="text-lg font-extrabold">Cek Status Booking PO TAM</h3>
              </div>
              <button
                type="button"
                onClick={() => setTrackOpen(false)}
                className="rounded-xl bg-white/10 p-1.5 text-slate-300 hover:bg-white/20 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <form onSubmit={handleTrackSubmit} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={trackCode}
                  onChange={(e) => setTrackCode(e.target.value)}
                  placeholder="Masukkan Kode Booking (misal: TAM-202612-0004) atau No. SO..."
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-900 focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={trackLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  <Search className="h-4 w-4" />
                  {trackLoading ? 'Mencari...' : 'Cek'}
                </button>
              </form>

              {trackError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
                  {trackError}
                </div>
              )}

              {trackResult && (() => {
                const st = trackResult.validation_status;
                const isApproved = st === 'DISETUJUI';
                const isRejected = st === 'DITOLAK';
                const isCancelled = st === 'DIBATALKAN';
                const isReschedule = st === 'MINTA_PERUBAHAN_JADWAL';
                const step2Done = st !== 'BARU';
                const step3Done = isApproved;
                const step4Done = trackResult.payment_status === 'LUNAS';

                return (
                  <div className="space-y-4 text-xs">
                    {/* Header Info */}
                    <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-bold text-blue-700 uppercase">
                            {trackResult.so_number ? `No. SO: ${trackResult.so_number}` : `Kode: ${trackResult.booking_number}`}
                          </div>
                          <div className="mt-0.5 text-base font-extrabold text-slate-900">
                            {trackResult.customer_name}
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${
                            isApproved
                              ? 'bg-emerald-100 text-emerald-800'
                              : isRejected || isCancelled
                              ? 'bg-rose-100 text-rose-800'
                              : isReschedule
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {isApproved
                            ? 'DISETUJUI (ACC)'
                            : isCancelled
                            ? 'DIBATALKAN'
                            : isRejected
                            ? 'DITOLAK'
                            : isReschedule
                            ? 'MINTA PERUBAHAN JADWAL'
                            : st === 'MENUNGGU_PEMERIKSAAN'
                            ? 'SEDANG DIPERIKSA'
                            : 'MENUNGGU VALIDASI'}
                        </span>
                      </div>
                      <div className="mt-2.5 grid gap-1.5 text-slate-600 sm:grid-cols-2">
                        <div>Armada: <strong>{trackResult.bus_count || 1} Unit × {trackResult.category_name}</strong></div>
                        <div>Tanggal: <strong>{formatDateID(trackResult.start_date, true)} – {formatDateID(trackResult.end_date, true)} ({trackResult.total_days} Hari)</strong></div>
                        <div>Tujuan: <strong>{trackResult.destination}</strong></div>
                        <div>Penumpang: <strong>{trackResult.passenger_count} Orang</strong></div>
                      </div>
                    </div>

                    {(isRejected || isCancelled) && trackResult.rejection_reason && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-800">
                        <strong>{isCancelled ? 'Alasan Pembatalan:' : 'Alasan Penolakan:'}</strong> {trackResult.rejection_reason}
                      </div>
                    )}

                    {/* 4-Step Visual Progress Tracker */}
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                      <div className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                        Progres Pemesanan Anda
                      </div>
                      {[
                        {
                          title: '1. Permintaan Diterima',
                          desc: `Tercatat dengan kode ${trackResult.booking_number}.`,
                          done: true,
                        },
                        {
                          title: '2. Pengecekan Jadwal & Armada',
                          desc: step2Done
                            ? 'Tim marketing telah memeriksa ketersediaan jadwal armada.'
                            : 'Tim marketing PO TAM sedang memeriksa ketersediaan armada.',
                          done: step2Done,
                        },
                        {
                          title: '3. Persetujuan (ACC) & Penetapan Unit',
                          desc: isApproved
                            ? `Disetujui! ${trackResult.assigned_unit_count || trackResult.bus_count || 1} unit armada telah dikunci untuk jadwal Anda.`
                            : isRejected
                            ? 'Permintaan belum dapat disetujui.'
                            : 'Menunggu persetujuan resmi dari pihak PO TAM.',
                          done: step3Done,
                        },
                        {
                          title: '4. Status Pembayaran',
                          desc: `Status saat ini: ${trackResult.payment_status}${
                            trackResult.latest_proof_status === 'MENUNGGU VERIFIKASI'
                              ? ' (Bukti transfer Anda sedang diverifikasi admin)'
                              : ''
                          }.`,
                          done: step4Done,
                        },
                      ].map((step) => (
                        <div key={step.title} className="flex items-start gap-3">
                          <div
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                              step.done
                                ? 'bg-emerald-600 text-white'
                                : 'border-2 border-slate-300 bg-white text-slate-400'
                            }`}
                          >
                            {step.done ? '✓' : '•'}
                          </div>
                          <div>
                            <div className={`font-bold ${step.done ? 'text-slate-900' : 'text-slate-500'}`}>
                              {step.title}
                            </div>
                            <div className="text-[11px] text-slate-500">{step.desc}</div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Payment summary if approved */}
                    {isApproved && Number(trackResult.total_rental_price) > 0 && (
                      <div className="grid grid-cols-3 gap-2.5 text-center">
                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                          <div className="text-[10px] text-slate-500">Total Biaya</div>
                          <div className="mt-0.5 font-extrabold text-slate-900 tabular-nums">
                            {formatRupiah(trackResult.total_rental_price)}
                          </div>
                        </div>
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                          <div className="text-[10px] text-emerald-700">Terbayar</div>
                          <div className="mt-0.5 font-extrabold text-emerald-700 tabular-nums">
                            {formatRupiah(trackResult.total_paid)}
                          </div>
                        </div>
                        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                          <div className="text-[10px] text-rose-700">Sisa Tagihan</div>
                          <div className="mt-0.5 font-extrabold text-rose-700 tabular-nums">
                            {formatRupiah(trackResult.remaining_amount)}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
