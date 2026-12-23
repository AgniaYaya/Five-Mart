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
app.use(['/backend', '/api/index.js', '/.env', '/.gitignore', '/AGENTS.md', '/vercel.json', '/package.json'], (req, res) => {
    res.status(404).send('Not found');
});

// ==================== 3. CLEAN URL & STATIC FILE SERVING ====================
// Redirect legacy .html & /public/* URLs ke Clean URL
app.get(['/index.html', '/public', '/public/', '/public/index.html'], (req, res) => {
    res.redirect(301, '/');
});

app.get(['/login.html', '/public/login.html', '/public/login'], (req, res) => {
    res.redirect(301, '/login');
});

app.get(['/register.html', '/public/register.html', '/public/register'], (req, res) => {
    res.redirect(301, '/register');
});

app.get(['/profile.html', '/public/profile.html', '/public/profile'], (req, res) => {
    res.redirect(301, '/profile');
});

app.get('/admin/index.html', (req, res) => {
    res.redirect(301, '/admin');
});

// Sajikan folder admin di /admin tanpa trailing slash redirect
app.get('/admin', (req, res) => {
    if (req.path === '/admin/') {
        return res.redirect(301, '/admin');
    }
    res.sendFile(path.join(adminDir, 'index.html'));
});
app.use('/admin', express.static(adminDir, { index: false, redirect: false }));

// Sajikan folder public/images di /images
app.use('/images', express.static(imagesDir));

// Sajikan folder public di / dengan dukungan Clean URL (.html otomatis)
app.use(express.static(publicDir, { extensions: ['html'], redirect: false }));

// Sajikan public/images juga di root agar halaman legacy tetap bisa memuat gambar
app.use(express.static(imagesDir));

// Sajikan root proyek untuk halaman detail produk legacy jika masih diakses
app.use(express.static(rootDir, { dotfiles: 'ignore', index: false }));

// Root entry point
app.get('/', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
});

if (require.main === module && !process.env.VERCEL) {
    app.listen(PORT, () => {
        console.log(`Five Mart Server berjalan di http://localhost:${PORT}`);
        console.log(`- Storefront : http://localhost:${PORT}/`);
        console.log(`- Admin/Kasir: http://localhost:${PORT}/admin`);
        console.log(`- Health API : http://localhost:${PORT}/api/health`);
    });
}

module.exports = app;
