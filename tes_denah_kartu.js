// Menjalankan alur SISWA -> pembagian ruang -> denah -> kartu meja pada spreadsheet tiruan,
// lalu mencocokkan nomor kursi tiap siswa di denah dengan "KURSI" di kartu mejanya.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const baca = nama => fs.readFileSync(path.join(__dirname, nama), 'utf8');

class SheetTiruan {
  constructor(nama) { this.nama = nama; this.data = []; }
  getName() { return this.nama; }
  setName(nama) { this.nama = nama; return this; }
  getLastRow() { return this.data.reduce((akhir, row, i) => (row && row.some(v => v !== '' && v != null) ? i + 1 : akhir), 0); }
  getLastColumn() { return Math.max(0, ...this.data.map(row => (row ? row.length : 0))); }
  setFrozenRows() {}
  hideSheet() {}
  getProtections() { return []; }
  getRange(r, c, h = 1, w = 1) {
    if (typeof r === 'string') return r.includes(':') ? { setNumberFormat() {} } : this.getRange(Number(r.slice(1)), r.charCodeAt(0) - 64);
    const sel = (i, j) => { const v = (this.data[r - 1 + i] || [])[c - 1 + j]; return v == null ? '' : v; };
    const semua = () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => sel(i, j)));
    const tulis = rows => rows.forEach((row, i) => row.forEach((v, j) => { (this.data[r - 1 + i] = this.data[r - 1 + i] || [])[c - 1 + j] = v; }));
    return {
      getValues: semua,
      getDisplayValues: () => semua().map(row => row.map(String)),
      getDisplayValue: () => String(sel(0, 0)),
      setValue: v => tulis([[v]]),
      setValues: tulis,
      clearContent: () => tulis(Array.from({ length: h }, () => Array(w).fill(''))),
      setBackgrounds() {}, setNumberFormat() {}, protect: () => ({ setDescription() {} })
    };
  }
}

function server() {
  const sheets = [];
  const ss = {
    getSheets: () => sheets, toast() {},
    getSheetByName: nama => sheets.find(s => s.nama === nama) || null,
    insertSheet(nama) { const s = new SheetTiruan(nama); sheets.push(s); return s; }
  };
  const c = vm.createContext({
    SpreadsheetApp: { getActive: () => ss, ProtectionType: { RANGE: 1 } },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) }
  });
  ['Jenjang', 'Setup', 'Logo', 'Data', 'Ruang', 'DenahLogic', 'Kartu'].forEach(f => vm.runInContext(baca(f + '.gs'), c));
  c.setupAwal();
  c.ss = ss;
  return c;
}

// Memuat skrip asli PolaKursi.html; tabel denah ditangkap sebelum digambar.
function halamanDenah() {
  const el = () => new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : k === 'classList' ? { add() {}, toggle() {} } : k === 'style' ? { setProperty() {} } : () => el()),
    set: (t, k, v) => { t[k] = v; return true; }
  });
  const run = { withSuccessHandler: () => run, withFailureHandler: () => run, getDataDenah() {} };
  const c = vm.createContext({
    document: { getElementById: el, createElement: el, styleSheets: [], head: el(), body: el(), querySelector: () => null },
    window: { addEventListener() {} }, google: { script: { run } }
  });
  vm.runInContext(baca('PolaKursi.html').match(/<script>([\s\S]*)<\/script>/)[1], c);
  vm.runInContext('var tertangkap=[];renderDenahTable=rows=>{tertangkap.push(rows);return document.createElement("table")}', c);
  return c;
}
const halaman = halamanDenah();

function periksa(label, { mode, jumlah, alokasi, rencana, preset, pola, arah }) {
  const c = server();
  c.simpanMulai({ jenjang: 'SMP', mode, namaUjian: 'UJIAN', tahunPelajaran: '2026/2027' });
  c.simpanPengaturanDenah({ pattern: pola, direction: arah, preset });
  const rows = Object.entries(jumlah).flatMap(([t, n]) => Array.from({ length: n }, (_, i) =>
    [t + '-' + i, 'Siswa', 'L', t + 'A', '', t + '-' + String(i + 1).padStart(3, '0')]));
  c.ss.getSheetByName('SISWA').getRange(2, 1, rows.length, 6).setValues(rows);
  const usul = c.getDataPembagianRuang(mode);
  c.simpanPembagianRuang({ mode, confirmOverwrite: true, allocations: alokasi || usul.allocations, roomPlans: rencana || usul.roomPlans });

  const denah = c.getDataDenah();
  halaman.d = denah; halaman.p = preset;
  const ukuran = vm.runInContext('data=d;preset=p;pattern=d.config.pattern;direction=d.config.direction;dimensions()', halaman);
  assert.deepEqual([...denah.issues, ...denah.capacityIssues, ...halaman.capacityProblems(ukuran)], [], label + ': cetak denah terkunci');

  c.getDataKartu().rooms.forEach(ruangKartu => {
    const ruang = denah.rooms.find(r => r.number === ruangKartu.number);
    halaman.tertangkap.length = 0;
    halaman.buildRoom(ruang, ukuran, true);
    const kursi = halaman.tertangkap[0].flat(2).filter(Boolean);
    const diDenah = Object.fromEntries(kursi.map(k => [k.student.participant, k.no]));
    const diKartu = Object.fromEntries(ruangKartu.students.map(s => [s.participant, s.order]));
    assert.equal(kursi.length, ruangKartu.students.length, label + ': ada siswa hilang dari denah');
    assert.deepEqual(diDenah, diKartu, label + ' ruang ' + ruang.number + ': nomor denah berbeda dengan kartu meja');

    // Urutan nomor harus mengikuti pola: menyamping (1-2) atau ke belakang (3-4).
    const letak = {};
    halaman.tertangkap[0].forEach((baris, y) => baris.forEach((meja, x) => meja.forEach((k, s) => {
      if (k) letak[k.student.side + k.no] = { y, x: ruang.combined ? x : x * meja.length + s };
    })));
    const sisi = ruang.combined ? ['kiri', 'kanan'] : ['kiri'];
    sisi.forEach(nama => {
      const nomor = ruang.students.filter(s => !ruang.combined || s.side === nama).map(s => s.order).sort((a, b) => a - b);
      if (nomor.length < 9) return;
      const a = letak[nama + nomor[0]], b = letak[nama + nomor[1]];
      if (pola <= 2) assert.ok(a.y === b.y && a.x !== b.x, label + ': nomor harus menyamping');
      else assert.ok(a.x === b.x && b.y === a.y + 1, label + ': nomor harus ke belakang');
    });
  });
}

const contoh = [
  { nama: 'dua tingkat usulan otomatis', mode: '7-8', jumlah: { 7: 95, 8: 88 } },
  { nama: 'dua tingkat penuh', mode: '7-8', jumlah: { 7: 18, 8: 18 } },
  { nama: 'dua tingkat kecil', mode: '7-8', jumlah: { 7: 10, 8: 10 } },
  { nama: 'dua tingkat tidak seimbang', mode: '7-9', jumlah: { 7: 21, 9: 15 }, alokasi: { 7: [21], 9: [15] } },
  { nama: 'dua tingkat dengan sisa ruang tunggal', mode: '7-8', jumlah: { 7: 50, 8: 16 }, alokasi: { 7: [18, 32], 8: [16] } },
  { nama: 'satu tingkat', mode: '7', jumlah: { 7: 70 } },
  { nama: 'tiga tingkat usulan otomatis', mode: '7-8-9', jumlah: { 7: 300, 8: 280, 9: 290 } },
  { nama: 'tiga tingkat campuran', mode: '7-8-9', jumlah: { 7: 21, 8: 30, 9: 15 }, rencana: [
    { leftLevel: '7', rightLevel: '9', leftCount: 21, rightCount: 15 }, { leftLevel: '8', rightLevel: '', leftCount: 30, rightCount: 0 }] }
];
let total = 0;
['4x5', '6x6'].forEach(preset => [1, 2, 3, 4].forEach(pola => ['kiri-depan', 'kanan-depan'].forEach(arah => contoh.forEach(x => {
  periksa([x.nama, preset, 'pola ' + pola, arah].join(', '), { ...x, preset, pola, arah });
  total++;
}))));
[1, 2, 3, 4].forEach(pola => ['kiri-depan', 'kanan-depan'].forEach(arah => [[20, 20], [21, 18], [18, 21]].forEach(([a, b]) => {
  periksa([a + '+' + b, 'pola ' + pola, arah].join(', '), { mode: '7-9', jumlah: { 7: a, 9: b }, alokasi: { 7: [a], 9: [b] }, preset: '4x5', pola, arah });
  total++;
})));
console.log('Uji denah vs kartu meja lulus: ' + total + ' kombinasi.');
