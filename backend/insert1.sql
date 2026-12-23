-- ============================================================================
-- Five Mart Database Schema & Initial Seed Data
-- Jalankan script ini di Supabase SQL Editor
-- ============================================================================

-- Aktifkan pgcrypto untuk generate UUID dan bcrypt hash ($2a$10$...)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. TABEL USERS (Admin, Kasir, Penjual, Pembeli - Pure JWT Auth)
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT UNIQUE,
    phone TEXT,
    city TEXT,
    address TEXT,
    store_name TEXT,
    bank_name TEXT,
    bank_account TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'pembeli' CHECK (role IN ('admin', 'kasir', 'user', 'pembeli', 'penjual')),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Pastikan kolom tambahan tersedia jika tabel sudah dibuat sebelumnya
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS store_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bank_account TEXT;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'kasir', 'user', 'pembeli', 'penjual'));

-- ============================================================================
-- 2. TABEL PRODUCTS (Katalog Produk & Detail Halaman Produk)
-- ============================================================================
CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    detail_title TEXT NOT NULL,
    category TEXT NOT NULL,
    price INTEGER NOT NULL CHECK (price >= 0),
    original_price INTEGER,
    card_badge_text TEXT,
    card_badge_class TEXT,
    detail_badge_text TEXT,
    detail_badge_class TEXT,
    savings_text TEXT,
    show_original_on_card BOOLEAN NOT NULL DEFAULT TRUE,
    image TEXT NOT NULL,
    rating NUMERIC(2,1) NOT NULL DEFAULT 5.0,
    reviews_count INTEGER NOT NULL DEFAULT 0,
    sold_text TEXT NOT NULL DEFAULT 'Terjual 100+',
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. TABEL ORDERS (Pesanan Online & Transaksi Kasir POS)
-- ============================================================================
CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_code TEXT UNIQUE NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL DEFAULT 'Pelanggan Online',
    channel TEXT NOT NULL DEFAULT 'Online' CHECK (channel IN ('Online', 'Kasir')),
    status TEXT NOT NULL DEFAULT 'Diproses' CHECK (status IN ('Diproses', 'Selesai', 'Dibatalkan')),
    total_amount INTEGER NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    paid_amount INTEGER NOT NULL DEFAULT 0,
    change_amount INTEGER NOT NULL DEFAULT 0,
    cashier_name TEXT NOT NULL DEFAULT 'Sistem',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 4. TABEL ORDER_ITEMS (Rincian Item per Pesanan)
-- ============================================================================
CREATE TABLE IF NOT EXISTS order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id UUID REFERENCES products(id) ON DELETE SET NULL,
    product_slug TEXT,
    product_name TEXT NOT NULL,
    category TEXT,
    price INTEGER NOT NULL CHECK (price >= 0),
    qty INTEGER NOT NULL CHECK (qty > 0),
    subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. TABEL RETURNS (Pengajuan Retur Produk Pembeli)
-- ============================================================================
CREATE TABLE IF NOT EXISTS returns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    return_code TEXT NOT NULL UNIQUE,
    order_code TEXT NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL,
    product_name TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
    reason TEXT NOT NULL,
    solution TEXT NOT NULL DEFAULT 'Tukar Produk Baru',
    description TEXT NOT NULL,
    evidence_image TEXT,
    status TEXT NOT NULL DEFAULT 'Menunggu Konfirmasi' CHECK (status IN ('Menunggu Konfirmasi', 'Disetujui', 'Barang Diterima Toko', 'Selesai', 'Ditolak')),
    admin_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- SEED DATA: AKUN DEFAULT (Password sudah di-hash bcrypt via pgcrypto)
-- Admin default : username = admin  | password = admin123
-- Kasir default : username = kasir  | password = kasir123
-- ============================================================================
INSERT INTO users (username, name, email, password_hash, role, active)
VALUES
    (
        'admin',
        'Raka Pratama',
        'admin@fivemart.id',
        crypt('admin123', gen_salt('bf', 10)),
        'admin',
        TRUE
    ),
    (
        'kasir',
        'Sinta Dewi',
        'kasir@fivemart.id',
        crypt('kasir123', gen_salt('bf', 10)),
        'kasir',
        TRUE
    )
ON CONFLICT (username) DO NOTHING;

-- ============================================================================
-- SEED DATA: PRODUK AWAL FIVE MART
-- ============================================================================
INSERT INTO products (
    slug,
    name,
    detail_title,
    category,
    price,
    original_price,
    card_badge_text,
    card_badge_class,
    detail_badge_text,
    detail_badge_class,
    savings_text,
    show_original_on_card,
    image,
    rating,
    reviews_count,
    sold_text,
    stock,
    description
)
VALUES
    (
        'sania-beras',
        'Sania Beras Premium 5KG',
        'Sania Beras Premium 5KG',
        'Kebutuhan Dapur',
        85000,
        100000,
        '-15%',
        'bg-brand-yellow text-brand-darkblue',
        '-15% OFF',
        'bg-brand-yellow text-brand-darkblue',
        NULL,
        TRUE,
        'images/beras sania.jpg',
        4.5,
        128,
        'Terjual 1,2rb+',
        45,
        'Beras Sania Premium dihasilkan dari padi pilihan yang diproses dengan teknologi modern sehingga menghasilkan beras putih, bersih, dan pulen. Cocok untuk hidangan keluarga sehari-hari. Beras ini tidak mengandung pemutih, pengawet, dan pewangi buatan.'
    ),
    (
        'sabun-lifebuoy',
        'Sabun LifeBuoy Cair 500ML',
        'Sabun Lifebuoy Cair Total 10 Pouch 500ML',
        'Kebutuhan Rumah',
        32000,
        40000,
        NULL,
        NULL,
        NULL,
        NULL,
        'Hemat 20%',
        FALSE,
        'images/sabun lifebuoy.jpg',
        5.0,
        340,
        'Terjual 3,5rb+',
        120,
        'Lifebuoy Sabun Mandi Cair Total 10 dengan formula pelindung mutakhir Active Silver+ melindungi Anda sekeluarga dari 10 jenis kuman penyebab masalah kesehatan. Busa yang melimpah membersihkan secara mendalam hingga ke pori-pori dan memberikan kesegaran sepanjang hari. Kemasan isi ulang (pouch) 500ml yang ekonomis.'
    ),
    (
        'kuaci-rebo',
        'Kuaci Rebo 150GR',
        'Kuaci Rebo 150GR Rasa Original',
        'Makanan',
        8000,
        NULL,
        'TERLARIS',
        'bg-brand-blue text-white',
        'TERLARIS',
        'bg-brand-blue text-white',
        NULL,
        TRUE,
        'images/kuaci rebo.jpg',
        5.0,
        850,
        'Terjual 10rb+',
        245,
        'Kuaci Rebo adalah camilan biji bunga matahari pilihan yang dipanggang dengan suhu yang tepat untuk menghasilkan tekstur renyah dan rasa gurih yang pas. Sangat cocok dinikmati saat bersantai, menonton film, mengerjakan tugas, atau saat berkumpul bersama teman dan keluarga. Dilengkapi dengan kemasan zip lock agar tetap renyah setelah dibuka.'
    ),
    (
        'sunco-minyak',
        'Sunco Minyak Goreng 2L',
        'Sunco Minyak Goreng Pouch 2L',
        'Kebutuhan Dapur',
        52000,
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        TRUE,
        'images/minyak sunco.jpg',
        4.5,
        520,
        'Terjual 4,2rb+',
        68,
        'Sunco Minyak Goreng terbuat dari buah kelapa sawit segar pilihan yang diproses melalui 5 tahapan pengolahan (2 kali penyaringan dan 3 kali pemurnian). Menghasilkan minyak goreng yang bening, tidak mudah beku, dan lebih sedikit menempel pada makanan sehingga lebih nyaman di tenggorokan. Cocok untuk segala jenis masakan keluarga.'
    )
ON CONFLICT (slug) DO NOTHING;

-- ============================================================================
-- SEED DATA: CONTOH PESANAN AWAL
-- ============================================================================
INSERT INTO orders (order_code, customer_name, channel, status, total_amount, paid_amount, change_amount, cashier_name)
VALUES
    ('TRX-261101', 'Budi Santoso', 'Online', 'Selesai', 170000, 170000, 0, 'Sistem'),
    ('TRX-261102', 'Pelanggan Walk-in', 'Kasir', 'Selesai', 76000, 100000, 24000, 'Sinta Dewi'),
    ('TRX-261103', 'Nadia Putri', 'Online', 'Diproses', 64000, 64000, 0, 'Sistem')
ON CONFLICT (order_code) DO NOTHING;

INSERT INTO order_items (order_id, product_id, product_slug, product_name, category, price, qty, subtotal)
SELECT o.id, p.id, p.slug, p.name, p.category, p.price, 2, p.price * 2
FROM orders o, products p
WHERE o.order_code = 'TRX-261101' AND p.slug = 'sania-beras'
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id);

INSERT INTO order_items (order_id, product_id, product_slug, product_name, category, price, qty, subtotal)
SELECT o.id, p.id, p.slug, p.name, p.category, p.price, 1, p.price
FROM orders o, products p
WHERE o.order_code = 'TRX-261102' AND p.slug = 'sunco-minyak'
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.product_slug = 'sunco-minyak');

INSERT INTO order_items (order_id, product_id, product_slug, product_name, category, price, qty, subtotal)
SELECT o.id, p.id, p.slug, p.name, p.category, p.price, 3, p.price * 3
FROM orders o, products p
WHERE o.order_code = 'TRX-261102' AND p.slug = 'kuaci-rebo'
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.product_slug = 'kuaci-rebo');

INSERT INTO order_items (order_id, product_id, product_slug, product_name, category, price, qty, subtotal)
SELECT o.id, p.id, p.slug, p.name, p.category, p.price, 2, p.price * 2
FROM orders o, products p
WHERE o.order_code = 'TRX-261103' AND p.slug = 'sabun-lifebuoy'
  AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id);

-- ============================================================================
-- 5. TABEL PRODUCT_REVIEWS (Ulasan Produk Nyata)
-- ============================================================================
CREATE TABLE IF NOT EXISTS product_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    reviewer_name TEXT NOT NULL DEFAULT 'Pembeli Five Mart',
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_created
    ON product_reviews (product_id, created_at DESC);
