// Aturan jenjang sekolah dan pembacaan label kelas (angka atau Romawi).
// Kolom `tingkat` di sheet SISWA selalu diisi angka biasa (1–12) agar data
// bisa dikelompokkan, sedangkan kolom `kelas` tetap memakai tulisan sekolah.

const JENJANG = {
  SD: { label: 'SD / MI', tingkat: ['1', '2', '3', '4', '5', '6'] },
  SMP: { label: 'SMP / MTs', tingkat: ['7', '8', '9'] },
  SMA: { label: 'SMA / SMK / MA', tingkat: ['10', '11', '12'] }
};

const ANGKA_ROMAWI = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };

// Urutan penting: bentuk yang lebih panjang dicoba lebih dulu (VIII sebelum VII, XII sebelum XI).
const POLA_KELAS = /^(XII|XI|X|IX|IV|VIII|VII|VI|V|III|II|I|1[0-2](?![0-9])|[1-9](?![0-9]))(?:\s*[-./]\s*|\s+)?(.*)$/;

function _kodeJenjang(kode) {
  const value = String(kode || '').trim().toUpperCase();
  return JENJANG[value] ? value : 'SMP';
}

function _tingkatJenjang(kode) {
  return JENJANG[_kodeJenjang(kode)].tingkat.slice();
}

function _bacaConfig() {
  const sheet = SpreadsheetApp.getActive().getSheetByName('CONFIG');
  if (!sheet) throw new Error('Sheet CONFIG belum tersedia. Jalankan Setup awal.');
  const lastRow = sheet.getLastRow();
  const rows = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 2).getDisplayValues() : [];
  return Object.fromEntries(rows.map(([key, value]) => [key, value]));
}

function _jenjangAktif() {
  return _kodeJenjang(_bacaConfig().jenjang);
}

// "7A", "7 A", "VII A", "VII-A", "Kelas 8B", "X IPA 1", "XI.2", "12 MIPA 3"
// → { tingkat: '7', label: '7A' } / { tingkat: '10', label: 'X IPA 1' } / null jika tidak terbaca.
function _parseKelas(teks) {
  const text = String(teks || '').trim().toUpperCase().replace(/\s+/g, ' ').replace(/^KELAS\s*/, '');
  if (!text) return null;
  const match = text.match(POLA_KELAS);
  if (!match) return null;
  const token = match[1];
  const rest = match[2].trim();
  if (rest && !/^[A-Z0-9][A-Z0-9 .\-/]*$/.test(rest)) return null;
  const tingkat = String(ANGKA_ROMAWI[token] || Number(token));
  // Format lama tetap dipertahankan: "7 A" → "7A".
  const label = /^\d+$/.test(token) && /^[A-Z]$/.test(rest) ? token + rest : text;
  return { tingkat, label };
}

// Untuk isian tingkat lepas (misalnya kolom tingkat di JADWAL): "VII", "7", "Kelas 7" → "7".
function _normalisasiTingkat(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const parsed = _parseKelas(text);
  return parsed ? parsed.tingkat : text;
}

// Mode = daftar tingkat yang diujikan, dipisah "-", misalnya "7-8", "10-11-12", "4".
function _tingkatMode(mode, jenjang) {
  const allowed = _tingkatJenjang(jenjang === undefined ? _jenjangAktif() : jenjang);
  const levels = String(mode || '').split('-').map(item => item.trim()).filter(Boolean);
  if (!levels.length || levels.length > 3) throw new Error('Pilih satu sampai tiga tingkat ujian.');
  if (new Set(levels).size !== levels.length || levels.some(level => !allowed.includes(level))) {
    throw new Error('Mode tingkat tidak dikenal untuk jenjang ini: ' + (mode || '(kosong)') + '.');
  }
  return levels.sort((a, b) => Number(a) - Number(b));
}

function _modeBawaan(jenjang) {
  return _tingkatJenjang(jenjang).slice(0, 2).join('-');
}
