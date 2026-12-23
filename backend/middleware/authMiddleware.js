const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'fivemart_super_secret_key_2026';

/**
 * Verifikasi token JWT dari header Authorization: Bearer <token>
 */
function verifyToken(req, res, next) {
    const authHeader = req.headers.authorization || req.headers.Authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            message: 'Akses ditolak. Token otentikasi tidak ditemukan.'
        });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
        return res.status(401).json({
            success: false,
            message: 'Token otentikasi kosong.'
        });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({
            success: false,
            message: 'Token tidak valid atau sudah kedaluwarsa.'
        });
    }
}

/**
 * Opsional: decode JWT jika ada header Authorization, tetap lanjut jika tidak ada
 */
function optionalVerifyToken(req, res, next) {
    const authHeader = req.headers.authorization || req.headers.Authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        if (token) {
            try {
                req.user = jwt.verify(token, JWT_SECRET);
            } catch (err) {
                req.user = null;
            }
        }
    }
    next();
}

/**
 * Proteksi khusus route Admin
 */
function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({
            success: false,
            message: 'Akses ditolak (RBAC). Fitur ini khusus Administrator.'
        });
    }
    next();
}

/**
 * Proteksi kelola produk (Admin & Penjual)
 */
function requireSellerOrAdmin(req, res, next) {
    if (!req.user || !['admin', 'penjual'].includes(req.user.role)) {
        return res.status(403).json({
            success: false,
            message: 'Akses ditolak (RBAC). Fitur ini khusus Penjual atau Administrator.'
        });
    }
    next();
}

/**
 * Proteksi route Staff/Penjual (Admin, Kasir, Penjual)
 */
function requireStaff(req, res, next) {
    if (!req.user || !['admin', 'kasir', 'penjual'].includes(req.user.role)) {
        return res.status(403).json({
            success: false,
            message: 'Akses ditolak (RBAC). Diperlukan akun Admin, Kasir, atau Penjual.'
        });
    }
    next();
}

module.exports = {
    verifyToken,
    optionalVerifyToken,
    requireAdmin,
    requireSellerOrAdmin,
    requireStaff
};
