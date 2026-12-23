const express = require('express');
const router = express.Router();
const {
    getAllProducts,
    getProductById,
    createProduct,
    updateProduct,
    deleteProduct,
    getProductReviews,
    createProductReview
} = require('../controllers/productController');
const { verifyToken, requireSellerOrAdmin } = require('../middleware/authMiddleware');

router.get('/', getAllProducts);
router.get('/:id/reviews', getProductReviews);
router.post('/:id/reviews', createProductReview);
router.get('/:id', getProductById);
router.post('/', verifyToken, requireSellerOrAdmin, createProduct);
router.put('/:id', verifyToken, requireSellerOrAdmin, updateProduct);
router.delete('/:id', verifyToken, requireSellerOrAdmin, deleteProduct);

module.exports = router;
