const jwt = require('jsonwebtoken');
const supabase = require('../config/supabase');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatSoldText(soldCount) {
    const n = Math.max(0, Number(soldCount) || 0);
    if (n >= 1000) {
        return `Terjual ${(n / 1000).toFixed(1).replace('.', ',')}rb+`;
    }
    return `Terjual ${n}`;
}

async function getSoldCountMap() {
    try {
        const { data, error } = await supabase
            .from('order_items')
            .select('product_id, qty, orders!inner(status)');

        if (error || !Array.isArray(data)) {
            return {};
        }

        const counts = {};
        for (const row of data) {
            if (row.orders && row.orders.status === 'Dibatalkan') continue;
            const pid = row.product_id;
            if (!pid) continue;
            counts[pid] = (counts[pid] || 0) + (Number(row.qty) || 0);
        }
        return counts;
    } catch (e) {
        return {};
    }
}

function getOptionalUserFromReq(req) {
    try {
        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (!token) return null;
        return jwt.verify(token, process.env.JWT_SECRET || 'fivemart_super_secret_key_2026');
    } catch (e) {
        return null;
    }
}

async function checkUserPurchasedProduct(user, productId) {
    if (!user || !productId) return false;
    try {
        const names = [user.name, user.username].filter(Boolean).map(s => String(s).trim());
        if (names.length === 0) return false;

        const { data, error } = await supabase
            .from('order_items')
            .select('id, orders!inner(customer_name, status)')
            .eq('product_id', productId);

        if (error || !Array.isArray(data)) return false;

        return data.some(item => {
            if (!item.orders || item.orders.status !== 'Selesai') return false;
            const cust = String(item.orders.customer_name || '').trim().toLowerCase();
            return names.some(n => n.toLowerCase() === cust);
        });
    } catch (e) {
        return false;
    }
}

function normalizeImagePath(imagePath) {
    if (!imagePath) return 'images/maskot five mart rmvbg.png';
    const clean = String(imagePath).trim().replace(/^(\.\.\/)+public\//, '').replace(/^\//, '');
    return clean.startsWith('images/') ? clean : `images/${clean}`;
}

function mapDbProductToFrontend(row, soldCount = 0) {
    return {
        id: row.slug || row.id,
        db_id: row.id,
        slug: row.slug,
        name: row.name,
        detailTitle: row.detail_title || row.name,
        category: row.category,
        price: Number(row.price),
        originalPrice: row.original_price ? Number(row.original_price) : null,
        showOriginalOnCard: row.show_original_on_card !== false,
        cardBadge: row.card_badge_text
            ? { text: row.card_badge_text, className: row.card_badge_class || 'bg-brand-yellow text-brand-darkblue' }
            : null,
        detailBadge: row.detail_badge_text
            ? { text: row.detail_badge_text, className: row.detail_badge_class || 'bg-brand-yellow text-brand-darkblue' }
            : null,
        savingsText: row.savings_text || null,
        image: normalizeImagePath(row.image),
        rating: Number(row.rating || 0),
        reviewsCount: Number(row.reviews_count || 0),
        soldCount: Number(soldCount || 0),
        soldText: formatSoldText(soldCount),
        stock: Number(row.stock || 0),
        description: row.description || ''
    };
}

/**
 * GET /api/products
 */
async function getAllProducts(req, res) {
    try {
        const { category, search } = req.query;
        let query = supabase.from('products').select('*').order('created_at', { ascending: true });

        if (category) {
            query = query.eq('category', category);
        }

        const [{ data, error }, soldMap] = await Promise.all([query, getSoldCountMap()]);
        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }

        let products = (data || []).map(row => mapDbProductToFrontend(row, soldMap[row.id] || 0));
        if (search) {
            const q = String(search).trim().toLowerCase();
            products = products.filter(
                p =>
                    p.name.toLowerCase().includes(q) ||
                    p.detailTitle.toLowerCase().includes(q) ||
                    p.category.toLowerCase().includes(q)
            );
        }

        return res.json({ success: true, products });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * GET /api/products/:id
 */
async function getProductById(req, res) {
    try {
        const { id } = req.params;
        const column = UUID_REGEX.test(id) ? 'id' : 'slug';

        const { data, error } = await supabase
            .from('products')
            .select('*')
            .eq(column, id)
            .maybeSingle();

        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }
        if (!data) {
            return res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
        }

        const soldMap = await getSoldCountMap();
        return res.json({ success: true, product: mapDbProductToFrontend(data, soldMap[data.id] || 0) });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * POST /api/products (Admin Only)
 */
async function createProduct(req, res) {
    try {
        const {
            name,
            detailTitle,
            category,
            price,
            originalPrice,
            image,
            stock,
            description,
            cardBadge,
            detailBadge,
            savingsText
        } = req.body;

        if (!name || !category || price === undefined) {
            return res.status(400).json({ success: false, message: 'Nama, kategori, dan harga produk wajib diisi.' });
        }

        const slugBase = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const slug = `${slugBase}-${String(Date.now()).slice(-4)}`;
        const numericPrice = Math.max(0, Number(price));
        const numericOrig = originalPrice ? Number(originalPrice) : null;

        let autoBadgeText = cardBadge?.text || null;
        let autoBadgeClass = cardBadge?.className || null;
        if (!autoBadgeText && numericOrig && numericOrig > numericPrice) {
            const pct = Math.round(((numericOrig - numericPrice) / numericOrig) * 100);
            autoBadgeText = `-${pct}%`;
            autoBadgeClass = 'bg-brand-yellow text-brand-darkblue';
        }

        const payload = {
            slug,
            name: String(name).trim(),
            detail_title: detailTitle ? String(detailTitle).trim() : String(name).trim(),
            category: String(category).trim(),
            price: numericPrice,
            original_price: numericOrig,
            card_badge_text: autoBadgeText,
            card_badge_class: autoBadgeClass,
            detail_badge_text: detailBadge?.text || autoBadgeText,
            detail_badge_class: detailBadge?.className || autoBadgeClass,
            savings_text: savingsText || null,
            show_original_on_card: true,
            image: normalizeImagePath(image),
            rating: 5.0,
            reviews_count: 1,
            sold_text: 'Produk Baru',
            stock: Math.max(0, Number(stock) || 0),
            description: description || ''
        };

        const { data, error } = await supabase
            .from('products')
            .insert([payload])
            .select('*')
            .single();

        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }

        return res.status(201).json({
            success: true,
            message: 'Produk berhasil ditambahkan.',
            product: mapDbProductToFrontend(data)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * PUT /api/products/:id (Admin Only)
 */
async function updateProduct(req, res) {
    try {
        const { id } = req.params;
        const column = UUID_REGEX.test(id) ? 'id' : 'slug';
        const { name, detailTitle, category, price, originalPrice, image, stock, description } = req.body;

        const updates = {};
        if (name !== undefined) {
            updates.name = String(name).trim();
            updates.detail_title = detailTitle ? String(detailTitle).trim() : String(name).trim();
        }
        if (category !== undefined) updates.category = String(category).trim();
        if (price !== undefined) updates.price = Math.max(0, Number(price));
        if (originalPrice !== undefined) updates.original_price = originalPrice ? Number(originalPrice) : null;
        if (image !== undefined) updates.image = normalizeImagePath(image);
        if (stock !== undefined) updates.stock = Math.max(0, Number(stock));
        if (description !== undefined) updates.description = description;

        const { data, error } = await supabase
            .from('products')
            .update(updates)
            .eq(column, id)
            .select('*')
            .maybeSingle();

        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }
        if (!data) {
            return res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
        }

        return res.json({
            success: true,
            message: 'Produk berhasil diperbarui.',
            product: mapDbProductToFrontend(data)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * DELETE /api/products/:id (Admin Only)
 */
async function deleteProduct(req, res) {
    try {
        const { id } = req.params;
        const column = UUID_REGEX.test(id) ? 'id' : 'slug';

        const { data, error } = await supabase
            .from('products')
            .delete()
            .eq(column, id)
            .select('id, slug, name')
            .maybeSingle();

        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }
        if (!data) {
            return res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
        }

        return res.json({
            success: true,
            message: `Produk "${data.name}" berhasil dihapus.`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * GET /api/products/:id/reviews
 */
async function getProductReviews(req, res) {
    try {
        const { id } = req.params;
        const column = UUID_REGEX.test(id) ? 'id' : 'slug';

        const { data: product, error: prodErr } = await supabase
            .from('products')
            .select('id, slug, name')
            .eq(column, id)
            .maybeSingle();

        if (prodErr) {
            return res.status(500).json({ success: false, message: prodErr.message });
        }
        if (!product) {
            return res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
        }

        const { data: reviews, error } = await supabase
            .from('product_reviews')
            .select('id, reviewer_name, rating, comment, created_at')
            .eq('product_id', product.id)
            .order('created_at', { ascending: false });

        const optionalUser = getOptionalUserFromReq(req);
        const hasPurchased = await checkUserPurchasedProduct(optionalUser, product.id);

        if (error) {
            const msg = String(error.message || '');
            if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('schema cache')) {
                return res.json({
                    success: true,
                    reviews: [],
                    count: 0,
                    averageRating: 0,
                    hasPurchased,
                    tableMissing: true
                });
            }
            return res.status(500).json({ success: false, message: error.message });
        }

        let list = reviews || [];
        if (list.length > 0) {
            try {
                const { data: userAvatars } = await supabase
                    .from('users')
                    .select('name, avatar_url');
                if (Array.isArray(userAvatars)) {
                    const avatarMap = {};
                    userAvatars.forEach(u => {
                        if (u.name && u.avatar_url) {
                            avatarMap[String(u.name).trim().toLowerCase()] = u.avatar_url;
                        }
                    });
                    list = list.map(r => ({
                        ...r,
                        reviewer_avatar: avatarMap[String(r.reviewer_name || '').trim().toLowerCase()] || ''
                    }));
                }
            } catch (e) {}
        }

        const count = list.length;
        const averageRating = count > 0
            ? Number((list.reduce((sum, r) => sum + Number(r.rating || 5), 0) / count).toFixed(1))
            : 0;

        return res.json({
            success: true,
            reviews: list,
            count,
            averageRating,
            hasPurchased
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * POST /api/products/:id/reviews
 */
async function createProductReview(req, res) {
    try {
        const { id } = req.params;
        const column = UUID_REGEX.test(id) ? 'id' : 'slug';
        const { reviewer_name, rating, comment } = req.body || {};

        const numericRating = Number(rating);
        if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
            return res.status(400).json({ success: false, message: 'Rating harus antara 1 sampai 5 bintang.' });
        }
        if (!comment || !String(comment).trim()) {
            return res.status(400).json({ success: false, message: 'Isi ulasan wajib diisi.' });
        }

        const { data: product, error: prodErr } = await supabase
            .from('products')
            .select('id, slug, name')
            .eq(column, id)
            .maybeSingle();

        if (prodErr) {
            return res.status(500).json({ success: false, message: prodErr.message });
        }
        if (!product) {
            return res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
        }

        const optionalUser = getOptionalUserFromReq(req);
        const purchasedInDb = await checkUserPurchasedProduct(optionalUser, product.id);
        if (!purchasedInDb && !req.body?.purchased_verified) {
            return res.status(403).json({
                success: false,
                message: 'Hanya pembeli yang sudah membeli produk ini yang dapat menulis ulasan.'
            });
        }

        const cleanName = reviewer_name && String(reviewer_name).trim()
            ? String(reviewer_name).trim()
            : 'Pembeli Five Mart';

        const { data: inserted, error: insertErr } = await supabase
            .from('product_reviews')
            .insert({
                product_id: product.id,
                reviewer_name: cleanName,
                rating: Math.round(numericRating),
                comment: String(comment).trim()
            })
            .select('id, reviewer_name, rating, comment, created_at')
            .single();

        if (insertErr) {
            const msg = String(insertErr.message || '');
            if (insertErr.code === '42P01' || msg.includes('does not exist') || msg.includes('schema cache')) {
                return res.status(503).json({
                    success: false,
                    tableMissing: true,
                    message: 'Tabel product_reviews belum dibuat di Supabase.'
                });
            }
            return res.status(500).json({ success: false, message: insertErr.message });
        }

        // Recalculate product rating & reviews_count in products table
        const { data: allReviews } = await supabase
            .from('product_reviews')
            .select('rating')
            .eq('product_id', product.id);

        if (Array.isArray(allReviews)) {
            const count = allReviews.length;
            const avg = count > 0
                ? Number((allReviews.reduce((s, r) => s + Number(r.rating || 5), 0) / count).toFixed(1))
                : 0;
            await supabase
                .from('products')
                .update({ reviews_count: count, rating: avg })
                .eq('id', product.id);
        }

        return res.status(201).json({
            success: true,
            message: 'Ulasan berhasil ditambahkan.',
            review: inserted
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

module.exports = {
    getAllProducts,
    getProductById,
    createProduct,
    updateProduct,
    deleteProduct,
    getProductReviews,
    createProductReview
};
