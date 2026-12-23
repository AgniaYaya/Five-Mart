const fs = require('fs');
const os = require('os');
const path = require('path');
const supabase = require('../config/supabase');

const RETURNS_FILE = path.join(__dirname, '../data/returns.json');
const TMP_RETURNS_FILE = path.join(os.tmpdir(), 'fivemart-returns.json');
const ALLOWED_RETURN_STATUSES = [
    'Menunggu Konfirmasi',
    'Disetujui',
    'Barang Diterima Toko',
    'Selesai',
    'Ditolak'
];

function isMissingReturnsTableError(err) {
    const msg = String(err?.message || '').toLowerCase();
    const code = String(err?.code || '');
    return (
        code === 'PGRST205' ||
        code === '42P01' ||
        msg.includes('returns') && (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find'))
    );
}

function readLocalReturns() {
    try {
        const sourceFile = process.env.VERCEL && fs.existsSync(TMP_RETURNS_FILE)
            ? TMP_RETURNS_FILE
            : RETURNS_FILE;
        if (!fs.existsSync(sourceFile)) return [];
        const raw = fs.readFileSync(sourceFile, 'utf8');
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
        return [];
    }
}

function writeLocalReturns(list) {
    const targetFile = process.env.VERCEL ? TMP_RETURNS_FILE : RETURNS_FILE;
    const dir = path.dirname(targetFile);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(targetFile, JSON.stringify(list, null, 2), 'utf8');
}

function formatReturnRecord(r) {
    const created = r.created_at ? new Date(r.created_at) : new Date();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const date = `${String(created.getDate()).padStart(2, '0')} ${months[created.getMonth()]} ${created.getFullYear()}`;
    const time = `${String(created.getHours()).padStart(2, '0')}:${String(created.getMinutes()).padStart(2, '0')}`;

    return {
        id: r.return_code || r.id,
        db_id: r.id,
        order_code: r.order_code,
        user_id: r.user_id || null,
        customer_name: r.customer_name || 'Pembeli',
        product_name: r.product_name,
        qty: Number(r.qty || 1),
        reason: r.reason,
        solution: r.solution || 'Tukar Produk Baru',
        description: r.description || '',
        evidence_image: r.evidence_image || '',
        status: r.status || 'Menunggu Konfirmasi',
        admin_note: r.admin_note || '',
        created_at: r.created_at,
        updated_at: r.updated_at || r.created_at,
        date,
        time
    };
}

/**
 * POST /api/returns (Authenticated Buyer)
 */
async function createReturnRequest(req, res) {
    try {
        const {
            order_code,
            product_name,
            qty = 1,
            reason,
            solution = 'Tukar Produk Baru',
            description = '',
            evidence_image = ''
        } = req.body || {};

        if (!order_code || !product_name || !reason || !String(description).trim()) {
            return res.status(400).json({
                success: false,
                message: 'Kode pesanan, produk, alasan retur, dan keterangan keluhan wajib diisi.'
            });
        }

        const cleanOrderCode = String(order_code).trim();
        const { data: orderData, error: orderErr } = await supabase
            .from('orders')
            .select('id, order_code, user_id, customer_name, status')
            .eq('order_code', cleanOrderCode)
            .maybeSingle();

        if (orderErr) {
            return res.status(500).json({ success: false, message: orderErr.message });
        }
        if (!orderData) {
            return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan.' });
        }
        if (orderData.user_id && req.user?.id && orderData.user_id !== req.user.id) {
            return res.status(403).json({ success: false, message: 'Anda tidak dapat mengajukan retur untuk pesanan milik akun lain.' });
        }

        const returnCode = `RTR-${String(Date.now()).slice(-6)}`;
        const payload = {
            return_code: returnCode,
            order_code: cleanOrderCode,
            user_id: req.user?.id || orderData.user_id || null,
            customer_name: req.user?.name || orderData.customer_name || 'Pembeli',
            product_name: String(product_name).trim(),
            qty: Math.max(1, Number(qty) || 1),
            reason: String(reason).trim(),
            solution: String(solution).trim() || 'Tukar Produk Baru',
            description: String(description).trim(),
            evidence_image: evidence_image ? String(evidence_image) : '',
            status: 'Menunggu Konfirmasi',
            admin_note: ''
        };

        // Check existing Supabase returns table first
        const { data: existingSupa, error: checkErr } = await supabase
            .from('returns')
            .select('id, status')
            .eq('order_code', cleanOrderCode)
            .maybeSingle();

        if (!checkErr) {
            if (existingSupa && existingSupa.status !== 'Ditolak') {
                return res.status(400).json({
                    success: false,
                    message: `Pesanan ${cleanOrderCode} sudah memiliki pengajuan retur (${existingSupa.status}).`
                });
            }

            const { data: inserted, error: insertErr } = await supabase
                .from('returns')
                .insert([payload])
                .select('*')
                .single();

            if (insertErr) {
                return res.status(500).json({ success: false, message: insertErr.message });
            }

            return res.status(201).json({
                success: true,
                message: `Pengajuan retur ${returnCode} berhasil dikirim ke admin Five Mart.`,
                returnRequest: formatReturnRecord(inserted)
            });
        }

        if (!isMissingReturnsTableError(checkErr)) {
            return res.status(500).json({ success: false, message: checkErr.message });
        }

        // Local JSON fallback when Supabase `returns` table has not been created yet
        const list = readLocalReturns();
        const existingLocal = list.find(r => r.order_code === cleanOrderCode && r.status !== 'Ditolak');
        if (existingLocal) {
            return res.status(400).json({
                success: false,
                message: `Pesanan ${cleanOrderCode} sudah memiliki pengajuan retur (${existingLocal.status}).`
            });
        }

        const nowIso = new Date().toISOString();
        const localRecord = {
            id: returnCode,
            ...payload,
            created_at: nowIso,
            updated_at: nowIso
        };
        list.unshift(localRecord);
        writeLocalReturns(list);

        return res.status(201).json({
            success: true,
            message: `Pengajuan retur ${returnCode} berhasil dikirim ke admin Five Mart.`,
            returnRequest: formatReturnRecord(localRecord)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * GET /api/returns/my (Authenticated Buyer)
 */
async function getMyReturns(req, res) {
    try {
        const { data, error } = await supabase
            .from('returns')
            .select('*')
            .eq('user_id', req.user.id)
            .order('created_at', { ascending: false });

        if (!error) {
            return res.json({
                success: true,
                returns: (data || []).map(formatReturnRecord)
            });
        }

        if (!isMissingReturnsTableError(error)) {
            return res.status(500).json({ success: false, message: error.message });
        }

        const list = readLocalReturns()
            .filter(r => r.user_id === req.user.id)
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

        return res.json({
            success: true,
            returns: list.map(formatReturnRecord)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * GET /api/returns (Staff: Admin & Kasir)
 */
async function getAllReturns(req, res) {
    try {
        const { data, error } = await supabase
            .from('returns')
            .select('*')
            .order('created_at', { ascending: false });

        if (!error) {
            return res.json({
                success: true,
                returns: (data || []).map(formatReturnRecord)
            });
        }

        if (!isMissingReturnsTableError(error)) {
            return res.status(500).json({ success: false, message: error.message });
        }

        const list = readLocalReturns()
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

        return res.json({
            success: true,
            returns: list.map(formatReturnRecord)
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * PATCH /api/returns/:id/status (Staff: Admin & Kasir)
 */
async function updateReturnStatus(req, res) {
    try {
        const { id } = req.params;
        const { status, admin_note } = req.body || {};

        if (!ALLOWED_RETURN_STATUSES.includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Status retur tidak valid.'
            });
        }

        const updates = {
            status,
            updated_at: new Date().toISOString()
        };
        if (admin_note !== undefined) {
            updates.admin_note = String(admin_note).trim();
        }

        const { data, error } = await supabase
            .from('returns')
            .update(updates)
            .or(`return_code.eq.${id},id.eq.${id}`)
            .select('*')
            .maybeSingle();

        if (!error) {
            if (!data) {
                return res.status(404).json({ success: false, message: 'Data retur tidak ditemukan.' });
            }
            return res.json({
                success: true,
                message: `Status retur ${data.return_code || id} diperbarui menjadi ${status}.`,
                returnRequest: formatReturnRecord(data)
            });
        }

        if (!isMissingReturnsTableError(error)) {
            return res.status(500).json({ success: false, message: error.message });
        }

        const list = readLocalReturns();
        const idx = list.findIndex(r => r.return_code === id || r.id === id);
        if (idx === -1) {
            return res.status(404).json({ success: false, message: 'Data retur tidak ditemukan.' });
        }

        list[idx] = {
            ...list[idx],
            status,
            admin_note: admin_note !== undefined ? String(admin_note).trim() : (list[idx].admin_note || ''),
            updated_at: new Date().toISOString()
        };
        writeLocalReturns(list);

        return res.json({
            success: true,
            message: `Status retur ${list[idx].return_code || id} diperbarui menjadi ${status}.`,
            returnRequest: formatReturnRecord(list[idx])
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

module.exports = {
    createReturnRequest,
    getMyReturns,
    getAllReturns,
    updateReturnStatus
};
