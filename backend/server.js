const path = require('path');
const dotenv = require('dotenv');
const express = require('express');
const cors = require('cors');

// Load environment variables
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const authRoutes = require('./routes/authRoutes');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');
const returnRoutes = require('./routes/returnRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

const publicDir = path.join(__dirname, '../public');
const adminDir = path.join(__dirname, '../admin');
const imagesDir = path.join(__dirname, '../public/images');
const rootDir = path.join(__dirname, '..');

// Konfigurasi CORS dasar agar frontend lokal bisa mengakses API tanpa hambatan
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// ==================== 1. REST API ROUTES ====================
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        service: 'Five Mart API',
        timestamp: new Date().toISOString()
    });
});

app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/returns', returnRoutes);

// 404 handler khusus endpoint API agar tidak jatuh ke static/HTML fallback
app.use('/api/*', (req, res) => {
    res.status(404).json({
        success: false,
        message: 'Endpoint API tidak ditemukan.'
    });
});

// ==================== 2. PROTEKSI FILE SENSITIF ====================
app.use(['/backend', '/.env', '/.gitignore', '/AGENTS.md'], (req, res) => {
    res.status(404).send('Not found');
});

// ==================== 3. STATIC FILE SERVING ====================
// Sajikan folder admin di /admin (http://localhost:5000/admin/)
app.use('/admin', express.static(adminDir));

// Sajikan folder public/images di /images
app.use('/images', express.static(imagesDir));

// Sajikan folder public di / (http://localhost:5000/ -> public/index.html & /images/*)
app.use(express.static(publicDir));

// Sajikan public/images juga di root agar halaman legacy (halaman produk *.html) tetap bisa memuat gambar
app.use(express.static(imagesDir));

// Sajikan root proyek agar halaman detail produk di root dan /public/... tetap dapat diakses
app.use(express.static(rootDir, { dotfiles: 'ignore' }));

// Root entry point
app.get('/', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(PORT, () => {
    console.log(`Five Mart Server berjalan di http://localhost:${PORT}`);
    console.log(`- Storefront : http://localhost:${PORT}/`);
    console.log(`- Admin/Kasir: http://localhost:${PORT}/admin/`);
    console.log(`- Health API : http://localhost:${PORT}/api/health`);
});
