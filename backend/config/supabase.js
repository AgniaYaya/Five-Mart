const path = require('path');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');

// Load backend/.env first, fallback to root .env
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '');
const supabaseSecretKey = (process.env.SUPABASE_SECRET_KEY || '').trim();

if (!supabaseUrl || supabaseUrl.includes('MASUKKAN_URL')) {
    console.warn('[Supabase] SUPABASE_URL belum dikonfigurasi dengan benar di .env');
}

if (!supabaseSecretKey) {
    console.warn('[Supabase] SUPABASE_SECRET_KEY belum ditemukan di .env');
}

const supabase = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
        persistSession: false,
        autoRefreshToken: false
    }
});

module.exports = supabase;
