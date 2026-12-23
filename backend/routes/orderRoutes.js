const express = require('express');
const router = express.Router();
const {
    createOrder,
    getAllOrders,
    getMyOrders,
    updateOrderStatus,
    confirmOrderReceived
} = require('../controllers/orderController');
const { verifyToken, optionalVerifyToken, requireStaff } = require('../middleware/authMiddleware');

// Checkout pelanggan (publik / opsional JWT) atau POS kasir
router.post('/', optionalVerifyToken, createOrder);

// Riwayat & konfirmasi terima pesanan user yang sedang login (Pembeli)
router.get('/my', verifyToken, getMyOrders);
router.patch('/:id/confirm-received', verifyToken, confirmOrderReceived);

// Daftar & update status pesanan (Admin, Kasir, Penjual)
router.get('/', verifyToken, requireStaff, getAllOrders);
router.patch('/:id/status', verifyToken, requireStaff, updateOrderStatus);

module.exports = router;
