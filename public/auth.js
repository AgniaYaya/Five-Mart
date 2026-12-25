// ==================== AUTH & PROFILE STANDALONE LOGIC (PEMBELI ONLY) ====================

const API_BASE_URL =
    window.location.protocol === 'file:' ||
    (['localhost', '127.0.0.1'].includes(window.location.hostname) && ['5500', '5501', '8080'].includes(window.location.port))
        ? 'http://localhost:5000/api'
        : '/api';

const STORAGE_KEYS = {
    token: 'fivemart_token',
    session: 'fivemart_session',
    cart: 'fivemart_cart'
};

let currentUser = null;
let toastTimer;
let profileOrders = [];
let profileReturns = [];

// ==================== HELPERS ====================

function getToken() {
    return localStorage.getItem(STORAGE_KEYS.token) || '';
}

function saveSession(token, user) {
    if (token) localStorage.setItem(STORAGE_KEYS.token, token);
    if (user) localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(user));
    currentUser = user;
}

function loadSession() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.session);
        const token = getToken();
        if (raw && token) {
            currentUser = JSON.parse(raw);
            return currentUser;
        }
    } catch (e) {}
    currentUser = null;
    return null;
}

async function apiCall(endpoint, options = {}) {
    const token = getToken();
    const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {})
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
        throw new Error(data.message || `Permintaan gagal (${res.status})`);
    }
    return data;
}

function formatRupiah(num) {
    return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getRoleLabel(role) {
    if (role === 'admin') return 'Administrator';
    if (role === 'kasir') return 'Kasir';
    return 'Pembeli';
}

function showAuthToast(message, title = 'Info') {
    const toast = document.getElementById('toast');
    const tEl = document.getElementById('toast-title');
    const mEl = document.getElementById('toast-message');
    if (!toast || !mEl) return;
    if (tEl) tEl.textContent = title;
    mEl.textContent = message;
    toast.classList.remove('opacity-0', 'translate-y-full', 'pointer-events-none');
    toast.classList.add('opacity-100', 'translate-y-0');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toast.classList.remove('opacity-100', 'translate-y-0');
        toast.classList.add('opacity-0', 'translate-y-full', 'pointer-events-none');
    }, 3500);
}

function showAuthError(msg) {
    const box = document.getElementById('auth-error');
    const text = document.getElementById('auth-error-text');
    if (box && text) {
        text.textContent = msg;
        box.classList.remove('hidden');
    }
}

function hideAuthError() {
    const box = document.getElementById('auth-error');
    if (box) box.classList.add('hidden');
}

function togglePasswordField(inputId, iconId) {
    const input = document.getElementById(inputId);
    const icon = document.getElementById(iconId);
    if (!input || !icon) return;
    if (input.type === 'password') {
        input.type = 'text';
        icon.className = 'fa-regular fa-eye';
    } else {
        input.type = 'password';
        icon.className = 'fa-regular fa-eye-slash';
    }
}

// ==================== LOGIN PAGE (login.html) ====================

async function handleStandaloneLogin(event) {
    event.preventDefault();
    hideAuthError();

    const identifier = (document.getElementById('login-identifier')?.value || '').trim();
    const password = document.getElementById('login-password')?.value || '';
    const btn = document.getElementById('login-submit-btn');

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Memproses...';
    }

    try {
        const data = await apiCall('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ identifier, password })
        });
        saveSession(data.token, data.user);
        showAuthToast(`Selamat datang, ${data.user.name}!`, 'Login Berhasil');
        setTimeout(() => {
            if (['admin', 'kasir', 'penjual'].includes(data.user.role)) {
                window.location.href = '/admin#dashboard';
            } else {
                const params = new URLSearchParams(window.location.search);
                const redirectParam = params.get('redirect') || '';
                const isSafeRedirect = redirectParam.startsWith('/') && !redirectParam.startsWith('//');
                window.location.href = isSafeRedirect ? redirectParam : '/';
            }
        }, 450);
    } catch (err) {
        showAuthError(err.message || 'Akun tidak ditemukan atau kata sandi salah.');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Masuk';
        }
    }
}

// ==================== REGISTER PAGE (register.html - PEMBELI ONLY) ====================

async function handleRegisterPembeli(event) {
    event.preventDefault();
    hideAuthError();

    const name = (document.getElementById('p-name')?.value || '').trim();
    const email = (document.getElementById('p-email')?.value || '').trim();
    const phone = (document.getElementById('p-phone')?.value || '').trim();
    const password = document.getElementById('p-pass')?.value || '';
    const confirmPass = document.getElementById('p-pass-confirm')?.value || '';
    const city = (document.getElementById('p-city')?.value || '').trim();
    const address = (document.getElementById('p-address')?.value || '').trim();

    if (password !== confirmPass) {
        showAuthError('Konfirmasi kata sandi tidak cocok.');
        return;
    }

    const btn = document.getElementById('btn-submit-pembeli');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Mendaftar...';
    }

    try {
        const data = await apiCall('/auth/register', {
            method: 'POST',
            body: JSON.stringify({ name, email, phone, password, city, address, role: 'pembeli' })
        });
        saveSession(data.token, data.user);
        showAuthToast('Akun Pembeli berhasil dibuat!', 'Selamat Datang');
        setTimeout(() => {
            window.location.href = '/';
        }, 500);
    } catch (err) {
        showAuthError(err.message || 'Gagal membuat akun.');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Daftar Akun';
        }
    }
}

// ==================== PROFILE PAGE (profile.html) ====================

function handleStandaloneLogout() {
    localStorage.removeItem(STORAGE_KEYS.token);
    localStorage.removeItem(STORAGE_KEYS.session);
    window.location.href = '/';
}

async function initProfilePage() {
    const user = loadSession();
    if (!user) {
        window.location.href = '/login';
        return;
    }

    populateProfileUI(user);
    renderProfilePanel(true);

    try {
        const profRes = await apiCall('/auth/profile');
        if (profRes.user) {
            saveSession(getToken(), profRes.user);
            populateProfileUI(profRes.user);
        }
    } catch (err) {
        console.warn('[Profile Fetch]', err.message);
    }

    try {
        const [myOrdRes, myRetRes] = await Promise.all([
            apiCall('/orders/my'),
            apiCall('/returns/my').catch(() => ({ returns: [] }))
        ]);
        profileOrders = myOrdRes.orders || [];
        profileReturns = myRetRes.returns || [];
        await syncReviewedProductsFromOrders();
    } catch (err) {
        console.warn('[Profile Orders]', err.message);
        profileOrders = [];
        profileReturns = [];
    }

    renderProfilePanel(false);

    if (window.location.hash === '#orders') {
        setTimeout(() => {
            const ordersEl = document.getElementById('orders');
            if (ordersEl) {
                ordersEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }, 120);
    }
}

function openReturnModal(orderCode) {
    const order = profileOrders.find(o => o.id === orderCode);
    const modal = document.getElementById('return-request-modal');
    if (!order || !modal) return;

    document.getElementById('ret-order-code').value = order.id;
    document.getElementById('ret-order-label').textContent = `Pesanan ${order.id} • ${order.date}`;

    const selectEl = document.getElementById('ret-product-select');
    const items = Array.isArray(order.items) && order.items.length > 0
        ? order.items
        : [{ product_name: order.itemsSummary || 'Produk Pesanan Five Mart', qty: 1 }];
    selectEl.innerHTML = items.map(item => `
        <option value="${escapeHtml(item.product_name)} (${Number(item.qty || 1)}x)">${escapeHtml(item.product_name)} (${Number(item.qty || 1)}x)</option>
    `).join('');

    document.getElementById('ret-reason-select').selectedIndex = 0;
    document.getElementById('ret-solution-select').selectedIndex = 0;
    document.getElementById('ret-description-input').value = '';
    clearReturnEvidence();

    modal.classList.remove('opacity-0', 'pointer-events-none');
    modal.classList.add('opacity-100', 'pointer-events-auto');
}

function closeReturnModal() {
    const modal = document.getElementById('return-request-modal');
    if (!modal) return;
    modal.classList.remove('opacity-100', 'pointer-events-auto');
    modal.classList.add('opacity-0', 'pointer-events-none');
}

function clearReturnEvidence() {
    const dataEl = document.getElementById('ret-evidence-data');
    const inputEl = document.getElementById('ret-evidence-input');
    const previewEl = document.getElementById('ret-evidence-preview');
    const clearBtn = document.getElementById('ret-evidence-clear');
    if (dataEl) dataEl.value = '';
    if (inputEl) inputEl.value = '';
    if (previewEl) {
        previewEl.src = '';
        previewEl.classList.add('hidden');
    }
    if (clearBtn) clearBtn.classList.add('hidden');
}

function handleReturnEvidenceUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
        showAuthToast('Pilih file gambar (JPG/PNG) untuk bukti produk.', 'Format Tidak Valid');
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
            const maxDim = 720;
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.78);

            const dataEl = document.getElementById('ret-evidence-data');
            const previewEl = document.getElementById('ret-evidence-preview');
            const clearBtn = document.getElementById('ret-evidence-clear');
            if (dataEl) dataEl.value = dataUrl;
            if (previewEl) {
                previewEl.src = dataUrl;
                previewEl.classList.remove('hidden');
            }
            if (clearBtn) clearBtn.classList.remove('hidden');
        };
        img.src = String(e.target?.result || '');
    };
    reader.readAsDataURL(file);
}

async function submitReturnRequest(event) {
    event.preventDefault();
    const order_code = document.getElementById('ret-order-code')?.value;
    const product_name = document.getElementById('ret-product-select')?.value;
    const reason = document.getElementById('ret-reason-select')?.value;
    const solution = document.getElementById('ret-solution-select')?.value;
    const description = document.getElementById('ret-description-input')?.value.trim();
    const evidence_image = document.getElementById('ret-evidence-data')?.value || '';
    const btn = document.getElementById('ret-submit-btn');

    if (!order_code || !product_name || !reason || !description) return;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Mengirim...';
    }

    try {
        const res = await apiCall('/returns', {
            method: 'POST',
            body: JSON.stringify({
                order_code,
                product_name,
                qty: 1,
                reason,
                solution,
                description,
                evidence_image
            })
        });
        if (res.returnRequest) {
            profileReturns = profileReturns.filter(r => r.order_code !== order_code);
            profileReturns.unshift(res.returnRequest);
        }
        closeReturnModal();
        renderProfilePanel(false);
        showAuthToast(`Pengajuan retur untuk ${order_code} berhasil dikirim ke Admin.`, 'Retur Diajukan');
    } catch (err) {
        showAuthToast(err.message || 'Gagal mengirim pengajuan retur.', 'Pengajuan Retur Gagal');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Kirim Pengajuan Retur';
        }
    }
}

function getReturnStatusPillClass(status) {
    if (status === 'Selesai') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'Disetujui') return 'bg-blue-50 text-brand-blue border-blue-200';
    if (status === 'Barang Diterima Toko') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    if (status === 'Ditolak') return 'bg-red-50 text-red-600 border-red-200';
    return 'bg-amber-50 text-amber-700 border-amber-200';
}

function getAvatarStorageKey(u) {
    return `fivemart_avatar_${u?.id || u?.username || 'user'}`;
}

function getSavedAvatar(u) {
    if (u && u.avatar_url) return u.avatar_url;
    try {
        return localStorage.getItem(getAvatarStorageKey(u)) || '';
    } catch (e) {
        return '';
    }
}

function renderProfileAvatar(u) {
    const circle = document.getElementById('profile-avatar-circle');
    const removeBtn = document.getElementById('prof-avatar-remove-btn');
    if (!circle || !u) return;

    const saved = getSavedAvatar(u);
    if (saved) {
        circle.innerHTML = `<img src="${saved}" alt="Foto Profil" class="w-full h-full object-cover">`;
        if (removeBtn) removeBtn.classList.remove('hidden');
    } else {
        circle.textContent = (u.name || u.username || 'U').charAt(0).toUpperCase();
        if (removeBtn) removeBtn.classList.add('hidden');
    }
}

function handleProfileAvatarUpload(event) {
    const file = event.target.files && event.target.files[0];
    const u = loadSession();
    if (!file || !u) return;
    if (!file.type.startsWith('image/')) {
        showAuthToast('Pilih file gambar (JPG/PNG) untuk foto profil.', 'Format Tidak Valid');
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const size = 180;
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
            try {
                localStorage.setItem(getAvatarStorageKey(u), dataUrl);
                if (u.name) localStorage.setItem(`fivemart_avatar_name_${u.name.trim().toLowerCase()}`, dataUrl);
                const updatedUser = { ...u, avatar_url: dataUrl };
                saveSession(getToken(), updatedUser);
                renderProfileAvatar(updatedUser);
                apiCall('/auth/profile', {
                    method: 'PUT',
                    body: JSON.stringify({ avatar_url: dataUrl })
                }).then(res => {
                    if (res.user) saveSession(res.token || getToken(), res.user);
                }).catch(() => {});
                showAuthToast('Foto profil berhasil diperbarui!', 'Foto Disimpan');
            } catch (err) {
                showAuthToast('Ukuran foto terlalu besar untuk disimpan.', 'Gagal Menyimpan');
            }
        };
        img.src = String(e.target?.result || '');
    };
    reader.readAsDataURL(file);
}

function removeProfileAvatar() {
    const u = loadSession();
    if (!u) return;
    localStorage.removeItem(getAvatarStorageKey(u));
    if (u.name) localStorage.removeItem(`fivemart_avatar_name_${u.name.trim().toLowerCase()}`);
    const updatedUser = { ...u, avatar_url: '' };
    saveSession(getToken(), updatedUser);
    apiCall('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ avatar_url: null })
    }).catch(() => {});
    const input = document.getElementById('prof-avatar-input');
    if (input) input.value = '';
    renderProfileAvatar(updatedUser);
    showAuthToast('Foto profil dikembalikan ke inisial nama.', 'Foto Dihapus');
}

function populateProfileUI(u) {
    const saved = getSavedAvatar(u);
    if (saved && u.name) {
        try { localStorage.setItem(`fivemart_avatar_name_${u.name.trim().toLowerCase()}`, saved); } catch (e) {}
        if (!u.avatar_url) {
            apiCall('/auth/profile', {
                method: 'PUT',
                body: JSON.stringify({ avatar_url: saved })
            }).catch(() => {});
        }
    }
    renderProfileAvatar(u);
    document.getElementById('profile-display-name').textContent = u.name || u.username;

    const badge = document.getElementById('profile-role-badge');
    badge.textContent = getRoleLabel(u.role);
    badge.className = 'px-3 py-0.5 rounded-full text-xs font-bold bg-white/20 text-white border border-white/25';

    document.getElementById('profile-display-meta').textContent = `@${u.username}${u.email ? ' • ' + u.email : ''}`;

    const dashBtn = document.getElementById('profile-dashboard-btn');
    if (dashBtn) {
        const isStaff = ['admin', 'kasir'].includes(u.role);
        dashBtn.classList.toggle('hidden', !isStaff);
        dashBtn.classList.toggle('inline-flex', isStaff);
    }

    document.getElementById('prof-name').value = u.name || '';
    document.getElementById('prof-email').value = u.email || '';
    document.getElementById('prof-phone').value = u.phone || '';
    document.getElementById('prof-city').value = u.city || '';
    document.getElementById('prof-address').value = u.address || '';
}

async function handleStandaloneSaveProfile(event) {
    event.preventDefault();
    const btn = document.getElementById('prof-save-btn');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Menyimpan...';
    }

    try {
        const payload = {
            name: document.getElementById('prof-name').value.trim(),
            email: document.getElementById('prof-email').value.trim(),
            phone: document.getElementById('prof-phone').value.trim(),
            city: document.getElementById('prof-city').value.trim(),
            address: document.getElementById('prof-address').value.trim()
        };

        const data = await apiCall('/auth/profile', {
            method: 'PUT',
            body: JSON.stringify(payload)
        });
        saveSession(data.token, data.user);
        populateProfileUI(data.user);
        showAuthToast('Profil Anda berhasil diperbarui.', 'Tersimpan');
    } catch (err) {
        showAuthToast(err.message, 'Gagal Menyimpan');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Simpan Perubahan';
        }
    }
}

function getReviewedStorageKey() {
    const uid = currentUser?.id || currentUser?.username || 'guest';
    return `fivemart_reviewed_products_${uid}`;
}

function getReviewedProductsSet() {
    try {
        const list = JSON.parse(localStorage.getItem(getReviewedStorageKey()) || '[]');
        return new Set(Array.isArray(list) ? list : []);
    } catch (e) {
        return new Set();
    }
}

async function syncReviewedProductsFromOrders() {
    if (!currentUser || ['admin', 'kasir'].includes(currentUser.role)) return;
    const receivedMap = getReceivedOrdersMap();
    const reviewedSet = getReviewedProductsSet();
    const slugsToCheck = new Set();

    profileOrders.forEach(o => {
        if (!receivedMap[o.id]) return;
        (o.items || []).forEach(item => {
            const key = item.product_slug || item.product_id;
            if (key && !reviewedSet.has(key)) slugsToCheck.add(key);
        });
    });

    if (slugsToCheck.size === 0) return;
    const activeNames = [currentUser.name, currentUser.username]
        .filter(Boolean)
        .map(v => String(v).trim().toLowerCase());

    await Promise.all([...slugsToCheck].map(async (slug) => {
        try {
            const res = await apiCall(`/products/${encodeURIComponent(slug)}/reviews`);
            const reviews = Array.isArray(res.reviews) ? res.reviews : [];
            const matched = reviews.some(r =>
                (currentUser.id && r.user_id === currentUser.id) ||
                activeNames.includes(String(r.reviewer_name || '').trim().toLowerCase())
            );
            if (matched) reviewedSet.add(slug);
        } catch (e) {}
    }));

    try {
        localStorage.setItem(getReviewedStorageKey(), JSON.stringify([...reviewedSet]));
    } catch (e) {}
}

function getReceivedOrdersMap() {
    try {
        return JSON.parse(localStorage.getItem('fivemart_received_orders') || '{}');
    } catch (e) {
        return {};
    }
}

function recordOrderReceivedLocally(orderId, productSlugs) {
    try {
        const map = getReceivedOrdersMap();
        map[orderId] = new Date().toISOString();
        localStorage.setItem('fivemart_received_orders', JSON.stringify(map));

        const uid = currentUser?.id || currentUser?.username || 'guest';
        const prodKey = `fivemart_received_products_${uid}`;
        const existing = JSON.parse(localStorage.getItem(prodKey) || '[]');
        const list = Array.isArray(existing) ? existing : [];
        (productSlugs || []).forEach(slug => {
            if (slug && !list.includes(slug)) list.push(slug);
        });
        localStorage.setItem(prodKey, JSON.stringify(list));
    } catch (e) {}
}

async function confirmOrderReceived(orderId) {
    const order = profileOrders.find(o => o.id === orderId);
    const slugs = (order?.items || []).map(i => i.product_slug || i.product_id).filter(Boolean);
    recordOrderReceivedLocally(orderId, slugs);

    try {
        const res = await apiCall(`/orders/${encodeURIComponent(orderId)}/confirm-received`, {
            method: 'PATCH'
        });
        if (order && res.order) {
            order.status = res.order.status || 'Selesai';
        } else if (order) {
            order.status = 'Selesai';
        }
        showAuthToast(`Pesanan ${orderId} dikonfirmasi diterima. Anda sekarang dapat menulis ulasan produk!`, 'Pesanan Diterima');
    } catch (err) {
        if (order) order.status = 'Selesai';
        showAuthToast(`Pesanan ${orderId} ditandai diterima.`, 'Pesanan Diterima');
    }
    renderProfilePanel(false);
}

function openReturnModal(orderCode) {
    const order = profileOrders.find(o => o.id === orderCode);
    const modal = document.getElementById('return-request-modal');
    if (!order || !modal) return;

    document.getElementById('ret-order-code').value = order.id;
    document.getElementById('ret-order-label').textContent = `Pesanan ${order.id} • ${order.date}`;

    const selectEl = document.getElementById('ret-product-select');
    const items = Array.isArray(order.items) && order.items.length > 0
        ? order.items
        : [{ product_name: order.itemsSummary || 'Produk Pesanan Five Mart', qty: 1 }];
    selectEl.innerHTML = items.map(item => `
        <option value="${escapeHtml(item.product_name)} (${Number(item.qty || 1)}x)">${escapeHtml(item.product_name)} (${Number(item.qty || 1)}x)</option>
    `).join('');

    document.getElementById('ret-reason-select').selectedIndex = 0;
    document.getElementById('ret-solution-select').selectedIndex = 0;
    document.getElementById('ret-description-input').value = '';
    clearReturnEvidence();

    modal.classList.remove('opacity-0', 'pointer-events-none');
    modal.classList.add('opacity-100', 'pointer-events-auto');
}

function closeReturnModal() {
    const modal = document.getElementById('return-request-modal');
    if (!modal) return;
    modal.classList.remove('opacity-100', 'pointer-events-auto');
    modal.classList.add('opacity-0', 'pointer-events-none');
}

function clearReturnEvidence() {
    const dataEl = document.getElementById('ret-evidence-data');
    const inputEl = document.getElementById('ret-evidence-input');
    const previewEl = document.getElementById('ret-evidence-preview');
    const clearBtn = document.getElementById('ret-evidence-clear');
    if (dataEl) dataEl.value = '';
    if (inputEl) inputEl.value = '';
    if (previewEl) {
        previewEl.src = '';
        previewEl.classList.add('hidden');
    }
    if (clearBtn) clearBtn.classList.add('hidden');
}

function handleReturnEvidenceUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
        showAuthToast('Pilih file gambar (JPG/PNG) untuk bukti produk.', 'Format Tidak Valid');
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
            const maxDim = 720;
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.78);

            const dataEl = document.getElementById('ret-evidence-data');
            const previewEl = document.getElementById('ret-evidence-preview');
            const clearBtn = document.getElementById('ret-evidence-clear');
            if (dataEl) dataEl.value = dataUrl;
            if (previewEl) {
                previewEl.src = dataUrl;
                previewEl.classList.remove('hidden');
            }
            if (clearBtn) clearBtn.classList.remove('hidden');
        };
        img.src = String(e.target?.result || '');
    };
    reader.readAsDataURL(file);
}

async function submitReturnRequest(event) {
    event.preventDefault();
    const order_code = document.getElementById('ret-order-code')?.value;
    const product_name = document.getElementById('ret-product-select')?.value;
    const reason = document.getElementById('ret-reason-select')?.value;
    const solution = document.getElementById('ret-solution-select')?.value;
    const description = document.getElementById('ret-description-input')?.value.trim();
    const evidence_image = document.getElementById('ret-evidence-data')?.value || '';
    const btn = document.getElementById('ret-submit-btn');

    if (!order_code || !product_name || !reason || !description) return;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Mengirim...';
    }

    try {
        const res = await apiCall('/returns', {
            method: 'POST',
            body: JSON.stringify({
                order_code,
                product_name,
                qty: 1,
                reason,
                solution,
                description,
                evidence_image
            })
        });
        if (res.returnRequest) {
            profileReturns = profileReturns.filter(r => r.order_code !== order_code);
            profileReturns.unshift(res.returnRequest);
        }
        closeReturnModal();
        renderProfilePanel(false);
        showAuthToast(`Pengajuan retur untuk ${order_code} berhasil dikirim ke Admin.`, 'Retur Diajukan');
    } catch (err) {
        showAuthToast(err.message || 'Gagal mengirim pengajuan retur.', 'Pengajuan Retur Gagal');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Kirim Pengajuan Retur';
        }
    }
}

function getReturnStatusPillClass(status) {
    if (status === 'Selesai') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'Disetujui') return 'bg-blue-50 text-brand-blue border-blue-200';
    if (status === 'Barang Diterima Toko') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    if (status === 'Ditolak') return 'bg-red-50 text-red-600 border-red-200';
    return 'bg-amber-50 text-amber-700 border-amber-200';
}

function renderProfilePanel(isLoading = false) {
    const panel = document.getElementById('profile-role-panel');
    if (!panel || !currentUser) return;

    if (isLoading) {
        panel.innerHTML = `
            <div class="grid grid-cols-3 gap-4">
                <div class="h-24 rounded-2xl skeleton-shimmer"></div>
                <div class="h-24 rounded-2xl skeleton-shimmer"></div>
                <div class="h-24 rounded-2xl skeleton-shimmer"></div>
            </div>
            <div class="bg-white rounded-3xl p-6 border border-gray-100 space-y-3">
                <div class="h-5 w-44 rounded-full skeleton-shimmer"></div>
                <div class="h-16 w-full rounded-2xl skeleton-shimmer"></div>
                <div class="h-16 w-full rounded-2xl skeleton-shimmer"></div>
            </div>
        `;
        return;
    }

    const isStaff = ['admin', 'kasir'].includes(currentUser.role);
    if (isStaff) {
        const isAdmin = currentUser.role === 'admin';
        panel.innerHTML = `
            <div class="grid grid-cols-3 gap-2 sm:gap-4">
                <div class="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-gray-100 shadow-sm">
                    <p class="text-[10px] sm:text-xs text-gray-400 truncate">Hak Akses Role</p>
                    <p class="text-xs sm:text-lg font-extrabold text-brand-darkblue mt-1 truncate">${escapeHtml(getRoleLabel(currentUser.role))}</p>
                </div>
                <div class="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-gray-100 shadow-sm">
                    <p class="text-[10px] sm:text-xs text-gray-400 truncate">Mode Portal</p>
                    <p class="text-xs sm:text-lg font-extrabold text-brand-blue mt-1 truncate">${isAdmin ? 'Kelola Toko' : 'Kasir POS'}</p>
                </div>
                <div class="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-gray-100 shadow-sm">
                    <p class="text-[10px] sm:text-xs text-gray-400 truncate">Status Akun</p>
                    <p class="text-[11px] sm:text-sm font-bold text-green-600 mt-1 sm:mt-2 truncate"><i class="fa-solid fa-shield-check mr-1"></i>Staf Aktif</p>
                </div>
            </div>

            <div class="bg-white rounded-2xl sm:rounded-3xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-4 sm:space-y-5">
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-gray-100">
                    <div>
                        <h2 class="text-sm sm:text-base font-bold text-brand-darkblue">Panel Kontrol ${escapeHtml(getRoleLabel(currentUser.role))}</h2>
                        <p class="text-[11px] sm:text-xs text-gray-400">Akses cepat ke operasional &amp; manajemen toko Five Mart</p>
                    </div>
                    <a href="/admin#dashboard" class="inline-flex items-center justify-center gap-2 bg-brand-blue hover:bg-brand-darkblue text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-sm transition">
                        <i class="fa-solid fa-chart-line"></i> Buka Dashboard
                    </a>
                </div>

                <div class="grid grid-cols-2 gap-2.5 sm:gap-3.5">
                    <a href="/admin#dashboard" class="p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-blue-100 bg-brand-lightblue/50 hover:bg-brand-lightblue transition group">
                        <div class="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-brand-blue text-white flex items-center justify-center mb-2 sm:mb-3 shadow-sm text-xs sm:text-base">
                            <i class="fa-solid fa-boxes-stacked"></i>
                        </div>
                        <p class="text-xs sm:text-sm font-bold text-brand-darkblue group-hover:text-brand-blue">Produk &amp; Stok</p>
                        <p class="text-[11px] sm:text-xs text-gray-500 mt-1 leading-snug">${isAdmin ? 'Tambah, ubah harga, dan pantau stok katalog.' : 'Pantau ketersediaan stok barang toko.'}</p>
                    </a>
                    <a href="/admin#dashboard" class="p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-blue-100 bg-brand-lightblue/50 hover:bg-brand-lightblue transition group">
                        <div class="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-brand-yellow text-brand-darkblue flex items-center justify-center mb-2 sm:mb-3 shadow-sm text-xs sm:text-base">
                            <i class="fa-solid fa-cash-register"></i>
                        </div>
                        <p class="text-xs sm:text-sm font-bold text-brand-darkblue group-hover:text-brand-blue">Pesanan &amp; Kasir</p>
                        <p class="text-[11px] sm:text-xs text-gray-500 mt-1 leading-snug">Proses transaksi kasir POS dan pantau pesanan online.</p>
                    </a>
                </div>
            </div>
        `;
        return;
    }

    let cartCount = 0;
    try {
        const cartUserKey = String(currentUser.id || currentUser.username || 'guest');
        const storedCart = JSON.parse(localStorage.getItem(`${STORAGE_KEYS.cart}_${cartUserKey}`) || '[]');
        cartCount = Array.isArray(storedCart) ? storedCart.reduce((s, i) => s + (i.qty || 0), 0) : 0;
    } catch (e) {}

    panel.innerHTML = `
        <div class="grid grid-cols-3 gap-2 sm:gap-4">
            <div class="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-gray-100 shadow-sm">
                <p class="text-[10px] sm:text-xs text-gray-400 truncate">Pesanan Saya</p>
                <p class="text-base sm:text-2xl font-extrabold text-brand-darkblue mt-0.5 sm:mt-1">${profileOrders.length}</p>
            </div>
            <div class="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-gray-100 shadow-sm">
                <p class="text-[10px] sm:text-xs text-gray-400 truncate">Di Keranjang</p>
                <p class="text-base sm:text-2xl font-extrabold text-brand-blue mt-0.5 sm:mt-1">${cartCount} item</p>
            </div>
            <div class="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-gray-100 shadow-sm">
                <p class="text-[10px] sm:text-xs text-gray-400 truncate">Status Akun</p>
                <p class="text-[11px] sm:text-sm font-bold text-green-600 mt-1 sm:mt-2 truncate"><i class="fa-solid fa-circle-check mr-1"></i>${escapeHtml(getRoleLabel(currentUser.role))}</p>
            </div>
        </div>

        <div id="orders" class="bg-white rounded-2xl sm:rounded-3xl shadow-sm border border-gray-100 p-4 sm:p-6 scroll-mt-24">
            <div class="flex items-center justify-between mb-5">
                <div>
                    <h2 class="text-base font-bold text-brand-darkblue">Riwayat Pesanan Saya</h2>
                    <p class="text-xs text-gray-400">Daftar belanja Anda di Five Mart</p>
                </div>
                <a href="/#produk-rekomendasi" class="text-xs font-bold text-brand-blue hover:underline">Belanja Lagi &rarr;</a>
            </div>

            ${profileOrders.length === 0 ? `
                <div class="text-center py-10">
                    <div class="w-14 h-14 bg-brand-lightblue text-brand-blue rounded-2xl flex items-center justify-center text-2xl mx-auto mb-3">
                        <i class="fa-solid fa-bag-shopping"></i>
                    </div>
                    <p class="text-sm font-semibold text-brand-darkblue mb-1">Belum Ada Pesanan</p>
                    <p class="text-xs text-gray-400 mb-4">Yuk mulai belanja produk kebutuhan harian Anda!</p>
                    <a href="/" class="inline-block bg-brand-blue hover:bg-brand-darkblue text-white text-xs font-bold px-5 py-2.5 rounded-xl transition">Jelajahi Produk</a>
                </div>
            ` : `
                <div class="space-y-3">
                    ${profileOrders.map(o => {
                        let courierMap = {};
                        try { courierMap = JSON.parse(localStorage.getItem('fivemart_order_couriers') || '{}'); } catch (e) {}
                        const receivedMap = getReceivedOrdersMap();
                        const reviewedSet = getReviewedProductsSet();
                        const isReceived = Boolean(receivedMap[o.id]);
                        const canConfirmReceipt = !isReceived && (o.status === 'Dikirim' || o.status === 'Selesai');
                        const canRequestReturn = (isReceived || o.status === 'Selesai') && o.status !== 'Dibatalkan';
                        const ret = profileReturns.find(r => r.order_code === o.id);
                        const orderSlugs = (o.items || []).map(i => i.product_slug || i.product_id).filter(Boolean);
                        const allReviewed = orderSlugs.length > 0 && orderSlugs.every(slug => reviewedSet.has(slug));
                        const nextReviewSlug = orderSlugs.find(slug => !reviewedSet.has(slug)) || orderSlugs[0] || '';
                        const c = o.courierName ? { courier_name: o.courierName, courier_phone: o.courierPhone, tracking_note: o.trackingNote } : courierMap[o.id];
                        const badgeCls = o.status === 'Selesai'
                            ? 'bg-blue-50 text-brand-blue'
                            : o.status === 'Dikirim'
                            ? 'bg-indigo-50 text-indigo-600'
                            : o.status === 'Diproses'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-red-50 text-red-600';
                        return `
                        <div class="rounded-2xl border border-gray-100 bg-gray-50/70 overflow-hidden transition">
                            <button type="button" onclick="toggleOrderCardDetail('${escapeHtml(o.id)}')" class="w-full p-3.5 sm:p-4 text-left flex items-center justify-between gap-2.5 sm:gap-3 hover:bg-gray-100/60 transition">
                                <div class="min-w-0 flex-1">
                                    <div class="flex items-center gap-2 mb-0.5 flex-nowrap">
                                        <span class="font-bold text-xs text-brand-darkblue whitespace-nowrap flex-shrink-0 tabular-nums min-w-[82px]">${escapeHtml(o.id)}</span>
                                        <span class="text-[10px] sm:text-[11px] text-gray-400 truncate whitespace-nowrap tabular-nums">${escapeHtml(o.date)} • ${escapeHtml(o.time)}</span>
                                    </div>
                                    <p class="text-xs text-gray-700 truncate">${escapeHtml(o.itemsSummary)}</p>
                                </div>
                                <div class="flex items-center gap-2 flex-shrink-0">
                                    <div class="text-right min-w-[82px] sm:min-w-[96px]">
                                        <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${badgeCls}">${escapeHtml(o.status)}</span>
                                        <p class="font-extrabold text-xs sm:text-sm text-brand-darkblue mt-0.5 tabular-nums whitespace-nowrap">${formatRupiah(o.amount)}</p>
                                    </div>
                                    <i id="order-chevron-${escapeHtml(o.id)}" class="fa-solid fa-chevron-down text-xs text-gray-400 transition-transform duration-200 flex-shrink-0"></i>
                                </div>
                            </button>
                            <div id="order-detail-${escapeHtml(o.id)}" class="hidden px-3.5 pb-3.5 sm:px-4 sm:pb-4 pt-2.5 border-t border-gray-200/70 space-y-2.5">
                            ${(o.status === 'Dikirim' || c) && !isReceived ? `
                                <div class="p-3 rounded-xl bg-indigo-50/80 border border-indigo-100 text-xs text-indigo-800 flex items-start gap-2.5">
                                    <i class="fa-solid fa-truck-fast text-indigo-600 mt-0.5 flex-shrink-0"></i>
                                    <div>
                                        <p class="font-bold">Pesanan Sedang Dikirim${c?.courier_name ? ` • Kurir: ${escapeHtml(c.courier_name)}` : ''}${c?.courier_phone ? ` (${escapeHtml(c.courier_phone)})` : ''}</p>
                                        ${c?.tracking_note ? `<p class="text-[11px] text-indigo-700 mt-0.5">${escapeHtml(c.tracking_note)}</p>` : ''}
                                    </div>
                                </div>
                            ` : ''}
                            ${canConfirmReceipt ? `
                                <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    <span class="text-[11px] text-gray-500">Sudah menerima paket Anda?</span>
                                    <button type="button" onclick="confirmOrderReceived('${escapeHtml(o.id)}')" class="px-4 py-2 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-bold shadow-sm transition active:scale-95 flex items-center gap-1.5">
                                        <i class="fa-solid fa-box-check"></i> Pesanan Diterima
                                    </button>
                                </div>
                            ` : isReceived ? `
                                <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    <span class="text-[11px] font-semibold text-green-600"><i class="fa-solid fa-circle-check mr-1"></i> Diterima Pembeli</span>
                                    <div class="flex flex-wrap items-center gap-2">
                                        ${(!ret || ret.status === 'Ditolak') && canRequestReturn ? `
                                            <button type="button" onclick="openReturnModal('${escapeHtml(o.id)}')" class="px-3.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-bold transition inline-flex items-center gap-1.5">
                                                <i class="fa-solid fa-rotate-left"></i> Ajukan Retur
                                            </button>
                                        ` : ''}
                                        ${allReviewed ? `
                                            <span class="px-3.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1.5">
                                                <i class="fa-solid fa-star text-amber-400"></i> Sudah Diulas
                                            </span>
                                        ` : nextReviewSlug ? `
                                            <a href="/#product/${encodeURIComponent(nextReviewSlug)}" class="px-3.5 py-1.5 rounded-xl bg-brand-lightblue hover:bg-blue-100 text-brand-blue text-xs font-bold transition">Tulis Ulasan Produk &rarr;</a>
                                        ` : ''}
                                    </div>
                                </div>
                            ` : `<p class="text-[11px] text-gray-500">Status pesanan: <strong>${escapeHtml(o.status)}</strong> &bull; Total ${formatRupiah(o.amount)}</p>`}
                            ${ret ? `
                                <div class="p-3 rounded-xl bg-white border border-gray-200/80 text-xs space-y-1.5">
                                    <div class="flex flex-wrap items-center justify-between gap-2">
                                        <span class="font-bold text-brand-darkblue inline-flex items-center gap-1.5">
                                            <i class="fa-solid fa-rotate-left text-amber-600"></i>
                                            Retur ${escapeHtml(ret.id)} &bull; ${escapeHtml(ret.product_name)}
                                        </span>
                                        <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getReturnStatusPillClass(ret.status)}">${escapeHtml(ret.status)}</span>
                                    </div>
                                    <p class="text-[11px] text-gray-600"><strong>Alasan:</strong> ${escapeHtml(ret.reason)} &bull; <strong>Solusi:</strong> ${escapeHtml(ret.solution)}</p>
                                    <p class="text-[11px] text-gray-500">${escapeHtml(ret.description)}</p>
                                    ${ret.evidence_image ? `<img src="${ret.evidence_image}" alt="Bukti Retur" class="h-16 rounded-lg border border-gray-200 object-cover mt-1">` : ''}
                                    ${ret.admin_note ? `<p class="text-[11px] text-brand-blue bg-brand-lightblue/60 px-2.5 py-1.5 rounded-lg mt-1"><strong>Respon Toko:</strong> ${escapeHtml(ret.admin_note)}</p>` : ''}
                                </div>
                            ` : ''}
                            </div>
                        </div>
                    `; }).join('')}
                </div>
            `}
        </div>
    `;
}

function toggleOrderCardDetail(orderId) {
    const detailEl = document.getElementById(`order-detail-${orderId}`);
    const chevronEl = document.getElementById(`order-chevron-${orderId}`);
    if (!detailEl) return;
    const isHidden = detailEl.classList.toggle('hidden');
    if (chevronEl) {
        chevronEl.classList.toggle('rotate-180', !isHidden);
    }
}

// ==================== INITIALIZATION ====================

document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('profile-role-panel')) {
        initProfilePage();
    }
});
