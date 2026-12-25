// ==================== KONFIGURASI API NODE.JS & RBAC ====================

const API_BASE_URL =
    window.location.protocol === 'file:' ||
    (['localhost', '127.0.0.1'].includes(window.location.hostname) && ['5500', '5501', '8080'].includes(window.location.port))
        ? 'http://localhost:5000/api'
        : '/api';

const STORAGE_KEYS = {
    token: 'fivemart_token',
    session: 'fivemart_session',
    settings: 'fivemart_settings'
};

const DEFAULT_SETTINGS = {
    storeName: 'Five Mart',
    freeShippingTarget: 100000,
    monthlyGoal: 5000000
};

// RBAC Permission Matrix
const RBAC_PERMISSIONS = {
    admin: {
        label: 'Administrator',
        badgeClass: 'bg-brand-blue text-white',
        description: 'Akses Penuh Administrator • Kelola produk, kasir, laporan, dan pengguna',
        tabs: ['overview', 'products', 'pos', 'transactions', 'returns', 'chat', 'reports', 'users', 'settings'],
        canManageProducts: true,
        canManageUsers: true,
        canViewReports: true,
        canEditSettings: true,
        canProcessPOS: true,
        canUpdateOrderStatus: true
    },
    kasir: {
        label: 'Kasir',
        badgeClass: 'bg-brand-yellow text-brand-darkblue',
        description: 'Akses Kasir • Transaksi POS, kelola pesanan, dan cek stok produk',
        tabs: ['overview', 'pos', 'transactions', 'returns', 'chat', 'products'],
        canManageProducts: false,
        canManageUsers: false,
        canViewReports: false,
        canEditSettings: false,
        canProcessPOS: true,
        canUpdateOrderStatus: true
    },
    penjual: {
        label: 'Penjual',
        badgeClass: 'bg-brand-yellow text-brand-darkblue',
        description: 'Akses Penjual • Kelola produk jualan, pesanan masuk, dan laporan penjualan',
        tabs: ['overview', 'products', 'transactions', 'reports'],
        canManageProducts: true,
        canManageUsers: false,
        canViewReports: true,
        canEditSettings: false,
        canProcessPOS: false,
        canUpdateOrderStatus: true
    }
};

const DASHBOARD_TABS_META = {
    overview: { label: 'Dashboard', icon: 'fa-solid fa-table-cells-large', group: 1 },
    products: { label: 'Produk', icon: 'fa-solid fa-boxes-stacked', group: 1 },
    pos: { label: 'Kasir (POS)', icon: 'fa-solid fa-cash-register', group: 1 },
    transactions: { label: 'Transaksi', icon: 'fa-solid fa-receipt', group: 1 },
    returns: { label: 'Retur Produk', icon: 'fa-solid fa-rotate-left', group: 1 },
    chat: { label: 'Chat Pelanggan', icon: 'fa-solid fa-comments', group: 1 },
    reports: { label: 'Laporan', icon: 'fa-solid fa-chart-pie', group: 2 },
    users: { label: 'Pengguna', icon: 'fa-solid fa-users-gear', group: 2 },
    settings: { label: 'Pengaturan', icon: 'fa-solid fa-gear', group: 3 }
};

// ==================== STATE APLIKASI ====================

let PRODUCTS_CATALOG = [];
let USERS_LIST = [];
let TRANSACTIONS_LIST = [];
let RETURNS_LIST = [];
let STORE_SETTINGS = { ...DEFAULT_SETTINGS };
let currentUser = null;

let posCart = [];
let posPaymentMethod = 'Tunai';
let posCustomerName = '';
let lastPosReceiptData = null;
let toastTimeout;
let dashSkeletonTimer;
let activeDashTab = 'overview';
let dashChartPeriod = 'monthly';
let dashTxnFilter = 'Semua';
let dashReturnFilter = 'Semua';
let posSearchQuery = '';
let dashProductSearch = '';

// ==================== STORAGE & API HELPERS ====================

function loadStorage(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return structuredClone(fallback);
        return JSON.parse(raw);
    } catch (err) {
        return structuredClone(fallback);
    }
}

function saveStorage(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
        console.warn(`Gagal menyimpan ${key}:`, err);
    }
}

function getAuthToken() {
    return localStorage.getItem(STORAGE_KEYS.token) || '';
}

async function apiRequest(endpoint, options = {}) {
    const token = getAuthToken();
    const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {})
    };
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401 && !endpoint.startsWith('/auth/login') && !endpoint.startsWith('/auth/register')) {
        clearAuthSession();
        syncAdminViewFromHash();
        throw new Error(data.message || 'Sesi berakhir. Silakan login kembali.');
    }

    if (!response.ok || data.success === false) {
        throw new Error(data.message || `Permintaan gagal (${response.status})`);
    }

    return data;
}

function clearAuthSession() {
    currentUser = null;
    localStorage.removeItem(STORAGE_KEYS.token);
    localStorage.removeItem(STORAGE_KEYS.session);
}

function initSessionFromStorage() {
    STORE_SETTINGS = { ...DEFAULT_SETTINGS, ...loadStorage(STORAGE_KEYS.settings, DEFAULT_SETTINGS) };
    const savedSession = loadStorage(STORAGE_KEYS.session, null);
    const token = getAuthToken();

    if (savedSession && token && RBAC_PERMISSIONS[savedSession.role]) {
        currentUser = { ...savedSession };
    } else {
        currentUser = null;
    }
}

async function loadDashboardDataFromAPI(withSkeleton = true) {
    if (!currentUser) return;

    const container = document.getElementById('dash-tab-content');
    if (withSkeleton && container && canAccessTab(activeDashTab)) {
        container.innerHTML = renderDashboardSkeletonHTML(activeDashTab);
    }

    try {
        const requests = [
            apiRequest('/products'),
            apiRequest('/orders'),
            apiRequest('/returns').catch(() => ({ returns: [] }))
        ];
        if (hasPermission('canManageUsers')) {
            requests.push(apiRequest('/auth/users'));
        }

        const results = await Promise.all(requests);
        PRODUCTS_CATALOG = results[0].products || [];
        TRANSACTIONS_LIST = results[1].orders || [];
        RETURNS_LIST = results[2]?.returns || [];
        if (results[3]) {
            USERS_LIST = results[3].users || [];
        }

        renderDashboardNotifications();
        renderDashboardTabContent();
    } catch (err) {
        console.error('[Dashboard API Error]', err);
        showToast(err.message || 'Gagal memuat data dari server API.', 'Koneksi Backend');
        if (container) {
            container.innerHTML = `
                <div class="bg-white rounded-3xl p-8 text-center border border-red-100 shadow-sm animate-fade-up">
                    <div class="w-14 h-14 rounded-2xl bg-red-50 text-red-500 flex items-center justify-center text-2xl mx-auto mb-3">
                        <i class="fa-solid fa-plug-circle-exclamation"></i>
                    </div>
                    <h3 class="text-base font-bold text-brand-darkblue mb-1">Gagal Memuat Data dari Backend</h3>
                    <p class="text-xs text-gray-500 mb-4">${escapeHtml(err.message)}</p>
                    <button type="button" onclick="loadDashboardDataFromAPI(true)" class="bg-brand-blue text-white px-5 py-2.5 rounded-xl text-xs font-semibold active:scale-95 transition">Muat Ulang</button>
                </div>
            `;
        }
    }
}

// ==================== HELPERS ====================

function findProduct(idOrName) {
    return PRODUCTS_CATALOG.find(p => p.id === idOrName || p.db_id === idOrName || p.name === idOrName);
}

// Resolve image path to /images/ (works on both Express & Vercel clean URLs)
function resolveAdminImage(imagePath) {
    if (!imagePath) return '/images/maskot five mart rmvbg.png';
    if (imagePath.startsWith('http://') || imagePath.startsWith('https://') || imagePath.startsWith('data:')) return imagePath;
    if (imagePath.startsWith('../public/images/')) return imagePath.replace('../public', '');
    if (imagePath.startsWith('/images/')) return imagePath;
    if (imagePath.startsWith('images/')) return `/${imagePath}`;
    return `/images/${imagePath}`;
}

function formatRupiah(number) {
    return 'Rp ' + Number(number || 0).toLocaleString('id-ID');
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getNowDateTime() {
    const now = new Date();
    const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const date = `${String(now.getDate()).padStart(2, '0')} ${months[now.getMonth()]} ${now.getFullYear()}`;
    const fullDate = `${days[now.getDay()]}, ${date}`;
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return { date, fullDate, time };
}

function hasPermission(permissionKey) {
    if (!currentUser || !RBAC_PERMISSIONS[currentUser.role]) return false;
    return Boolean(RBAC_PERMISSIONS[currentUser.role][permissionKey]);
}

function canAccessTab(tabId) {
    if (!currentUser || !RBAC_PERMISSIONS[currentUser.role]) return false;
    return RBAC_PERMISSIONS[currentUser.role].tabs.includes(tabId);
}

function showToast(message, title = 'Berhasil!') {
    const toast = document.getElementById('toast');
    const titleEl = document.getElementById('toast-title');
    const messageEl = document.getElementById('toast-message');
    if (!toast || !messageEl) return;

    if (titleEl) titleEl.textContent = title;
    messageEl.textContent = message;

    toast.classList.remove('opacity-0', 'translate-y-full', 'pointer-events-none');
    toast.classList.add('opacity-100', 'translate-y-0');

    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
        toast.classList.remove('opacity-100', 'translate-y-0');
        toast.classList.add('opacity-0', 'translate-y-full', 'pointer-events-none');
    }, 3500);
}

// ==================== VIEW & HASH ROUTING ====================

function syncAdminViewFromHash() {
    const loginView = document.getElementById('login-view');
    const dashboardShell = document.getElementById('dashboard-shell');

    if (!currentUser) {
        if (dashboardShell) dashboardShell.classList.add('hidden');
        if (loginView) loginView.classList.add('hidden');
        window.location.href = '/login?redirect=/admin%23dashboard';
        return;
    }

    if (!RBAC_PERMISSIONS[currentUser.role]) {
        window.location.href = '/';
        return;
    }

    const hash = window.location.hash;
    const requestedTab = hash.startsWith('#dashboard/') ? hash.slice('#dashboard/'.length) : 'overview';
    activeDashTab = canAccessTab(requestedTab) ? requestedTab : 'overview';

    loginView.classList.add('hidden');
    dashboardShell.classList.remove('hidden');
    document.title = `Dashboard ${RBAC_PERMISSIONS[currentUser.role].label} - Five Mart`;
    renderDashboardHeaderAndNav();
    loadDashboardDataFromAPI(true);
}

// ==================== AUTH: LOGIN & REGISTER (PURE NODE.JS + JWT) ====================

function toggleAuthMode(mode) {
    const loginForm = document.getElementById('login-form');
    const regForm = document.getElementById('register-form');
    const heading = document.getElementById('auth-heading');
    const subheading = document.getElementById('auth-subheading');
    const errBox = document.getElementById('login-error');
    if (errBox) errBox.classList.add('hidden');

    if (mode === 'register') {
        if (loginForm) loginForm.classList.add('hidden');
        if (regForm) regForm.classList.remove('hidden');
        if (heading) heading.textContent = 'Buat Akun Baru';
        if (subheading) subheading.textContent = 'Daftar akun pelanggan Five Mart dengan JWT Auth';
    } else {
        if (regForm) regForm.classList.add('hidden');
        if (loginForm) loginForm.classList.remove('hidden');
        if (heading) heading.textContent = 'Welcome Back';
        if (subheading) subheading.textContent = 'Silakan masuk menggunakan username dan password';
    }
}

function toggleLoginPasswordVisibility() {
    const input = document.getElementById('login-password');
    const icon = document.getElementById('login-password-icon');
    if (!input || !icon) return;

    if (input.type === 'password') {
        input.type = 'text';
        icon.className = 'fa-regular fa-eye';
    } else {
        input.type = 'password';
        icon.className = 'fa-regular fa-eye-slash';
    }
}

async function performLogin(username, password) {
    const errorBox = document.getElementById('login-error');
    const errorText = document.getElementById('login-error-text');
    const submitBtn = document.getElementById('login-submit-btn');

    if (errorBox) errorBox.classList.add('hidden');
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Memverifikasi...';
    }

    try {
        const data = await apiRequest('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });

        localStorage.setItem(STORAGE_KEYS.token, data.token);
        saveStorage(STORAGE_KEYS.session, data.user);

        if (data.user.role === 'user') {
            showToast(`Selamat datang, ${data.user.name}! Mengalihkan ke toko...`, 'Login Berhasil');
            setTimeout(() => {
                window.location.href = '/';
            }, 600);
            return;
        }

        currentUser = data.user;
        history.replaceState(null, '', '#dashboard');
        showToast(`Selamat datang, ${currentUser.name} (${RBAC_PERMISSIONS[currentUser.role].label})`, 'Login Berhasil!');
        syncAdminViewFromHash();
    } catch (err) {
        if (errorBox && errorText) {
            errorText.textContent = err.message || 'Username atau password salah.';
            errorBox.classList.remove('hidden');
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Masuk';
        }
    }
}

function handleLoginSubmit(event) {
    event.preventDefault();
    const username = (document.getElementById('login-username')?.value || '').trim();
    const password = document.getElementById('login-password')?.value || '';
    performLogin(username, password);
}

async function handleRegisterSubmit(event) {
    event.preventDefault();
    const errorBox = document.getElementById('login-error');
    const errorText = document.getElementById('login-error-text');
    const regBtn = document.getElementById('reg-submit-btn');

    const name = (document.getElementById('reg-name')?.value || '').trim();
    const username = (document.getElementById('reg-username')?.value || '').trim();
    const email = (document.getElementById('reg-email')?.value || '').trim();
    const password = document.getElementById('reg-password')?.value || '';

    if (errorBox) errorBox.classList.add('hidden');
    if (regBtn) {
        regBtn.disabled = true;
        regBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Mendaftar...';
    }

    try {
        const data = await apiRequest('/auth/register', {
            method: 'POST',
            body: JSON.stringify({ name, username, email, password })
        });

        localStorage.setItem(STORAGE_KEYS.token, data.token);
        saveStorage(STORAGE_KEYS.session, data.user);
        showToast('Akun berhasil dibuat! Mengalihkan ke toko...', 'Registrasi Berhasil');
        setTimeout(() => {
            window.location.href = '/';
        }, 700);
    } catch (err) {
        if (errorBox && errorText) {
            errorText.textContent = err.message || 'Gagal mendaftarkan akun.';
            errorBox.classList.remove('hidden');
        }
    } finally {
        if (regBtn) {
            regBtn.disabled = false;
            regBtn.textContent = 'Daftar Akun';
        }
    }
}

function quickLoginDemo(role) {
    toggleAuthMode('login');
    const u = role === 'admin' ? 'admin' : 'kasir';
    const p = role === 'admin' ? 'admin123' : 'kasir123';
    const uInput = document.getElementById('login-username');
    const pInput = document.getElementById('login-password');
    if (uInput) uInput.value = u;
    if (pInput) pInput.value = p;
    performLogin(u, p);
}

function logoutUser() {
    clearAuthSession();
    posCart = [];
    PRODUCTS_CATALOG = [];
    TRANSACTIONS_LIST = [];
    RETURNS_LIST = [];
    USERS_LIST = [];
    showToast('Anda telah keluar dari dashboard.', 'Logout Berhasil');
    setTimeout(() => {
        window.location.href = '/login';
    }, 350);
}

// ==================== DASHBOARD SHELL & RBAC NAVIGATION ====================

function renderDashboardHeaderAndNav() {
    if (!currentUser) return;
    const perm = RBAC_PERMISSIONS[currentUser.role];

    const rolePill = document.getElementById('dash-role-pill');
    const avatarEl = document.getElementById('dash-user-avatar');
    const avatarDesktopEl = document.getElementById('dash-user-avatar-desktop');
    const avatarMenuEl = document.getElementById('dash-menu-avatar');
    const userNameEl = document.getElementById('dash-user-name');
    const userRoleTextEl = document.getElementById('dash-user-role-text');
    const welcomeNameEl = document.getElementById('dash-welcome-name');
    const rbacSubtitleEl = document.getElementById('dash-rbac-subtitle');
    const dateEl = document.getElementById('dash-current-date');
    const ctaTextEl = document.getElementById('dash-primary-cta-text');

    if (rolePill) {
        rolePill.textContent = currentUser.role.toUpperCase();
        rolePill.className = `text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${perm.badgeClass}`;
    }
    if (avatarEl || avatarDesktopEl || avatarMenuEl) {
        const avatarKey = `fivemart_avatar_${currentUser.id || currentUser.username || 'user'}`;
        let savedAvatar = currentUser.avatar_url || '';
        if (!savedAvatar) {
            try { savedAvatar = localStorage.getItem(avatarKey) || ''; } catch (e) {}
        }
        [avatarEl, avatarDesktopEl, avatarMenuEl].forEach(el => {
            if (!el) return;
            if (savedAvatar) {
                el.innerHTML = `<img src="${savedAvatar}" alt="${escapeHtml(currentUser.name)}" class="w-full h-full object-cover">`;
            } else {
                el.textContent = currentUser.name.charAt(0).toUpperCase();
            }
        });
    }
    if (userNameEl) userNameEl.textContent = currentUser.name;
    if (userRoleTextEl) userRoleTextEl.textContent = perm.label;
    const menuNameEl = document.getElementById('dash-menu-name');
    const menuRoleEl = document.getElementById('dash-menu-role');
    if (menuNameEl) menuNameEl.textContent = currentUser.name;
    if (menuRoleEl) menuRoleEl.textContent = perm.label;
    if (welcomeNameEl) welcomeNameEl.textContent = currentUser.name;
    if (rbacSubtitleEl) rbacSubtitleEl.textContent = perm.description;
    if (dateEl) dateEl.textContent = getNowDateTime().fullDate;
    if (ctaTextEl) {
        ctaTextEl.textContent = hasPermission('canManageProducts') ? 'Tambah Produk' : 'Transaksi Kasir';
    }

    renderDashboardNavigation(perm);
}

function renderDashboardNavigation(perm) {
    const mobileNavItems = document.getElementById('dash-mobile-nav-items');
    const iconRail = document.getElementById('dash-icon-rail');

    const allowedTabs = perm.tabs;

    if (mobileNavItems) {
        mobileNavItems.innerHTML = allowedTabs.map(tabId => {
            const meta = DASHBOARD_TABS_META[tabId];
            const isActive = activeDashTab === tabId;
            return `
                <button type="button" onclick="switchDashboardTab('${tabId}'); toggleMobileDashNav(false);" class="w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2.5 text-left transition ${
                    isActive
                        ? 'bg-brand-blue text-white shadow-sm'
                        : 'bg-gray-50 text-gray-600 hover:bg-brand-lightblue hover:text-brand-blue'
                }">
                    <i class="${meta.icon} w-4 text-center"></i>
                    <span>${meta.label}</span>
                </button>
            `;
        }).join('');
    }

    if (iconRail) {
        const group1 = allowedTabs.filter(t => DASHBOARD_TABS_META[t].group === 1);
        const group2 = allowedTabs.filter(t => DASHBOARD_TABS_META[t].group === 2);
        const group3 = allowedTabs.filter(t => DASHBOARD_TABS_META[t].group === 3);

        const tooltipBadge = (text) => `
            <span class="pointer-events-none opacity-0 group-hover:opacity-100 -translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-full ml-3 px-3 py-1.5 rounded-xl bg-brand-darkblue text-white text-xs font-semibold whitespace-nowrap shadow-lg z-50">
                ${escapeHtml(text)}
            </span>
        `;

        const renderGroup = (tabs, extraButtons = '') => {
            if (tabs.length === 0 && !extraButtons) return '';
            const itemsHtml = tabs.map(tabId => {
                const meta = DASHBOARD_TABS_META[tabId];
                const isActive = activeDashTab === tabId;
                const hasPendingReturn = tabId === 'returns' && RETURNS_LIST.some(r => r.status === 'Menunggu Konfirmasi');
                return `
                    <button type="button" onclick="switchDashboardTab('${tabId}')" aria-label="${meta.label}" class="group relative w-10 h-10 rounded-full flex items-center justify-center transition ${
                        isActive
                            ? 'bg-brand-blue text-white shadow-md shadow-blue-500/30'
                            : 'text-gray-400 hover:text-brand-blue hover:bg-brand-lightblue'
                    }">
                        <i class="${meta.icon} text-sm"></i>
                        ${hasPendingReturn ? '<span class="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white animate-pulse"></span>' : ''}
                        ${tooltipBadge(meta.label)}
                    </button>
                `;
            }).join('');
            return `<div class="bg-white rounded-full p-2 shadow-sm border border-gray-100 flex flex-col gap-2">${itemsHtml}${extraButtons}</div>`;
        };

        const storeShortcutBtn = `
            <a href="/" aria-label="Buka Toko" class="group relative w-10 h-10 rounded-full flex items-center justify-center text-gray-400 hover:text-brand-blue hover:bg-brand-lightblue transition active:scale-95">
                <i class="fa-solid fa-store text-sm"></i>
                ${tooltipBadge('Lihat Toko')}
            </a>
        `;
        const logoutBtn = `
            <button type="button" onclick="logoutUser()" aria-label="Keluar" class="group relative w-10 h-10 rounded-full flex items-center justify-center text-gray-400 hover:text-red-500 hover:bg-red-50 transition">
                <i class="fa-solid fa-right-from-bracket text-sm"></i>
                ${tooltipBadge('Keluar')}
            </button>
        `;

        iconRail.innerHTML =
            renderGroup(group1) +
            renderGroup([...group2, ...group3]) +
            renderGroup([], storeShortcutBtn + logoutBtn);
    }
}

function toggleMobileDashNav(forceState) {
    const nav = document.getElementById('dash-mobile-nav');
    if (!nav) return;
    if (typeof forceState === 'boolean') {
        nav.classList.toggle('hidden', !forceState);
    } else {
        nav.classList.toggle('hidden');
    }
}

function toggleDashNotifications(event) {
    if (event) event.stopPropagation();
    const profileDropdown = document.getElementById('dash-profile-dropdown');
    if (profileDropdown) profileDropdown.classList.add('hidden');
    const dropdown = document.getElementById('dash-notif-dropdown');
    if (dropdown) dropdown.classList.toggle('hidden');
}

function toggleDashProfileMenu(event) {
    if (event) event.stopPropagation();
    const notifDropdown = document.getElementById('dash-notif-dropdown');
    if (notifDropdown) notifDropdown.classList.add('hidden');
    const dropdown = document.getElementById('dash-profile-dropdown');
    if (dropdown) dropdown.classList.toggle('hidden');
}

document.addEventListener('click', (e) => {
    const profileDropdown = document.getElementById('dash-profile-dropdown');
    const profileBtn = document.getElementById('dash-profile-btn');
    if (profileDropdown && !profileDropdown.classList.contains('hidden')) {
        if (!profileDropdown.contains(e.target) && (!profileBtn || !profileBtn.contains(e.target))) {
            profileDropdown.classList.add('hidden');
        }
    }
    const notifDropdown = document.getElementById('dash-notif-dropdown');
    if (notifDropdown && !notifDropdown.classList.contains('hidden')) {
        if (!notifDropdown.contains(e.target) && !e.target.closest('[onclick*="toggleDashNotifications"]')) {
            notifDropdown.classList.add('hidden');
        }
    }
});

function renderDashboardNotifications() {
    const dot = document.getElementById('dash-notif-dot');
    const countEl = document.getElementById('dash-notif-count');
    const listEl = document.getElementById('dash-notif-list');
    if (!listEl) return;

    const alerts = [];
    PRODUCTS_CATALOG.filter(p => p.stock < 50).forEach(p => {
        alerts.push(`<div class="p-2.5 rounded-xl bg-amber-50 border border-amber-100 text-amber-800"><strong>Stok Menipis:</strong> ${escapeHtml(p.name)} (sisa ${p.stock})</div>`);
    });
    TRANSACTIONS_LIST.filter(t => t.status === 'Diproses').forEach(t => {
        alerts.push(`<div class="p-2.5 rounded-xl bg-brand-lightblue border border-blue-100 text-brand-darkblue"><strong>Pesanan Baru:</strong> ${escapeHtml(t.id)} • ${formatRupiah(t.amount)}</div>`);
    });
    RETURNS_LIST.filter(r => r.status === 'Menunggu Konfirmasi').forEach(r => {
        alerts.push(`<div onclick="switchDashboardTab('returns'); toggleDashNotifications();" class="cursor-pointer p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 transition"><strong>Pengajuan Retur:</strong> ${escapeHtml(r.order_code)} • ${escapeHtml(r.product_name)}</div>`);
    });

    if (countEl) countEl.textContent = alerts.length;
    if (dot) dot.classList.toggle('hidden', alerts.length === 0);

    listEl.innerHTML = alerts.length > 0
        ? alerts.join('')
        : '<p class="text-gray-400 text-center py-3">Semua aman, belum ada notifikasi baru.</p>';
}

function renderDashboardSkeletonHTML(tabId) {
    if (tabId === 'overview') {
        return `
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-5">
                <div class="lg:col-span-4 flex flex-col gap-5">
                    <div class="bg-white rounded-3xl p-5 border border-gray-100 shadow-sm space-y-4">
                        <div class="h-4 w-32 rounded-full skeleton-shimmer"></div>
                        <div class="h-36 w-full rounded-2xl skeleton-shimmer"></div>
                    </div>
                    <div class="bg-white rounded-3xl p-5 border border-gray-100 shadow-sm flex items-center justify-between">
                        <div class="space-y-2">
                            <div class="h-3 w-28 rounded-full skeleton-shimmer"></div>
                            <div class="h-6 w-36 rounded-full skeleton-shimmer"></div>
                        </div>
                        <div class="h-7 w-16 rounded-full skeleton-shimmer"></div>
                    </div>
                </div>
                <div class="lg:col-span-5 bg-white rounded-3xl p-6 border border-gray-100 shadow-sm flex flex-col justify-between">
                    <div class="flex justify-between items-center mb-6">
                        <div class="h-5 w-36 rounded-full skeleton-shimmer"></div>
                        <div class="h-7 w-28 rounded-full skeleton-shimmer"></div>
                    </div>
                    <div class="flex items-end justify-between gap-3 h-48">
                        <div class="flex-1 h-24 rounded-full skeleton-shimmer"></div>
                        <div class="flex-1 h-36 rounded-full skeleton-shimmer"></div>
                        <div class="flex-1 h-28 rounded-full skeleton-shimmer"></div>
                        <div class="flex-1 h-44 rounded-full skeleton-shimmer"></div>
                        <div class="flex-1 h-32 rounded-full skeleton-shimmer"></div>
                        <div class="flex-1 h-40 rounded-full skeleton-shimmer"></div>
                    </div>
                </div>
                <div class="lg:col-span-3 flex flex-col gap-5">
                    <div class="bg-white rounded-3xl p-5 border border-gray-100 shadow-sm space-y-4">
                        <div class="h-4 w-28 rounded-full skeleton-shimmer"></div>
                        <div class="h-24 w-full rounded-2xl skeleton-shimmer"></div>
                        <div class="grid grid-cols-2 gap-2">
                            <div class="h-9 rounded-full skeleton-shimmer"></div>
                            <div class="h-9 rounded-full skeleton-shimmer"></div>
                        </div>
                    </div>
                    <div class="bg-white rounded-3xl p-5 border border-gray-100 shadow-sm space-y-3">
                        <div class="h-4 w-24 rounded-full skeleton-shimmer"></div>
                        <div class="h-6 w-32 rounded-full skeleton-shimmer"></div>
                    </div>
                </div>
            </div>
            <div class="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-3">
                <div class="h-5 w-44 rounded-full skeleton-shimmer mb-4"></div>
                <div class="h-10 w-full rounded-2xl skeleton-shimmer"></div>
                <div class="h-10 w-full rounded-2xl skeleton-shimmer"></div>
                <div class="h-10 w-full rounded-2xl skeleton-shimmer"></div>
            </div>
        `;
    }

    return `
        <div class="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
            <div class="flex justify-between items-center">
                <div class="h-5 w-48 rounded-full skeleton-shimmer"></div>
                <div class="h-9 w-32 rounded-full skeleton-shimmer"></div>
            </div>
            <div class="h-12 w-full rounded-2xl skeleton-shimmer"></div>
            <div class="h-12 w-full rounded-2xl skeleton-shimmer"></div>
            <div class="h-12 w-full rounded-2xl skeleton-shimmer"></div>
            <div class="h-12 w-full rounded-2xl skeleton-shimmer"></div>
        </div>
    `;
}

function switchDashboardTab(tabId, event) {
    if (event) event.preventDefault();
    if (!canAccessTab(tabId)) {
        showToast('Role Anda tidak memiliki izin untuk membuka menu tersebut.', 'Akses RBAC Ditolak');
        return;
    }
    activeDashTab = tabId;
    const targetHash = tabId === 'overview' ? '#dashboard' : `#dashboard/${tabId}`;
    if (window.location.hash !== targetHash) {
        history.pushState(null, '', targetHash);
    }

    renderDashboardHeaderAndNav();
    const container = document.getElementById('dash-tab-content');
    clearTimeout(dashSkeletonTimer);
    if (container) {
        container.innerHTML = renderDashboardSkeletonHTML(activeDashTab);
        dashSkeletonTimer = setTimeout(() => {
            renderDashboardTabContent();
        }, 220);
    }
}

function handleDashboardPrimaryCTA() {
    if (hasPermission('canManageProducts')) {
        openDashProductModal();
    } else {
        switchDashboardTab('pos');
    }
}

function renderDashboardTabContent() {
    const container = document.getElementById('dash-tab-content');
    if (!container) return;

    if (!canAccessTab(activeDashTab)) {
        container.innerHTML = `
            <div class="bg-white rounded-3xl p-10 text-center border border-gray-100 shadow-sm animate-fade-up">
                <div class="w-16 h-16 rounded-2xl bg-red-50 text-red-500 flex items-center justify-center text-2xl mx-auto mb-4">
                    <i class="fa-solid fa-lock"></i>
                </div>
                <h3 class="text-lg font-bold text-brand-darkblue mb-1">Akses Ditolak (RBAC)</h3>
                <p class="text-sm text-gray-500 mb-4">Role <strong>${escapeHtml(RBAC_PERMISSIONS[currentUser.role].label)}</strong> tidak diizinkan mengakses halaman ini.</p>
                <button type="button" onclick="switchDashboardTab('overview')" class="bg-brand-blue text-white px-5 py-2.5 rounded-xl text-sm font-semibold active:scale-95 transition">Kembali ke Dashboard</button>
            </div>
        `;
        return;
    }

    let html = '';
    switch (activeDashTab) {
        case 'overview':
            html = renderDashOverviewHTML();
            break;
        case 'products':
            html = renderDashProductsHTML();
            break;
        case 'pos':
            html = renderDashPosHTML();
            break;
        case 'transactions':
            html = renderDashTransactionsHTML();
            break;
        case 'returns':
            html = renderDashReturnsHTML();
            break;
        case 'chat':
            html = renderDashChatHTML();
            break;
        case 'reports':
            html = renderDashReportsHTML();
            break;
        case 'users':
            html = renderDashUsersHTML();
            break;
        case 'settings':
            html = renderDashSettingsHTML();
            break;
        default:
            html = renderDashOverviewHTML();
    }
    container.innerHTML = `<div class="animate-fade-up">${html}</div>`;
}

// ==================== TAB: CHAT PELANGGAN ====================

const ADMIN_CHAT_STORAGE_KEY = 'fivemart_admin_chat';

function getAdminChatMessages() {
    const saved = loadStorage(ADMIN_CHAT_STORAGE_KEY, []);
    if (Array.isArray(saved) && saved.length > 0) return saved;
    return [
        {
            sender: 'admin',
            text: 'Halo! Selamat datang di Five Mart. Ada yang ingin ditanyakan seputar produk, stok, atau pengiriman?',
            time: 'Sekarang'
        }
    ];
}

function renderDashChatHTML() {
    const msgs = getAdminChatMessages();
    const userMsgCount = msgs.filter(m => m.sender === 'user').length;

    const bubblesHtml = msgs.map(m => {
        const isAdmin = m.sender === 'admin';
        return `
            <div class="flex ${isAdmin ? 'justify-end' : 'justify-start'}">
                <div class="max-w-[78%] rounded-2xl px-4 py-3 text-xs sm:text-sm shadow-sm ${
                    isAdmin
                        ? 'bg-brand-blue text-white rounded-br-sm'
                        : 'bg-white text-gray-800 border border-gray-100 rounded-bl-sm'
                }">
                    <p class="font-bold text-[10px] mb-1 ${isAdmin ? 'text-blue-100' : 'text-brand-blue'}">
                        ${isAdmin ? escapeHtml(currentUser?.name || 'Admin Five Mart') : 'Pelanggan Five Mart'}
                    </p>
                    <p class="leading-relaxed">${escapeHtml(m.text)}</p>
                    <span class="block text-[10px] mt-1 ${isAdmin ? 'text-blue-100 text-right' : 'text-gray-400'}">${escapeHtml(m.time || '')}</span>
                </div>
            </div>
        `;
    }).join('');

    return `
        <div class="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden animate-card-in">
            <div class="p-6 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                    <div class="w-11 h-11 rounded-2xl bg-brand-lightblue text-brand-blue flex items-center justify-center text-lg">
                        <i class="fa-solid fa-comments"></i>
                    </div>
                    <div>
                        <h2 class="text-lg font-bold text-brand-darkblue">Chat Pelanggan Five Mart</h2>
                        <p class="text-xs text-gray-400">${userMsgCount} pertanyaan masuk dari halaman toko</p>
                    </div>
                </div>
                <button type="button" onclick="clearAdminChatHistory()" class="px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-500 text-xs font-semibold transition w-fit">
                    <i class="fa-regular fa-trash-can mr-1"></i> Bersihkan Riwayat
                </button>
            </div>

            <div id="admin-chat-scroll" class="p-5 sm:p-6 bg-gray-50 space-y-3 max-h-[420px] overflow-y-auto">
                ${bubblesHtml}
            </div>

            <form onsubmit="sendAdminChatReply(event)" class="p-4 bg-white border-t border-gray-100 flex flex-col sm:flex-row gap-2.5">
                <input id="admin-chat-reply-input" type="text" required placeholder="Balas pertanyaan pelanggan di sini..." class="flex-1 px-4 py-3 rounded-xl bg-gray-100 border border-transparent focus:bg-white focus:border-brand-blue focus:outline-none text-sm">
                <button type="submit" class="bg-brand-blue hover:bg-brand-darkblue text-white font-bold px-6 py-3 rounded-xl shadow-sm transition active:scale-95 flex items-center justify-center gap-2 text-sm">
                    <i class="fa-solid fa-paper-plane"></i>
                    <span>Kirim Balasan</span>
                </button>
            </form>
        </div>
    `;
}

function sendAdminChatReply(event) {
    event.preventDefault();
    const input = document.getElementById('admin-chat-reply-input');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;

    const list = getAdminChatMessages();
    list.push({
        sender: 'admin',
        text,
        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    });
    saveStorage(ADMIN_CHAT_STORAGE_KEY, list.slice(-30));
    renderDashboardTabContent();
    const box = document.getElementById('admin-chat-scroll');
    if (box) box.scrollTop = box.scrollHeight;
    showToast('Balasan terkirim ke widget chat toko.', 'Chat Pelanggan');
}

function clearAdminChatHistory() {
    localStorage.removeItem(ADMIN_CHAT_STORAGE_KEY);
    renderDashboardTabContent();
    showToast('Riwayat chat pelanggan dibersihkan.', 'Chat Dibersihkan');
}

// ==================== TAB 1: OVERVIEW (BENTO GRID REF #1) ====================

const SHORT_MONTHS_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'];
const SHORT_MONTHS_MAP = { jan: 0, feb: 1, mar: 2, apr: 3, mei: 4, may: 4, jun: 5, jul: 6, agu: 7, aug: 7, sep: 8, okt: 9, oct: 9, nov: 10, des: 11, dec: 11 };
const SHORT_DAYS_UPPER = ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'];

function parseDashTxDate(tx) {
    if (!tx) return null;
    if (tx.createdAt) {
        const parsed = new Date(tx.createdAt);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    const rawDate = String(tx.date || '').trim();
    const match = rawDate.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
    if (match) {
        const day = Number(match[1]);
        const monthIdx = SHORT_MONTHS_MAP[match[2].toLowerCase()];
        const year = Number(match[3]);
        if (monthIdx !== undefined) {
            return new Date(year, monthIdx, day);
        }
    }
    return null;
}

function formatCompactRupiah(amount) {
    const val = Number(amount || 0);
    if (val <= 0) return 'Rp 0';
    if (val >= 1000000) {
        const jt = (val / 1000000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
        return `Rp ${jt}jt`;
    }
    if (val >= 1000) {
        return `Rp ${Math.round(val / 1000)}rb`;
    }
    return formatRupiah(val);
}

function toLocalDayKey(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function buildSalesChartData(period) {
    const completedTxns = TRANSACTIONS_LIST.filter(t => t.status !== 'Dibatalkan');
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (period === 'weekly') {
        const buckets = [];
        for (let offset = -6; offset <= 0; offset++) {
            const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
            const key = toLocalDayKey(d);
            const dayTxns = completedTxns.filter(tx => {
                const td = parseDashTxDate(tx);
                return td && toLocalDayKey(td) === key;
            });
            const total = dayTxns.reduce((s, t) => s + Number(t.amount || 0), 0);
            buckets.push({
                label: SHORT_DAYS_UPPER[d.getDay()],
                total,
                count: dayTxns.length,
                active: offset === 0,
                subLabel: `${String(d.getDate()).padStart(2, '0')} ${SHORT_MONTHS_UPPER[d.getMonth()]}`
            });
        }

        const maxVal = Math.max(...buckets.map(b => b.total), 0);
        return {
            subtitle: `7 Hari Terakhir (${buckets[0].subLabel} – ${buckets[6].subLabel})`,
            bars: buckets.map(b => ({
                label: b.label,
                height: maxVal > 0 && b.total > 0 ? Math.max(24, Math.round((b.total / maxVal) * 90)) : 14,
                value: formatCompactRupiah(b.total),
                fullValue: `${formatRupiah(b.total)} (${b.count} trx)`,
                active: b.active
            }))
        };
    }

    const buckets = [];
    for (let offset = -5; offset <= 0; offset++) {
        const d = new Date(today.getFullYear(), today.getMonth() + offset, 1);
        const y = d.getFullYear();
        const m = d.getMonth();
        const monthTxns = completedTxns.filter(tx => {
            const td = parseDashTxDate(tx);
            return td && td.getFullYear() === y && td.getMonth() === m;
        });
        const total = monthTxns.reduce((s, t) => s + Number(t.amount || 0), 0);
        buckets.push({
            label: SHORT_MONTHS_UPPER[m],
            year: y,
            total,
            count: monthTxns.length,
            active: offset === 0
        });
    }

    const maxVal = Math.max(...buckets.map(b => b.total), 0);
    return {
        subtitle: `6 Bulan Terakhir (${buckets[0].label} – ${buckets[5].label} ${today.getFullYear()})`,
        bars: buckets.map(b => ({
            label: b.label,
            height: maxVal > 0 && b.total > 0 ? Math.max(24, Math.round((b.total / maxVal) * 90)) : 14,
            value: formatCompactRupiah(b.total),
            fullValue: `${formatRupiah(b.total)} (${b.count} trx)`,
            active: b.active
        }))
    };
}

function getDashboardMetrics() {
    const completedTxns = TRANSACTIONS_LIST.filter(t => t.status !== 'Dibatalkan');
    const totalRevenue = completedTxns.reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const totalOrders = completedTxns.length;
    const avgOrder = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sevenDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    const fourteenDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13);

    const thisWeekTxns = completedTxns.filter(t => {
        const td = parseDashTxDate(t);
        return td && td >= sevenDaysAgo && td <= today;
    });
    const prevWeekTxns = completedTxns.filter(t => {
        const td = parseDashTxDate(t);
        return td && td >= fourteenDaysAgo && td < sevenDaysAgo;
    });

    const weeklyRevenue = thisWeekTxns.reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const prevWeeklyRevenue = prevWeekTxns.reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const weeklyGrowthBadge = prevWeeklyRevenue > 0
        ? `${weeklyRevenue >= prevWeeklyRevenue ? '+' : ''}${Math.round(((weeklyRevenue - prevWeeklyRevenue) / prevWeeklyRevenue) * 100)}%`
        : `${thisWeekTxns.length} trx`;

    const totalStockValue = PRODUCTS_CATALOG.reduce((sum, p) => sum + (Number(p.price) * Number(p.stock)), 0);
    const goalPercent = Math.min(100, Math.round((totalRevenue / (STORE_SETTINGS.monthlyGoal || 5000000)) * 100));
    const onlineCount = completedTxns.filter(t => t.channel !== 'Kasir').length;
    const posCount = completedTxns.filter(t => t.channel === 'Kasir').length;
    return {
        totalRevenue,
        totalOrders,
        avgOrder,
        weeklyRevenue,
        weeklyGrowthBadge,
        totalStockValue,
        goalPercent,
        onlineCount,
        posCount
    };
}

function setDashChartPeriod(period) {
    dashChartPeriod = period;
    renderDashboardTabContent();
}

function renderDashOverviewHTML() {
    const m = getDashboardMetrics();
    const chartData = buildSalesChartData(dashChartPeriod);
    const bars = chartData.bars;
    const recentTxns = TRANSACTIONS_LIST.slice(0, 4);

    return `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-5">
            <div class="lg:col-span-4 flex flex-col gap-5">
                <div class="bg-white rounded-3xl p-5 shadow-sm border border-gray-100 dash-card-hover animate-card-in dash-stagger-1">
                    <div class="flex items-start justify-between mb-4">
                        <div>
                            <h3 class="text-sm font-bold text-brand-darkblue">Target Penjualan</h3>
                            <p class="text-[11px] text-gray-400">Capaian omzet toko aktif</p>
                        </div>
                        <button type="button" onclick="switchDashboardTab('transactions')" class="w-8 h-8 rounded-full border border-gray-200 hover:border-brand-blue text-gray-500 hover:text-brand-blue flex items-center justify-center text-xs transition active:scale-95" title="Lihat Transaksi">
                            <i class="fa-solid fa-arrow-up-right-from-square"></i>
                        </button>
                    </div>

                    <div class="bg-gradient-to-br from-brand-blue via-blue-600 to-brand-darkblue rounded-2xl p-5 text-white shadow-lg shadow-blue-500/20 relative overflow-hidden dash-card-sheen">
                        <div class="absolute -right-8 -top-8 w-28 h-28 bg-white/10 rounded-full blur-xl"></div>
                        <div class="flex items-center justify-between mb-4 relative z-10">
                            <span class="text-xs font-extrabold tracking-widest uppercase">FIVE MART</span>
                            <i class="fa-solid fa-wifi rotate-90 text-blue-200 text-sm"></i>
                        </div>
                        <p class="text-[11px] text-blue-100 mb-0.5 relative z-10">Total Pendapatan</p>
                        <div class="text-2xl sm:text-3xl font-extrabold tracking-tight mb-3 relative z-10">${formatRupiah(m.totalRevenue)}</div>
                        <div class="w-full h-1.5 bg-white/20 rounded-full overflow-hidden mb-3 relative z-10">
                            <div class="h-full bg-brand-yellow rounded-full animate-progress-fill" style="width: ${Math.max(4, m.goalPercent)}%"></div>
                        </div>
                        <div class="flex items-center justify-between text-[11px] text-blue-100 relative z-10">
                            <span>ORDER: <strong class="text-white">${m.totalOrders} TRX</strong></span>
                            <span class="bg-brand-yellow text-brand-darkblue font-bold px-2 py-0.5 rounded-full">CAPAIAN ${m.goalPercent}%</span>
                        </div>
                    </div>
                </div>

                <div class="bg-white rounded-3xl p-5 shadow-sm border border-gray-100 flex items-center justify-between gap-3 dash-card-hover animate-card-in dash-stagger-2">
                    <div>
                        <p class="text-xs text-gray-400 font-medium mb-1">Pendapatan 7 Hari Terakhir</p>
                        <p class="text-xl sm:text-2xl font-extrabold text-brand-darkblue">${formatRupiah(m.weeklyRevenue)}</p>
                    </div>
                    <span class="bg-brand-lightblue text-brand-blue text-xs font-bold px-3 py-1.5 rounded-full whitespace-nowrap">${escapeHtml(m.weeklyGrowthBadge)}</span>
                </div>
            </div>

            <div class="lg:col-span-5 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 flex flex-col justify-between dash-card-hover animate-card-in dash-stagger-3">
                <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div class="flex items-center gap-2.5">
                        <div class="w-9 h-9 rounded-xl bg-brand-lightblue text-brand-blue flex items-center justify-center">
                            <i class="fa-solid fa-chart-simple"></i>
                        </div>
                        <div>
                            <h3 class="text-sm font-bold text-brand-darkblue leading-tight">Statistik Penjualan</h3>
                            <p class="text-[11px] text-gray-400">${escapeHtml(chartData.subtitle)}</p>
                        </div>
                    </div>

                    <div class="bg-gray-100 p-1 rounded-full flex text-[11px] font-semibold">
                        <button type="button" onclick="setDashChartPeriod('weekly')" class="px-3 py-1 rounded-full transition ${dashChartPeriod === 'weekly' ? 'bg-brand-blue text-white shadow-sm' : 'text-gray-500 hover:text-brand-darkblue'}">Mingguan</button>
                        <button type="button" onclick="setDashChartPeriod('monthly')" class="px-3 py-1 rounded-full transition ${dashChartPeriod === 'monthly' ? 'bg-brand-blue text-white shadow-sm' : 'text-gray-500 hover:text-brand-darkblue'}">Bulanan</button>
                    </div>
                </div>

                <div class="flex items-end justify-between gap-2 sm:gap-3 h-52 pt-8 px-1 sm:px-2">
                    ${bars.map((bar, idx) => `
                        <div class="flex-1 flex flex-col items-center h-full justify-end group relative cursor-pointer" title="${escapeHtml(bar.fullValue)}">
                            ${bar.active
                                ? `<span class="mb-2 px-2 py-0.5 rounded-full bg-brand-blue text-white text-[10px] font-bold shadow-sm whitespace-nowrap transition-transform group-hover:-translate-y-0.5">${bar.value}</span>`
                                : `<span class="mb-2 opacity-0 group-hover:opacity-100 transition-all duration-200 -translate-y-1 group-hover:translate-y-0 px-2 py-0.5 rounded-full bg-brand-darkblue text-white text-[10px] font-semibold whitespace-nowrap shadow-sm">${bar.value}</span>`
                            }
                            <div class="w-full max-w-[40px] rounded-full animate-bar-grow transition-all duration-300 group-hover:scale-x-105 ${bar.active ? 'chart-bar-striped-active shadow-lg shadow-blue-500/25' : 'chart-bar-striped group-hover:opacity-95'}" style="height: ${bar.height}%; animation-delay: ${idx * 65}ms;"></div>
                            <span class="text-[11px] font-semibold mt-2.5 ${bar.active ? 'text-brand-blue font-bold' : 'text-gray-400 group-hover:text-brand-darkblue'}">${bar.label}</span>
                        </div>
                    `).join('')}
                </div>
            </div>

            <div class="lg:col-span-3 flex flex-col gap-5">
                <div class="bg-white rounded-3xl p-5 shadow-sm border border-gray-100 flex flex-col justify-between dash-card-hover animate-card-in dash-stagger-4">
                    <div class="flex items-start justify-between mb-2">
                        <div>
                            <h3 class="text-sm font-bold text-brand-darkblue">Saldo &amp; Aset</h3>
                            <p class="text-[11px] text-gray-400">Estimasi nilai kas &amp; stok</p>
                        </div>
                        <button type="button" onclick="switchDashboardTab('pos')" class="w-8 h-8 rounded-full border border-gray-200 hover:border-brand-blue text-gray-500 hover:text-brand-blue flex items-center justify-center text-xs transition active:scale-95" title="Buka Kasir">
                            <i class="fa-solid fa-arrow-up-right-from-square"></i>
                        </button>
                    </div>

                    <div class="text-center my-2">
                        <p class="text-[11px] text-gray-400">Total Saldo Toko</p>
                        <p class="text-xl sm:text-2xl font-extrabold text-brand-darkblue">${formatRupiah(m.totalRevenue + m.totalStockValue)}</p>
                    </div>

                    <div class="w-full h-20 my-2">
                        <svg viewBox="0 0 240 70" class="w-full h-full overflow-visible" preserveAspectRatio="none">
                            <defs>
                                <linearGradient id="fiveMartWaveGrad" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stop-color="#2563EB" stop-opacity="0.28"/>
                                    <stop offset="100%" stop-color="#2563EB" stop-opacity="0.02"/>
                                </linearGradient>
                            </defs>
                            <path d="M0,48 C25,44 35,58 55,46 C75,34 85,14 105,22 C125,30 135,48 155,32 C175,16 190,42 210,36 C225,32 232,18 240,14 L240,70 L0,70 Z" fill="url(#fiveMartWaveGrad)"/>
                            <path d="M0,48 C25,44 35,58 55,46 C75,34 85,14 105,22 C125,30 135,48 155,32 C175,16 190,42 210,36 C225,32 232,18 240,14" pathLength="1" class="animate-sparkline" fill="none" stroke="#2563EB" stroke-width="2.5" stroke-linecap="round"/>
                        </svg>
                    </div>

                    <div class="grid grid-cols-2 gap-2 mt-1">
                        <button type="button" onclick="switchDashboardTab('pos')" class="bg-brand-blue hover:bg-brand-darkblue text-white text-xs font-bold py-2.5 rounded-full transition flex items-center justify-center gap-1 shadow-sm active:scale-95">
                            <span>Kasir</span> <i class="fa-solid fa-arrow-up text-[10px]"></i>
                        </button>
                        <button type="button" onclick="switchDashboardTab('products')" class="bg-brand-lightblue hover:bg-blue-100 text-brand-darkblue text-xs font-bold py-2.5 rounded-full transition flex items-center justify-center gap-1 active:scale-95">
                            <span>Produk</span> <i class="fa-solid fa-arrow-down text-[10px]"></i>
                        </button>
                    </div>
                </div>

                <div class="bg-white rounded-3xl p-5 shadow-sm border border-gray-100 space-y-4 dash-card-hover animate-card-in dash-stagger-5">
                    <div class="flex items-center justify-between gap-2">
                        <div>
                            <p class="text-[11px] text-gray-400">Rata-rata Transaksi</p>
                            <p class="text-lg font-extrabold text-brand-darkblue">${formatRupiah(m.avgOrder)}</p>
                        </div>
                        <span class="bg-brand-yellow text-brand-darkblue text-[10px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap">${m.onlineCount} Web • ${m.posCount} POS</span>
                    </div>
                    <div class="pt-3 border-t border-gray-100 flex items-center justify-between">
                        <div>
                            <p class="text-xs font-bold text-brand-darkblue">Koneksi Supabase</p>
                            <p class="text-[11px] text-green-600 font-semibold flex items-center gap-1.5">
                                <span class="relative flex h-2 w-2">
                                    <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                                    <span class="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                                </span>
                                Live API Terhubung
                            </p>
                        </div>
                        <div class="flex -space-x-2">
                            <div class="w-8 h-8 rounded-full border-2 border-white bg-brand-blue text-white flex items-center justify-center text-xs font-bold">${currentUser.name.charAt(0).toUpperCase()}</div>
                            <div class="w-8 h-8 rounded-full border-2 border-white bg-brand-lightblue text-brand-blue flex items-center justify-center text-[10px] font-bold">+${PRODUCTS_CATALOG.length}</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div class="lg:col-span-8 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 dash-card-hover animate-card-in dash-stagger-5">
                <div class="flex items-center justify-between mb-5">
                    <div>
                        <h3 class="text-base font-bold text-brand-darkblue">Riwayat Transaksi</h3>
                        <p class="text-xs text-gray-400">Transaksi online &amp; kasir terbaru dari Supabase</p>
                    </div>
                    <button type="button" onclick="switchDashboardTab('transactions')" class="w-8 h-8 rounded-full border border-gray-200 hover:border-brand-blue text-gray-500 hover:text-brand-blue flex items-center justify-center text-xs transition active:scale-95" title="Lihat Semua Transaksi">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i>
                    </button>
                </div>

                <div class="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0">
                    <table class="w-full text-center border-collapse min-w-[620px]">
                        <thead>
                            <tr class="text-[11px] text-gray-400 font-semibold border-b border-gray-100 uppercase tracking-wider">
                                <th class="px-3 py-3 text-left whitespace-nowrap">Pelanggan / Produk</th>
                                <th class="px-3 py-3 text-center whitespace-nowrap">Tanggal</th>
                                <th class="px-3 py-3 text-center whitespace-nowrap">Waktu</th>
                                <th class="px-3 py-3 text-center whitespace-nowrap">Status</th>
                                <th class="px-3 py-3 text-center whitespace-nowrap">Nominal</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-gray-50 text-xs sm:text-sm">
                            ${recentTxns.length === 0 ? '<tr><td colspan="5" class="py-6 text-center text-gray-400 text-xs">Belum ada transaksi.</td></tr>' : recentTxns.map(tx => `
                                <tr class="hover:bg-brand-lightblue/30 transition">
                                    <td class="px-3 py-3.5 text-left align-middle">
                                        <div class="flex items-center gap-3">
                                            <div class="w-9 h-9 rounded-full bg-brand-lightblue text-brand-blue flex items-center justify-center text-xs font-bold flex-shrink-0">
                                                <i class="fa-solid ${tx.channel === 'Kasir' ? 'fa-cash-register' : 'fa-bag-shopping'}"></i>
                                            </div>
                                            <div class="min-w-0">
                                                <p class="font-semibold text-gray-900 leading-tight truncate">${escapeHtml(tx.customer)}</p>
                                                <p class="text-[11px] text-gray-400 line-clamp-1">${escapeHtml(tx.itemsSummary)}</p>
                                            </div>
                                        </div>
                                    </td>
                                    <td class="px-3 py-3.5 text-center align-middle text-gray-600 whitespace-nowrap tabular-nums">${escapeHtml(tx.date)}</td>
                                    <td class="px-3 py-3.5 text-center align-middle text-gray-500 whitespace-nowrap tabular-nums">${escapeHtml(tx.time)}</td>
                                    <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap">${renderTxStatusPill(tx.status)}</td>
                                    <td class="px-3 py-3.5 text-center align-middle font-bold text-brand-darkblue whitespace-nowrap tabular-nums">${formatRupiah(tx.amount)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="lg:col-span-4 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 dash-card-hover animate-card-in dash-stagger-6">
                <div class="flex items-center justify-between mb-5">
                    <div>
                        <h3 class="text-base font-bold text-brand-darkblue">Pantauan Stok</h3>
                        <p class="text-xs text-gray-400">${PRODUCTS_CATALOG.length} produk terdaftar</p>
                    </div>
                    <button type="button" onclick="switchDashboardTab('products')" class="w-8 h-8 rounded-full border border-gray-200 hover:border-brand-blue text-gray-500 hover:text-brand-blue flex items-center justify-center text-xs transition active:scale-95" title="Kelola Produk">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i>
                    </button>
                </div>

                <div class="space-y-4">
                    ${PRODUCTS_CATALOG.slice(0, 5).map(p => {
                        const pct = Math.min(100, Math.round((p.stock / 250) * 100));
                        const isLow = p.stock < 50;
                        return `
                            <div class="flex items-center gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-brand-lightblue/40 transition">
                                <img src="${resolveAdminImage(p.image)}" alt="${escapeHtml(p.name)}" class="w-10 h-10 rounded-xl bg-gray-50 object-contain p-1 border border-gray-100 flex-shrink-0">
                                <div class="flex-1 min-w-0">
                                    <div class="flex justify-between text-xs mb-1">
                                        <span class="font-semibold text-gray-800 truncate pr-2">${escapeHtml(p.name)}</span>
                                        <span class="font-bold ${isLow ? 'text-amber-600' : 'text-brand-blue'} flex-shrink-0">${p.stock}</span>
                                    </div>
                                    <div class="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                        <div class="h-full rounded-full animate-progress-fill ${isLow ? 'bg-brand-yellow' : 'bg-brand-blue'}" style="width: ${pct}%"></div>
                                    </div>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        </div>
    `;
}

function renderTxStatusPill(status) {
    if (status === 'Selesai') {
        return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-brand-blue"><span class="w-1.5 h-1.5 rounded-full bg-brand-blue"></span> Selesai</span>';
    }
    if (status === 'Dikirim') {
        return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-600"><span class="w-1.5 h-1.5 rounded-full bg-indigo-500"></span> Dikirim</span>';
    }
    if (status === 'Diproses') {
        return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700"><span class="w-1.5 h-1.5 rounded-full bg-brand-yellow"></span> Diproses</span>';
    }
    return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-50 text-red-600"><span class="w-1.5 h-1.5 rounded-full bg-red-500"></span> Dibatalkan</span>';
}

// ==================== TAB 2: PRODUK & STOK (CRUD KE SUPABASE) ====================

function renderDashProductsHTML() {
    const canEdit = hasPermission('canManageProducts');
    const q = dashProductSearch.trim().toLowerCase();
    const list = PRODUCTS_CATALOG.filter(p => !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
    const lowStockCount = PRODUCTS_CATALOG.filter(p => Number(p.stock) < 50).length;
    const totalUnits = PRODUCTS_CATALOG.reduce((s, p) => s + Number(p.stock || 0), 0);

    return `
        <div class="space-y-5">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div class="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm flex items-center gap-3.5 dash-card-hover animate-card-in dash-stagger-1">
                    <div class="w-11 h-11 rounded-2xl bg-brand-lightblue text-brand-blue flex items-center justify-center text-lg"><i class="fa-solid fa-boxes-stacked"></i></div>
                    <div>
                        <p class="text-[11px] text-gray-400 font-medium">Total Varian SKU</p>
                        <p class="text-xl font-extrabold text-brand-darkblue">${PRODUCTS_CATALOG.length} Produk</p>
                    </div>
                </div>
                <div class="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm flex items-center gap-3.5 dash-card-hover animate-card-in dash-stagger-2">
                    <div class="w-11 h-11 rounded-2xl bg-blue-50 text-brand-blue flex items-center justify-center text-lg"><i class="fa-solid fa-cubes"></i></div>
                    <div>
                        <p class="text-[11px] text-gray-400 font-medium">Total Stok Tersedia</p>
                        <p class="text-xl font-extrabold text-brand-blue">${totalUnits} pcs</p>
                    </div>
                </div>
                <div class="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm flex items-center gap-3.5 dash-card-hover animate-card-in dash-stagger-3">
                    <div class="w-11 h-11 rounded-2xl ${lowStockCount > 0 ? 'bg-amber-50 text-amber-600' : 'bg-green-50 text-green-600'} flex items-center justify-center text-lg"><i class="fa-solid ${lowStockCount > 0 ? 'fa-triangle-exclamation' : 'fa-circle-check'}"></i></div>
                    <div>
                        <p class="text-[11px] text-gray-400 font-medium">Stok Menipis (&lt;50)</p>
                        <p class="text-xl font-extrabold ${lowStockCount > 0 ? 'text-amber-600' : 'text-green-600'}">${lowStockCount} SKU</p>
                    </div>
                </div>
            </div>

        <div class="bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 animate-card-in dash-stagger-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h2 class="text-lg font-bold text-brand-darkblue">Katalog &amp; Stok Produk</h2>
                    <p class="text-xs text-gray-400">${canEdit ? 'Perubahan produk tersimpan langsung ke database Supabase.' : 'Mode Lihat Saja (Kasir) — Hubungi Admin untuk ubah katalog.'}</p>
                </div>
                <div class="flex flex-wrap items-center gap-3">
                    <div class="relative">
                        <i class="fa-solid fa-magnifying-glass text-gray-400 text-xs absolute left-3.5 top-1/2 -translate-y-1/2"></i>
                        <input type="text" value="${escapeHtml(dashProductSearch)}" oninput="dashProductSearch = this.value; renderDashboardTabContent();" placeholder="Cari produk..." class="pl-9 pr-4 py-2 rounded-full bg-gray-50 border border-gray-200 focus:bg-white focus:border-brand-blue focus:outline-none text-xs">
                    </div>
                    ${canEdit ? `<button type="button" onclick="openDashProductModal()" class="bg-brand-blue hover:bg-brand-darkblue text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-sm transition flex items-center gap-1.5 active:scale-95"><i class="fa-solid fa-plus"></i> Tambah Produk</button>` : ''}
                </div>
            </div>

            <div class="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0">
                <table class="w-full text-center border-collapse min-w-[680px]">
                    <thead>
                        <tr class="text-[11px] text-gray-400 font-semibold border-b border-gray-100 uppercase tracking-wider">
                            <th class="px-3 py-3 text-left whitespace-nowrap">Produk</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Kategori</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Harga</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Stok</th>
                            ${canEdit ? '<th class="px-3 py-3 text-center whitespace-nowrap">Aksi</th>' : ''}
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-50 text-xs sm:text-sm">
                        ${list.map(p => `
                            <tr class="hover:bg-brand-lightblue/20 transition">
                                <td class="px-3 py-3.5 text-left align-middle">
                                    <div class="flex items-center gap-3">
                                        <img src="${resolveAdminImage(p.image)}" alt="${escapeHtml(p.name)}" class="w-11 h-11 rounded-xl bg-gray-50 object-contain p-1 border border-gray-100 flex-shrink-0">
                                        <div class="min-w-0">
                                            <p class="font-semibold text-gray-900 truncate">${escapeHtml(p.name)}</p>
                                            <p class="text-[11px] text-gray-400 truncate">Slug: ${escapeHtml(p.id)}</p>
                                        </div>
                                    </div>
                                </td>
                                <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap"><span class="inline-block px-2.5 py-1 rounded-full bg-brand-lightblue text-brand-blue text-xs font-semibold">${escapeHtml(p.category)}</span></td>
                                <td class="px-3 py-3.5 text-center align-middle font-bold text-brand-darkblue whitespace-nowrap tabular-nums">${formatRupiah(p.price)}</td>
                                <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                                    <span class="inline-block px-2.5 py-1 rounded-full text-xs font-bold ${p.stock < 50 ? 'bg-amber-100 text-amber-800' : 'bg-blue-50 text-brand-blue'}">${p.stock} pcs</span>
                                </td>
                                ${canEdit ? `
                                    <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                                        <div class="inline-flex items-center justify-center gap-1.5">
                                            <button type="button" onclick="openDashProductModal('${p.id}')" class="px-3 py-1.5 rounded-lg bg-brand-lightblue hover:bg-brand-blue text-brand-blue hover:text-white text-xs font-semibold transition active:scale-95">Edit</button>
                                            <button type="button" onclick="deleteDashProduct('${p.id}')" class="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-500 text-red-500 hover:text-white text-xs font-semibold transition active:scale-95">Hapus</button>
                                        </div>
                                    </td>
                                ` : ''}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
        </div>
    `;
}

function openDashProductModal(productId = null) {
    if (!hasPermission('canManageProducts')) {
        showToast('Hanya Admin yang dapat menambah atau mengubah produk.', 'Akses RBAC Ditolak');
        return;
    }

    const modal = document.getElementById('dash-product-modal');
    const titleEl = document.getElementById('dash-product-modal-title');
    const idInput = document.getElementById('prod-form-id');
    const nameInput = document.getElementById('prod-form-name');
    const catInput = document.getElementById('prod-form-category');
    const stockInput = document.getElementById('prod-form-stock');
    const priceInput = document.getElementById('prod-form-price');
    const origPriceInput = document.getElementById('prod-form-original-price');
    const imgInput = document.getElementById('prod-form-image');
    const descInput = document.getElementById('prod-form-desc');

    if (productId) {
        const p = findProduct(productId);
        if (!p) return;
        titleEl.textContent = 'Edit Produk';
        idInput.value = p.id;
        nameInput.value = p.name;
        catInput.value = p.category;
        stockInput.value = p.stock;
        priceInput.value = p.price;
        origPriceInput.value = p.originalPrice || '';
        imgInput.value = p.image;
        descInput.value = p.description;
    } else {
        titleEl.textContent = 'Tambah Produk Baru';
        idInput.value = '';
        nameInput.value = '';
        catInput.value = 'Kebutuhan Dapur';
        stockInput.value = 50;
        priceInput.value = '';
        origPriceInput.value = '';
        imgInput.value = 'images/beras sania.jpg';
        descInput.value = '';
    }

    modal.classList.remove('hidden');
}

function closeDashProductModal() {
    const modal = document.getElementById('dash-product-modal');
    if (modal) modal.classList.add('hidden');
}

async function saveDashProduct(event) {
    event.preventDefault();
    if (!hasPermission('canManageProducts')) return;

    const existingId = document.getElementById('prod-form-id').value;
    const payload = {
        name: document.getElementById('prod-form-name').value.trim(),
        category: document.getElementById('prod-form-category').value,
        stock: Math.max(0, Number(document.getElementById('prod-form-stock').value) || 0),
        price: Math.max(500, Number(document.getElementById('prod-form-price').value) || 0),
        originalPrice: document.getElementById('prod-form-original-price').value
            ? Number(document.getElementById('prod-form-original-price').value)
            : null,
        image: document.getElementById('prod-form-image').value,
        description: document.getElementById('prod-form-desc').value.trim()
    };

    try {
        if (existingId) {
            await apiRequest(`/products/${encodeURIComponent(existingId)}`, {
                method: 'PUT',
                body: JSON.stringify(payload)
            });
            showToast(`${payload.name} berhasil diperbarui di database.`, 'Produk Diperbarui');
        } else {
            await apiRequest('/products', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
            showToast(`${payload.name} ditambahkan ke database.`, 'Produk Baru');
        }

        closeDashProductModal();
        await loadDashboardDataFromAPI(false);
    } catch (err) {
        showToast(err.message, 'Gagal Menyimpan Produk');
    }
}

async function deleteDashProduct(productId) {
    if (!hasPermission('canManageProducts')) return;
    const p = findProduct(productId);
    if (!p) return;
    if (!confirm(`Hapus produk "${p.name}" dari database?`)) return;

    try {
        await apiRequest(`/products/${encodeURIComponent(productId)}`, {
            method: 'DELETE'
        });
        showToast(`${p.name} dihapus dari database.`, 'Produk Dihapus');
        await loadDashboardDataFromAPI(false);
    } catch (err) {
        showToast(err.message, 'Gagal Menghapus Produk');
    }
}

// ==================== TAB 3: KASIR / POS (ADMIN & KASIR) ====================

function renderDashPosHTML() {
    const q = posSearchQuery.trim().toLowerCase();
    const list = PRODUCTS_CATALOG.filter(p => !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
    const subtotal = posCart.reduce((sum, i) => sum + i.price * i.qty, 0);

    return `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div class="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 animate-card-in dash-stagger-1">
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                    <div>
                        <h2 class="text-lg font-bold text-brand-darkblue">Terminal Kasir (POS)</h2>
                        <p class="text-xs text-gray-400">Klik produk untuk menambahkan ke struk transaksi</p>
                    </div>
                    <div class="relative">
                        <i class="fa-solid fa-magnifying-glass text-gray-400 text-xs absolute left-3.5 top-1/2 -translate-y-1/2"></i>
                        <input type="text" value="${escapeHtml(posSearchQuery)}" oninput="posSearchQuery = this.value; renderDashboardTabContent();" placeholder="Cari barang kasir..." class="pl-9 pr-4 py-2 rounded-full bg-gray-50 border border-gray-200 focus:bg-white focus:border-brand-blue focus:outline-none text-xs w-full sm:w-56">
                    </div>
                </div>

                <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    ${list.map(p => `
                        <button type="button" onclick="addToPosCart('${p.id}')" ${p.stock <= 0 ? 'disabled' : ''} class="group text-left p-3 rounded-2xl border border-gray-100 bg-gray-50/70 hover:bg-brand-lightblue/60 hover:border-brand-blue hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 flex flex-col justify-between active:scale-95 ${p.stock <= 0 ? 'opacity-50 cursor-not-allowed' : ''}">
                            <div class="aspect-square bg-white rounded-xl p-2 mb-2.5 flex items-center justify-center border border-gray-100 overflow-hidden">
                                <img src="${resolveAdminImage(p.image)}" alt="${escapeHtml(p.name)}" class="max-h-full object-contain transition-transform duration-300 group-hover:scale-110">
                            </div>
                            <p class="text-xs font-semibold text-gray-900 line-clamp-2 mb-1">${escapeHtml(p.name)}</p>
                            <div class="flex items-center justify-between gap-1 mt-auto">
                                <span class="text-xs font-extrabold text-brand-blue">${formatRupiah(p.price)}</span>
                                <span class="text-[10px] text-gray-400">Stok ${p.stock}</span>
                            </div>
                        </button>
                    `).join('')}
                </div>
            </div>

            <div class="lg:col-span-5 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 flex flex-col animate-card-in dash-stagger-2">
                <div class="flex items-center justify-between pb-4 border-b border-gray-100 mb-4">
                    <div>
                        <h3 class="text-base font-bold text-brand-darkblue">Struk Kasir Aktif</h3>
                        <p class="text-[11px] text-gray-400">Petugas: ${escapeHtml(currentUser.name)}</p>
                    </div>
                    <button type="button" onclick="posCart = []; renderDashboardTabContent();" class="text-xs text-red-500 hover:underline font-semibold">Reset</button>
                </div>

                <div class="flex-1 space-y-3 max-h-72 overflow-y-auto pr-1 mb-4">
                    ${posCart.length === 0 ? `
                        <div class="py-10 text-center text-gray-400 text-xs">
                            <i class="fa-solid fa-basket-shopping text-2xl mb-2 text-blue-200 block"></i>
                            Belum ada barang dipilih.
                        </div>
                    ` : posCart.map(item => `
                        <div class="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-gray-50 border border-gray-100">
                            <div class="min-w-0 flex-1">
                                <p class="text-xs font-bold text-gray-900 truncate">${escapeHtml(item.name)}</p>
                                <p class="text-[11px] text-brand-blue font-semibold">${formatRupiah(item.price)}</p>
                            </div>
                            <div class="flex items-center gap-1.5">
                                <button type="button" onclick="changePosQty('${item.id}', -1)" class="w-6 h-6 rounded-lg bg-white border border-gray-200 text-xs font-bold active:scale-95">-</button>
                                <span class="w-6 text-center text-xs font-bold">${item.qty}</span>
                                <button type="button" onclick="changePosQty('${item.id}', 1)" class="w-6 h-6 rounded-lg bg-white border border-gray-200 text-xs font-bold active:scale-95">+</button>
                            </div>
                            <span class="text-xs font-bold text-brand-darkblue w-20 text-right">${formatRupiah(item.price * item.qty)}</span>
                        </div>
                    `).join('')}
                </div>

                <div class="border-t border-gray-100 pt-4 space-y-3">
                    <div>
                        <label class="block text-[11px] font-semibold text-gray-500 mb-1">Nama Pelanggan (Opsional)</label>
                        <input id="pos-customer-name" type="text" value="${escapeHtml(posCustomerName)}" oninput="posCustomerName = this.value" placeholder="Pelanggan Walk-in" class="w-full px-3.5 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs focus:bg-white focus:border-brand-blue focus:outline-none">
                    </div>

                    <div>
                        <label class="block text-[11px] font-semibold text-gray-500 mb-1.5">Metode Pembayaran</label>
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            ${[
                                { id: 'Tunai', label: 'Tunai', icon: 'fa-money-bill-wave' },
                                { id: 'QRIS', label: 'QRIS', icon: 'fa-qrcode' },
                                { id: 'Transfer Bank', label: 'Transfer', icon: 'fa-building-columns' },
                                { id: 'E-Wallet', label: 'E-Wallet', icon: 'fa-wallet' }
                            ].map(pm => `
                                <button type="button" onclick="setPosPaymentMethod('${pm.id}')" class="px-2 py-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition active:scale-95 ${
                                    posPaymentMethod === pm.id
                                        ? 'bg-brand-blue text-white border-brand-blue shadow-sm'
                                        : 'bg-gray-50 text-gray-600 border-gray-200 hover:border-brand-blue hover:text-brand-blue'
                                }">
                                    <i class="fa-solid ${pm.icon} text-[10px]"></i>
                                    <span>${pm.label}</span>
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    ${posPaymentMethod === 'Tunai' ? `
                        <div>
                            <label class="block text-[11px] font-semibold text-gray-500 mb-1">Uang Tunai Diterima (Rp)</label>
                            <input id="pos-cash-input" type="number" min="0" value="${subtotal || ''}" oninput="updatePosChangeDisplay(${subtotal})" placeholder="Masukkan nominal bayar" class="w-full px-3.5 py-2 rounded-xl bg-gray-50 border border-gray-200 text-sm font-bold text-brand-darkblue focus:bg-white focus:border-brand-blue focus:outline-none">
                        </div>
                    ` : posPaymentMethod === 'QRIS' ? `
                        <div class="p-3 rounded-2xl bg-brand-lightblue/70 border border-blue-200 flex items-center gap-3">
                            <img src="/images/qris-fivemart.jpg" alt="QRIS Five Mart" class="w-16 h-16 rounded-xl object-cover border border-white shadow-sm flex-shrink-0">
                            <div class="text-[11px] text-brand-darkblue">
                                <p class="font-bold">Scan QRIS Five Mart</p>
                                <p class="text-gray-600 mt-0.5">Nominal otomatis pas <strong>${formatRupiah(subtotal)}</strong> (GOPAY / OVO / DANA / ShopeePay / Mobile Banking).</p>
                            </div>
                        </div>
                    ` : posPaymentMethod === 'Transfer Bank' ? `
                        <div class="p-3 rounded-2xl bg-brand-lightblue/70 border border-blue-200 text-[11px] text-brand-darkblue space-y-1">
                            <p class="font-bold"><i class="fa-solid fa-building-columns mr-1 text-brand-blue"></i> Transfer Bank Five Mart</p>
                            <p class="text-gray-600">Rekening: <strong>BCA 1234567890 / BRI / BNI / Mandiri</strong> (a.n. Five Mart Semarang)</p>
                            <p class="text-brand-blue font-semibold">Nominal pas: ${formatRupiah(subtotal)} • Kembalian Rp 0</p>
                        </div>
                    ` : `
                        <div class="p-3 rounded-2xl bg-brand-lightblue/70 border border-blue-200 text-[11px] text-brand-darkblue space-y-1">
                            <p class="font-bold"><i class="fa-solid fa-wallet mr-1 text-brand-blue"></i> E-Wallet Five Mart</p>
                            <p class="text-gray-600">Tujuan: <strong>0812-3456-7890</strong> (GoPay / DANA / OVO / ShopeePay)</p>
                            <p class="text-brand-blue font-semibold">Nominal pas: ${formatRupiah(subtotal)} • Kembalian Rp 0</p>
                        </div>
                    `}

                    <div class="bg-brand-lightblue rounded-2xl p-3.5 space-y-1.5 text-xs">
                        <div class="flex justify-between font-bold text-brand-darkblue text-sm">
                            <span>Total Tagihan</span>
                            <span>${formatRupiah(subtotal)}</span>
                        </div>
                        <div class="flex justify-between text-gray-600">
                            <span>${posPaymentMethod === 'Tunai' ? 'Kembalian' : 'Status Pembayaran'}</span>
                            <span id="pos-change-display" class="font-bold text-green-600">${posPaymentMethod === 'Tunai' ? 'Rp 0' : `${posPaymentMethod} (Lunas Pas)`}</span>
                        </div>
                    </div>

                    <button type="button" onclick="completePosTransaction()" ${posCart.length === 0 ? 'disabled' : ''} class="w-full bg-brand-blue hover:bg-brand-darkblue disabled:opacity-50 text-white font-bold py-3.5 rounded-xl shadow-md transition text-sm active:scale-[0.99]">
                        Proses Pembayaran (${escapeHtml(posPaymentMethod)})
                    </button>
                </div>
            </div>
        </div>
    `;
}

function addToPosCart(productId) {
    const p = findProduct(productId);
    if (!p || p.stock <= 0) return;

    const existing = posCart.find(i => i.id === p.id);
    if (existing) {
        if (existing.qty >= p.stock) {
            showToast(`Stok ${p.name} hanya tersisa ${p.stock}.`, 'Stok Maksimal');
            return;
        }
        existing.qty += 1;
    } else {
        posCart.push({ id: p.id, name: p.name, price: p.price, category: p.category, qty: 1 });
    }
    renderDashboardTabContent();
}

function changePosQty(productId, delta) {
    const item = posCart.find(i => i.id === productId);
    if (!item) return;
    const p = findProduct(productId);
    const maxStock = p ? p.stock : 999;

    item.qty += delta;
    if (item.qty <= 0) {
        posCart = posCart.filter(i => i.id !== productId);
    } else if (item.qty > maxStock) {
        item.qty = maxStock;
    }
    renderDashboardTabContent();
}

function updatePosChangeDisplay(subtotal) {
    const cashInput = document.getElementById('pos-cash-input');
    const changeEl = document.getElementById('pos-change-display');
    if (!cashInput || !changeEl) return;

    const paid = Number(cashInput.value) || 0;
    const diff = paid - subtotal;
    if (diff >= 0) {
        changeEl.textContent = formatRupiah(diff);
        changeEl.className = 'font-bold text-green-600';
    } else {
        changeEl.textContent = `Kurang ${formatRupiah(Math.abs(diff))}`;
        changeEl.className = 'font-bold text-red-500';
    }
}

function setPosPaymentMethod(method) {
    posPaymentMethod = method || 'Tunai';
    renderDashboardTabContent();
}

const STRUK_TOKO_META = {
    alamat: 'Jl. Galang Sewu Raya No.109, RT.1/RW.07, Tembalang, Kec. Tembalang, Kota Semarang, Jawa Tengah 50275',
    telepon: '0812-3456-7890'
};

function buildThermalReceiptSections(d) {
    d = {
        diskon: 0,
        pajakPersen: 0,
        metode: 'Tunai',
        tanggal: new Date().toLocaleString('id-ID'),
        ...d
    };
    const rp = n => 'Rp' + Number(n || 0).toLocaleString('id-ID');
    const aman = t => String(t ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const baris = (a, b, kelas = '') => `<div class="baris ${kelas}"><span>${a}</span><span>${b}</span></div>`;

    const subtotal = d.items.reduce((s, i) => s + Number(i.qty || 0) * Number(i.harga || 0), 0);
    const pajak = Math.round((subtotal - d.diskon) * d.pajakPersen / 100);
    const total = subtotal - d.diskon + pajak;
    const kembalian = Math.max(0, Number(d.bayar || 0) - total);

    const tokoHtml = aman(STRUK_TOKO_META.alamat) + (STRUK_TOKO_META.telepon ? '<br>Telp: ' + aman(STRUK_TOKO_META.telepon) : '');
    const infoHtml =
        baris('No', aman(d.no)) +
        baris('Tanggal', aman(d.tanggal)) +
        baris('Kasir', aman(d.kasir)) +
        (d.pelanggan && d.pelanggan !== 'Pelanggan Walk-in' ? baris('Pelanggan', aman(d.pelanggan)) : '');
    const itemHtml = d.items.map(i =>
        `<div>${aman(i.nama)}</div>` + baris(`${i.qty} x ${rp(i.harga)}`, rp(i.qty * i.harga))
    ).join('');
    const ringkasanHtml =
        baris('Subtotal', rp(subtotal)) +
        (d.diskon ? baris('Diskon', '-' + rp(d.diskon)) : '') +
        (d.pajakPersen ? baris(`Pajak ${d.pajakPersen}%`, rp(pajak)) : '') +
        baris('TOTAL', rp(total), 'total') +
        baris(aman(d.metode), rp(d.bayar)) +
        baris(d.metode === 'Tunai' ? 'Kembali' : 'Status', d.metode === 'Tunai' ? rp(kembalian) : 'LUNAS');

    return { tokoHtml, infoHtml, itemHtml, ringkasanHtml };
}

function renderPosThermalReceiptModal(d) {
    const sections = buildThermalReceiptSections(d);
    document.getElementById('struk-toko').innerHTML = sections.tokoHtml;
    document.getElementById('struk-info').innerHTML = sections.infoHtml;
    document.getElementById('struk-item').innerHTML = sections.itemHtml;
    document.getElementById('struk-ringkasan').innerHTML = sections.ringkasanHtml;
}

function printPosReceipt() {
    if (!lastPosReceiptData) {
        window.print();
        return;
    }
    const s = buildThermalReceiptSections(lastPosReceiptData);
    const receiptDoc = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<title>Struk FiveMart - ${escapeHtml(lastPosReceiptData.no)}</title>
<style>
  * { box-sizing: border-box; margin: 0; }
  body { background: #fff; font: 12px/1.5 "Courier New", monospace; color: #000; padding: 0; }
  #struk { width: 80mm; max-width: 100%; margin: 0 auto; background: #fff; padding: 6mm 5mm; }
  .tengah { text-align: center; }
  .logo { display: flex; justify-content: center; align-items: center; gap: 8px;
          font: 800 24px Poppins, Arial, sans-serif; margin-bottom: 6px; }
  .logo i { font-style: normal; background: #2563eb; color: #facc15; width: 34px; height: 34px;
            border-radius: 9px; display: grid; place-items: center; font-size: 19px; }
  .logo span { color: #1e3a8a; } .logo b { color: #facc15; }
  .logo i, .logo { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  hr { border: 0; border-top: 1px dashed #000; margin: 8px 0; }
  .baris { display: flex; justify-content: space-between; gap: 8px; }
  .total { font-weight: bold; font-size: 15px; }
  @page { size: 80mm auto; margin: 0; }
</style>
</head>
<body>
<div id="struk">
  <div class="logo"><i>5</i><div><span>Five</span><b>Mart</b></div></div>
  <div class="tengah">${s.tokoHtml}</div>
  <hr><div>${s.infoHtml}</div>
  <hr><div>${s.itemHtml}</div>
  <hr><div>${s.ringkasanHtml}</div>
  <hr><div class="tengah">Terima kasih sudah belanja!<br>Belanja Pintar, Hati Senang!</div>
</div>
</body>
</html>`;

    const existingFrame = document.getElementById('pos-print-frame');
    if (existingFrame) existingFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'pos-print-frame';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow.document;
    frameDoc.open();
    frameDoc.write(receiptDoc);
    frameDoc.close();

    setTimeout(() => {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
    }, 150);
}

async function completePosTransaction() {
    if (!hasPermission('canProcessPOS') || posCart.length === 0) return;

    const subtotal = posCart.reduce((sum, i) => sum + i.price * i.qty, 0);
    const cashInput = document.getElementById('pos-cash-input');
    const customerInput = document.getElementById('pos-customer-name');
    const isCash = posPaymentMethod === 'Tunai';
    const paid = isCash ? (Number(cashInput ? cashInput.value : subtotal) || 0) : subtotal;

    if (isCash && paid < subtotal) {
        showToast('Nominal uang tunai masih kurang dari total tagihan.', 'Pembayaran Kurang');
        return;
    }

    const customer = (customerInput && customerInput.value.trim()) || posCustomerName.trim() || 'Pelanggan Walk-in';
    const itemsSnapshot = posCart.map(i => ({ nama: i.name, qty: i.qty, harga: i.price }));

    try {
        const data = await apiRequest('/orders', {
            method: 'POST',
            body: JSON.stringify({
                customer_name: customer,
                channel: 'Kasir',
                payment_method: posPaymentMethod,
                paid_amount: paid,
                cashier_name: currentUser.name,
                items: posCart.map(i => ({ product_id: i.id, name: i.name, qty: i.qty }))
            })
        });

        const order = data.order;
        lastPosReceiptData = {
            no: order.id,
            tanggal: `${order.date} ${order.time}`,
            kasir: currentUser.name,
            pelanggan: customer,
            metode: posPaymentMethod,
            diskon: 0,
            pajakPersen: 0,
            items: itemsSnapshot,
            bayar: Number(order.paidAmount ?? paid)
        };
        renderPosThermalReceiptModal(lastPosReceiptData);
        document.getElementById('pos-receipt-modal').classList.remove('hidden');

        posCart = [];
        posCustomerName = '';
        await loadDashboardDataFromAPI(false);
    } catch (err) {
        showToast(err.message, 'Transaksi Kasir Gagal');
    }
}

function closePosReceiptModal() {
    const modal = document.getElementById('pos-receipt-modal');
    if (modal) modal.classList.add('hidden');
}

// ==================== TAB 4: TRANSAKSI & PESANAN ====================

function renderDashTransactionsHTML() {
    const filters = ['Semua', 'Diproses', 'Dikirim', 'Selesai', 'Dibatalkan'];
    const filtered = dashTxnFilter === 'Semua'
        ? TRANSACTIONS_LIST
        : TRANSACTIONS_LIST.filter(t => t.status === dashTxnFilter);

    return `
        <div class="bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 animate-card-in">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h2 class="text-lg font-bold text-brand-darkblue">Daftar Transaksi &amp; Pesanan</h2>
                    <p class="text-xs text-gray-400">Kelola status pesanan toko online dan transaksi kasir</p>
                </div>
                <div class="flex overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 bg-gray-50 p-1 rounded-full border border-gray-100 max-w-full">
                    ${filters.map(f => {
                        const count = f === 'Semua' ? TRANSACTIONS_LIST.length : TRANSACTIONS_LIST.filter(t => t.status === f).length;
                        return `
                        <button type="button" onclick="dashTxnFilter = '${f}'; renderDashboardTabContent();" class="whitespace-nowrap flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition flex items-center gap-1.5 ${
                            dashTxnFilter === f ? 'bg-brand-blue text-white shadow-sm' : 'text-gray-500 hover:text-brand-darkblue'
                        }">${f} <span class="text-[10px] ${dashTxnFilter === f ? 'bg-white/20 text-white' : 'bg-gray-200/80 text-gray-600'} px-1.5 py-0.5 rounded-full">${count}</span></button>
                    `; }).join('')}
                </div>
            </div>

            <div class="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0">
                <table class="w-full text-center border-collapse min-w-[820px]">
                    <thead>
                        <tr class="text-[11px] text-gray-400 font-semibold border-b border-gray-100 uppercase tracking-wider">
                            <th class="px-3 py-3 text-left whitespace-nowrap">ID &amp; Pelanggan</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Ringkasan Barang</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Kanal</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Waktu</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Status</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Total</th>
                            <th class="px-3 py-3 text-center whitespace-nowrap">Ubah Status</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-50 text-xs sm:text-sm">
                        ${filtered.length === 0 ? '<tr><td colspan="7" class="py-8 text-center text-gray-400 text-xs">Belum ada data pesanan.</td></tr>' : filtered.map(tx => {
                            const courier = getStoredCourierInfo(tx);
                            return `
                            <tr class="hover:bg-brand-lightblue/20 transition">
                                <td class="px-3 py-3.5 text-left align-middle whitespace-nowrap">
                                    <p class="font-bold text-brand-darkblue tabular-nums">${escapeHtml(tx.id)}</p>
                                    <p class="text-[11px] text-gray-400">${escapeHtml(tx.customer)}</p>
                                    ${courier ? `<p class="text-[10px] text-indigo-600 font-semibold mt-0.5"><i class="fa-solid fa-motorcycle mr-1"></i>${escapeHtml(courier.courier_name)} (${escapeHtml(courier.courier_phone)})</p>` : ''}
                                </td>
                                <td class="px-3 py-3.5 text-center align-middle max-w-[220px] text-xs text-gray-600">${escapeHtml(tx.itemsSummary)}</td>
                                <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap"><span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-semibold ${tx.channel === 'Kasir' ? 'bg-amber-50 text-amber-800' : 'bg-brand-lightblue text-brand-blue'}">${escapeHtml(tx.channel)}</span></td>
                                <td class="px-3 py-3.5 text-center align-middle text-xs text-gray-500 whitespace-nowrap tabular-nums">${escapeHtml(tx.date)} • ${escapeHtml(tx.time)}</td>
                                <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap">${renderTxStatusPill(tx.status)}</td>
                                <td class="px-3 py-3.5 text-center align-middle font-bold text-brand-darkblue whitespace-nowrap tabular-nums">${formatRupiah(tx.amount)}</td>
                                <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                                    <div class="inline-flex items-center justify-center gap-1.5">
                                        <select onchange="handleOrderStatusSelect('${tx.id}', this.value)" class="px-2.5 py-1.5 rounded-xl bg-gray-50 border border-gray-200 text-xs font-semibold text-gray-700 focus:outline-none focus:border-brand-blue">
                                            <option value="Diproses" ${tx.status === 'Diproses' ? 'selected' : ''}>Diproses</option>
                                            <option value="Dikirim" ${tx.status === 'Dikirim' ? 'selected' : ''}>Dikirim</option>
                                            <option value="Selesai" ${tx.status === 'Selesai' ? 'selected' : ''}>Selesai</option>
                                            <option value="Dibatalkan" ${tx.status === 'Dibatalkan' ? 'selected' : ''}>Dibatalkan</option>
                                        </select>
                                        ${tx.status === 'Dikirim' ? `<button type="button" onclick="openDashCourierModal('${tx.id}')" title="Edit Data Kurir" class="w-8 h-8 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-600 flex items-center justify-center transition"><i class="fa-solid fa-truck-fast text-xs"></i></button>` : ''}
                                    </div>
                                </td>
                            </tr>
                        `; }).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

const COURIER_STORAGE_KEY = 'fivemart_order_couriers';
const COURIER_ROSTER_KEY = 'fivemart_couriers';
const DEFAULT_COURIER_ROSTER = [
    { id: 'c-hedi', name: 'Hedi Putra', phone: '087678654678', vehicle: 'Motor Box • Siap Antar' },
    { id: 'c-budi', name: 'Budi Santoso', phone: '081234567890', vehicle: 'Kurir Reguler • Tembalang' },
    { id: 'c-rizky', name: 'Rizky Pratama', phone: '085712348899', vehicle: 'Express Five Mart' }
];

function getCourierRoster() {
    const saved = loadStorage(COURIER_ROSTER_KEY, null);
    if (Array.isArray(saved) && saved.length > 0) return saved;
    saveStorage(COURIER_ROSTER_KEY, DEFAULT_COURIER_ROSTER);
    return [...DEFAULT_COURIER_ROSTER];
}

function saveCourierRoster(list) {
    saveStorage(COURIER_ROSTER_KEY, Array.isArray(list) ? list : DEFAULT_COURIER_ROSTER);
}

function upsertCourierInRoster(name, phone, vehicle = 'Kurir Five Mart') {
    const cleanName = String(name || '').trim();
    const cleanPhone = String(phone || '').trim();
    if (!cleanName || !cleanPhone) return;
    const roster = getCourierRoster();
    const exists = roster.find(c => c.name.toLowerCase() === cleanName.toLowerCase() || c.phone === cleanPhone);
    if (!exists) {
        roster.unshift({
            id: `c-${Date.now()}`,
            name: cleanName,
            phone: cleanPhone,
            vehicle: String(vehicle || 'Kurir Five Mart').trim()
        });
        saveCourierRoster(roster);
    }
}

function getStoredCourierInfo(tx) {
    if (tx && tx.courierName) {
        return {
            courier_name: tx.courierName,
            courier_phone: tx.courierPhone || '',
            tracking_note: tx.trackingNote || ''
        };
    }
    const map = loadStorage(COURIER_STORAGE_KEY, {});
    return tx && map[tx.id] ? map[tx.id] : null;
}

function saveStoredCourierInfo(txId, courierData) {
    const map = loadStorage(COURIER_STORAGE_KEY, {});
    map[txId] = courierData;
    saveStorage(COURIER_STORAGE_KEY, map);
}

function handleOrderStatusSelect(txId, newStatus) {
    if (newStatus === 'Dikirim') {
        openDashCourierModal(txId);
        return;
    }
    updateTransactionStatus(txId, newStatus);
}

function renderCourierQuickButtons() {
    const box = document.getElementById('courier-quick-list');
    if (!box) return;
    const roster = getCourierRoster();
    box.innerHTML = roster.map(c => `
        <button type="button" onclick="quickDispatchWithCourier('${escapeHtml(c.id)}')" class="w-full p-2.5 rounded-2xl border border-gray-100 bg-gray-50/80 hover:bg-brand-lightblue hover:border-brand-blue transition flex items-center justify-between gap-2.5 text-left group active:scale-[0.99]">
            <div class="flex items-center gap-2.5 min-w-0">
                <div class="w-9 h-9 rounded-xl bg-brand-blue text-white font-bold text-xs flex items-center justify-center flex-shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                    ${escapeHtml((c.name || 'K').charAt(0).toUpperCase())}
                </div>
                <div class="min-w-0">
                    <p class="text-xs font-bold text-brand-darkblue truncate">${escapeHtml(c.name)}</p>
                    <p class="text-[11px] text-gray-500 truncate">${escapeHtml(c.phone)} &bull; ${escapeHtml(c.vehicle || 'Kurir Five Mart')}</p>
                </div>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-brand-blue group-hover:bg-brand-darkblue text-white text-[10px] font-bold flex-shrink-0 flex items-center gap-1 shadow-sm transition">
                <i class="fa-solid fa-paper-plane text-[9px]"></i> Pilih &amp; Kirim
            </span>
        </button>
    `).join('');
}

async function dispatchOrderWithCourier(txId, courier_name, courier_phone, tracking_note, savePreset = true) {
    const btn = document.getElementById('courier-submit-btn');
    if (!txId || !courier_name || !courier_phone) return;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Mengirim...';
    }

    if (savePreset) {
        upsertCourierInRoster(courier_name, courier_phone);
    }
    saveStoredCourierInfo(txId, { courier_name, courier_phone, tracking_note });

    try {
        await apiRequest(`/orders/${encodeURIComponent(txId)}/status`, {
            method: 'PATCH',
            body: JSON.stringify({
                status: 'Dikirim',
                courier_name,
                courier_phone,
                tracking_note
            })
        });
        showToast(`Status ${txId} diubah ke Dikirim • Kurir: ${courier_name}`, 'Info Pengiriman Dikirim');
        closeDashCourierModal();
        await loadDashboardDataFromAPI(false);
    } catch (err) {
        showToast(err.message, 'Gagal Menyimpan Status');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Kirim & Infokan Pembeli';
        }
    }
}

function quickDispatchWithCourier(courierId) {
    const txId = document.getElementById('courier-tx-id')?.value;
    const courier = getCourierRoster().find(c => c.id === courierId);
    if (!txId || !courier) return;
    const noteEl = document.getElementById('courier-note-input');
    const tracking_note = (noteEl && noteEl.value.trim()) || 'Kurir sedang dalam perjalanan menuju alamat Anda';
    const nameEl = document.getElementById('courier-name-input');
    const phoneEl = document.getElementById('courier-phone-input');
    if (nameEl) nameEl.value = courier.name;
    if (phoneEl) phoneEl.value = courier.phone;
    dispatchOrderWithCourier(txId, courier.name, courier.phone, tracking_note, false);
}

function openDashCourierModal(txId) {
    const modal = document.getElementById('dash-courier-modal');
    const tx = TRANSACTIONS_LIST.find(t => t.id === txId);
    const existing = getStoredCourierInfo(tx || { id: txId });
    const defaultCourier = getCourierRoster()[0] || null;
    if (!modal) return;

    renderCourierQuickButtons();
    document.getElementById('courier-tx-id').value = txId;
    document.getElementById('courier-modal-tx-label').textContent = `Pesanan ${txId} • Status akan diubah ke Dikirim`;
    document.getElementById('courier-name-input').value = existing?.courier_name || defaultCourier?.name || '';
    document.getElementById('courier-phone-input').value = existing?.courier_phone || defaultCourier?.phone || '';
    document.getElementById('courier-note-input').value = existing?.tracking_note || 'Kurir sedang dalam perjalanan menuju alamat Anda';

    modal.classList.remove('opacity-0', 'pointer-events-none');
    modal.classList.add('opacity-100', 'pointer-events-auto');
}

function closeDashCourierModal() {
    const modal = document.getElementById('dash-courier-modal');
    if (modal) {
        modal.classList.remove('opacity-100', 'pointer-events-auto');
        modal.classList.add('opacity-0', 'pointer-events-none');
    }
    renderDashboardTabContent();
}

async function submitDashCourierForm(event) {
    event.preventDefault();
    const txId = document.getElementById('courier-tx-id').value;
    const courier_name = document.getElementById('courier-name-input').value.trim();
    const courier_phone = document.getElementById('courier-phone-input').value.trim();
    const tracking_note = document.getElementById('courier-note-input').value.trim();
    const savePreset = Boolean(document.getElementById('courier-save-preset')?.checked);
    await dispatchOrderWithCourier(txId, courier_name, courier_phone, tracking_note, savePreset);
}

async function updateTransactionStatus(txId, newStatus) {
    if (!hasPermission('canUpdateOrderStatus')) return;
    const targetTx = TRANSACTIONS_LIST.find(t => t.id === txId);
    const prevStatus = targetTx ? targetTx.status : null;
    if (targetTx) {
        targetTx.status = newStatus;
        renderDashboardTabContent();
    }

    try {
        await apiRequest(`/orders/${encodeURIComponent(txId)}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: newStatus })
        });
        showToast(`Status ${txId} diubah menjadi ${newStatus}.`, 'Status Diperbarui');
        await loadDashboardDataFromAPI(false);
    } catch (err) {
        if (targetTx && prevStatus) {
            targetTx.status = prevStatus;
            renderDashboardTabContent();
        }
        showToast(err.message, 'Gagal Mengubah Status');
    }
}

// ==================== TAB: RETUR PRODUK PEMBELI ====================

function renderReturnStatusBadge(status) {
    if (status === 'Selesai') {
        return '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Selesai</span>';
    }
    if (status === 'Disetujui') {
        return '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-brand-blue border border-blue-200">Disetujui</span>';
    }
    if (status === 'Barang Diterima Toko') {
        return '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">Barang Diterima Toko</span>';
    }
    if (status === 'Ditolak') {
        return '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-50 text-red-600 border border-red-200">Ditolak</span>';
    }
    return '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">Menunggu Konfirmasi</span>';
}

function renderDashReturnsHTML() {
    const filters = ['Semua', 'Menunggu Konfirmasi', 'Disetujui', 'Barang Diterima Toko', 'Selesai', 'Ditolak'];
    const filtered = dashReturnFilter === 'Semua'
        ? RETURNS_LIST
        : RETURNS_LIST.filter(r => r.status === dashReturnFilter);

    const waitingCount = RETURNS_LIST.filter(r => r.status === 'Menunggu Konfirmasi').length;
    const processCount = RETURNS_LIST.filter(r => ['Disetujui', 'Barang Diterima Toko'].includes(r.status)).length;
    const doneCount = RETURNS_LIST.filter(r => r.status === 'Selesai').length;

    return `
        <div class="space-y-4 sm:space-y-5">
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                <div class="bg-white rounded-2xl p-3 sm:p-4 border border-gray-100 shadow-sm dash-card-hover animate-card-in dash-stagger-1">
                    <p class="text-[11px] text-gray-400 font-medium truncate">Total Pengajuan Retur</p>
                    <p class="text-xl sm:text-2xl font-extrabold text-brand-darkblue mt-1">${RETURNS_LIST.length}</p>
                </div>
                <div class="bg-white rounded-2xl p-3 sm:p-4 border border-gray-100 shadow-sm dash-card-hover animate-card-in dash-stagger-2">
                    <p class="text-[11px] text-gray-400 font-medium truncate">Menunggu Konfirmasi</p>
                    <p class="text-xl sm:text-2xl font-extrabold text-amber-600 mt-1">${waitingCount}</p>
                </div>
                <div class="bg-white rounded-2xl p-3 sm:p-4 border border-gray-100 shadow-sm dash-card-hover animate-card-in dash-stagger-3">
                    <p class="text-[11px] text-gray-400 font-medium truncate">Sedang Diproses</p>
                    <p class="text-xl sm:text-2xl font-extrabold text-brand-blue mt-1">${processCount}</p>
                </div>
                <div class="bg-white rounded-2xl p-3 sm:p-4 border border-gray-100 shadow-sm dash-card-hover animate-card-in dash-stagger-4">
                    <p class="text-[11px] text-gray-400 font-medium truncate">Retur Selesai</p>
                    <p class="text-xl sm:text-2xl font-extrabold text-emerald-600 mt-1">${doneCount}</p>
                </div>
            </div>

            <div class="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm border border-gray-100 animate-card-in dash-stagger-5">
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-4 sm:mb-6">
                    <div>
                        <h2 class="text-base sm:text-lg font-bold text-brand-darkblue">Pengajuan Retur &amp; Komplain Produk</h2>
                        <p class="text-[11px] sm:text-xs text-gray-400">Tinjau keluhan produk cacat atau tidak sesuai dari pembeli</p>
                    </div>
                    <div class="flex overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 bg-gray-50 p-1 rounded-2xl border border-gray-100">
                        ${filters.map(f => {
                            const cnt = f === 'Semua' ? RETURNS_LIST.length : RETURNS_LIST.filter(r => r.status === f).length;
                            return `
                                <button type="button" onclick="dashReturnFilter = '${f}'; renderDashboardTabContent();" class="whitespace-nowrap flex-shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-semibold transition flex items-center gap-1.5 ${
                                    dashReturnFilter === f ? 'bg-brand-blue text-white shadow-sm' : 'text-gray-500 hover:text-brand-darkblue'
                                }">${f} <span class="text-[10px] ${dashReturnFilter === f ? 'bg-white/20 text-white' : 'bg-gray-200/80 text-gray-600'} px-1.5 py-0.5 rounded-full">${cnt}</span></button>
                            `;
                        }).join('')}
                    </div>
                </div>

                ${filtered.length === 0 ? `
                    <div class="py-12 text-center border border-dashed border-gray-200 rounded-2xl">
                        <div class="w-12 h-12 rounded-2xl bg-brand-lightblue text-brand-blue flex items-center justify-center text-xl mx-auto mb-3">
                            <i class="fa-solid fa-rotate-left"></i>
                        </div>
                        <p class="text-sm font-bold text-brand-darkblue">Belum Ada Pengajuan Retur</p>
                        <p class="text-xs text-gray-400 mt-1">Pengajuan retur pembeli akan muncul di sini untuk Anda tinjau.</p>
                    </div>
                ` : `
                    <div class="space-y-4">
                        ${filtered.map(ret => `
                            <div class="p-3.5 sm:p-5 rounded-2xl border border-gray-100 bg-gray-50/70 space-y-2.5 sm:space-y-3">
                                <div class="flex items-start sm:items-center justify-between gap-2">
                                    <div class="min-w-0">
                                        <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                            <span class="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-lg bg-brand-blue text-white text-[11px] font-bold">${escapeHtml(ret.id)}</span>
                                            <span class="text-xs font-bold text-brand-darkblue">Pesanan ${escapeHtml(ret.order_code)}</span>
                                        </div>
                                        <p class="text-[11px] text-gray-400 mt-1">${escapeHtml(ret.date)} &bull; ${escapeHtml(ret.time)}</p>
                                    </div>
                                    <div class="flex-shrink-0">
                                        ${renderReturnStatusBadge(ret.status)}
                                    </div>
                                </div>

                                <div class="flex flex-col md:flex-row gap-3 sm:gap-4 justify-between">
                                    <div class="space-y-2 flex-1 min-w-0">
                                        <p class="text-xs font-bold text-gray-800">${escapeHtml(ret.customer_name)} &bull; <span class="text-brand-blue">${escapeHtml(ret.product_name)}</span></p>
                                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-gray-600 bg-white/80 rounded-xl p-2.5 border border-gray-100">
                                            <div><span class="text-gray-400 font-medium">Alasan:</span> <strong class="text-gray-700">${escapeHtml(ret.reason)}</strong></div>
                                            <div><span class="text-gray-400 font-medium">Solusi:</span> <strong class="text-gray-700">${escapeHtml(ret.solution)}</strong></div>
                                        </div>
                                        <div class="text-xs text-gray-700 bg-blue-50/50 border-l-2 border-brand-blue rounded-r-xl px-3 py-2">
                                            <span class="text-[10px] font-bold uppercase tracking-wider text-brand-blue block mb-0.5">Keluhan Pembeli</span>
                                            <span>${escapeHtml(ret.description)}</span>
                                        </div>
                                    </div>
                                    ${ret.evidence_image ? `
                                        <div class="flex-shrink-0">
                                            <p class="text-[10px] font-semibold text-gray-400 mb-1">Foto Bukti Pembeli:</p>
                                            <img src="${ret.evidence_image}" alt="Bukti Retur ${escapeHtml(ret.id)}" onclick="previewReturnEvidenceModal('${escapeHtml(ret.id)}')" class="w-20 h-20 sm:w-24 sm:h-24 rounded-xl object-cover border border-gray-200 bg-white cursor-pointer hover:opacity-90 transition shadow-sm">
                                        </div>
                                    ` : ''}
                                </div>

                                <div class="space-y-2 pt-2.5 border-t border-gray-200/70">
                                    <div>
                                        <label for="ret-admin-note-${escapeHtml(ret.id)}" class="block text-[10px] font-semibold text-gray-500 mb-1">Balasan / Catatan Admin</label>
                                        <div class="flex flex-col sm:flex-row sm:items-center gap-2">
                                            <input id="ret-admin-note-${escapeHtml(ret.id)}" type="text" value="${escapeHtml(ret.admin_note || '')}" placeholder="Tulis balasan / instruksi retur..." class="flex-1 px-3 py-2 rounded-xl bg-white border border-gray-200 text-xs focus:border-brand-blue focus:outline-none">
                                            <div class="flex flex-nowrap items-center gap-2">
                                                <select id="ret-status-select-${escapeHtml(ret.id)}" class="flex-1 sm:flex-none min-w-0 px-3 py-2 rounded-xl bg-white border border-gray-200 text-xs font-semibold text-brand-darkblue focus:border-brand-blue focus:outline-none">
                                                    ${['Menunggu Konfirmasi', 'Disetujui', 'Barang Diterima Toko', 'Selesai', 'Ditolak'].map(s => `<option value="${s}" ${ret.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                                                </select>
                                                <button type="button" onclick="saveDashReturnUpdate('${escapeHtml(ret.id)}')" class="flex-shrink-0 whitespace-nowrap px-3.5 sm:px-4 py-2 rounded-xl bg-brand-blue hover:bg-brand-darkblue text-white text-xs font-bold transition shadow-sm active:scale-95">Simpan Respon</button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                `}
            </div>
        </div>
    `;
}

function previewReturnEvidenceModal(returnId) {
    const ret = RETURNS_LIST.find(r => r.id === returnId);
    if (!ret || !ret.evidence_image) return;
    let overlay = document.getElementById('dash-return-preview-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'dash-return-preview-overlay';
        overlay.className = 'fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
        overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div class="bg-white rounded-3xl p-4 max-w-lg w-full shadow-2xl space-y-3 animate-modal-in">
            <div class="flex items-center justify-between">
                <p class="text-sm font-bold text-brand-darkblue">Bukti Retur ${escapeHtml(ret.id)}</p>
                <button type="button" onclick="document.getElementById('dash-return-preview-overlay').remove()" class="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <img src="${ret.evidence_image}" alt="Bukti Retur" class="w-full max-h-[70vh] object-contain rounded-2xl bg-gray-50 border border-gray-100">
        </div>
    `;
}

async function saveDashReturnUpdate(returnId) {
    const status = document.getElementById(`ret-status-select-${returnId}`)?.value;
    const admin_note = document.getElementById(`ret-admin-note-${returnId}`)?.value.trim() || '';
    if (!status) return;

    try {
        const res = await apiRequest(`/returns/${encodeURIComponent(returnId)}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status, admin_note })
        });
        if (res.returnRequest) {
            const idx = RETURNS_LIST.findIndex(r => r.id === returnId);
            if (idx > -1) RETURNS_LIST[idx] = res.returnRequest;
        }
        renderDashboardNotifications();
        renderDashboardNavigation(RBAC_PERMISSIONS[currentUser.role]);
        renderDashboardTabContent();
        showToast(`Status retur ${returnId} diperbarui ke ${status}.`, 'Retur Diperbarui');
    } catch (err) {
        showToast(err.message || 'Gagal memperbarui status retur.', 'Gagal Memperbarui');
    }
}

// ==================== TAB 5: LAPORAN KEUANGAN (ADMIN ONLY) ====================

function renderDashReportsHTML() {
    const completed = TRANSACTIONS_LIST.filter(t => t.status !== 'Dibatalkan');
    const onlineRev = completed.filter(t => t.channel === 'Online').reduce((s, t) => s + t.amount, 0);
    const posRev = completed.filter(t => t.channel === 'Kasir').reduce((s, t) => s + t.amount, 0);
    const totalRev = onlineRev + posRev;
    const totalItemsSold = completed.reduce((s, t) => s + (t.itemCount || 1), 0);

    const byCategory = {};
    completed.forEach(t => {
        const cat = t.category || 'Lainnya';
        byCategory[cat] = (byCategory[cat] || 0) + t.amount;
    });
    const catEntries = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);

    return `
        <div class="space-y-5">
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div class="bg-white rounded-3xl p-5 border border-gray-100 shadow-sm dash-card-hover animate-card-in dash-stagger-1">
                    <p class="text-xs text-gray-400 mb-1">Total Omzet Bersih</p>
                    <p class="text-2xl font-extrabold text-brand-darkblue">${formatRupiah(totalRev)}</p>
                </div>
                <div class="bg-white rounded-3xl p-5 border border-gray-100 shadow-sm dash-card-hover animate-card-in dash-stagger-2">
                    <p class="text-xs text-gray-400 mb-1">Penjualan Online</p>
                    <p class="text-2xl font-extrabold text-brand-blue">${formatRupiah(onlineRev)}</p>
                </div>
                <div class="bg-white rounded-3xl p-5 border border-gray-100 shadow-sm dash-card-hover animate-card-in dash-stagger-3">
                    <p class="text-xs text-gray-400 mb-1">Penjualan Kasir (POS)</p>
                    <p class="text-2xl font-extrabold text-brand-darkblue">${formatRupiah(posRev)}</p>
                </div>
                <div class="bg-white rounded-3xl p-5 border border-gray-100 shadow-sm dash-card-hover animate-card-in dash-stagger-4">
                    <p class="text-xs text-gray-400 mb-1">Total Unit Terjual</p>
                    <p class="text-2xl font-extrabold text-brand-blue">${totalItemsSold} pcs</p>
                </div>
            </div>

            <div class="bg-white rounded-3xl p-5 sm:p-6 border border-gray-100 shadow-sm animate-card-in dash-stagger-5">
                <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h3 class="text-base font-bold text-brand-darkblue">Kontribusi Omzet per Kategori</h3>
                        <p class="text-xs text-gray-400">Hanya tersedia untuk role Administrator</p>
                    </div>
                    <button type="button" onclick="exportTransactionsCSV()" class="bg-brand-blue hover:bg-brand-darkblue text-white text-xs font-bold px-4 py-2.5 rounded-full transition flex items-center gap-2 active:scale-95">
                        <i class="fa-solid fa-file-export"></i> Export CSV
                    </button>
                </div>

                <div class="space-y-4">
                    ${catEntries.map(([cat, val]) => {
                        const pct = totalRev > 0 ? Math.round((val / totalRev) * 100) : 0;
                        return `
                            <div>
                                <div class="flex justify-between text-xs font-semibold mb-1.5">
                                    <span class="text-gray-700">${escapeHtml(cat)}</span>
                                    <span class="text-brand-darkblue">${formatRupiah(val)} (${pct}%)</span>
                                </div>
                                <div class="w-full h-2.5 bg-brand-lightblue rounded-full overflow-hidden">
                                    <div class="h-full bg-brand-blue rounded-full animate-progress-fill" style="width: ${pct}%"></div>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        </div>
    `;
}

function exportTransactionsCSV() {
    if (!hasPermission('canViewReports')) return;
    const headers = ['ID', 'Pelanggan', 'Barang', 'Kanal', 'Tanggal', 'Waktu', 'Status', 'Nominal'];
    const rows = TRANSACTIONS_LIST.map(t => [t.id, t.customer, `"${t.itemsSummary}"`, t.channel, t.date, t.time, t.status, t.amount].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'laporan-fivemart.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Laporan CSV berhasil diunduh.', 'Export Berhasil');
}

// ==================== TAB 6: PENGGUNA & RBAC (ADMIN ONLY) ====================

function renderDashUsersHTML() {
    const couriers = getCourierRoster();
    return `
        <div class="space-y-5">
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div class="lg:col-span-8 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 animate-card-in dash-stagger-1">
                <h2 class="text-lg font-bold text-brand-darkblue mb-1">Manajemen Akun &amp; Role (RBAC)</h2>
                <p class="text-xs text-gray-400 mb-5">Daftar pengguna tersimpan di tabel Supabase <code class="font-semibold">users</code></p>

                <div class="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0">
                    <table class="w-full text-center border-collapse min-w-[580px]">
                        <thead>
                            <tr class="text-[11px] text-gray-400 font-semibold border-b border-gray-100 uppercase tracking-wider">
                                <th class="px-3 py-3 text-left whitespace-nowrap">Nama &amp; Username</th>
                                <th class="px-3 py-3 text-center whitespace-nowrap">Role</th>
                                <th class="px-3 py-3 text-center whitespace-nowrap">Status</th>
                                <th class="px-3 py-3 text-center whitespace-nowrap">Aksi</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-gray-50 text-xs sm:text-sm">
                            ${USERS_LIST.map(u => {
                                const roleMeta = RBAC_PERMISSIONS[u.role] || { label: u.role, badgeClass: 'bg-gray-100 text-gray-700' };
                                return `
                                    <tr class="hover:bg-brand-lightblue/20 transition">
                                        <td class="px-3 py-3.5 text-left align-middle whitespace-nowrap">
                                            <p class="font-bold text-gray-900">${escapeHtml(u.name)}</p>
                                            <p class="text-[11px] text-gray-400">@${escapeHtml(u.username)}</p>
                                        </td>
                                        <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                                            <span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold ${roleMeta.badgeClass}">${escapeHtml(roleMeta.label)}</span>
                                        </td>
                                        <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                                            <span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-semibold ${u.active !== false ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}">${u.active !== false ? 'Aktif' : 'Nonaktif'}</span>
                                        </td>
                                        <td class="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                                            ${u.username === currentUser.username
                                                ? '<span class="text-[11px] text-gray-400 italic">Sedang Login</span>'
                                                : `<button type="button" onclick="toggleUserActive('${u.id}')" class="px-3 py-1.5 rounded-lg bg-brand-lightblue hover:bg-brand-blue text-brand-blue hover:text-white text-xs font-semibold transition active:scale-95">${u.active !== false ? 'Nonaktifkan' : 'Aktifkan'}</button>`
                                            }
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="lg:col-span-4 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 animate-card-in dash-stagger-2">
                <h3 class="text-base font-bold text-brand-darkblue mb-1">Tambah Akun Staff</h3>
                <p class="text-xs text-gray-400 mb-4">Password otomatis di-hash bcrypt di server Node.js</p>
                <form onsubmit="addStaffUser(event)" class="space-y-3">
                    <input id="new-user-name" type="text" required placeholder="Nama Lengkap" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs focus:bg-white focus:border-brand-blue focus:outline-none">
                    <input id="new-user-username" type="text" required placeholder="Username" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs focus:bg-white focus:border-brand-blue focus:outline-none">
                    <input id="new-user-password" type="password" minlength="6" required placeholder="Password (min. 6 karakter)" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs focus:bg-white focus:border-brand-blue focus:outline-none">
                    <select id="new-user-role" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs focus:bg-white focus:border-brand-blue focus:outline-none">
                        <option value="kasir">Kasir (POS, Pesanan, Cek Stok)</option>
                        <option value="admin">Admin (Akses Penuh)</option>
                    </select>
                    <button type="submit" class="w-full bg-brand-blue hover:bg-brand-darkblue text-white font-bold py-2.5 rounded-xl text-xs shadow-sm transition active:scale-95">Tambah Akun</button>
                </form>
            </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div class="lg:col-span-8 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 animate-card-in dash-stagger-3">
                <h2 class="text-lg font-bold text-brand-darkblue mb-1">Daftar Kurir Pengiriman (Klik-Cepat)</h2>
                <p class="text-xs text-gray-400 mb-5">Kurir di sini langsung muncul saat status pesanan diubah ke <strong>Dikirim</strong> tanpa perlu mengetik ulang nomor HP</p>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    ${couriers.map(c => `
                        <div class="p-3.5 rounded-2xl border border-gray-100 bg-gray-50/70 flex items-center justify-between gap-3">
                            <div class="flex items-center gap-3 min-w-0">
                                <div class="w-10 h-10 rounded-xl bg-brand-lightblue text-brand-blue flex items-center justify-center font-bold flex-shrink-0">
                                    <i class="fa-solid fa-motorcycle"></i>
                                </div>
                                <div class="min-w-0">
                                    <p class="text-xs font-bold text-brand-darkblue truncate">${escapeHtml(c.name)}</p>
                                    <p class="text-[11px] text-gray-500">${escapeHtml(c.phone)}</p>
                                    <p class="text-[10px] text-gray-400 truncate">${escapeHtml(c.vehicle || 'Kurir Five Mart')}</p>
                                </div>
                            </div>
                            ${couriers.length > 1 ? `
                                <button type="button" onclick="deleteCourierFromRoster('${escapeHtml(c.id)}')" class="w-8 h-8 rounded-lg bg-red-50 hover:bg-red-500 text-red-500 hover:text-white flex items-center justify-center text-xs transition flex-shrink-0" title="Hapus Kurir">
                                    <i class="fa-solid fa-trash"></i>
                                </button>
                            ` : ''}
                        </div>
                    `).join('')}
                </div>
            </div>

            <div class="lg:col-span-4 bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 animate-card-in dash-stagger-4">
                <h3 class="text-base font-bold text-brand-darkblue mb-1">Tambah Kurir Five Mart</h3>
                <p class="text-xs text-gray-400 mb-4">Simpan kurir baru agar langsung tersedia saat kirim pesanan</p>
                <form onsubmit="addCourierFromUsersTab(event)" class="space-y-3">
                    <input id="new-courier-name" type="text" required placeholder="Nama Kurir" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs focus:bg-white focus:border-brand-blue focus:outline-none">
                    <input id="new-courier-phone" type="tel" required placeholder="No. HP / WhatsApp" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs focus:bg-white focus:border-brand-blue focus:outline-none">
                    <input id="new-courier-vehicle" type="text" placeholder="Kendaraan / Area (opsional)" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs focus:bg-white focus:border-brand-blue focus:outline-none">
                    <button type="submit" class="w-full bg-brand-blue hover:bg-brand-darkblue text-white font-bold py-2.5 rounded-xl text-xs shadow-sm transition active:scale-95">Tambah Kurir</button>
                </form>
            </div>
        </div>
        </div>
    `;
}

function addCourierFromUsersTab(event) {
    event.preventDefault();
    const name = document.getElementById('new-courier-name')?.value.trim();
    const phone = document.getElementById('new-courier-phone')?.value.trim();
    const vehicle = document.getElementById('new-courier-vehicle')?.value.trim() || 'Kurir Five Mart';
    if (!name || !phone) return;
    upsertCourierInRoster(name, phone, vehicle);
    showToast(`Kurir ${name} ditambahkan ke daftar siap antar.`, 'Kurir Disimpan');
    renderDashboardTabContent();
}

function deleteCourierFromRoster(courierId) {
    const next = getCourierRoster().filter(c => c.id !== courierId);
    if (next.length === 0) return;
    saveCourierRoster(next);
    showToast('Kurir dihapus dari daftar.', 'Kurir Dihapus');
    renderDashboardTabContent();
}

async function toggleUserActive(userId) {
    if (!hasPermission('canManageUsers')) return;
    try {
        await apiRequest(`/auth/users/${encodeURIComponent(userId)}/toggle`, {
            method: 'PATCH'
        });
        showToast('Status akun diperbarui di database.', 'RBAC Diperbarui');
        await loadDashboardDataFromAPI(false);
    } catch (err) {
        showToast(err.message, 'Gagal Memperbarui Akun');
    }
}

async function addStaffUser(event) {
    event.preventDefault();
    if (!hasPermission('canManageUsers')) return;

    const name = document.getElementById('new-user-name').value.trim();
    const username = document.getElementById('new-user-username').value.trim().toLowerCase();
    const password = document.getElementById('new-user-password').value;
    const role = document.getElementById('new-user-role').value;

    try {
        await apiRequest('/auth/users', {
            method: 'POST',
            body: JSON.stringify({ name, username, password, role })
        });
        showToast(`Akun ${username} (${role}) berhasil dibuat.`, 'Akun Ditambahkan');
        await loadDashboardDataFromAPI(false);
    } catch (err) {
        showToast(err.message, 'Gagal Menambah Akun');
    }
}

// ==================== TAB 7: PENGATURAN (ADMIN ONLY) ====================

function renderDashSettingsHTML() {
    return `
        <div class="max-w-2xl bg-white rounded-3xl p-5 sm:p-6 shadow-sm border border-gray-100 animate-card-in">
            <h2 class="text-lg font-bold text-brand-darkblue mb-1">Pengaturan Toko Five Mart</h2>
            <p class="text-xs text-gray-400 mb-6">Konfigurasi batas gratis ongkir dan target penjualan bulanan</p>

            <form onsubmit="saveDashSettings(event)" class="space-y-4">
                <div>
                    <label class="block text-xs font-semibold text-gray-600 mb-1">Nama Toko</label>
                    <input id="set-store-name" type="text" value="${escapeHtml(STORE_SETTINGS.storeName)}" required class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:bg-white focus:border-brand-blue focus:outline-none">
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label class="block text-xs font-semibold text-gray-600 mb-1">Minimum Gratis Ongkir (Rp)</label>
                        <input id="set-free-shipping" type="number" min="0" value="${STORE_SETTINGS.freeShippingTarget}" required class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:bg-white focus:border-brand-blue focus:outline-none">
                    </div>
                    <div>
                        <label class="block text-xs font-semibold text-gray-600 mb-1">Target Omzet Bulanan (Rp)</label>
                        <input id="set-monthly-goal" type="number" min="100000" value="${STORE_SETTINGS.monthlyGoal}" required class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:bg-white focus:border-brand-blue focus:outline-none">
                    </div>
                </div>
                <div class="flex flex-wrap gap-3 pt-2">
                    <button type="submit" class="bg-brand-blue hover:bg-brand-darkblue text-white font-bold px-6 py-2.5 rounded-xl text-xs shadow-sm transition active:scale-95">Simpan Pengaturan</button>
                </div>
            </form>
        </div>
    `;
}

function saveDashSettings(event) {
    event.preventDefault();
    if (!hasPermission('canEditSettings')) return;
    STORE_SETTINGS = {
        storeName: document.getElementById('set-store-name').value.trim() || 'Five Mart',
        freeShippingTarget: Number(document.getElementById('set-free-shipping').value) || 100000,
        monthlyGoal: Number(document.getElementById('set-monthly-goal').value) || 5000000
    };
    saveStorage(STORAGE_KEYS.settings, STORE_SETTINGS);
    showToast('Pengaturan toko berhasil disimpan.', 'Tersimpan');
}

// ==================== INITIALIZATION ====================

function initAdminApp() {
    initSessionFromStorage();
    syncAdminViewFromHash();
}

window.addEventListener('hashchange', syncAdminViewFromHash);

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeDashProductModal();
        closePosReceiptModal();
    }
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdminApp);
} else {
    initAdminApp();
}
