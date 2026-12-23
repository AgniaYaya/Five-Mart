const express = require('express');
const router = express.Router();
const {
    createReturnRequest,
    getMyReturns,
    getAllReturns,
    updateReturnStatus
} = require('../controllers/returnController');
const { verifyToken, requireStaff } = require('../middleware/authMiddleware');

// Pembeli mengajukan dan melihat daftar retur miliknya
router.post('/', verifyToken, createReturnRequest);
router.get('/my', verifyToken, getMyReturns);

// Admin & Kasir melihat semua pengajuan retur dan memperbarui status
router.get('/', verifyToken, requireStaff, getAllReturns);
router.patch('/:id/status', verifyToken, requireStaff, updateReturnStatus);

module.exports = router;
