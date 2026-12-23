const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const supabase = require('../config/supabase');

const JWT_SECRET = process.env.JWT_SECRET || 'fivemart_super_secret_key_2026';

function signUserToken(user) {
    return jwt.sign(
        {
            id: user.id,
            username: user.username,
            name: user.name,
            role: user.role
        },
        JWT_SECRET,
        { expiresIn: '7d' }
    );
}

function sanitizeUser(user) {
    return {
        id: user.id,
        username: user.username,
        name: user.name,
        email: user.email || null,
        phone: user.phone || '',
        city: user.city || '',
        address: user.address || '',
        store_name: user.store_name || '',
        bank_name: user.bank_name || '',
        bank_account: user.bank_account || '',
        avatar_url: user.avatar_url || '',
        role: user.role,
        active: user.active !== false,
        created_at: user.created_at
    };
}

/**
 * POST /api/auth/register
 * Registrasi akun Pembeli atau Penjual Toko (murni Node.js + bcrypt + JWT)
 */
async function register(req, res) {
    try {
        const {
            username,
            password,
            name,
            email,
            role,
            phone,
            city,
            address,
            store_name,
            bank_name,
            bank_account
        } = req.body;

        if (!password || !name || (!username && !email)) {
            return res.status(400).json({
                success: false,
                message: 'Nama lengkap, email/username, dan kata sandi wajib diisi.'
            });
        }

        const rawIdentifier = username || (email ? email.split('@')[0] : '');
        const cleanUsername = String(rawIdentifier).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
        const cleanEmail = email ? String(email).trim().toLowerCase() : null;

        if (!cleanUsername) {
            return res.status(400).json({ success: false, message: 'Username tidak valid.' });
        }

        if (String(password).length < 6) {
            return res.status(400).json({ success: false, message: 'Kata sandi minimal 6 karakter.' });
        }

        const allowedSignupRole = 'pembeli';

        const { data: existingUsername } = await supabase
            .from('users')
            .select('id')
            .eq('username', cleanUsername)
            .maybeSingle();

        let finalUsername = cleanUsername;
        if (existingUsername) {
            if (username) {
                return res.status(409).json({ success: false, message: 'Username sudah terdaftar.' });
            }
            finalUsername = `${cleanUsername}${String(Date.now()).slice(-4)}`;
        }

        if (cleanEmail) {
            const { data: existingEmail } = await supabase
                .from('users')
                .select('id')
                .eq('email', cleanEmail)
                .maybeSingle();
            if (existingEmail) {
                return res.status(409).json({ success: false, message: 'Email sudah terdaftar.' });
            }
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const { data: created, error } = await supabase
            .from('users')
            .insert([
                {
                    username: finalUsername,
                    name: String(name).trim(),
                    email: cleanEmail,
                    phone: phone ? String(phone).trim() : null,
                    city: city ? String(city).trim() : null,
                    address: address ? String(address).trim() : null,
                    store_name: allowedSignupRole === 'penjual'
                        ? (store_name ? String(store_name).trim() : `Toko ${String(name).trim()}`)
                        : null,
                    bank_name: allowedSignupRole === 'penjual' && bank_name ? String(bank_name).trim() : null,
                    bank_account: allowedSignupRole === 'penjual' && bank_account ? String(bank_account).trim() : null,
                    password_hash: passwordHash,
                    role: allowedSignupRole,
                    active: true
                }
            ])
            .select('id, username, name, email, phone, city, address, store_name, bank_name, bank_account, role, active, created_at')
            .single();

        if (error) {
            return res.status(500).json({
                success: false,
                message: error.message || 'Gagal mendaftarkan akun.'
            });
        }

        const safeUser = sanitizeUser(created);
        const token = signUserToken(safeUser);
        return res.status(201).json({
            success: true,
            message: 'Registrasi berhasil.',
            token,
            user: safeUser
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/**
 * POST /api/auth/login
 * Mendukung login via Username, Email, Nomor HP, atau Nama Toko
 */
async function login(req, res) {
    try {
        const { username, email, identifier, password } = req.body;
        const rawLogin = identifier || username || email;

        if (!rawLogin || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email/Username/Nomor HP dan kata sandi wajib diisi.'
            });
        }

        const cleanRaw = String(rawLogin).trim();
        const cleanLower = cleanRaw.toLowerCase();

        // Cari berurutan secara aman (username -> email -> phone -> store_name)
        let user = null;
        let error = null;

        const byUsername = await supabase.from('users').select('*').eq('username', cleanLower).maybeSingle();
        user = byUsername.data;
        error = byUsername.error;

        if (!error && !user) {
            const byEmail = await supabase.from('users').select('*').eq('email', cleanLower).maybeSingle();
            user = byEmail.data;
            error = byEmail.error;
        }
        if (!error && !user) {
            const byPhone = await supabase.from('users').select('*').eq('phone', cleanRaw).maybeSingle();
            user = byPhone.data;
            error = byPhone.error;
        }
        if (!error && !user) {
            const byStore = await supabase.from('users').select('*').ilike('store_name', cleanRaw).maybeSingle();
            user = byStore.data;
            error = byStore.error;
        }

        if (error) {
            return res.status(500).json({ success: false, message: error.message });
        }

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Akun tidak ditemukan atau kata sandi salah.'
            });
        }

        if (user.active === false) {
            return res.status(403).json({
                success: false,
                message: 'Akun Anda sedang dinonaktifkan oleh Administrator.'
            });
        }

        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({
                success: false,
                message: 'Akun tidak ditemukan atau kata sandi salah.'
            });
        }

        const safeUser = sanitizeUser(user);
        const token = signUserToken(safeUser);
        return res.json({
            success: true,
            message: 'Login berhasil.',
            token,
            user: safeUser
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function getProfile(req, res) {
    try {
        const { data: user, error } = await supabase
            .from('users')
            .select('*')
            .eq('id', req.user.id)
            .maybeSingle();

        if (error) return res.status(500).json({ success: false, message: error.message });
        if (!user) return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });

        return res.json({ success: true, user: sanitizeUser(user) });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function updateProfile(req, res) {
    try {
        const { name, email, phone, city, address, store_name, bank_name, bank_account, avatar_url } = req.body;
        const updates = {};

        if (name !== undefined && String(name).trim()) updates.name = String(name).trim();
        if (email !== undefined) updates.email = email ? String(email).trim().toLowerCase() : null;
        if (phone !== undefined) updates.phone = phone ? String(phone).trim() : null;
        if (city !== undefined) updates.city = city ? String(city).trim() : null;
        if (address !== undefined) updates.address = address ? String(address).trim() : null;
        if (avatar_url !== undefined) updates.avatar_url = avatar_url ? String(avatar_url) : null;
        if (['penjual', 'admin'].includes(req.user.role)) {
            if (store_name !== undefined) updates.store_name = store_name ? String(store_name).trim() : null;
            if (bank_name !== undefined) updates.bank_name = bank_name ? String(bank_name).trim() : null;
            if (bank_account !== undefined) updates.bank_account = bank_account ? String(bank_account).trim() : null;
        }

        let { data, error } = await supabase
            .from('users')
            .update(updates)
            .eq('id', req.user.id)
            .select('*')
            .single();

        if (error && String(error.message || '').includes('avatar_url')) {
            delete updates.avatar_url;
            const retry = await supabase
                .from('users')
                .update(updates)
                .eq('id', req.user.id)
                .select('*')
                .single();
            data = retry.data;
            error = retry.error;
        }

        if (error) return res.status(500).json({ success: false, message: error.message });

        const safeUser = sanitizeUser(data);
        const token = signUserToken(safeUser);
        return res.json({
            success: true,
            message: 'Profil berhasil diperbarui.',
            token,
            user: safeUser
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

function getMe(req, res) {
    return res.json({ success: true, user: req.user });
}

async function listUsers(req, res) {
    try {
        const { data, error } = await supabase
            .from('users')
            .select('id, username, name, email, phone, city, address, store_name, bank_name, bank_account, role, active, created_at')
            .order('created_at', { ascending: true });

        if (error) return res.status(500).json({ success: false, message: error.message });
        return res.json({ success: true, users: (data || []).map(sanitizeUser) });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function createStaffUser(req, res) {
    try {
        const { username, password, name, role } = req.body;
        if (!username || !password || !name) {
            return res.status(400).json({ success: false, message: 'Nama, username, dan password wajib diisi.' });
        }

        const cleanUsername = String(username).trim().toLowerCase();
        const validRole = ['admin', 'kasir', 'penjual', 'pembeli', 'user'].includes(role) ? role : 'kasir';

        const { data: existing } = await supabase
            .from('users')
            .select('id')
            .eq('username', cleanUsername)
            .maybeSingle();

        if (existing) {
            return res.status(409).json({ success: false, message: 'Username sudah terdaftar.' });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const { data, error } = await supabase
            .from('users')
            .insert([
                {
                    username: cleanUsername,
                    name: String(name).trim(),
                    password_hash: passwordHash,
                    role: validRole,
                    active: true
                }
            ])
            .select('id, username, name, email, phone, city, address, store_name, bank_name, bank_account, role, active, created_at')
            .single();

        if (error) return res.status(500).json({ success: false, message: error.message });
        return res.status(201).json({ success: true, user: sanitizeUser(data) });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function toggleUserActive(req, res) {
    try {
        const { id } = req.params;
        if (req.user && req.user.id === id) {
            return res.status(400).json({ success: false, message: 'Tidak dapat menonaktifkan akun yang sedang digunakan.' });
        }

        const { data: user, error: fetchErr } = await supabase
            .from('users')
            .select('id, active')
            .eq('id', id)
            .single();

        if (fetchErr || !user) {
            return res.status(404).json({ success: false, message: 'Pengguna tidak ditemukan.' });
        }

        const { data, error } = await supabase
            .from('users')
            .update({ active: !user.active })
            .eq('id', id)
            .select('id, username, name, email, phone, city, address, store_name, bank_name, bank_account, role, active, created_at')
            .single();

        if (error) return res.status(500).json({ success: false, message: error.message });
        return res.json({ success: true, user: sanitizeUser(data) });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

module.exports = {
    register,
    login,
    getMe,
    getProfile,
    updateProfile,
    listUsers,
    createStaffUser,
    toggleUserActive
};
