const supabase = require('../config/supabase');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function computeServerPromoDiscount(promoCode, subtotal) {
    const code = String(promoCode || '').trim().toUpperCase();
    if (!code || subtotal <= 0) return 0;
    if (code === 'HEMAT5' && subtotal >= 50000) return Math.min(subtotal, 5000);
    if (code === 'FIVE10' && subtotal >= 100000) return Math.min(subtotal, Math.min(15000, Math.round(subtotal * 0.1)));
    return 0;
}

function formatOrderForFrontend(order) {
    const items = Array.isArray(order.order_items) ? order.order_items : [];
    const created = order.created_at ? new Date(order.created_at) : new Date();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const date = `${String(created.getDate()).padStart(2, '0')} ${months[created.getMonth()]} ${created.getFullYear()}`;
    const time = `${String(created.getHours()).padStart(2, '0')}:${String(created.getMinutes()).padStart(2, '0')}`;

    const itemsSummary = items.map(i => `${i.product_name} (${i.qty}x)`).join(', ') || 'Pesanan Five Mart';
    const itemCount = items.reduce((s, i) => s + Number(i.qty || 0), 0) || 1;
    const category = items[0]?.category || 'Umum';

    return {
        db_id: order.id,
        id: order.order_code,
        customer: order.customer_name,
        itemsSummary,
        itemCount,
        category,
        date,
        time,
        channel: order.channel,
        status: order.status,
        amount: Number(order.total_amount),
        paidAmount: Number(order.paid_amount || order.total_amount),
        changeAmount: Number(order.change_amount || 0),
        cashier: order.cashier_name || 'Sistem',
        courierName: order.courier_name || '',
        courierPhone: order.courier_phone || '',
        trackingNote: order.tracking_note || '',
        items
    };
}

/**
 * POST /api/orders
 * Menyimpan checkout pelanggan online atau transaksi Kasir POS ke Supabase
 * serta mengurangi stok produk secara otomatis.
 */
async function createOrder(req, res) {
    try {
        if (!req.user || !req.user.id) {
            return res.status(401).json({
                success: false,
                message: 'Silakan login terlebih dahulu untuk melakukan checkout.'
            });
        }

        const {
            customer_name,
            channel = 'Online',
            paid_amount,
            cashier_name,
            shipping_fee = 0,
            promo_code = null,
            items
        } = req.body;

        const isStaff = ['admin', 'kasir', 'penjual'].includes(req.user.role);
        if (channel === 'Kasir' && !isStaff) {
            return res.status(403).json({
                success: false,
                message: 'Akses ditolak. Transaksi Kasir/POS hanya untuk Admin atau Kasir.'
            });
        }

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Keranjang belanja kosong.'
            });
        }

        // Ambil produk dari database untuk verifikasi harga dan stok yang valid
        const { data: dbProducts, error: prodErr } = await supabase
            .from('products')
            .select('*');

        if (prodErr) {
            return res.status(500).json({ success: false, message: prodErr.message });
        }

        const resolvedItems = [];
        let totalAmount = 0;

        for (const reqItem of items) {
            const qty = Math.max(1, Number(reqItem.qty) || 1);
            const ref = String(reqItem.product_id || reqItem.slug || reqItem.id || '');
            const product = (dbProducts || []).find(
                p => p.id === ref || p.slug === ref || p.name === reqItem.name
            );

            if (!product) {
                return res.status(404).json({
                    success: false,
                    message: `Produk "${ref}" tidak ditemukan di database.`
                });
            }

            if (Number(product.stock) < qty) {
                return res.status(400).json({
                    success: false,
                    message: `Stok "${product.name}" tidak mencukupi (tersisa ${product.stock}).`
                });
            }

            const subtotal = Number(product.price) * qty;
            totalAmount += subtotal;

            resolvedItems.push({
                product,
                qty,
                subtotal
            });
        }

        const validChannel = channel === 'Kasir' ? 'Kasir' : 'Online';
        const appliedShippingFee =
            validChannel === 'Online' && totalAmount < 100000
                ? Math.max(0, Number(shipping_fee) || 0)
                : 0;
        const promoDiscount = validChannel === 'Online' ? computeServerPromoDiscount(promo_code, totalAmount) : 0;
        const grandTotal = Math.max(0, totalAmount - promoDiscount) + appliedShippingFee;
        const initialStatus = validChannel === 'Kasir' ? 'Selesai' : 'Diproses';
        const paid = paid_amount !== undefined ? Number(paid_amount) : grandTotal;

        if (validChannel === 'Kasir' && paid < grandTotal) {
            return res.status(400).json({
                success: false,
                message: 'Nominal tunai kurang dari total tagihan.'
            });
        }

        const change = Math.max(0, paid - grandTotal);
        const prefix = validChannel === 'Kasir' ? 'POS' : 'TRX';
        const orderCode = `${prefix}-${String(Date.now()).slice(-6)}`;

        const { data: createdOrder, error: orderErr } = await supabase
            .from('orders')
            .insert([
                {
                    order_code: orderCode,
                    user_id: req.user.id,
                    customer_name: String(customer_name || req.user.name || 'Pelanggan Online').trim() || 'Pelanggan Online',
                    channel: validChannel,
                    status: initialStatus,
                    total_amount: grandTotal,
                    paid_amount: paid,
                    change_amount: change,
                    cashier_name: validChannel === 'Kasir' ? (cashier_name || req.user.name || 'Kasir') : (cashier_name || 'Sistem')
                }
            ])
            .select('*')
            .single();

        if (orderErr) {
            return res.status(500).json({ success: false, message: orderErr.message });
        }

        const orderItemsPayload = resolvedItems.map(({ product, qty, subtotal }) => ({
            order_id: createdOrder.id,
            product_id: product.id,
            product_slug: product.slug,
            product_name: product.name,
            category: product.category,
            price: Number(product.price),
            qty,
            subtotal
        }));

        const { data: insertedItems, error: itemsErr } = await supabase
            .from('order_items')
            .insert(orderItemsPayload)
            .select('*');

        if (itemsErr) {
            return res.status(500).json({ success: false, message: itemsErr.message });
        }

        // Kurangi stok setiap produk di Supabase
        for (const { product, qty } of resolvedItems) {
            const newStock = Math.max(0, Number(product.stock) - qty);
            await supabase
                .from('products')
                .update({ stock: newStock })
                .eq('id', product.id);
        }

        const formatted = formatOrderForFrontend({
            ...createdOrder,
            order_items: insertedItems || []
        });

        return res.status(201).json({
            success: true,
            message: 'Pesanan berhasil dibuat.',
            order: formatted
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * GET /api/orders (Staff: Admin & Kasir)
 */
async function getAllOrders(req, res) {
    try {
        const { status } = req.query;
        let query = supabase
            .from('orders')
            .select('*, order_items(*)')
            .order('created_at', { ascending: false });

        if (status && status !== 'Semua') {
            query = query.eq('status', status);
        }

        const { data, error } = await query;
        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }

        return res.json({
            success: true,
            orders: (data || []).map(formatOrderForFrontend)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * GET /api/orders/my (Authenticated User - Riwayat Pesanan Saya)
 */
async function getMyOrders(req, res) {
    try {
        const { data, error } = await supabase
            .from('orders')
            .select('*, order_items(*)')
            .eq('user_id', req.user.id)
            .order('created_at', { ascending: false });

        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }

        return res.json({
            success: true,
            orders: (data || []).map(formatOrderForFrontend)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * PATCH /api/orders/:id/status (Staff: Admin & Kasir)
 */
async function updateOrderStatus(req, res) {
    try {
        const { id } = req.params;
        const { status, courier_name, courier_phone, tracking_note } = req.body;

        if (!['Diproses', 'Dikirim', 'Selesai', 'Dibatalkan'].includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Status pesanan tidak valid.'
            });
        }

        const column = UUID_REGEX.test(id) ? 'id' : 'order_code';
        const updates = { status };
        if (courier_name !== undefined) updates.courier_name = courier_name ? String(courier_name).trim() : null;
        if (courier_phone !== undefined) updates.courier_phone = courier_phone ? String(courier_phone).trim() : null;
        if (tracking_note !== undefined) updates.tracking_note = tracking_note ? String(tracking_note).trim() : null;

        let { data, error } = await supabase
            .from('orders')
            .update(updates)
            .eq(column, id)
            .select('*, order_items(*)')
            .maybeSingle();

        // Fallback if optional courier columns do not exist yet in Supabase schema
        if (error && (String(error.message || '').includes('courier_') || String(error.message || '').includes('tracking_note') || String(error.message || '').includes('schema cache'))) {
            const fallback = await supabase
                .from('orders')
                .update({ status })
                .eq(column, id)
                .select('*, order_items(*)')
                .maybeSingle();
            data = fallback.data;
            error = fallback.error;
        }

        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }
        if (!data) {
            return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan.' });
        }

        return res.json({
            success: true,
            message: `Status pesanan ${data.order_code} diperbarui menjadi ${status}.`,
            order: formatOrderForFrontend(data)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * PATCH /api/orders/:id/confirm-received (Authenticated Buyer)
 */
async function confirmOrderReceived(req, res) {
    try {
        const { id } = req.params;
        const column = UUID_REGEX.test(id) ? 'id' : 'order_code';

        const { data: existing, error: fetchErr } = await supabase
            .from('orders')
            .select('id, user_id, order_code, status')
            .eq(column, id)
            .maybeSingle();

        if (fetchErr) {
            return res.status(500).json({ success: false, message: fetchErr.message });
        }
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan.' });
        }
        if (existing.user_id && existing.user_id !== req.user.id) {
            return res.status(403).json({ success: false, message: 'Anda tidak memiliki izin mengonfirmasi pesanan ini.' });
        }

        const { data, error } = await supabase
            .from('orders')
            .update({ status: 'Selesai' })
            .eq('id', existing.id)
            .select('*, order_items(*)')
            .single();

        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }

        return res.json({
            success: true,
            message: `Pesanan ${data.order_code} telah dikonfirmasi diterima.`,
            order: formatOrderForFrontend(data)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

module.exports = {
    createOrder,
    getAllOrders,
    getMyOrders,
    updateOrderStatus,
    confirmOrderReceived
};
