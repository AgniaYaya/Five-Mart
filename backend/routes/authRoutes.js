const express = require('express');
const router = express.Router();
const {
    register,
    login,
    getMe,
    getProfile,
    updateProfile,
    listUsers,
    createStaffUser,
    toggleUserActive
} = require('../controllers/authController');
const { verifyToken, requireAdmin } = require('../middleware/authMiddleware');

router.post('/register', register);
router.post('/login', login);
router.get('/me', verifyToken, getMe);
router.get('/profile', verifyToken, getProfile);
router.put('/profile', verifyToken, updateProfile);
router.get('/users', verifyToken, requireAdmin, listUsers);
router.post('/users', verifyToken, requireAdmin, createStaffUser);
router.patch('/users/:id/toggle', verifyToken, requireAdmin, toggleUserActive);

module.exports = router;
