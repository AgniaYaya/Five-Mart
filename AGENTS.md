# Aturan Kerja Agent — Proyek Five Mart

Dokumen ini menjadi pedoman wajib bagi setiap AI coding agent yang bekerja di repositori **Five Mart**.

---

## 1. Kepatuhan Penuh terhadap Prompt
- **Ikuti instruksi secara presisi**: Kerjakan hanya apa yang diminta pada prompt pengguna.
- **Jangan mengubah di luar cakupan**: Jangan mengganti *color palette*, layout, style, teks UI, animasi, atau alur fitur yang sudah ada apabila tidak diminta.
- **Tanya jika ambigu**: Jika ada instruksi yang berpotensi merusak fitur atau memiliki dua arti yang berbeda jauh, klarifikasi terlebih dahulu alih-alih menebak.

---

## 2. Jangan Merusak Kode Lama
Setiap perubahan harus bersifat aman (*non-destructive*) terhadap kode dan aset yang sudah berjalan:
- **Pertahankan fungsionalitas yang ada**: Pastikan fitur seperti katalog produk, detail produk, pencarian, filter kategori, animasi *fly-to-cart*, *cart drawer*, penyimpanan `localStorage`, toast notifikasi, dan modal checkout tetap bekerja normal.
- **Pertahankan identitas visual**:
  - Warna Tailwind `brand`: `blue (#2563EB)`, `darkblue (#1E3A8A)`, `lightblue (#EFF6FF)`, `yellow (#FACC15)`, `yellowHover (#EAB308)`.
  - Font: `Poppins` dan ikon `Font Awesome` / SVG yang sudah dipakai.
  - Animasi kustom (`animate-float`, `animate-cart-bounce`, `.flying-product-img`) tetap dipertahankan.
- **Jaga kompatibilitas data lama**: Perubahan struktur data (misalnya di `localStorage`) tidak boleh membuat data lama pengguna error atau gambar gagal dimuat.

---

## 3. Kapan Perubahan Tambahan Diperbolehkan
Kode lama **tidak boleh diubah sembarangan**, kecuali memenuhi salah satu kondisi berikut:
1. **Diminta langsung oleh prompt** (fitur baru, ubah tampilan, atau refaktor yang ditugaskan).
2. **Perbaikan bug nyata** (contoh: tag HTML rusak/ganda, link mati, *event handler* tidak terpasang, perhitungan salah, *z-index* bertabrakan, atau error runtime JS).
3. **Ada cara yang lebih bagus/efisien** (mengurangi duplikasi kode, merapikan fungsi agar modular, atau meningkatkan keamanan/performa), **dengan syarat mutlak**:
   - Tidak mengubah tampilan visual, warna, atau *user experience* yang diinginkan.
   - Tidak memutus fitur yang sebelumnya sudah berjalan.
   - Dijelaskan secara ringkas pada laporan akhir apa yang dioptimalkan dan alasannya.

---

## 4. Standar Struktur Proyek
Gunakan struktur terpusat di dalam folder `public/` agar proyek tetap rapi:
- `public/index.html` — Satu file HTML utama (*single-page*) berbasis **Tailwind CSS**. Jangan membuat file HTML terpisah per produk/halaman kecuali diminta eksplisit.
- `public/app.js` — Seluruh logika JavaScript, data katalog (`PRODUCTS_CATALOG`), routing hash, dan manajemen keranjang.
- `public/images/` — Satu-satunya folder penyimpanan aset gambar. Jangan menaruh file gambar lepas di root direktori.

---

## 5. Checklist Verifikasi Sebelum Selesai
Sebelum mengakhiri tugas, pastikan:
- Tidak ada referensi aset/gambar yang rusak (`public/images/...`).
- Seluruh `id` HTML yang dipanggil di `public/app.js` tersedia dan sesuai di `public/index.html`.
- Tidak ada tag HTML ganda, karakter nyasar, atau error sintaks JavaScript.
- Laporan akhir hanya menyebutkan file, perubahan, dan hasil pengecekan yang benar-benar diverifikasi.
