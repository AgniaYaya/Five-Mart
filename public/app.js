// ==================== KONFIGURASI API NODE.JS ====================

const API_BASE_URL =
    window.location.protocol === 'file:' ||
    (['localhost', '127.0.0.1'].includes(window.location.hostname) && ['5500', '5501', '8080'].includes(window.location.port))
        ? 'http://localhost:5000/api'
        : '/api';

const STORAGE_KEYS = {
    cart: 'fivemart_cart',
    token: 'fivemart_token',
    session: 'fivemart_session',
    settings: 'fivemart_settings'
};

const DEFAULT_SETTINGS = {
    storeName: 'Five Mart',
    freeShippingTarget: 100000,
    monthlyGoal: 5000000
};

// ==================== STATE STOREFRONT ====================

let PRODUCTS_CATALOG = [];
let STORE_SETTINGS = { ...DEFAULT_SETTINGS };
let currentSessionUser = null;
let productsLoadError = null;
let isLoadingProducts = false;

let cart = [];
let toastTimeout;
let activeCategory = null;
let activeSpotlight = 'all'; // 'all' | 'bestseller' | 'promo' | 'limited'
let activeSort = 'default';
let activePromoCode = '';
let promoCountdownInterval = null;
let searchQuery = '';
let currentView = 'home'; // 'home' | 'catalog' | 'product'
let currentProductId = null;
let lastListView = 'home';
let detailQty = 1;
let savedHomeScrollY = 0;
let savedCatalogScrollY = 0;

const PROMO_VOUCHERS = [
    {
        code: 'HEMAT5',
        title: 'Potongan Rp 5.000',
        desc: 'Min. belanja Rp 50.000',
        badge: 'PALING LARIS',
        minSubtotal: 50000,
        type: 'fixed',
        value: 5000
    },
    {
        code: 'FIVE10',
        title: 'Diskon 10%',
        desc: 'Maks. Rp 15.000 • Min. Rp 100.000',
        badge: 'HEMAT BESAR',
        minSubtotal: 100000,
        type: 'percent',
        value: 10,
        maxDiscount: 15000
    },
    {
        code: 'ONGKIRFREE',
        title: 'Gratis Ongkir',
        desc: 'Potong ongkir s.d. Rp 12.000 • Min. Rp 30.000',
        badge: 'ONGKIR RP 0',
        minSubtotal: 30000,
        type: 'shipping',
        value: 12000
    }
];

// ==================== STORAGE & API HELPERS ====================

function loadStorage(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return structuredClone(fallback);
        return JSON.parse(raw);
    } catch (err) {
        console.warn(`Gagal memuat ${key}:`, err);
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

function isLoggedIn() {
    return Boolean(getAuthToken() && currentSessionUser);
}

function requireLoginForAction(actionLabel = 'menggunakan fitur ini') {
    if (isLoggedIn()) return true;
    const currentPath = window.location.pathname + window.location.hash;
    const redirectTarget = currentPath.startsWith('/') && !currentPath.startsWith('//') ? currentPath : '/';
    showToast(`Silakan masuk atau daftar akun terlebih dahulu untuk ${actionLabel}.`, 'Login Diperlukan');
    setTimeout(() => {
        window.location.href = `/login?redirect=${encodeURIComponent(redirectTarget)}`;
    }, 650);
    return false;
}

function getStorageUserKey(user = currentSessionUser) {
    if (!user) return 'guest';
    return String(user.id || user.username || 'guest');
}

function getCartStorageKey() {
    return `${STORAGE_KEYS.cart}_${getStorageUserKey()}`;
}

function getFavoritesStorageKey() {
    return `fivemart_favorites_${getStorageUserKey()}`;
}

function getPromoStorageKey() {
    return `fivemart_promo_${getStorageUserKey()}`;
}

function loadActivePromoCode() {
    if (isStaffSession()) {
        activePromoCode = '';
        return;
    }
    try {
        activePromoCode = localStorage.getItem(getPromoStorageKey()) || '';
    } catch (e) {
        activePromoCode = '';
    }
}

function saveActivePromoCode(code) {
    activePromoCode = code || '';
    if (isStaffSession()) return;
    try {
        if (activePromoCode) {
            localStorage.setItem(getPromoStorageKey(), activePromoCode);
        } else {
            localStorage.removeItem(getPromoStorageKey());
        }
    } catch (e) {}
}

function initSessionAndSettings() {
    STORE_SETTINGS = { ...DEFAULT_SETTINGS, ...loadStorage(STORAGE_KEYS.settings, DEFAULT_SETTINGS) };
    const savedSession = loadStorage(STORAGE_KEYS.session, null);
    const token = getAuthToken();
    if (savedSession && savedSession.username && token) {
        currentSessionUser = savedSession;
    } else {
        currentSessionUser = null;
    }
    loadActivePromoCode();
}

async function fetchProductsFromAPI(showSkeleton = true) {
    isLoadingProducts = true;
    productsLoadError = null;
    if (showSkeleton && (currentView === 'home' || currentView === 'catalog')) {
        renderProductGridSkeleton(currentView === 'catalog' ? 8 : 4);
    }

    try {
        const response = await fetch(`${API_BASE_URL}/products`);
        const data = await response.json();
        if (!response.ok || !data.success) {
            throw new Error(data.message || 'Gagal mengambil data produk dari server.');
        }
        PRODUCTS_CATALOG = Array.isArray(data.products) ? data.products : [];
    } catch (err) {
        console.error('[API Error]', err);
        productsLoadError = err.message || 'Tidak dapat terhubung ke server API (http://localhost:5000).';
    } finally {
        isLoadingProducts = false;
        if (currentView === 'home') {
            renderPromoSpotlightSection();
            renderProductGrid(true);
        } else if (currentView === 'catalog') {
            renderCatalogGrid(true);
        }
    }
}

async function fetchSingleProductFromAPI(productId) {
    try {
        const response = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(productId)}`);
        const data = await response.json();
        if (!response.ok || !data.success || !data.product) {
            throw new Error(data.message || 'Produk tidak ditemukan.');
        }
        const idx = PRODUCTS_CATALOG.findIndex(p => p.id === data.product.id);
        if (idx > -1) {
            PRODUCTS_CATALOG[idx] = data.product;
        } else {
            PRODUCTS_CATALOG.push(data.product);
        }
        return data.product;
    } catch (err) {
        console.error('[API Product Detail Error]', err);
        return findProduct(productId) || null;
    }
}

// ==================== HELPER UTILITIES ====================

function findProduct(idOrName) {
    return PRODUCTS_CATALOG.find(p => p.id === idOrName || p.db_id === idOrName || p.name === idOrName);
}

function normalizeImagePath(imagePath, productId) {
    const product = productId ? findProduct(productId) : null;
    if (product) return product.image;
    if (!imagePath) return 'images/maskot five mart rmvbg.png';
    return imagePath.startsWith('images/') ? imagePath : `images/${imagePath}`;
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

function renderRatingStars(rating) {
    let html = '';
    const fullStars = Math.floor(rating);
    const hasHalf = rating % 1 >= 0.5;
    for (let i = 0; i < 5; i++) {
        if (i < fullStars) {
            html += '<i class="fa-solid fa-star"></i>';
        } else if (i === fullStars && hasHalf) {
            html += '<i class="fa-solid fa-star-half-stroke"></i>';
        } else {
            html += '<i class="fa-regular fa-star"></i>';
        }
    }
    return html;
}

function getRoleLabel(role) {
    if (role === 'admin') return 'Administrator';
    if (role === 'kasir') return 'Kasir';
    return 'Pembeli';
}

// ==================== HEADER AUTH & PROFILE DROPDOWN POPOVER ====================

function isStaffSession() {
    return Boolean(currentSessionUser && ['admin', 'kasir'].includes(currentSessionUser.role));
}

function getSavedUserAvatar(u) {
    if (!u) return '';
    if (u.avatar_url) return u.avatar_url;
    try {
        return localStorage.getItem(`fivemart_avatar_${u.id || u.username || 'user'}`) || '';
    } catch (e) {
        return '';
    }
}

function updateHeaderAuthUI() {
    const avatarEl = document.getElementById('header-auth-avatar');
    const labelEl = document.getElementById('header-auth-label');
    const btnEl = document.getElementById('header-auth-btn');
    const staffBar = document.getElementById('staff-preview-bar');
    const staffRoleEl = document.getElementById('staff-preview-role');
    const favBtn = document.getElementById('header-fav-btn');
    const cartBtn = document.getElementById('cart-btn');
    const chatFab = document.getElementById('chat-admin-fab');
    const staffMode = isStaffSession();

    if (staffBar) {
        staffBar.classList.toggle('hidden', !staffMode);
        if (staffMode && staffRoleEl) staffRoleEl.textContent = getRoleLabel(currentSessionUser.role);
    }
    if (favBtn) {
        favBtn.classList.add('hidden');
        favBtn.classList.toggle('sm:flex', !staffMode);
    }
    if (cartBtn) {
        cartBtn.classList.add('hidden');
        cartBtn.classList.toggle('sm:flex', !staffMode);
    }
    if (chatFab) chatFab.classList.toggle('hidden', staffMode || currentView === 'product');

    if (!avatarEl || !labelEl || !btnEl) return;

    if (currentSessionUser) {
        const displayName = currentSessionUser.name || currentSessionUser.username || 'User';
        const savedAvatar = getSavedUserAvatar(currentSessionUser);
        if (savedAvatar) {
            avatarEl.innerHTML = `<img src="${savedAvatar}" alt="${escapeHtml(displayName)}" class="w-full h-full object-cover rounded-full">`;
            avatarEl.className = 'w-8 h-8 rounded-full overflow-hidden flex-shrink-0 shadow-sm border border-brand-yellow';
        } else {
            avatarEl.innerHTML = displayName.charAt(0).toUpperCase();
            avatarEl.className = 'w-8 h-8 bg-brand-yellow text-brand-darkblue rounded-full flex items-center justify-center text-xs font-extrabold flex-shrink-0 shadow-sm';
        }
        labelEl.textContent = displayName.split(' ')[0];
        btnEl.title = `Akun Saya (${displayName})`;
    } else {
        avatarEl.innerHTML = '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path></svg>';
        avatarEl.className = 'w-8 h-8 bg-brand-blue text-white rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0';
        labelEl.textContent = 'Masuk';
        btnEl.title = 'Menu Akun Five Mart';
    }

    renderProfileDropdown();
}

function renderProfileDropdown() {
    const dropdown = document.getElementById('profile-dropdown');
    if (!dropdown) return;
    const isDarkNow = document.documentElement.classList.contains('dark');
    const themeIconClass = isDarkNow ? 'fa-solid fa-sun text-brand-yellow' : 'fa-solid fa-moon text-brand-blue';
    const themeLabelText = isDarkNow ? 'Mode Terang' : 'Mode Gelap';

    if (!currentSessionUser) {
        dropdown.innerHTML = `
            <div class="bg-gradient-to-r from-brand-blue to-brand-darkblue p-3.5 sm:p-4 text-white flex items-center gap-2.5 sm:gap-3">
                <button type="button" onclick="closeProfileDropdown()" aria-label="Tutup Menu Akun" title="Kembali" class="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition flex-shrink-0 active:scale-95">
                    <i class="fa-solid fa-arrow-left text-xs"></i>
                </button>
                <div class="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white/15 backdrop-blur-sm text-brand-yellow flex items-center justify-center flex-shrink-0 border border-white/20">
                    <i class="fa-regular fa-user text-lg"></i>
                </div>
                <div class="min-w-0 flex-1">
                    <p class="text-[13px] sm:text-sm font-bold leading-tight">Halo, Sobat Five Mart!</p>
                    <p class="hidden sm:block text-[11px] text-blue-100 mt-0.5 leading-snug">Masuk untuk belanja lebih praktis</p>
                </div>
            </div>

            <div class="p-3 sm:p-4 space-y-2.5 sm:space-y-3.5">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2">
                    <a href="/login" class="bg-brand-yellow hover:bg-brand-yellowHover text-brand-darkblue text-xs font-bold py-2 sm:py-2.5 px-3 rounded-xl shadow-sm flex items-center justify-center gap-1.5 transition active:scale-95">
                        <i class="fa-solid fa-right-to-bracket text-[11px]"></i>
                        <span>Masuk</span>
                    </a>
                    <a href="/register" class="bg-brand-lightblue hover:bg-blue-100 text-brand-blue text-xs font-bold py-2 sm:py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition active:scale-95">
                        <i class="fa-solid fa-user-plus text-[11px]"></i>
                        <span>Daftar</span>
                    </a>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2">
                    <button type="button" onclick="closeProfileDropdown(); openCartDrawer();" class="px-3 py-2 sm:p-2.5 rounded-xl bg-gray-50 hover:bg-brand-lightblue border border-gray-100 flex items-center justify-between sm:block text-left transition group">
                        <div class="flex items-center gap-2 sm:justify-between sm:mb-1">
                            <i class="fa-solid fa-cart-shopping text-brand-blue text-xs sm:text-sm"></i>
                            <span class="sm:hidden text-xs font-semibold text-gray-700 group-hover:text-brand-blue">Keranjang</span>
                            <span class="hidden sm:inline-block text-[11px] font-extrabold text-brand-darkblue bg-brand-yellow px-2 py-0.5 rounded-full">${getTotalItemCount()}</span>
                        </div>
                        <span class="sm:hidden text-[10px] font-extrabold text-brand-darkblue bg-brand-yellow px-2 py-0.5 rounded-full">${getTotalItemCount()}</span>
                        <p class="hidden sm:block text-[11px] font-semibold text-gray-700 group-hover:text-brand-blue">Keranjang</p>
                    </button>
                    <button type="button" onclick="closeProfileDropdown(); openFavoritesDrawer();" class="px-3 py-2 sm:p-2.5 rounded-xl bg-gray-50 hover:bg-red-50 border border-gray-100 flex items-center justify-between sm:block text-left transition group">
                        <div class="flex items-center gap-2 sm:justify-between sm:mb-1">
                            <i class="fa-solid fa-heart text-red-500 text-xs sm:text-sm"></i>
                            <span class="sm:hidden text-xs font-semibold text-gray-700 group-hover:text-red-500">Favorit</span>
                            <span class="hidden sm:inline-block text-[11px] font-extrabold text-red-500 bg-red-50 px-2 py-0.5 rounded-full">${getFavorites().length}</span>
                        </div>
                        <span class="sm:hidden text-[10px] font-extrabold text-red-500 bg-red-50 px-2 py-0.5 rounded-full">${getFavorites().length}</span>
                        <p class="hidden sm:block text-[11px] font-semibold text-gray-700 group-hover:text-red-500">Favorit</p>
                    </button>
                </div>

                <a href="/login" class="flex items-center justify-between px-3 py-2 sm:py-2.5 rounded-xl bg-gray-50 hover:bg-brand-lightblue text-xs font-semibold text-gray-700 hover:text-brand-blue transition">
                    <span class="flex items-center gap-2.5">
                        <i class="fa-solid fa-receipt text-brand-blue"></i>
                        <span>Pesanan Saya</span>
                    </span>
                    <i class="fa-solid fa-chevron-right text-[10px] text-gray-400"></i>
                </a>
                <button type="button" onclick="toggleFiveMartTheme()" data-theme-toggle class="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-gray-50 hover:bg-brand-lightblue text-xs font-semibold text-gray-700 hover:text-brand-blue transition">
                    <span class="flex items-center gap-2.5">
                        <i class="${themeIconClass} w-4 text-center"></i>
                        <span data-theme-label>${themeLabelText}</span>
                    </span>
                    <i class="fa-solid fa-chevron-right text-[10px] text-gray-400"></i>
                </button>
            </div>
        `;
        return;
    }

    const u = currentSessionUser;
    const isStaff = ['admin', 'kasir'].includes(u.role);
    const savedAvatar = getSavedUserAvatar(u);

    dropdown.innerHTML = `
        <div class="bg-gradient-to-r from-brand-blue to-brand-darkblue p-3.5 sm:p-4 text-white flex items-center gap-2.5 sm:gap-3">
            <button type="button" onclick="closeProfileDropdown()" aria-label="Tutup Menu Akun" title="Kembali" class="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition flex-shrink-0 active:scale-95">
                <i class="fa-solid fa-arrow-left text-xs"></i>
            </button>
            <div class="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-brand-yellow text-brand-darkblue font-extrabold text-base flex items-center justify-center flex-shrink-0 shadow-sm overflow-hidden">
                ${savedAvatar
                    ? `<img src="${savedAvatar}" alt="Avatar" class="w-full h-full object-cover">`
                    : escapeHtml((u.name || u.username || 'U').charAt(0).toUpperCase())}
            </div>
            <div class="min-w-0">
                <p class="text-sm font-bold leading-tight truncate">${escapeHtml(u.name || u.username)}</p>
                <span class="inline-block mt-1 px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-semibold text-blue-100">${escapeHtml(getRoleLabel(u.role))}</span>
            </div>
        </div>

        <div class="p-3 sm:p-4 space-y-2.5 sm:space-y-3">
            ${isStaff ? '' : `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2">
                <button type="button" onclick="closeProfileDropdown(); openCartDrawer();" class="px-3 py-2 sm:p-2.5 rounded-xl bg-gray-50 hover:bg-brand-lightblue border border-gray-100 flex items-center justify-between sm:block text-left transition group">
                    <div class="flex items-center gap-2 sm:justify-between sm:mb-1">
                        <i class="fa-solid fa-cart-shopping text-brand-blue text-xs sm:text-sm"></i>
                        <span class="sm:hidden text-xs font-semibold text-gray-700 group-hover:text-brand-blue">Keranjang</span>
                        <span class="hidden sm:inline-block text-[11px] font-extrabold text-brand-darkblue bg-brand-yellow px-2 py-0.5 rounded-full">${getTotalItemCount()}</span>
                    </div>
                    <span class="sm:hidden text-[10px] font-extrabold text-brand-darkblue bg-brand-yellow px-2 py-0.5 rounded-full">${getTotalItemCount()}</span>
                    <p class="hidden sm:block text-[11px] font-semibold text-gray-700 group-hover:text-brand-blue">Keranjang</p>
                </button>
                <button type="button" onclick="closeProfileDropdown(); openFavoritesDrawer();" class="px-3 py-2 sm:p-2.5 rounded-xl bg-gray-50 hover:bg-red-50 border border-gray-100 flex items-center justify-between sm:block text-left transition group">
                    <div class="flex items-center gap-2 sm:justify-between sm:mb-1">
                        <i class="fa-solid fa-heart text-red-500 text-xs sm:text-sm"></i>
                        <span class="sm:hidden text-xs font-semibold text-gray-700 group-hover:text-red-500">Favorit</span>
                        <span class="hidden sm:inline-block text-[11px] font-extrabold text-red-500 bg-red-50 px-2 py-0.5 rounded-full">${getFavorites().length}</span>
                    </div>
                    <span class="sm:hidden text-[10px] font-extrabold text-red-500 bg-red-50 px-2 py-0.5 rounded-full">${getFavorites().length}</span>
                    <p class="hidden sm:block text-[11px] font-semibold text-gray-700 group-hover:text-red-500">Favorit</p>
                </button>
            </div>
            `}

            <div class="space-y-1 text-xs font-semibold text-gray-700">
                ${isStaff ? `
                    <a href="/admin#dashboard" class="flex items-center justify-between px-3 py-2 rounded-xl hover:bg-brand-lightblue hover:text-brand-blue transition">
                        <span class="flex items-center gap-2.5">
                            <i class="fa-solid fa-chart-line w-4 text-center text-brand-blue"></i>
                            <span>Dashboard Admin / Kasir</span>
                        </span>
                        <i class="fa-solid fa-chevron-right text-[10px] text-gray-400"></i>
                    </a>
                ` : `
                    <a href="/profile#orders" class="flex items-center justify-between px-3 py-2 rounded-xl hover:bg-brand-lightblue hover:text-brand-blue transition">
                        <span class="flex items-center gap-2.5">
                            <i class="fa-solid fa-receipt w-4 text-center text-brand-blue"></i>
                            <span>Pesanan Saya</span>
                        </span>
                        <i class="fa-solid fa-chevron-right text-[10px] text-gray-400"></i>
                    </a>
                    <button type="button" onclick="closeProfileDropdown(); toggleChatAdminWidget(true);" class="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-brand-lightblue hover:text-brand-blue transition text-left">
                        <span class="flex items-center gap-2.5">
                            <i class="fa-solid fa-headset w-4 text-center text-brand-blue"></i>
                            <span>Chat Admin</span>
                        </span>
                        <i class="fa-solid fa-chevron-right text-[10px] text-gray-400"></i>
                    </button>
                `}
                <button type="button" onclick="toggleFiveMartTheme()" data-theme-toggle class="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-brand-lightblue hover:text-brand-blue transition">
                    <span class="flex items-center gap-2.5">
                        <i class="${themeIconClass} w-4 text-center"></i>
                        <span data-theme-label>${themeLabelText}</span>
                    </span>
                    <i class="fa-solid fa-chevron-right text-[10px] text-gray-400"></i>
                </button>
            </div>

            <div class="grid grid-cols-2 gap-2 pt-1 border-t border-gray-100">
                <a href="/profile" class="bg-brand-blue hover:bg-brand-darkblue text-white text-xs font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition">
                    <i class="fa-regular fa-id-card text-[11px]"></i>
                    <span>Profil</span>
                </a>
                <button type="button" onclick="handleStoreLogout()" class="bg-red-50 hover:bg-red-100 text-red-500 text-xs font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition">
                    <i class="fa-solid fa-right-from-bracket text-[11px]"></i>
                    <span>Keluar</span>
                </button>
            </div>
        </div>
    `;
}

function toggleProfileDropdown(event) {
    if (event) event.stopPropagation();
    const dropdown = document.getElementById('profile-dropdown');
    if (!dropdown) return;
    renderProfileDropdown();
    dropdown.classList.toggle('hidden');
}

function closeProfileDropdown() {
    const dropdown = document.getElementById('profile-dropdown');
    if (dropdown) dropdown.classList.add('hidden');
}

function handleStoreLogout() {
    currentSessionUser = null;
    localStorage.removeItem(STORAGE_KEYS.token);
    localStorage.removeItem(STORAGE_KEYS.session);
    loadActivePromoCode();
    initCart();
    updateHeaderFavBadge();
    closeProfileDropdown();
    updateHeaderAuthUI();
    renderPromoSpotlightSection();
    renderProductGrid(true);
    if (currentView === 'catalog') {
        renderCatalogGrid(true);
    } else if (currentView === 'product' && currentProductId) {
        renderProductDetail(currentProductId);
    }
    showToast('Anda telah keluar dari akun.', 'Logout Berhasil');
}

function toggleMobileSearch(forceState) {
    const bar = document.getElementById('mobile-search-bar');
    if (!bar) return;
    const shouldOpen = typeof forceState === 'boolean' ? forceState : bar.classList.contains('hidden');
    bar.classList.toggle('hidden', !shouldOpen);
    if (shouldOpen) {
        closeProfileDropdown();
        const input = document.getElementById('search-input-mobile');
        if (input) setTimeout(() => input.focus(), 60);
    }
}

// ==================== ROUTING & VIEW SWITCHING ====================

if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
}

function setInstantScroll(y) {
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = y;
    document.body.scrollTop = y;
}

function navigateToHome(event, shouldScrollToCatalog = false) {
    if (event) event.preventDefault();
    const wasInProduct = currentView === 'product';
    currentView = 'home';
    currentProductId = null;

    if (window.location.hash && window.location.hash !== '#home') {
        history.pushState(null, '', '#home');
    }

    renderActiveView();

    if (shouldScrollToCatalog) {
        const section = document.getElementById('produk-rekomendasi');
        if (section) section.scrollIntoView({ behavior: 'instant', block: 'start' });
    } else if (wasInProduct) {
        setInstantScroll(savedHomeScrollY);
    } else {
        setInstantScroll(0);
    }
}

function navigateToCatalog(event) {
    if (event) event.preventDefault();
    if (currentView === 'home') {
        savedHomeScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    }
    const wasInProduct = currentView === 'product';
    currentView = 'catalog';
    lastListView = 'catalog';
    currentProductId = null;

    if (window.location.hash !== '#catalog') {
        history.pushState(null, '', '#catalog');
    }

    renderActiveView();
    setInstantScroll(wasInProduct ? savedCatalogScrollY : 0);
}

function handleBackNavigation(event) {
    if (event) event.preventDefault();
    if (currentView === 'product' && lastListView === 'catalog') {
        navigateToCatalog();
        return;
    }
    navigateToHome();
}

function navigateToProduct(productId, event) {
    if (event) event.preventDefault();

    if (currentView === 'home') {
        savedHomeScrollY = window.scrollY || document.documentElement.scrollTop || 0;
        lastListView = 'home';
    } else if (currentView === 'catalog') {
        savedCatalogScrollY = window.scrollY || document.documentElement.scrollTop || 0;
        lastListView = 'catalog';
    }

    currentView = 'product';
    currentProductId = productId;
    detailQty = 1;

    const targetHash = `#product/${productId}`;
    if (window.location.hash !== targetHash) {
        history.pushState(null, '', targetHash);
    }

    renderActiveView();
    setInstantScroll(0);
}

function goToCatalog(event) {
    if (event) event.preventDefault();
    resetFilters(false);
    navigateToCatalog();
}

function syncViewFromHash() {
    const hash = window.location.hash;

    if (hash.startsWith('#product/')) {
        const productId = hash.slice('#product/'.length);
        if (currentView === 'home') {
            savedHomeScrollY = window.scrollY || document.documentElement.scrollTop || 0;
            lastListView = 'home';
        } else if (currentView === 'catalog') {
            savedCatalogScrollY = window.scrollY || document.documentElement.scrollTop || 0;
            lastListView = 'catalog';
        }
        currentView = 'product';
        currentProductId = productId;
        detailQty = 1;
        renderActiveView();
        setInstantScroll(0);
        return;
    }

    if (hash === '#catalog') {
        const wasInProduct = currentView === 'product';
        currentView = 'catalog';
        lastListView = 'catalog';
        currentProductId = null;
        renderActiveView();
        setInstantScroll(wasInProduct ? savedCatalogScrollY : 0);
        return;
    }

    const wasInProduct = currentView === 'product';
    currentView = 'home';
    lastListView = 'home';
    currentProductId = null;
    renderActiveView();
    if (wasInProduct) {
        setInstantScroll(savedHomeScrollY);
    }
}

function renderActiveView() {
    const homeView = document.getElementById('home-view');
    const catalogView = document.getElementById('catalog-view');
    const detailView = document.getElementById('product-detail-view');
    const navBackBtn = document.getElementById('nav-back-btn');

    updateHeaderAuthUI();

    const chatFab = document.getElementById('chat-admin-fab');
    if (chatFab) {
        const hideFab = isStaffSession() || currentView === 'product';
        chatFab.classList.toggle('hidden', hideFab);
        chatFab.classList.remove('bottom-20', 'sm:bottom-5');
        chatFab.classList.add('bottom-5');
    }

    if (currentView === 'product' && currentProductId) {
        homeView.classList.add('hidden');
        if (catalogView) catalogView.classList.add('hidden');
        detailView.classList.remove('hidden');
        if (navBackBtn) {
            navBackBtn.classList.add('hidden', 'sm:flex');
            navBackBtn.title = lastListView === 'catalog' ? 'Kembali ke Katalog' : 'Kembali ke Beranda';
        }
        loadAndRenderProductDetail(currentProductId);
        return;
    }

    if (currentView === 'catalog') {
        homeView.classList.add('hidden');
        detailView.classList.add('hidden');
        if (catalogView) catalogView.classList.remove('hidden');
        if (navBackBtn) {
            navBackBtn.classList.remove('hidden');
            navBackBtn.classList.add('flex');
            navBackBtn.title = 'Kembali ke Beranda';
        }
        document.title = 'Katalog Produk - Five Mart';
        renderCatalogGrid();
        return;
    }

    homeView.classList.remove('hidden');
    if (catalogView) catalogView.classList.add('hidden');
    detailView.classList.add('hidden');
    if (navBackBtn) {
        navBackBtn.classList.add('hidden');
        navBackBtn.classList.remove('flex', 'sm:flex');
    }
    document.title = 'Five Mart - Belanja Ceria';
    if (!isLoadingProducts) {
        renderProductGrid();
    }
}

// ==================== PRODUCT GRID & FILTERING ====================

function getSoldNumber(product) {
    const match = String(product?.soldText || '').match(/\d+/);
    return match ? Number(match[0]) : 0;
}

function getDiscountInfo(product) {
    const orig = Number(product?.originalPrice || 0);
    const curr = Number(product?.price || 0);
    if (orig > curr && curr > 0) {
        const savings = orig - curr;
        const percent = Math.round((savings / orig) * 100);
        return { hasDiscount: true, percent, savings };
    }
    return { hasDiscount: false, percent: 0, savings: 0 };
}

function isBestsellerProduct(product) {
    const badgeText = String(product?.cardBadge?.text || product?.detailBadge?.text || '').toUpperCase();
    return badgeText.includes('TERLARIS') || getSoldNumber(product) >= 100;
}

function setSpotlightFilter(spotlight) {
    activeSpotlight = activeSpotlight === spotlight && spotlight !== 'all' ? 'all' : spotlight;
    updateSpotlightPillsUI();
    renderProductGrid();
    if (currentView === 'catalog') renderCatalogGrid();
}

function setProductSort(sortVal) {
    activeSort = sortVal || 'default';
    const homeSort = document.getElementById('product-sort-select');
    const catSort = document.getElementById('catalog-sort-select');
    if (homeSort && homeSort.value !== activeSort) homeSort.value = activeSort;
    if (catSort && catSort.value !== activeSort) catSort.value = activeSort;
    renderProductGrid();
    if (currentView === 'catalog') renderCatalogGrid();
}

function updateSpotlightPillsUI() {
    document.querySelectorAll('.spotlight-pill').forEach(btn => {
        const isActive = btn.dataset.spotlight === activeSpotlight;
        if (isActive) {
            btn.className = 'spotlight-pill whitespace-nowrap flex-shrink-0 px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full text-xs font-bold bg-brand-blue text-white shadow-sm transition active:scale-95 inline-flex items-center justify-center gap-1.5';
        } else {
            btn.className = 'spotlight-pill whitespace-nowrap flex-shrink-0 px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full text-xs font-bold bg-white border border-gray-200 text-gray-600 hover:border-brand-blue hover:text-brand-blue transition active:scale-95 inline-flex items-center justify-center gap-1.5';
        }
    });
}

function claimPromoVoucher(code) {
    if (isStaffSession()) {
        showToast('Voucher hanya dapat diklaim pada akun pembeli.', 'Mode Admin / Kasir');
        return;
    }
    const clean = String(code || '').trim().toUpperCase();
    const voucher = PROMO_VOUCHERS.find(v => v.code === clean);
    if (!voucher) {
        showToast('Kode voucher tidak ditemukan.', 'Voucher Tidak Valid');
        return;
    }
    saveActivePromoCode(voucher.code);
    renderPromoSpotlightSection();
    updateCartUI();
    updateCheckoutModalSummary();
    showToast(`Voucher ${voucher.code} (${voucher.title}) aktif di keranjang belanja Anda!`, 'Voucher Diklaim');
}

function applyPromoCodeFromInput() {
    const input = document.getElementById('cart-promo-input');
    const code = (input?.value || '').trim().toUpperCase();
    if (!code) {
        showToast('Masukkan kode voucher seperti HEMAT5 atau FIVE10.', 'Kode Kosong');
        return;
    }
    claimPromoVoucher(code);
}

function removeActivePromo() {
    saveActivePromoCode('');
    const input = document.getElementById('cart-promo-input');
    if (input) input.value = '';
    renderPromoSpotlightSection();
    updateCartUI();
    updateCheckoutModalSummary();
    showToast('Voucher promo dilepas dari keranjang.', 'Voucher Dihapus');
}

function calculateVoucherBenefit(subtotal, rawShippingFee) {
    if (!activePromoCode || subtotal <= 0) {
        return { valid: false, voucher: null, productDiscount: 0, shippingDiscount: 0, totalDiscount: 0, reason: '' };
    }
    const voucher = PROMO_VOUCHERS.find(v => v.code === activePromoCode);
    if (!voucher) {
        return { valid: false, voucher: null, productDiscount: 0, shippingDiscount: 0, totalDiscount: 0, reason: '' };
    }
    if (subtotal < voucher.minSubtotal) {
        return {
            valid: false,
            voucher,
            productDiscount: 0,
            shippingDiscount: 0,
            totalDiscount: 0,
            reason: `Belanja min. ${formatRupiah(voucher.minSubtotal)} untuk pakai ${voucher.code}`
        };
    }

    let productDiscount = 0;
    let shippingDiscount = 0;
    if (voucher.type === 'fixed') {
        productDiscount = Math.min(subtotal, voucher.value);
    } else if (voucher.type === 'percent') {
        const raw = Math.round((subtotal * voucher.value) / 100);
        productDiscount = Math.min(subtotal, voucher.maxDiscount ? Math.min(raw, voucher.maxDiscount) : raw);
    } else if (voucher.type === 'shipping') {
        shippingDiscount = Math.min(rawShippingFee, voucher.value);
    }

    return {
        valid: true,
        voucher,
        productDiscount,
        shippingDiscount,
        totalDiscount: productDiscount + shippingDiscount,
        reason: ''
    };
}

function renderPromoSpotlightSection() {
    const voucherGrid = document.getElementById('promo-vouchers-grid');
    const dealsGrid = document.getElementById('promo-deals-grid');
    const staffMode = isStaffSession();

    if (voucherGrid) {
        voucherGrid.innerHTML = PROMO_VOUCHERS.map((v, idx) => {
            const isClaimed = activePromoCode === v.code;
            return `
                <div class="promo-card-pop min-w-[235px] md:min-w-0 snap-start bg-white/95 text-brand-darkblue rounded-xl sm:rounded-2xl p-3 sm:p-4 shadow-md flex items-center justify-between gap-2.5 sm:gap-3 border border-white/60 hover:border-brand-yellow flex-shrink-0" style="animation-delay: ${idx * 90}ms">
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5 mb-0.5 sm:mb-1">
                            <span class="px-1.5 sm:px-2 py-0.5 rounded-full bg-brand-yellow text-brand-darkblue text-[9px] sm:text-[10px] font-extrabold">${escapeHtml(v.badge)}</span>
                            <span class="text-[10px] sm:text-[11px] font-extrabold text-brand-blue tracking-wide">${escapeHtml(v.code)}</span>
                        </div>
                        <p class="text-xs sm:text-sm font-extrabold leading-tight truncate">${escapeHtml(v.title)}</p>
                        <p class="text-[10px] sm:text-[11px] text-gray-500 mt-0.5 truncate">${escapeHtml(v.desc)}</p>
                    </div>
                    ${!staffMode ? `
                        <button type="button" onclick="${isClaimed ? 'openCartDrawer()' : `claimPromoVoucher('${v.code}')`}" class="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold flex-shrink-0 transition active:scale-95 ${
                            isClaimed
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                : 'bg-brand-blue hover:bg-brand-darkblue text-white shadow-sm'
                        }">
                            ${isClaimed ? '✓ Terpasang' : 'Klaim'}
                        </button>
                    ` : ''}
                </div>
            `;
        }).join('');
    }

    if (dealsGrid && PRODUCTS_CATALOG.length > 0) {
        const promoOrBest = [...PRODUCTS_CATALOG]
            .sort((a, b) => {
                const da = getDiscountInfo(a).percent;
                const db = getDiscountInfo(b).percent;
                if (db !== da) return db - da;
                return getSoldNumber(b) - getSoldNumber(a);
            })
            .slice(0, 3);

        dealsGrid.innerHTML = promoOrBest.map((p, idx) => {
            const disc = getDiscountInfo(p);
            const tag = disc.hasDiscount
                ? `Hemat ${formatRupiah(disc.savings)} (-${disc.percent}%)`
                : (isBestsellerProduct(p) ? `Terlaris • ${p.soldText || 'Populer'}` : `Stok ${p.stock} • Harga Spesial`);
            return `
                <div class="group promo-card-pop min-w-[245px] sm:min-w-0 snap-start bg-white/15 backdrop-blur-md border border-white/20 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 flex items-center gap-2.5 sm:gap-3 text-white hover:bg-white/25 hover:border-brand-yellow/70 flex-shrink-0" style="animation-delay: ${(idx + 3) * 90}ms">
                    <a href="#product/${p.id}" onclick="navigateToProduct('${p.id}', event)" class="w-12 h-12 sm:w-16 sm:h-16 rounded-lg sm:rounded-xl bg-white p-1 sm:p-1.5 flex-shrink-0 flex items-center justify-center shadow-sm overflow-hidden">
                        <img src="${normalizeImagePath(p.image)}" alt="${escapeHtml(p.name)}" class="max-h-full object-contain transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3">
                    </a>
                    <div class="min-w-0 flex-1">
                        <span class="inline-block px-1.5 sm:px-2 py-0.5 rounded-full bg-brand-yellow text-brand-darkblue text-[9px] sm:text-[10px] font-extrabold mb-0.5 sm:mb-1 truncate max-w-full">${escapeHtml(tag)}</span>
                        <a href="#product/${p.id}" onclick="navigateToProduct('${p.id}', event)" class="block text-xs sm:text-sm font-bold truncate hover:underline">${escapeHtml(p.name)}</a>
                        <div class="flex items-center gap-1.5 sm:gap-2 mt-0.5">
                            <span class="text-xs sm:text-sm font-extrabold text-brand-yellow">${formatRupiah(p.price)}</span>
                            ${disc.hasDiscount ? `<span class="text-[10px] sm:text-[11px] text-blue-200 line-through">${formatRupiah(p.originalPrice)}</span>` : ''}
                        </div>
                    </div>
                    ${!staffMode ? `
                        <button type="button" onclick="addToCart('${p.id}', event)" class="w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-brand-yellow hover:bg-brand-yellowHover text-brand-darkblue flex items-center justify-center flex-shrink-0 shadow-sm transition active:scale-95" title="Tambah ke Keranjang">
                            <i class="fa-solid fa-cart-plus text-xs sm:text-sm"></i>
                        </button>
                    ` : ''}
                </div>
            `;
        }).join('');
    }
}

function initPromoCountdown() {
    const el = document.getElementById('promo-countdown-timer');
    if (!el) return;
    const tick = () => {
        const now = new Date();
        const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
        const diffSec = Math.max(0, Math.floor((endOfDay - now) / 1000));
        const h = String(Math.floor(diffSec / 3600)).padStart(2, '0');
        const m = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
        const s = String(diffSec % 60).padStart(2, '0');
        el.textContent = `${h} : ${m} : ${s}`;
    };
    tick();
    if (promoCountdownInterval) clearInterval(promoCountdownInterval);
    promoCountdownInterval = setInterval(tick, 1000);
}

function getSearchLikeScore(product, rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return 1;

    const name = String(product.name || '').toLowerCase();
    const detailTitle = String(product.detailTitle || '').toLowerCase();
    const category = String(product.category || '').toLowerCase();
    const combined = `${name} ${detailTitle} ${category}`;

    // SQL LIKE '%tok1%' AND LIKE '%tok2%' matching
    const tokens = q.split(/\s+/).filter(Boolean);
    const allTokensMatch = tokens.every(tok => combined.includes(tok));
    if (!allTokensMatch) return 0;

    let score = 0;

    // Prioritaskan kecocokan penuh (exact -> prefix -> word prefix -> substring LIKE %q%)
    if (name === q) {
        score += 1000;
    } else if (name.startsWith(q)) {
        score += 800;
    } else {
        const nameWords = name.split(/[\s\-/,()]+/);
        const nameIdx = name.indexOf(q);
        if (nameWords.some(w => w.startsWith(q))) {
            score += 600 - Math.min(Math.max(nameIdx, 0), 100);
        } else if (nameIdx !== -1) {
            score += 400 - Math.min(nameIdx, 100);
        }
    }

    const detailIdx = detailTitle.indexOf(q);
    if (detailIdx !== -1) {
        score += 200 - Math.min(detailIdx, 50);
    }

    const catIdx = category.indexOf(q);
    if (catIdx !== -1) {
        score += 100 - Math.min(catIdx, 30);
    }

    // Skor tambahan untuk kecocokan per kata (multi-kata)
    tokens.forEach(tok => {
        if (name.startsWith(tok)) score += 60;
        else if (name.includes(tok)) score += 35;
        else if (detailTitle.includes(tok)) score += 15;
        else if (category.includes(tok)) score += 10;
    });

    return score;
}

function getFilteredProducts() {
    const q = searchQuery.trim();
    const scored = [];

    for (let i = 0; i < PRODUCTS_CATALOG.length; i++) {
        const product = PRODUCTS_CATALOG[i];
        const matchesCategory = !activeCategory || product.category === activeCategory;
        if (!matchesCategory) continue;

        const matchesSpotlight =
            activeSpotlight === 'all' ||
            (activeSpotlight === 'bestseller' && isBestsellerProduct(product)) ||
            (activeSpotlight === 'promo' && getDiscountInfo(product).hasDiscount) ||
            (activeSpotlight === 'limited' && Number(product.stock) > 0 && Number(product.stock) < 120);
        if (!matchesSpotlight) continue;

        const score = getSearchLikeScore(product, q);
        if (q && score <= 0) continue;

        scored.push({ product, score, index: i });
    }

    if (activeSort === 'bestseller') {
        return scored
            .sort((a, b) => (getSoldNumber(b.product) - getSoldNumber(a.product)) || (b.score - a.score))
            .map(item => item.product);
    }
    if (activeSort === 'discount') {
        return scored
            .sort((a, b) => (getDiscountInfo(b.product).percent - getDiscountInfo(a.product).percent) || (b.score - a.score))
            .map(item => item.product);
    }
    if (activeSort === 'price-asc') {
        return scored
            .sort((a, b) => (Number(a.product.price) - Number(b.product.price)) || (b.score - a.score))
            .map(item => item.product);
    }
    if (activeSort === 'price-desc') {
        return scored
            .sort((a, b) => (Number(b.product.price) - Number(a.product.price)) || (b.score - a.score))
            .map(item => item.product);
    }
    if (q) {
        return scored
            .sort((a, b) => (b.score - a.score) || (getSoldNumber(b.product) - getSoldNumber(a.product)) || (a.index - b.index))
            .map(item => item.product);
    }
    return scored.map(item => item.product);
}

function renderProductGridSkeleton(count = 4) {
    const skeletonHtml = (cardClass) => Array.from({ length: count }).map(() => `
        <div class="${cardClass}bg-white rounded-xl sm:rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col">
            <div class="aspect-square skeleton-shimmer"></div>
            <div class="p-3 sm:p-4 space-y-2.5 sm:space-y-3">
                <div class="h-3 w-20 sm:w-24 rounded-full skeleton-shimmer"></div>
                <div class="h-4 w-full rounded-lg skeleton-shimmer"></div>
                <div class="h-5 sm:h-6 w-24 sm:w-28 rounded-lg skeleton-shimmer"></div>
                <div class="h-9 sm:h-10 w-full rounded-xl skeleton-shimmer mt-1 sm:mt-2"></div>
            </div>
        </div>
    `).join('');

    if (currentView === 'catalog') {
        const catGrid = document.getElementById('catalog-products-grid');
        if (catGrid) catGrid.innerHTML = skeletonHtml('');
        return;
    }

    const grid = document.getElementById('products-grid');
    if (!grid) return;
    grid.innerHTML = skeletonHtml('product-swipe-card ');
}

function renderEmptyStateHTML(forGrid = false) {
    const spanClass = forGrid ? 'col-span-2 md:col-span-3 lg:col-span-4' : 'col-span-2 lg:col-span-4 w-full';
    return `
        <div data-empty-state="true" class="${spanClass} bg-white rounded-2xl border border-gray-100 p-10 text-center shadow-sm">
            <div class="w-16 h-16 bg-brand-lightblue text-brand-blue rounded-2xl flex items-center justify-center text-2xl mx-auto mb-4">
                <i class="fa-solid fa-box-open"></i>
            </div>
            <h3 class="text-lg font-bold text-brand-darkblue mb-1">Produk Belum Tersedia</h3>
            <p class="text-sm text-gray-500 mb-5">Belum ada produk untuk filter atau pencarian saat ini.</p>
            <button type="button" onclick="resetFilters()" class="bg-brand-blue hover:bg-blue-700 text-white font-semibold px-6 py-2.5 rounded-xl transition shadow-sm">
                Tampilkan Semua Produk
            </button>
        </div>
    `;
}

function syncCardFavoriteUI(cardEl, productId) {
    const favBtn = cardEl ? cardEl.querySelector('.fav-toggle-btn') : null;
    if (!favBtn) return;
    const favActive = isFavorite(productId);
    favBtn.title = favActive ? 'Hapus dari Favorit' : 'Simpan ke Favorit';
    favBtn.classList.toggle('text-red-500', favActive);
    favBtn.classList.toggle('text-gray-400', !favActive);
    favBtn.classList.toggle('hover:text-red-500', !favActive);
    const icon = favBtn.querySelector('i');
    if (icon) {
        icon.classList.toggle('fa-solid', favActive);
        icon.classList.toggle('fa-regular', !favActive);
    }
}

function syncGridProductsInPlace(grid, filtered, forGrid = false, forceRebuild = false) {
    const existingCards = Array.from(grid.querySelectorAll('.product-card[data-product-id]'));

    // Initial render atau rebuild penuh (mis. setelah fetch API / login / logout)
    if (forceRebuild || existingCards.length === 0) {
        if (filtered.length === 0) {
            grid.innerHTML = renderEmptyStateHTML(forGrid);
            return;
        }
        grid.innerHTML = filtered
            .map((product, index) => buildProductCardHTML(product, index, forGrid, !forceRebuild))
            .join('');
        return;
    }

    const cardMap = new Map();
    existingCards.forEach(el => cardMap.set(el.dataset.productId, el));

    const matchIds = new Set(filtered.map(p => String(p.id)));
    const emptyNode = grid.querySelector('[data-empty-state="true"]');

    // Sembunyikan kartu yang tidak cocok tanpa menghapus <img> dari DOM (anti-kedip)
    existingCards.forEach(el => {
        if (!matchIds.has(el.dataset.productId)) {
            el.classList.add('hidden');
        }
    });

    if (filtered.length === 0) {
        if (!emptyNode) {
            grid.insertAdjacentHTML('beforeend', renderEmptyStateHTML(forGrid));
        }
        return;
    }

    if (emptyNode) {
        emptyNode.remove();
    }

    // Urutkan & tampilkan kartu yang cocok tanpa memicu ulang animasi fade-up
    let cursor = grid.firstElementChild;
    filtered.forEach((product, index) => {
        const pid = String(product.id);
        let cardEl = cardMap.get(pid);
        if (!cardEl) {
            const temp = document.createElement('div');
            temp.innerHTML = buildProductCardHTML(product, index, forGrid, true).trim();
            cardEl = temp.firstElementChild;
            cardMap.set(pid, cardEl);
        } else {
            cardEl.classList.remove('hidden', 'animate-fade-up');
            cardEl.style.animationDelay = '';
            syncCardFavoriteUI(cardEl, pid);
        }

        if (cardEl !== cursor) {
            grid.insertBefore(cardEl, cursor);
        } else {
            cursor = cursor ? cursor.nextElementSibling : null;
        }
    });
}

function renderProductGrid(forceRebuild = false) {
    const grid = document.getElementById('products-grid');
    const titleEl = document.getElementById('products-section-title');
    const subtitleEl = document.getElementById('products-section-subtitle');
    if (!grid) return;

    if (isLoadingProducts) {
        renderProductGridSkeleton(4);
        return;
    }

    if (productsLoadError && PRODUCTS_CATALOG.length === 0) {
        grid.innerHTML = `
            <div class="w-full bg-white rounded-2xl border border-red-100 p-8 sm:p-10 text-center shadow-sm">
                <div class="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center text-2xl mx-auto mb-4">
                    <i class="fa-solid fa-plug-circle-exclamation"></i>
                </div>
                <h3 class="text-lg font-bold text-brand-darkblue mb-1">Gagal Memuat Katalog dari Server</h3>
                <p class="text-xs sm:text-sm text-gray-500 mb-5 max-w-md mx-auto">${escapeHtml(productsLoadError)}. Pastikan backend Node.js berjalan di <code class="font-semibold text-brand-blue">http://localhost:5000</code>.</p>
                <button type="button" onclick="fetchProductsFromAPI(true)" class="bg-brand-blue hover:bg-blue-700 text-white font-semibold px-6 py-2.5 rounded-xl transition shadow-sm active:scale-95">
                    <i class="fa-solid fa-rotate-right mr-1.5"></i> Coba Lagi
                </button>
            </div>
        `;
        return;
    }

    const filtered = getFilteredProducts();

    if (titleEl && subtitleEl) {
        if (activeCategory && searchQuery.trim()) {
            titleEl.textContent = `${activeCategory} — "${searchQuery.trim()}"`;
            subtitleEl.textContent = `Menampilkan ${filtered.length} produk yang cocok.`;
        } else if (activeCategory) {
            titleEl.textContent = activeCategory;
            subtitleEl.textContent = `Menampilkan ${filtered.length} produk dalam kategori ${activeCategory}.`;
        } else if (searchQuery.trim()) {
            titleEl.textContent = `Hasil Pencarian "${searchQuery.trim()}"`;
            subtitleEl.textContent = `Ditemukan ${filtered.length} produk yang sesuai.`;
        } else if (activeSpotlight === 'bestseller') {
            titleEl.textContent = 'Produk Terlaris Five Mart';
            subtitleEl.textContent = `Menampilkan ${filtered.length} produk paling favorit dibeli pelanggan.`;
        } else if (activeSpotlight === 'promo') {
            titleEl.textContent = 'Sedang Potongan Harga';
            subtitleEl.textContent = `Hemat lebih banyak dengan ${filtered.length} produk promo aktif hari ini.`;
        } else if (activeSpotlight === 'limited') {
            titleEl.textContent = 'Stok Terbatas — Buruan Check Out';
            subtitleEl.textContent = `Menampilkan ${filtered.length} produk dengan sisa stok menipis.`;
        } else {
            titleEl.textContent = 'Rekomendasi Untukmu';
            subtitleEl.textContent = 'Produk terbaik dengan harga spesial hari ini.';
        }
    }

    updateCategoryPillsUI();
    updateSpotlightPillsUI();

    syncGridProductsInPlace(grid, filtered, false, forceRebuild);
}

function buildProductCardHTML(product, index, forGrid = false, skipAnimation = false) {
        const disc = getDiscountInfo(product);
        const badgeHtml = product.cardBadge
            ? `<div class="absolute top-2 left-2 sm:top-3 sm:left-3 ${product.cardBadge.className} text-[10px] sm:text-xs font-bold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-md shadow">${escapeHtml(product.cardBadge.text)}</div>`
            : disc.hasDiscount
            ? `<div class="absolute top-2 left-2 sm:top-3 sm:left-3 bg-brand-yellow text-brand-darkblue text-[10px] sm:text-xs font-bold px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-md shadow">-${disc.percent}%</div>`
            : '';

        const showStrike = product.originalPrice && product.showOriginalOnCard !== false;
        const originalPriceHtml = showStrike
            ? `<span class="text-[10px] sm:text-xs text-gray-400 line-through whitespace-nowrap">${formatRupiah(product.originalPrice)}</span>`
            : '';
        const savingsChipHtml = disc.hasDiscount
            ? `<span class="inline-block px-1.5 sm:px-2 py-0.5 rounded-md bg-red-50 text-red-600 text-[9px] sm:text-[10px] font-bold leading-none">Hemat ${formatRupiah(disc.savings)}</span>`
            : '';

        const outOfStock = Number(product.stock) <= 0;
        const favActive = isFavorite(product.id);
        const staffMode = isStaffSession();
        const cardSwipeClass = forGrid ? '' : 'product-swipe-card ';
        const animClass = skipAnimation ? '' : ' animate-fade-up';
        const animStyle = skipAnimation ? '' : ` style="animation-delay: ${Math.min(index, 12) * 35}ms"`;

        return `
            <div data-product-id="${escapeHtml(product.id)}" class="${cardSwipeClass}bg-white rounded-xl sm:rounded-2xl shadow-sm border border-gray-100 overflow-hidden hover:shadow-xl hover:-translate-y-1.5 transition-all duration-300 group flex flex-col product-card${animClass} relative"${animStyle}>
                ${!staffMode ? `
                <button type="button" onclick="toggleFavorite('${product.id}', event)" aria-label="Simpan ke Favorit" title="${favActive ? 'Hapus dari Favorit' : 'Simpan ke Favorit'}" class="fav-toggle-btn absolute top-2 right-2 sm:top-3 sm:right-3 w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-white/95 hover:bg-white shadow-md border border-gray-200/80 flex items-center justify-center transition-all hover:scale-110 active:scale-90 z-20 cursor-pointer ${favActive ? 'text-red-500' : 'text-gray-400 hover:text-red-500'}">
                    <i class="${favActive ? 'fa-solid' : 'fa-regular'} fa-heart text-xs sm:text-base pointer-events-none"></i>
                </button>` : ''}
                <a href="#product/${product.id}" onclick="navigateToProduct('${product.id}', event)" class="block cursor-pointer flex flex-col relative z-10">
                    <div class="relative overflow-hidden aspect-square bg-gray-50 p-2.5 sm:p-4 product-img-stage">
                        <img src="${normalizeImagePath(product.image)}" alt="${escapeHtml(product.name)}" class="w-full h-full object-contain group-hover:scale-110 transition-transform duration-500">
                        ${badgeHtml}
                    </div>
                    <div class="p-2.5 sm:p-4 pb-1.5 sm:pb-2 flex flex-col">
                        <p class="text-[10px] sm:text-xs text-gray-400 mb-0.5 sm:mb-1 truncate">${escapeHtml(product.category)}</p>
                        <h3 class="text-xs sm:text-sm font-semibold text-gray-900 mb-1 sm:mb-1.5 line-clamp-2 min-h-[2rem] sm:min-h-[2.5rem] group-hover:text-brand-blue transition-colors leading-snug">${escapeHtml(product.name)}</h3>
                        <div class="flex items-center gap-1 text-[10px] sm:text-[11px] text-gray-500">
                            <i class="fa-solid fa-star text-brand-yellow text-[9px] sm:text-[10px]"></i>
                            <span class="font-bold text-gray-700">${Number(product.rating || 5).toFixed(1)}</span>
                            <span>&bull;</span>
                            <span class="truncate">${escapeHtml(product.soldText || 'Terjual 50+')}</span>
                        </div>
                    </div>
                </a>
                <div class="px-2.5 pb-2.5 sm:px-4 sm:pb-4 pt-1 relative z-10 mt-auto flex flex-col">
                    <div class="mb-2.5 sm:mb-3.5">
                        <div class="flex items-baseline flex-wrap gap-x-1.5 gap-y-0 min-h-[1.35rem] sm:min-h-[1.75rem]">
                            <span class="text-sm sm:text-lg font-bold text-brand-blue whitespace-nowrap">${formatRupiah(product.price)}</span>
                            ${originalPriceHtml}
                        </div>
                        <div class="h-[1.25rem] mt-1 flex items-center">
                            ${savingsChipHtml}
                        </div>
                    </div>
                    ${staffMode ? `
                    <a href="/admin#dashboard/products" class="w-full bg-brand-lightblue hover:bg-brand-blue text-brand-blue hover:text-white font-semibold py-2 px-2.5 sm:py-2.5 sm:px-3 rounded-lg sm:rounded-xl transition-all duration-200 flex justify-center items-center gap-1.5 sm:gap-2 active:scale-95 shadow-sm text-[11px] sm:text-sm">
                        <i class="fa-solid fa-sliders"></i>
                        <span>Kelola</span>
                    </a>` : `
                    <button type="button" onclick="addToCart('${product.id}', event)" ${outOfStock ? 'disabled' : ''} class="w-full bg-brand-lightblue hover:bg-brand-blue text-brand-blue hover:text-white disabled:opacity-50 disabled:cursor-not-allowed font-semibold py-2 px-2.5 sm:py-2.5 sm:px-3 rounded-lg sm:rounded-xl transition-all duration-200 flex justify-center items-center gap-1.5 sm:gap-2 active:scale-95 shadow-sm text-xs sm:text-sm">
                        <svg class="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"></path></svg>
                        <span class="sm:hidden">${outOfStock ? 'Habis' : 'Tambah'}</span>
                        <span class="hidden sm:inline">${outOfStock ? 'Stok Habis' : 'Tambah ke Keranjang'}</span>
                    </button>`}
                </div>
            </div>
        `;
}

function renderCatalogGrid(forceRebuild = false) {
    const grid = document.getElementById('catalog-products-grid');
    const titleEl = document.getElementById('catalog-section-title');
    const subtitleEl = document.getElementById('catalog-section-subtitle');
    const resetBtn = document.getElementById('catalog-reset-btn');
    const catSort = document.getElementById('catalog-sort-select');
    if (!grid) return;

    if (catSort && catSort.value !== activeSort) catSort.value = activeSort;
    const hasActiveFilter = Boolean(activeCategory || searchQuery.trim() || activeSpotlight !== 'all' || activeSort !== 'default');
    if (resetBtn) resetBtn.classList.toggle('hidden', !hasActiveFilter);

    updateCategoryPillsUI();
    updateSpotlightPillsUI();

    if (isLoadingProducts) {
        renderProductGridSkeleton(8);
        return;
    }

    if (productsLoadError && PRODUCTS_CATALOG.length === 0) {
        grid.innerHTML = `
            <div class="col-span-2 md:col-span-3 lg:col-span-4 bg-white rounded-2xl border border-red-100 p-8 sm:p-10 text-center shadow-sm">
                <div class="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center text-2xl mx-auto mb-4">
                    <i class="fa-solid fa-plug-circle-exclamation"></i>
                </div>
                <h3 class="text-lg font-bold text-brand-darkblue mb-1">Gagal Memuat Katalog dari Server</h3>
                <p class="text-xs sm:text-sm text-gray-500 mb-5 max-w-md mx-auto">${escapeHtml(productsLoadError)}. Pastikan backend Node.js berjalan di <code class="font-semibold text-brand-blue">http://localhost:5000</code>.</p>
                <button type="button" onclick="fetchProductsFromAPI(true)" class="bg-brand-blue hover:bg-blue-700 text-white font-semibold px-6 py-2.5 rounded-xl transition shadow-sm active:scale-95">
                    <i class="fa-solid fa-rotate-right mr-1.5"></i> Coba Lagi
                </button>
            </div>
        `;
        return;
    }

    const filtered = getFilteredProducts();
    if (titleEl && subtitleEl) {
        if (activeCategory && searchQuery.trim()) {
            titleEl.textContent = `${activeCategory} — "${searchQuery.trim()}"`;
        } else if (activeCategory) {
            titleEl.textContent = `Katalog ${activeCategory}`;
        } else if (searchQuery.trim()) {
            titleEl.textContent = `Hasil Pencarian "${searchQuery.trim()}"`;
        } else if (activeSpotlight === 'bestseller') {
            titleEl.textContent = 'Produk Terlaris';
        } else if (activeSpotlight === 'promo') {
            titleEl.textContent = 'Produk Potongan Harga';
        } else if (activeSpotlight === 'limited') {
            titleEl.textContent = 'Stok Terbatas';
        } else {
            titleEl.textContent = 'Katalog Semua Produk';
        }
        subtitleEl.textContent = `Menampilkan ${filtered.length} produk dari total ${PRODUCTS_CATALOG.length} produk Five Mart.`;
    }

    syncGridProductsInPlace(grid, filtered, true, forceRebuild);
}

function updateCategoryPillsUI() {
    const pills = document.querySelectorAll('.category-pill');
    pills.forEach(pill => {
        const isActive = pill.dataset.category === activeCategory;
        const label = pill.querySelector('span');
        if (isActive) {
            pill.classList.add('border-red-500', 'bg-red-50', 'shadow-md');
            pill.classList.remove('border-gray-100', 'bg-white');
            if (label) {
                label.classList.add('text-red-500');
                label.classList.remove('text-gray-600');
            }
        } else {
            pill.classList.remove('border-red-500', 'bg-red-50', 'shadow-md');
            pill.classList.add('border-gray-100', 'bg-white');
            if (label) {
                label.classList.remove('text-red-500');
                label.classList.add('text-gray-600');
            }
        }
    });

    const railBtns = document.querySelectorAll('.category-rail-btn');
    railBtns.forEach(btn => {
        const cat = btn.dataset.category;
        const isAll = cat === 'all';
        const isActive = isAll ? !activeCategory : cat === activeCategory;

        if (isAll) {
            btn.classList.toggle('bg-brand-blue', isActive);
            btn.classList.toggle('text-white', isActive);
            btn.classList.toggle('shadow-md', isActive);
            btn.classList.toggle('shadow-blue-500/30', isActive);
            btn.classList.toggle('text-gray-400', !isActive);
            btn.classList.toggle('hover:text-brand-blue', !isActive);
            btn.classList.toggle('hover:bg-brand-lightblue', !isActive);
        } else {
            btn.classList.toggle('bg-red-500', isActive);
            btn.classList.toggle('text-white', isActive);
            btn.classList.toggle('shadow-md', isActive);
            btn.classList.toggle('shadow-red-500/30', isActive);
            btn.classList.toggle('text-red-500', !isActive);
            btn.classList.toggle('hover:bg-red-50', !isActive);
        }
    });
}

function toggleCategoryFilter(category) {
    if (category === 'all') {
        activeCategory = null;
    } else {
        activeCategory = activeCategory === category ? null : category;
    }
    renderProductGrid();
    if (currentView === 'catalog') renderCatalogGrid();
}

function filterByCategoryFromDetail(category) {
    activeCategory = category;
    navigateToCatalog();
}

function scrollCategories(offset) {
    const container = document.getElementById('category-scroll-container');
    if (container) {
        container.scrollBy({ left: offset, behavior: 'smooth' });
    }
}

function handleSearchInput(value, source) {
    searchQuery = value;
    const otherInput = document.getElementById(
        source === 'desktop' ? 'search-input-mobile' : 'search-input-desktop'
    );
    if (otherInput && otherInput.value !== value) {
        otherInput.value = value;
    }

    if (currentView === 'home') {
        renderProductGrid();
    } else if (currentView === 'catalog') {
        renderCatalogGrid();
    }
}

function handleSearchSubmit(event, source) {
    event.preventDefault();
    const input = document.getElementById(
        source === 'desktop' ? 'search-input-desktop' : 'search-input-mobile'
    );
    if (input) {
        handleSearchInput(input.value, source);
    }
    if (currentView === 'product') {
        navigateToCatalog();
    } else if (currentView === 'home') {
        scrollToProducts();
    }
}

function resetFilters(shouldScroll = false) {
    activeCategory = null;
    activeSpotlight = 'all';
    activeSort = 'default';
    searchQuery = '';
    const desktopInput = document.getElementById('search-input-desktop');
    const mobileInput = document.getElementById('search-input-mobile');
    const sortSel = document.getElementById('product-sort-select');
    const catSortSel = document.getElementById('catalog-sort-select');
    if (desktopInput) desktopInput.value = '';
    if (mobileInput) mobileInput.value = '';
    if (sortSel) sortSel.value = 'default';
    if (catSortSel) catSortSel.value = 'default';
    renderProductGrid();
    if (currentView === 'catalog') renderCatalogGrid();
    if (shouldScroll) scrollToProducts();
}

// ==================== PRODUCT DETAIL VIEW ====================

async function loadAndRenderProductDetail(productId) {
    const skeletonEl = document.getElementById('detail-skeleton');
    const cardEl = document.getElementById('detail-card-content');

    if (skeletonEl && cardEl) {
        skeletonEl.classList.remove('hidden');
        cardEl.classList.add('hidden');
    }

    const product = await fetchSingleProductFromAPI(productId);
    if (!product) {
        if (skeletonEl) skeletonEl.classList.add('hidden');
        showToast('Produk tidak ditemukan di database.', 'Info Produk');
        navigateToHome();
        return;
    }

    renderProductDetail(product);
    document.title = `${product.name} - Five Mart`;

    if (skeletonEl && cardEl) {
        skeletonEl.classList.add('hidden');
        cardEl.classList.remove('hidden');
    }
}

function renderProductDetail(product) {
    const breadcrumbCat = document.getElementById('detail-breadcrumb-category');
    const breadcrumbName = document.getElementById('detail-breadcrumb-name');
    const badgeEl = document.getElementById('detail-badge');
    const imageEl = document.getElementById('detail-image');
    const categoryEl = document.getElementById('detail-category');
    const titleEl = document.getElementById('detail-title');
    const starsEl = document.getElementById('detail-stars');
    const reviewsEl = document.getElementById('detail-reviews');
    const soldEl = document.getElementById('detail-sold');
    const origPriceEl = document.getElementById('detail-original-price');
    const priceEl = document.getElementById('detail-price');
    const savingsEl = document.getElementById('detail-savings-pill');
    const descEl = document.getElementById('detail-description');
    const qtyInput = document.getElementById('detail-qty-input');
    const stockEl = document.getElementById('detail-stock');
    const addBtn = document.getElementById('detail-add-cart-btn');
    const buyNowBtn = document.getElementById('detail-buy-now-btn');

    if (breadcrumbCat) {
        breadcrumbCat.textContent = product.category;
        breadcrumbCat.onclick = () => filterByCategoryFromDetail(product.category);
    }
    if (breadcrumbName) breadcrumbName.textContent = product.name;

    if (badgeEl) {
        if (product.detailBadge) {
            badgeEl.textContent = product.detailBadge.text;
            badgeEl.className = `absolute top-4 left-4 text-xs sm:text-sm font-bold px-3 py-1.5 rounded-lg shadow-sm ${product.detailBadge.className}`;
        } else {
            badgeEl.className = 'hidden';
        }
    }

    if (imageEl) {
        imageEl.src = normalizeImagePath(product.image);
        imageEl.alt = product.name;
    }
    if (categoryEl) categoryEl.textContent = product.category;
    if (titleEl) titleEl.textContent = product.detailTitle || product.name;
    if (starsEl) starsEl.innerHTML = renderRatingStars(product.rating || 5);
    if (reviewsEl) reviewsEl.textContent = `Lihat ${product.reviewsCount || 0} Ulasan`;
    if (soldEl) soldEl.textContent = product.soldText || 'Terjual 100+';

    if (origPriceEl) {
        if (product.originalPrice) {
            origPriceEl.textContent = formatRupiah(product.originalPrice);
            origPriceEl.classList.remove('hidden');
        } else {
            origPriceEl.classList.add('hidden');
        }
    }

    if (priceEl) priceEl.textContent = formatRupiah(product.price);

    if (savingsEl) {
        if (product.savingsText) {
            savingsEl.textContent = product.savingsText;
            savingsEl.classList.remove('hidden');
        } else {
            savingsEl.classList.add('hidden');
        }
    }

    if (descEl) descEl.textContent = product.description;
    if (qtyInput) qtyInput.value = detailQty;
    if (stockEl) stockEl.textContent = product.stock;

    const outOfStock = Number(product.stock) <= 0;
    const staffMode = isStaffSession();
    const detailChatBtn = document.getElementById('detail-chat-admin-btn');
    const detailFavBtn = document.getElementById('detail-fav-btn');
    const actionsWrapper = document.getElementById('detail-actions-wrapper');
    const qtyRow = document.getElementById('detail-qty-row');
    const buttonsRow = document.getElementById('detail-buttons-row');

    if (actionsWrapper) {
        actionsWrapper.classList.toggle('flex', staffMode);
        actionsWrapper.classList.toggle('items-center', staffMode);
        actionsWrapper.classList.toggle('justify-between', staffMode);
        actionsWrapper.classList.toggle('gap-2', staffMode);
        actionsWrapper.classList.toggle('sm:block', staffMode);
    }
    if (qtyRow) {
        qtyRow.classList.toggle('mb-0', staffMode);
        qtyRow.classList.toggle('mb-3.5', !staffMode);
    }
    if (buttonsRow) {
        const mobileFixedClasses = ['fixed', 'bottom-0', 'left-0', 'right-0', 'z-30', 'bg-white', 'border-t', 'border-gray-200', 'px-4', 'py-2.5', 'shadow-[0_-4px_20px_rgba(0,0,0,0.08)]'];
        mobileFixedClasses.forEach(cls => buttonsRow.classList.toggle(cls, !staffMode));
    }

    if (addBtn) {
        if (staffMode) {
            addBtn.disabled = false;
            addBtn.title = 'Kelola Produk di Dashboard';
            addBtn.setAttribute('aria-label', 'Kelola Produk di Dashboard');
            addBtn.innerHTML = '<i class="fa-solid fa-sliders text-lg"></i><span class="hidden sm:inline">Kelola Produk di Dashboard</span>';
            addBtn.onclick = () => { window.location.href = '/admin#dashboard/products'; };
        } else {
            addBtn.disabled = outOfStock;
            addBtn.title = 'Masukkan Keranjang';
            addBtn.setAttribute('aria-label', 'Masukkan Keranjang');
            addBtn.innerHTML = '<i class="fa-solid fa-cart-plus text-lg"></i><span class="hidden sm:inline">Masukkan Keranjang</span>';
            addBtn.onclick = (e) => addToCart(product.id, e, detailQty);
        }
    }
    if (buyNowBtn) {
        buyNowBtn.classList.toggle('hidden', staffMode);
        buyNowBtn.disabled = outOfStock;
        buyNowBtn.onclick = (e) => addToCart(product.id, e, detailQty, true);
    }
    if (detailFavBtn) detailFavBtn.classList.toggle('hidden', staffMode);
    if (detailChatBtn) detailChatBtn.classList.toggle('hidden', staffMode);
    if (!staffMode) syncDetailFavoriteBtn(product.id);
    loadProductReviews(product);
}

let selectedReviewRating = 5;

function setReviewRating(stars) {
    selectedReviewRating = Math.max(1, Math.min(5, Number(stars) || 5));
    const btns = document.querySelectorAll('#review-rating-stars button');
    btns.forEach(btn => {
        const val = Number(btn.dataset.star);
        const icon = btn.querySelector('i');
        if (val <= selectedReviewRating) {
            btn.classList.add('text-brand-yellow');
            btn.classList.remove('text-gray-300');
            if (icon) icon.className = 'fa-solid fa-star';
        } else {
            btn.classList.remove('text-brand-yellow');
            btn.classList.add('text-gray-300');
            if (icon) icon.className = 'fa-regular fa-star';
        }
    });
}

function scrollToProductReviews() {
    const sec = document.getElementById('product-reviews-section');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function getLocalReviews(productId) {
    return loadStorage(`fivemart_reviews_${productId}`, []);
}

function saveLocalReviews(productId, list) {
    saveStorage(`fivemart_reviews_${productId}`, list);
}

function getPurchasedStorageKey() {
    const uid = currentSessionUser?.id || currentSessionUser?.username || 'guest';
    return `fivemart_received_products_${uid}`;
}

function getPurchasedProductsLocally() {
    const list = loadStorage(getPurchasedStorageKey(), []);
    return Array.isArray(list) ? list : [];
}

function hasPurchasedLocally(product) {
    if (!product) return false;
    const list = getPurchasedProductsLocally();
    return list.includes(product.id) || (product.db_id && list.includes(product.db_id)) || (product.slug && list.includes(product.slug));
}

function recordPurchasedProducts() {
    // Ulasan hanya dibuka setelah pembeli mengonfirmasi "Pesanan Diterima" di halaman Profil.
}

function getReviewedStorageKey() {
    const uid = currentSessionUser?.id || currentSessionUser?.username || 'guest';
    return `fivemart_reviewed_products_${uid}`;
}

function hasReviewedLocally(product) {
    if (!product) return false;
    const list = loadStorage(getReviewedStorageKey(), []);
    if (!Array.isArray(list)) return false;
    return list.includes(product.id) || (product.db_id && list.includes(product.db_id)) || (product.slug && list.includes(product.slug));
}

function markProductReviewedLocally(product) {
    if (!product) return;
    const list = loadStorage(getReviewedStorageKey(), []);
    const arr = Array.isArray(list) ? list : [];
    [product.id, product.db_id, product.slug].filter(Boolean).forEach(k => {
        if (!arr.includes(k)) arr.push(k);
    });
    saveStorage(getReviewedStorageKey(), arr);
}

let currentProductCanReview = false;

async function loadProductReviews(product) {
    const nameInput = document.getElementById('review-name-input');
    if (nameInput && currentSessionUser && !nameInput.value.trim()) {
        nameInput.value = currentSessionUser.name || currentSessionUser.username || '';
    }
    setReviewRating(5);

    let reviews = [];
    let hasPurchasedFromDb = false;
    const token = getAuthToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};

    try {
        const res = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(product.id)}/reviews`, { headers });
        const data = await res.json();
        if (res.ok && data.success) {
            hasPurchasedFromDb = Boolean(data.hasPurchased);
            if (!data.tableMissing) {
                reviews = Array.isArray(data.reviews) ? data.reviews : [];
            } else {
                reviews = getLocalReviews(product.id);
            }
        } else {
            reviews = getLocalReviews(product.id);
        }
    } catch (e) {
        reviews = getLocalReviews(product.id);
    }

    const activeUserName = (currentSessionUser?.name || currentSessionUser?.username || '').trim().toLowerCase();
    const alreadyReviewed = hasReviewedLocally(product) || (
        Boolean(activeUserName) &&
        reviews.some(r => String(r.reviewer_name || '').trim().toLowerCase() === activeUserName)
    );
    currentProductCanReview = Boolean(hasPurchasedFromDb || hasPurchasedLocally(product)) && !alreadyReviewed;

    const reviewForm = document.getElementById('review-form');
    const lockedNotice = document.getElementById('review-locked-notice');
    const reviewsListEl = document.getElementById('reviews-list');
    if (reviewForm) {
        reviewForm.classList.toggle('hidden', !currentProductCanReview);
    }
    if (lockedNotice) {
        lockedNotice.classList.add('hidden');
    }
    if (reviewsListEl) {
        reviewsListEl.className = currentProductCanReview
            ? 'lg:col-span-7 space-y-3.5'
            : 'lg:col-span-12 space-y-3.5';
    }

    const count = reviews.length;
    const avg = count > 0
        ? Number((reviews.reduce((sum, r) => sum + Number(r.rating || 5), 0) / count).toFixed(1))
        : 0;

    renderReviewsSection(reviews, avg, count);
}

function renderReviewsSection(reviews, averageRating, count) {
    const detailStars = document.getElementById('detail-stars');
    const detailReviewsLink = document.getElementById('detail-reviews');
    const avgBadge = document.getElementById('reviews-avg-badge');
    const summaryStars = document.getElementById('reviews-summary-stars');
    const countText = document.getElementById('reviews-count-text');
    const listEl = document.getElementById('reviews-list');

    if (detailStars) detailStars.innerHTML = renderRatingStars(count > 0 ? averageRating : 0);
    if (detailReviewsLink) {
        detailReviewsLink.textContent = count > 0 ? `Lihat ${count} Ulasan` : 'Belum ada ulasan (Tulis ulasan)';
    }
    if (avgBadge) avgBadge.textContent = count > 0 ? averageRating.toFixed(1) : '0.0';
    if (summaryStars) summaryStars.innerHTML = renderRatingStars(count > 0 ? averageRating : 0);
    if (countText) {
        countText.textContent = count > 0
            ? `Menampilkan ${count} ulasan terbaru dari pembeli`
            : 'Belum ada ulasan untuk produk ini. Jadilah yang pertama mengulas!';
    }

    if (!listEl) return;
    if (count === 0) {
        listEl.innerHTML = `
            <div class="border border-dashed border-gray-200 rounded-2xl p-8 text-center">
                <div class="w-12 h-12 rounded-full bg-brand-lightblue text-brand-blue flex items-center justify-center mx-auto mb-3">
                    <i class="fa-regular fa-comment-dots text-lg"></i>
                </div>
                <p class="font-semibold text-sm text-brand-darkblue mb-1">Belum ada ulasan</p>
                <p class="text-xs text-gray-400">Ulasan yang Anda kirim akan langsung tampil di sini.</p>
            </div>
        `;
        return;
    }

    listEl.innerHTML = reviews.map(rev => {
        const dateStr = rev.created_at
            ? new Date(rev.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
            : 'Baru saja';
        const revName = rev.reviewer_name || 'Pembeli Five Mart';
        const initial = escapeHtml(revName.charAt(0).toUpperCase());
        let revAvatar = rev.reviewer_avatar || '';
        if (!revAvatar && currentSessionUser && revName.trim().toLowerCase() === (currentSessionUser.name || currentSessionUser.username || '').trim().toLowerCase()) {
            revAvatar = getSavedUserAvatar(currentSessionUser);
        }
        if (!revAvatar) {
            try {
                revAvatar = localStorage.getItem(`fivemart_avatar_name_${revName.trim().toLowerCase()}`) || '';
            } catch (e) {}
        }
        return `
            <article class="p-4 rounded-2xl border border-gray-100 bg-white shadow-sm">
                <div class="flex items-start justify-between gap-3 mb-2">
                    <div class="flex items-center gap-2.5">
                        <div class="w-9 h-9 rounded-full bg-brand-lightblue text-brand-blue font-bold text-xs flex items-center justify-center flex-shrink-0 overflow-hidden">
                            ${revAvatar ? `<img src="${revAvatar}" alt="${escapeHtml(revName)}" class="w-full h-full object-cover">` : initial}
                        </div>
                        <div>
                            <p class="text-sm font-bold text-brand-darkblue leading-tight">${escapeHtml(revName)}</p>
                            <p class="text-[11px] text-gray-400">${dateStr}</p>
                        </div>
                    </div>
                    <div class="flex text-brand-yellow text-xs">${renderRatingStars(rev.rating || 5)}</div>
                </div>
                <p class="text-sm text-gray-600 leading-relaxed">${escapeHtml(rev.comment || '')}</p>
            </article>
        `;
    }).join('');
}

async function submitProductReview(event) {
    event.preventDefault();
    if (!currentProductId) return;

    const product = findProduct(currentProductId);
    if (!currentProductCanReview && !hasPurchasedLocally(product)) {
        showToast('Anda harus membeli produk ini terlebih dahulu sebelum menulis ulasan.', 'Ulasan Dibatasi');
        return;
    }

    const nameEl = document.getElementById('review-name-input');
    const commentEl = document.getElementById('review-comment-input');
    const submitBtn = document.getElementById('review-submit-btn');
    const reviewerName = (nameEl ? nameEl.value : '').trim() || 'Pembeli Five Mart';
    const comment = (commentEl ? commentEl.value : '').trim();
    if (!comment) return;

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Mengirim...';
    }

    try {
        const token = getAuthToken();
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(currentProductId)}/reviews`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                reviewer_name: reviewerName,
                rating: selectedReviewRating,
                comment,
                purchased_verified: hasPurchasedLocally(product)
            })
        });
        const data = await res.json();

        if (!res.ok) {
            if (res.status === 403) {
                throw new Error(data.message || 'Hanya pembeli produk ini yang dapat menulis ulasan.');
            }
            if (data.tableMissing) {
                const localList = getLocalReviews(currentProductId);
                localList.unshift({
                    id: `local-${Date.now()}`,
                    reviewer_name: reviewerName,
                    rating: selectedReviewRating,
                    comment,
                    created_at: new Date().toISOString()
                });
                saveLocalReviews(currentProductId, localList);
            } else {
                throw new Error(data.message || 'Gagal mengirim ulasan.');
            }
        }

        if (commentEl) commentEl.value = '';
        markProductReviewedLocally(product);
        if (product) await loadProductReviews(product);
        showToast('Terima kasih! Ulasan Anda berhasil ditambahkan.', 'Ulasan Terkirim');
    } catch (e) {
        showToast(e.message || 'Gagal mengirim ulasan.', 'Ulasan Gagal');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Kirim Ulasan';
        }
    }
}

function syncDetailFavoriteBtn(productId) {
    const favBtn = document.getElementById('detail-fav-btn');
    if (!favBtn) return;
    const active = isFavorite(productId);
    favBtn.onclick = (e) => toggleFavorite(productId, e);
    favBtn.title = active ? 'Hapus dari Favorit' : 'Simpan ke Favorit';
    favBtn.className = active
        ? 'w-12 h-12 sm:w-14 sm:h-auto sm:self-stretch flex-shrink-0 bg-red-50 border-2 border-red-400 text-red-500 rounded-xl transition-all flex items-center justify-center active:scale-95'
        : 'w-12 h-12 sm:w-14 sm:h-auto sm:self-stretch flex-shrink-0 bg-white border-2 border-gray-200 hover:border-red-300 text-gray-400 hover:text-red-500 rounded-xl transition-all flex items-center justify-center active:scale-95';
    favBtn.innerHTML = `<i class="${active ? 'fa-solid' : 'fa-regular'} fa-heart text-xl pointer-events-none"></i>`;
}

function changeDetailQty(delta) {
    const product = findProduct(currentProductId);
    const maxStock = product ? Math.max(1, product.stock) : 99;
    detailQty = Math.max(1, Math.min(maxStock, detailQty + delta));
    const qtyInput = document.getElementById('detail-qty-input');
    if (qtyInput) qtyInput.value = detailQty;
}

// ==================== CART MANAGEMENT ====================

function initCart() {
    if (isStaffSession() || !isLoggedIn()) {
        cart = [];
        updateCartUI();
        return;
    }
    const storedCart = loadStorage(getCartStorageKey(), []);
    cart = Array.isArray(storedCart)
        ? storedCart.map(item => ({
            ...item,
            image: normalizeImagePath(item.image, item.id)
        }))
        : [];
    updateCartUI();
}

function saveCart() {
    if (isStaffSession() || !isLoggedIn()) return;
    saveStorage(getCartStorageKey(), cart);
}

function getTotalItemCount() {
    return cart.reduce((total, item) => total + item.qty, 0);
}

function getTotalPrice() {
    return cart.reduce((total, item) => total + (item.price * item.qty), 0);
}

function getVisibleHeaderTarget(preferredId) {
    const preferred = document.getElementById(preferredId);
    if (preferred && preferred.offsetParent !== null) {
        return preferred;
    }
    const authBtn = document.getElementById('header-auth-btn');
    if (authBtn && authBtn.offsetParent !== null) {
        return authBtn;
    }
    return preferred || authBtn || null;
}

function replayAnimClass(el, className, duration = 600) {
    if (!el) return;
    el.classList.remove(className);
    void el.offsetWidth;
    el.classList.add(className);
    setTimeout(() => el.classList.remove(className), duration);
}

function triggerFlyToCartAnimation(sourceImg, clickedBtn) {
    if (clickedBtn) {
        replayAnimClass(clickedBtn, 'animate-btn-pop', 360);
    }
    const targetBtn = getVisibleHeaderTarget('cart-btn');
    if (!targetBtn || !sourceImg) return;

    const imgRect = sourceImg.getBoundingClientRect();
    const cartRect = targetBtn.getBoundingClientRect();

    const flyingEl = document.createElement('img');
    flyingEl.src = sourceImg.src;
    flyingEl.alt = 'Flying Item';
    flyingEl.className = 'flying-product-img';

    flyingEl.style.top = `${imgRect.top}px`;
    flyingEl.style.left = `${imgRect.left}px`;
    flyingEl.style.width = `${imgRect.width}px`;
    flyingEl.style.height = `${imgRect.height}px`;

    document.body.appendChild(flyingEl);

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            const targetX = cartRect.left + (cartRect.width / 2) - 18;
            const targetY = cartRect.top + (cartRect.height / 2) - 18;

            flyingEl.style.top = `${targetY}px`;
            flyingEl.style.left = `${targetX}px`;
            flyingEl.style.width = '36px';
            flyingEl.style.height = '36px';
            flyingEl.style.opacity = '0.35';
            flyingEl.style.transform = 'scale(0.2) rotate(360deg)';
        });
    });

    setTimeout(() => {
        flyingEl.remove();

        replayAnimClass(targetBtn, 'animate-cart-bounce', 600);

        const counterElement = document.getElementById('cart-count');
        if (counterElement) {
            counterElement.classList.add('scale-150');
            setTimeout(() => {
                counterElement.classList.remove('scale-150');
            }, 250);
        }
    }, 750);
}

function triggerFlyToFavAnimation(sourceBtn, added) {
    if (!sourceBtn) return;
    if (added) {
        replayAnimClass(sourceBtn, 'animate-heart-pop', 500);
    } else {
        replayAnimClass(sourceBtn, 'animate-btn-pop', 350);
        return;
    }

    const targetBtn = getVisibleHeaderTarget('header-fav-btn');
    if (!targetBtn) return;

    const srcRect = sourceBtn.getBoundingClientRect();
    const targetRect = targetBtn.getBoundingClientRect();

    const flyingHeart = document.createElement('i');
    flyingHeart.className = 'fa-solid fa-heart flying-heart-icon';
    flyingHeart.style.top = `${srcRect.top + (srcRect.height / 2) - 10}px`;
    flyingHeart.style.left = `${srcRect.left + (srcRect.width / 2) - 10}px`;
    flyingHeart.style.opacity = '1';
    flyingHeart.style.transform = 'scale(1.1)';
    document.body.appendChild(flyingHeart);

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            flyingHeart.style.top = `${targetRect.top + (targetRect.height / 2) - 10}px`;
            flyingHeart.style.left = `${targetRect.left + (targetRect.width / 2) - 10}px`;
            flyingHeart.style.opacity = '0.25';
            flyingHeart.style.transform = 'scale(0.55) translateY(-8px)';
        });
    });

    setTimeout(() => {
        flyingHeart.remove();
        replayAnimClass(targetBtn, 'animate-heart-pop', 500);

        const favBadge = document.getElementById('fav-count');
        if (favBadge) {
            favBadge.classList.add('scale-150');
            setTimeout(() => favBadge.classList.remove('scale-150'), 250);
        }
    }, 650);
}

function addToCart(productKeyOrId, event, quantity = 1, openDrawerAfter = false) {
    if (isStaffSession()) {
        showToast('Mode pratinjau staf tidak menggunakan keranjang belanja.', 'Mode Admin / Kasir');
        return;
    }
    if (!requireLoginForAction('menambahkan produk ke keranjang')) {
        return;
    }
    const product = findProduct(productKeyOrId);
    if (!product) {
        showToast('Data produk belum dimuat dari server.', 'Info Keranjang');
        return;
    }

    const qtyToAdd = Math.max(1, Number(quantity) || 1);
    const existingIndex = cart.findIndex(item => item.id === product.id);
    const currentInCart = existingIndex > -1 ? cart[existingIndex].qty : 0;

    if (currentInCart + qtyToAdd > Number(product.stock)) {
        showToast(`Stok ${product.name} hanya tersisa ${product.stock}.`, 'Stok Terbatas');
        return;
    }

    let sourceImg = null;
    if (currentView === 'product' && currentProductId === product.id) {
        sourceImg = document.getElementById('detail-image');
    } else if (event && event.target) {
        const btn = event.target.closest('button');
        const card = btn ? btn.closest('.product-card, .group, div') : null;
        if (card) {
            sourceImg = card.querySelector('img');
        }
    }
    if (!sourceImg && product.image) {
        sourceImg = document.querySelector(`img[src*="${product.image}"]`);
    }

    const clickedBtn = event && event.target ? event.target.closest('button') : null;
    if (sourceImg && !openDrawerAfter) {
        triggerFlyToCartAnimation(sourceImg, clickedBtn);
    } else if (clickedBtn) {
        replayAnimClass(clickedBtn, 'animate-btn-pop', 360);
    }

    if (existingIndex > -1) {
        cart[existingIndex].qty += qtyToAdd;
    } else {
        cart.push({
            id: product.id,
            db_id: product.db_id || product.id,
            name: product.name,
            price: product.price,
            image: normalizeImagePath(product.image),
            category: product.category,
            qty: qtyToAdd
        });
    }

    saveCart();
    updateCartUI();

    if (openDrawerAfter) {
        openCartDrawer();
    } else {
        const msg = qtyToAdd > 1
            ? `${qtyToAdd}x ${product.name} dimasukkan ke keranjang.`
            : `${product.name} dimasukkan ke keranjang.`;
        showToast(msg, 'Berhasil ditambahkan!');
    }
}

function changeQty(productId, delta) {
    const item = cart.find(i => i.id === productId);
    if (!item) return;

    const product = findProduct(productId);
    if (delta > 0 && product && item.qty + delta > Number(product.stock)) {
        showToast(`Stok maksimal ${product.stock} pcs.`, 'Stok Terbatas');
        return;
    }

    item.qty += delta;
    if (item.qty <= 0) {
        removeFromCart(productId);
        return;
    }

    saveCart();
    updateCartUI();
}

function removeFromCart(productId) {
    const item = cart.find(i => i.id === productId);
    const itemName = item ? item.name : 'Produk';
    cart = cart.filter(i => i.id !== productId);
    saveCart();
    updateCartUI();
    showToast(`${itemName} dihapus dari keranjang.`, 'Keranjang Diperbarui');
}

function clearCart() {
    if (cart.length === 0) return;
    if (confirm('Apakah Anda yakin ingin mengosongkan semua isi keranjang belanja?')) {
        recordPurchasedProducts(cart);
        cart = [];
        saveCart();
        updateCartUI();
        showToast('Keranjang belanja berhasil dikosongkan.', 'Keranjang Kosong');
    }
}

const SHIPPING_ZONES = {
    tembalang: { label: 'Tembalang & Sekitarnya', fee: 5000 },
    semarang: { label: 'Kota Semarang', fee: 12000 },
    jateng: { label: 'Luar Kota / Jawa Tengah', fee: 18000 },
    luar: { label: 'Luar Jawa Tengah', fee: 28000 }
};

const PAYMENT_METHODS = {
    ewallet: {
        label: 'E-Wallet (QRIS / DANA / OVO / GoPay)',
        hint: 'QRIS / E-Wallet Five Mart • Verifikasi instan'
    },
    transfer: {
        label: 'Transfer Bank (BCA / BRI / Mandiri)',
        hint: 'Pilih salah satu rekening tujuan di bawah a.n. Five Mart Retail'
    },
    cod: {
        label: 'COD (Bayar Tunai di Tempat)',
        hint: 'Siapkan uang pas saat kurir tiba di alamat Anda'
    }
};

function getSelectedShippingZone() {
    const el = document.getElementById('cart-shipping-zone');
    return (el && SHIPPING_ZONES[el.value]) ? el.value : 'tembalang';
}

function getShippingFee(subtotal) {
    if (subtotal <= 0) return 0;
    const target = STORE_SETTINGS.freeShippingTarget || 100000;
    if (subtotal >= target) return 0;
    const zone = getSelectedShippingZone();
    return SHIPPING_ZONES[zone]?.fee || 5000;
}

function updatePaymentMethodHint() {
    const sel = document.getElementById('cart-payment-method');
    const hintEl = document.getElementById('cart-payment-hint');
    const qrisBox = document.getElementById('qris-payment-box');
    const bankBox = document.getElementById('bank-transfer-box');
    const proofGroup = document.getElementById('payment-proof-group');
    if (!sel || !hintEl) return;

    const method = sel.value;
    const cfg = PAYMENT_METHODS[method] || PAYMENT_METHODS.ewallet;
    hintEl.textContent = cfg.hint;

    if (qrisBox) qrisBox.classList.toggle('hidden', method !== 'ewallet');
    if (bankBox) bankBox.classList.toggle('hidden', method !== 'transfer');
    if (proofGroup) proofGroup.classList.toggle('hidden', method === 'cod');
}

let paymentProofFileName = '';
let paymentProofDataUrl = '';

function handlePaymentProofChange(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
        showToast('Mohon pilih file gambar (JPG/PNG) untuk bukti pembayaran.', 'Format Tidak Valid');
        event.target.value = '';
        return;
    }

    paymentProofFileName = file.name;
    const reader = new FileReader();
    reader.onload = (e) => {
        paymentProofDataUrl = String(e.target?.result || '');
        const wrap = document.getElementById('payment-proof-preview-wrap');
        const img = document.getElementById('payment-proof-preview');
        const nameEl = document.getElementById('payment-proof-name');
        const labelEl = document.getElementById('payment-proof-label');

        if (img) img.src = paymentProofDataUrl;
        if (nameEl) nameEl.textContent = paymentProofFileName;
        if (labelEl) labelEl.textContent = 'Ganti Foto Bukti Pembayaran';
        if (wrap) {
            wrap.classList.remove('hidden');
            wrap.classList.add('flex');
        }
    };
    reader.readAsDataURL(file);
}

function clearPaymentProof() {
    paymentProofFileName = '';
    paymentProofDataUrl = '';
    const input = document.getElementById('payment-proof-input');
    const wrap = document.getElementById('payment-proof-preview-wrap');
    const labelEl = document.getElementById('payment-proof-label');
    if (input) input.value = '';
    if (labelEl) labelEl.textContent = 'Pilih Foto / Screenshot Bukti Bayar';
    if (wrap) {
        wrap.classList.add('hidden');
        wrap.classList.remove('flex');
    }
}

function syncCheckoutDefaultsFromUser() {
    const addrEl = document.getElementById('cart-shipping-address');
    const zoneEl = document.getElementById('cart-shipping-zone');
    if (!currentSessionUser) return;

    if (addrEl && !addrEl.value.trim()) {
        const parts = [currentSessionUser.address, currentSessionUser.city].filter(Boolean);
        if (parts.length > 0) addrEl.value = parts.join(', ');
    }
    if (zoneEl) {
        const combined = `${currentSessionUser.address || ''} ${currentSessionUser.city || ''}`.toLowerCase();
        if (combined.includes('tembalang')) zoneEl.value = 'tembalang';
        else if (combined.includes('semarang')) zoneEl.value = 'semarang';
        else if (combined.includes('jawa tengah') || combined.includes('solo') || combined.includes('magelang') || combined.includes('kendal') || combined.includes('ungaran')) zoneEl.value = 'jateng';
    }
}

function updateCartUI() {
    const totalCount = getTotalItemCount();
    const totalPrice = getTotalPrice();
    const freeShippingTarget = Number(STORE_SETTINGS.freeShippingTarget) || 100000;

    const counterElement = document.getElementById('cart-count');
    if (counterElement) counterElement.textContent = totalCount;

    const drawerCountEl = document.getElementById('cart-drawer-total-items');
    if (drawerCountEl) drawerCountEl.textContent = totalCount;

    const freeBanner = document.getElementById('free-shipping-banner');
    const drawerFooter = document.getElementById('cart-drawer-footer');
    if (freeBanner) freeBanner.classList.toggle('hidden', cart.length === 0);
    if (drawerFooter) drawerFooter.classList.toggle('hidden', cart.length === 0);

    const progressEl = document.getElementById('shipping-progress');
    const percentEl = document.getElementById('shipping-percent');
    const textEl = document.getElementById('shipping-text');

    if (progressEl && percentEl && textEl) {
        const percentage = Math.min(100, Math.round((totalPrice / freeShippingTarget) * 100));
        progressEl.style.width = `${percentage}%`;
        percentEl.textContent = `${percentage}%`;

        if (totalPrice >= freeShippingTarget) {
            textEl.innerHTML = `<i class="fa-solid fa-gift text-green-500 mr-1"></i> <strong class="text-green-700">Hore! Kamu dapat Gratis Ongkir!</strong>`;
            percentEl.className = 'font-bold text-green-600';
            progressEl.className = 'bg-green-500 h-full rounded-full transition-all duration-500';
        } else {
            const remaining = freeShippingTarget - totalPrice;
            textEl.innerHTML = `<i class="fa-solid fa-truck-fast text-brand-blue mr-1"></i> Belanja <strong>${formatRupiah(remaining)}</strong> lagi untuk <strong>Gratis Ongkir!</strong>`;
            percentEl.className = 'font-bold text-brand-blue';
            progressEl.className = 'bg-brand-blue h-full rounded-full transition-all duration-500';
        }
    }

    const container = document.getElementById('cart-items-container');
    const checkoutBtn = document.getElementById('btn-confirm-checkout') || document.getElementById('btn-checkout');

    if (container) {
        if (cart.length === 0) {
            container.innerHTML = `
                <div class="h-full flex flex-col items-center justify-center text-center py-12 px-4">
                    <div class="w-24 h-24 bg-brand-lightblue text-brand-blue rounded-3xl flex items-center justify-center text-4xl mb-4 shadow-sm border border-blue-100">
                        <i class="fa-solid fa-cart-arrow-down"></i>
                    </div>
                    <h4 class="font-bold text-lg text-brand-darkblue mb-1">Keranjang Masih Kosong</h4>
                    <p class="text-sm text-gray-500 max-w-xs mb-6">Pilih produk favorit Anda sekarang dan nikmati promo gajian Five Mart!</p>
                    <button type="button" onclick="closeCartDrawer(); navigateToHome(null, true);" class="bg-brand-blue hover:bg-blue-700 text-white font-semibold px-6 py-3 rounded-xl shadow-md hover:shadow-lg transition">
                        Mulai Belanja Sekarang
                    </button>
                </div>
            `;
            if (checkoutBtn) {
                checkoutBtn.disabled = true;
                checkoutBtn.classList.add('opacity-50', 'cursor-not-allowed');
            }
        } else {
            if (checkoutBtn) {
                checkoutBtn.disabled = false;
                checkoutBtn.classList.remove('opacity-50', 'cursor-not-allowed');
            }
            container.innerHTML = cart.map(item => `
                <div class="flex gap-4 p-4 bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition">
                    <a href="#product/${item.id}" onclick="closeCartDrawer(); navigateToProduct('${item.id}', event);" class="w-20 h-20 bg-gray-50 rounded-xl p-2 flex-shrink-0 flex items-center justify-center border border-gray-100 hover:opacity-90">
                        <img src="${normalizeImagePath(item.image, item.id)}" alt="${escapeHtml(item.name)}" class="w-full h-full object-contain">
                    </a>
                    <div class="flex-1 flex flex-col justify-between">
                        <div class="flex justify-between items-start gap-2">
                            <div>
                                <span class="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">${escapeHtml(item.category || 'Produk')}</span>
                                <a href="#product/${item.id}" onclick="closeCartDrawer(); navigateToProduct('${item.id}', event);" class="block font-semibold text-sm text-gray-900 leading-snug line-clamp-1 hover:text-brand-blue transition">
                                    ${escapeHtml(item.name)}
                                </a>
                                <p class="text-xs text-brand-blue font-bold mt-0.5">${formatRupiah(item.price)}</p>
                            </div>
                            <button type="button" onclick="removeFromCart('${item.id}')" class="text-gray-400 hover:text-red-500 p-1.5 transition rounded-lg hover:bg-red-50" title="Hapus produk">
                                <i class="fa-regular fa-trash-can text-sm"></i>
                            </button>
                        </div>
                        <div class="flex justify-between items-center mt-3 pt-2 border-t border-gray-50">
                            <div class="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-gray-50">
                                <button type="button" onclick="changeQty('${item.id}', -1)" class="w-7 h-7 flex items-center justify-center text-gray-600 hover:bg-gray-200 hover:text-gray-900 transition font-bold text-sm" title="Kurang">-</button>
                                <span class="w-8 text-center text-xs font-bold text-gray-800">${item.qty}</span>
                                <button type="button" onclick="changeQty('${item.id}', 1)" class="w-7 h-7 flex items-center justify-center text-gray-600 hover:bg-gray-200 hover:text-gray-900 transition font-bold text-sm" title="Tambah">+</button>
                            </div>
                            <span class="font-bold text-sm text-brand-darkblue">${formatRupiah(item.price * item.qty)}</span>
                        </div>
                    </div>
                </div>
            `).join('');
        }
    }

    const subtotalEl = document.getElementById('cart-subtotal');
    const discountRowEl = document.getElementById('cart-discount-row');
    const discountEl = document.getElementById('cart-discount');
    const promoStatusEl = document.getElementById('cart-promo-status');
    const promoInputEl = document.getElementById('cart-promo-input');
    const shippingFeeEl = document.getElementById('cart-shipping-fee');
    const totalEl = document.getElementById('cart-total');

    const rawShippingFee = getShippingFee(totalPrice);
    const benefit = calculateVoucherBenefit(totalPrice, rawShippingFee);
    const shippingFee = Math.max(0, rawShippingFee - benefit.shippingDiscount);
    const grandTotal = Math.max(0, totalPrice - benefit.productDiscount) + shippingFee;

    if (promoInputEl && activePromoCode && !promoInputEl.value) {
        promoInputEl.value = activePromoCode;
    }
    if (promoStatusEl) {
        if (activePromoCode && benefit.voucher) {
            promoStatusEl.classList.remove('hidden');
            if (benefit.valid) {
                promoStatusEl.className = 'flex items-center justify-between text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1.5 rounded-xl';
                promoStatusEl.innerHTML = `<span><i class="fa-solid fa-ticket mr-1"></i> <strong>${escapeHtml(benefit.voucher.code)}</strong> aktif (-${formatRupiah(benefit.totalDiscount)})</span><button type="button" onclick="removeActivePromo()" class="font-bold text-red-500 hover:underline ml-2">Lepas</button>`;
            } else {
                promoStatusEl.className = 'flex items-center justify-between text-[11px] bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-1.5 rounded-xl';
                promoStatusEl.innerHTML = `<span><i class="fa-solid fa-circle-info mr-1"></i> ${escapeHtml(benefit.reason)}</span><button type="button" onclick="removeActivePromo()" class="font-bold text-red-500 hover:underline ml-2">Lepas</button>`;
            }
        } else {
            promoStatusEl.classList.add('hidden');
        }
    }

    if (subtotalEl) subtotalEl.textContent = formatRupiah(totalPrice);
    if (discountRowEl && discountEl) {
        discountRowEl.classList.toggle('hidden', benefit.productDiscount <= 0);
        discountEl.textContent = `-${formatRupiah(benefit.productDiscount)}`;
    }
    if (shippingFeeEl) {
        if (totalPrice <= 0) {
            shippingFeeEl.textContent = 'Rp 0';
            shippingFeeEl.className = 'font-semibold text-gray-500';
        } else if (shippingFee === 0) {
            shippingFeeEl.textContent = 'GRATIS';
            shippingFeeEl.className = 'font-semibold text-green-600';
        } else {
            shippingFeeEl.textContent = formatRupiah(shippingFee);
            shippingFeeEl.className = 'font-semibold text-gray-800';
        }
    }
    if (totalEl) totalEl.textContent = formatRupiah(grandTotal);

    renderProfileDropdown();
}

function openCartDrawer() {
    if (isStaffSession()) return;
    if (!requireLoginForAction('membuka keranjang belanja')) {
        return;
    }
    const overlay = document.getElementById('cart-drawer-overlay');
    const drawer = document.getElementById('cart-drawer');
    if (!overlay || !drawer) return;

    syncCheckoutDefaultsFromUser();
    updatePaymentMethodHint();
    updateCartUI();

    overlay.classList.remove('opacity-0', 'pointer-events-none');
    overlay.classList.add('opacity-100', 'pointer-events-auto');

    drawer.classList.remove('translate-x-full');
    drawer.classList.add('translate-x-0');

    document.body.classList.add('overflow-hidden');
}

function closeCartDrawer() {
    const overlay = document.getElementById('cart-drawer-overlay');
    const drawer = document.getElementById('cart-drawer');
    if (!overlay || !drawer) return;

    overlay.classList.remove('opacity-100', 'pointer-events-auto');
    overlay.classList.add('opacity-0', 'pointer-events-none');

    drawer.classList.remove('translate-x-0');
    drawer.classList.add('translate-x-full');

    document.body.classList.remove('overflow-hidden');
}

function scrollToProducts() {
    const section = document.getElementById('produk-rekomendasi');
    if (section) {
        section.scrollIntoView({ behavior: 'smooth' });
    }
}

function updateCheckoutModalSummary() {
    const subtotal = getTotalPrice();
    const rawShippingFee = getShippingFee(subtotal);
    const benefit = calculateVoucherBenefit(subtotal, rawShippingFee);
    const shippingFee = Math.max(0, rawShippingFee - benefit.shippingDiscount);
    const grandTotal = Math.max(0, subtotal - benefit.productDiscount) + shippingFee;

    const subEl = document.getElementById('co-modal-subtotal');
    const discRowEl = document.getElementById('co-modal-discount-row');
    const discEl = document.getElementById('co-modal-discount');
    const shipEl = document.getElementById('co-modal-shipping');
    const totEl = document.getElementById('co-modal-total');

    if (subEl) subEl.textContent = formatRupiah(subtotal);
    if (discRowEl && discEl) {
        discRowEl.classList.toggle('hidden', benefit.productDiscount <= 0);
        discEl.textContent = `-${formatRupiah(benefit.productDiscount)}`;
    }
    if (shipEl) {
        if (shippingFee === 0 && subtotal > 0) {
            shipEl.textContent = 'GRATIS';
            shipEl.className = 'font-bold text-green-600';
        } else {
            shipEl.textContent = formatRupiah(shippingFee);
            shipEl.className = 'font-semibold text-gray-800';
        }
    }
    if (totEl) totEl.textContent = formatRupiah(grandTotal);
}

function ensureLoggedInForCheckout() {
    return requireLoginForAction('melanjutkan checkout');
}

function openCheckoutFormModal() {
    if (cart.length === 0) {
        showToast('Keranjang Anda masih kosong.', 'Keranjang Kosong');
        return;
    }
    if (!ensureLoggedInForCheckout()) {
        return;
    }
    syncCheckoutDefaultsFromUser();
    updatePaymentMethodHint();
    updateCheckoutModalSummary();
    closeCartDrawer();

    const modal = document.getElementById('checkout-form-modal');
    if (modal) {
        modal.classList.remove('opacity-0', 'pointer-events-none');
        modal.classList.add('opacity-100', 'pointer-events-auto');
    }
}

function closeCheckoutFormModal() {
    const modal = document.getElementById('checkout-form-modal');
    if (modal) {
        modal.classList.remove('opacity-100', 'pointer-events-auto');
        modal.classList.add('opacity-0', 'pointer-events-none');
    }
}

async function checkoutCart() {
    if (cart.length === 0) {
        alert('Keranjang Anda masih kosong. Silakan tambahkan produk terlebih dahulu.');
        return;
    }
    if (!ensureLoggedInForCheckout()) {
        return;
    }

    const addrEl = document.getElementById('cart-shipping-address');
    const zoneKey = getSelectedShippingZone();
    const zoneLabel = SHIPPING_ZONES[zoneKey]?.label || 'Tembalang';
    const shippingAddress = addrEl && addrEl.value.trim() ? addrEl.value.trim() : zoneLabel;
    const subtotalPrice = getTotalPrice();
    const rawShippingFee = getShippingFee(subtotalPrice);
    const benefit = calculateVoucherBenefit(subtotalPrice, rawShippingFee);
    const shippingFee = Math.max(0, rawShippingFee - benefit.shippingDiscount);
    const payEl = document.getElementById('cart-payment-method');
    const payKey = (payEl && PAYMENT_METHODS[payEl.value]) ? payEl.value : 'ewallet';
    const paymentLabel = PAYMENT_METHODS[payKey].label;

    const noteEl = document.getElementById('cart-order-note');
    const rawOrderNote = noteEl ? noteEl.value.trim() : '';
    const voucherNote = benefit.valid ? `[Voucher ${benefit.voucher.code}: -${formatRupiah(benefit.totalDiscount)}]` : '';
    const orderNote = [voucherNote, rawOrderNote].filter(Boolean).join(' ');

    if (payKey !== 'cod' && !paymentProofFileName) {
        showToast('Harap lampirkan foto/screenshot bukti pembayaran terlebih dahulu.', 'Bukti Pembayaran Wajib');
        return;
    }

    const checkoutBtn = document.getElementById('btn-confirm-checkout') || document.getElementById('btn-checkout');
    const originalBtnHtml = checkoutBtn ? checkoutBtn.innerHTML : '';
    if (checkoutBtn) {
        checkoutBtn.disabled = true;
        checkoutBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Memproses Pesanan...';
    }

    try {
        const token = getAuthToken();
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        const customerName = currentSessionUser?.name || 'Pelanggan Online';
        const response = await fetch(`${API_BASE_URL}/orders`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                customer_name: customerName,
                channel: 'Online',
                shipping_fee: shippingFee,
                promo_code: benefit.valid ? benefit.voucher.code : null,
                payment_method: paymentLabel,
                shipping_address: shippingAddress,
                payment_proof_name: paymentProofFileName || null,
                order_note: orderNote || null,
                items: cart.map(item => ({
                    product_id: item.id,
                    name: item.name,
                    qty: item.qty
                }))
            })
        });

        const data = await response.json();
        if (response.status === 401) {
            localStorage.removeItem(STORAGE_KEYS.token);
            localStorage.removeItem(STORAGE_KEYS.session);
            currentSessionUser = null;
            showToast(data.message || 'Sesi login berakhir. Silakan login kembali.', 'Login Diperlukan');
            setTimeout(() => {
                window.location.href = '/login?redirect=/';
            }, 700);
            return;
        }
        if (!response.ok || !data.success) {
            throw new Error(data.message || 'Gagal memproses checkout.');
        }

        const total = data.order?.amount ?? (Math.max(0, subtotalPrice - benefit.productDiscount) + shippingFee);
        const count = getTotalItemCount();

        const modal = document.getElementById('checkout-modal');
        const totalDisp = document.getElementById('checkout-total-display');
        const itemsDisp = document.getElementById('checkout-items-display');
        const shipDisp = document.getElementById('checkout-shipping-display');
        const payDisp = document.getElementById('checkout-payment-display');
        const addrDisp = document.getElementById('checkout-address-display');
        const noteRow = document.getElementById('checkout-note-row');
        const noteDisp = document.getElementById('checkout-note-display');

        if (totalDisp) totalDisp.textContent = formatRupiah(total);
        if (itemsDisp) itemsDisp.textContent = `${count} barang`;
        if (shipDisp) shipDisp.textContent = shippingFee === 0 ? 'GRATIS' : formatRupiah(shippingFee);
        if (payDisp) payDisp.textContent = paymentLabel;
        if (addrDisp) addrDisp.textContent = shippingAddress;
        if (noteRow && noteDisp) {
            noteRow.classList.toggle('hidden', !orderNote);
            noteDisp.textContent = orderNote || '-';
        }
        if (noteEl) noteEl.value = '';

        recordPurchasedProducts(cart);
        cart = [];
        saveCart();
        updateCartUI();
        clearPaymentProof();
        closeCartDrawer();
        closeCheckoutFormModal();

        if (modal) {
            modal.classList.remove('opacity-0', 'pointer-events-none');
            modal.classList.add('opacity-100', 'pointer-events-auto');
        }

        await fetchProductsFromAPI(false);
        if (currentView === 'product' && currentProductId) {
            loadAndRenderProductDetail(currentProductId);
        }
    } catch (err) {
        showToast(err.message || 'Gagal terhubung ke backend API.', 'Checkout Gagal');
    } finally {
        if (checkoutBtn) {
            checkoutBtn.disabled = cart.length === 0;
            checkoutBtn.innerHTML = originalBtnHtml;
        }
    }
}

function closeCheckoutModal() {
    const modal = document.getElementById('checkout-modal');
    if (modal) {
        modal.classList.remove('opacity-100', 'pointer-events-auto');
        modal.classList.add('opacity-0', 'pointer-events-none');
    }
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

// ==================== HERO BACKGROUND FADE-EMERGE ====================

function initHeroBgFader() {
    const container = document.getElementById('hero-bg-fader');
    if (!container || container.dataset.initialized === 'true') return;
    container.dataset.initialized = 'true';

    const slides = Array.from(container.querySelectorAll('.hero-bg-slide'));
    const dots = Array.from(document.querySelectorAll('[data-slide-dot]'));
    if (slides.length <= 1) return;

    let currentIndex = 0;
    let timer = null;

    function showSlide(nextIdx) {
        currentIndex = (nextIdx + slides.length) % slides.length;
        slides.forEach((img, idx) => {
            const active = idx === currentIndex;
            img.classList.toggle('opacity-100', active);
            img.classList.toggle('scale-100', active);
            img.classList.toggle('opacity-0', !active);
            img.classList.toggle('scale-105', !active);
        });
        dots.forEach((dot, idx) => {
            const active = idx === currentIndex;
            dot.classList.toggle('w-6', active);
            dot.classList.toggle('bg-brand-blue', active);
            dot.classList.toggle('w-2', !active);
            dot.classList.toggle('bg-brand-blue/35', !active);
        });
        const highlightText = document.getElementById('hero-highlight-text');
        if (highlightText) {
            const isBlueBg = (slides[currentIndex]?.getAttribute('src') || '').includes('blue');
            highlightText.classList.toggle('text-brand-yellow', isBlueBg);
            highlightText.classList.toggle('drop-shadow-sm', isBlueBg);
            highlightText.classList.toggle('text-brand-blue', !isBlueBg);
        }
    }

    function startTimer() {
        clearInterval(timer);
        timer = setInterval(() => {
            if (!document.hidden) {
                showSlide(currentIndex + 1);
            }
        }, 3000);
    }

    dots.forEach((dot, idx) => {
        dot.addEventListener('click', () => {
            showSlide(idx);
            startTimer();
        });
    });

    showSlide(0);
    startTimer();
}

// ==================== BARANG FAVORIT ====================

function getFavorites() {
    if (isStaffSession() || !isLoggedIn()) return [];
    try {
        const raw = localStorage.getItem(getFavoritesStorageKey());
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function saveFavorites(list) {
    if (isStaffSession() || !isLoggedIn()) return;
    try {
        localStorage.setItem(getFavoritesStorageKey(), JSON.stringify(list));
    } catch (e) {}
}

function isFavorite(productId) {
    return getFavorites().includes(productId);
}

function updateHeaderFavBadge() {
    const countEl = document.getElementById('fav-count');
    if (countEl) {
        countEl.textContent = getFavorites().length;
    }
}

function toggleFavorite(productId, event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    if (isStaffSession()) return;
    if (!requireLoginForAction('menyimpan barang favorit')) {
        return;
    }
    const list = getFavorites();
    const idx = list.indexOf(productId);
    const added = idx === -1;
    if (added) {
        list.push(productId);
    } else {
        list.splice(idx, 1);
    }
    saveFavorites(list);

    const clickedHeartBtn = event && event.target ? event.target.closest('button') : null;
    const product = PRODUCTS_CATALOG.find(p => p.id === productId);
    if (clickedHeartBtn) {
        triggerFlyToFavAnimation(clickedHeartBtn, added);
    }
    renderProductGrid();
    if (currentView === 'catalog') renderCatalogGrid();
    renderFavoritesDrawer();
    renderProfileDropdown();
    updateHeaderFavBadge();
    if (currentProductId === productId) {
        syncDetailFavoriteBtn(productId);
        const detailFavBtn = document.getElementById('detail-fav-btn');
        if (detailFavBtn && added) {
            replayAnimClass(detailFavBtn, 'animate-heart-pop', 500);
        }
    }

    if (product) {
        showToast(
            `${product.name} ${added ? 'ditambahkan ke' : 'dihapus dari'} Barang Favorit.`,
            added ? 'Favorit Disimpan' : 'Favorit Dihapus'
        );
    }
}

function openFavoritesDrawer() {
    if (isStaffSession()) return;
    if (!requireLoginForAction('melihat barang favorit')) {
        return;
    }
    const overlay = document.getElementById('favorites-drawer-overlay');
    const drawer = document.getElementById('favorites-drawer');
    if (!overlay || !drawer) return;

    renderFavoritesDrawer();
    overlay.classList.remove('opacity-0', 'pointer-events-none');
    drawer.classList.remove('translate-x-full');
    document.body.classList.add('overflow-hidden');
}

function closeFavoritesDrawer() {
    const overlay = document.getElementById('favorites-drawer-overlay');
    const drawer = document.getElementById('favorites-drawer');
    if (!overlay || !drawer) return;

    overlay.classList.add('opacity-0', 'pointer-events-none');
    drawer.classList.add('translate-x-full');
    document.body.classList.remove('overflow-hidden');
}

function renderFavoritesDrawer() {
    const container = document.getElementById('favorites-items-container');
    const subtitle = document.getElementById('favorites-drawer-subtitle');
    if (!container) return;

    const favIds = getFavorites();
    const favProducts = favIds
        .map(id => PRODUCTS_CATALOG.find(p => p.id === id))
        .filter(Boolean);

    if (subtitle) {
        subtitle.textContent = `${favProducts.length} produk tersimpan`;
    }

    if (favProducts.length === 0) {
        container.innerHTML = `
            <div class="flex flex-col items-center justify-center text-center py-14">
                <div class="w-16 h-16 rounded-full bg-red-50 text-red-400 flex items-center justify-center mb-4">
                    <i class="fa-regular fa-heart text-2xl"></i>
                </div>
                <p class="font-bold text-brand-darkblue mb-1">Belum ada barang favorit</p>
                <p class="text-xs text-gray-400 max-w-xs">Klik ikon hati pada produk yang Anda sukai untuk menyimpannya di sini.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = favProducts.map(product => `
        <div class="flex gap-3 p-3 rounded-2xl border border-gray-100 bg-white shadow-sm items-center">
            <a href="#product/${product.id}" onclick="closeFavoritesDrawer(); navigateToProduct('${product.id}', event);" class="w-16 h-16 rounded-xl bg-gray-50 p-1.5 flex-shrink-0 product-img-stage">
                <img src="${normalizeImagePath(product.image)}" alt="${escapeHtml(product.name)}" class="w-full h-full object-contain">
            </a>
            <div class="flex-1 min-w-0">
                <a href="#product/${product.id}" onclick="closeFavoritesDrawer(); navigateToProduct('${product.id}', event);" class="text-sm font-semibold text-gray-800 hover:text-brand-blue line-clamp-1 block">${escapeHtml(product.name)}</a>
                <p class="text-xs font-bold text-brand-blue mt-0.5">${formatRupiah(product.price)}</p>
                <div class="flex items-center gap-2 mt-2">
                    <button type="button" onclick="addToCart('${product.id}', event)" class="px-3 py-1 rounded-lg bg-brand-lightblue hover:bg-brand-blue text-brand-blue hover:text-white text-[11px] font-semibold transition">
                        + Keranjang
                    </button>
                    <button type="button" onclick="toggleFavorite('${product.id}', event)" class="px-2.5 py-1 rounded-lg text-red-500 hover:bg-red-50 text-[11px] font-semibold transition">
                        Hapus
                    </button>
                </div>
            </div>
        </div>
    `).join('');
}

// ==================== FOOTER INFO MODAL ====================

const FOOTER_INFO_CONTENT = {
    bantuan: {
        title: 'Pusat Bantuan Five Mart',
        icon: 'fa-solid fa-headset',
        html: '<p>Butuh bantuan terkait pesanan, stok produk, atau akun Anda? Tim Five Mart siap membantu setiap hari pukul <strong>08.00 – 21.00 WIB</strong>.</p><p><strong>Telepon / WhatsApp:</strong> +62 812-3456-7890<br><strong>Alamat Toko:</strong> Jl. Galang Sewu Raya No.109, Tembalang, Semarang 50275</p>'
    },
    'cara-beli': {
        title: 'Cara Pembelian di Five Mart',
        icon: 'fa-solid fa-cart-shopping',
        html: '<ol class="list-decimal pl-5 space-y-1.5"><li>Pilih produk kebutuhan harian dari katalog atau cari lewat kolom pencarian.</li><li>Klik <strong>Tambah ke Keranjang</strong> atau atur jumlah di halaman detail produk.</li><li>Buka ikon <strong>Keranjang</strong> di kanan atas, lalu klik <strong>Checkout Sekarang</strong>.</li></ol>'
    },
    pengiriman: {
        title: 'Pengiriman & Lacak Pesanan',
        icon: 'fa-solid fa-truck-fast',
        html: '<p>Pesanan area Tembalang &amp; Semarang diproses langsung dari toko kami di <strong>Jl. Galang Sewu Raya No.109</strong>.</p><p>Nikmati <strong>Gratis Ongkir</strong> otomatis untuk total belanja minimal <strong>Rp 100.000</strong>. Anda dapat memantau riwayat pesanan di menu <strong>Pesanan Saya</strong>.</p>'
    },
    pengembalian: {
        title: 'Kebijakan Pengembalian Barang',
        icon: 'fa-solid fa-rotate-left',
        html: '<p>Jika menerima barang rusak, kedaluwarsa, atau tidak sesuai pesanan, ajukan penukaran dalam <strong>1×24 jam</strong> setelah diterima dengan menyertakan foto produk.</p><p>Silakan hubungi kami via telepon atau kunjungi langsung toko Five Mart di Tembalang.</p>'
    },
    tentang: {
        title: 'Tentang Five Mart',
        icon: 'fa-solid fa-store',
        html: '<p><strong>Five Mart</strong> adalah toko ritel modern yang melayani kebutuhan dapur, rumah tangga, ibu &amp; anak, serta makanan &amp; minuman sehari-hari dengan harga jujur dan stok terjaga.</p><p><strong>Lokasi:</strong> Jl. Galang Sewu Raya No.109, RT.1/RW.07, Tembalang, Kota Semarang.<br><strong>Instagram:</strong> @fivemart.semarang</p>'
    },
    artikel: {
        title: 'Tips Belanja Hemat Five Mart',
        icon: 'fa-solid fa-newspaper',
        html: '<p><strong>1. Gabungkan Belanja Mingguan:</strong> Capai Rp 100.000 agar otomatis bebas biaya pengiriman.</p><p><strong>2. Simpan di Barang Favorit:</strong> Tandai kebutuhan rutin Anda dengan ikon hati agar cepat ditemukan saat stok menipis.</p>'
    }
};

function openFooterInfoModal(topic) {
    const modal = document.getElementById('footer-info-modal');
    const titleEl = document.getElementById('footer-info-title');
    const iconEl = document.getElementById('footer-info-icon');
    const bodyEl = document.getElementById('footer-info-body');
    const info = FOOTER_INFO_CONTENT[topic] || FOOTER_INFO_CONTENT.tentang;
    if (!modal || !titleEl || !bodyEl) return;

    titleEl.textContent = info.title;
    if (iconEl) iconEl.className = `${info.icon} text-lg`;
    bodyEl.innerHTML = info.html;

    modal.classList.remove('opacity-0', 'pointer-events-none');
    modal.classList.add('opacity-100', 'pointer-events-auto');
}

function closeFooterInfoModal() {
    const modal = document.getElementById('footer-info-modal');
    if (!modal) return;
    modal.classList.remove('opacity-100', 'pointer-events-auto');
    modal.classList.add('opacity-0', 'pointer-events-none');
}

// ==================== CATEGORY & PRODUCT SWIPE ANIMATIONS ====================

function attachHorizontalAutoScroll(containerId, step = 180, intervalMs = 2600) {
    const container = document.getElementById(containerId);
    if (!container || container.dataset.autoScrollInit === 'true') return;
    container.dataset.autoScrollInit = 'true';

    let paused = false;
    let direction = 1;

    container.addEventListener('mouseenter', () => { paused = true; });
    container.addEventListener('mouseleave', () => { paused = false; });
    container.addEventListener('touchstart', () => { paused = true; }, { passive: true });
    container.addEventListener('touchend', () => {
        setTimeout(() => { paused = false; }, 1800);
    }, { passive: true });

    setInterval(() => {
        if (paused || document.hidden || currentView !== 'home') return;
        const maxScroll = container.scrollWidth - container.clientWidth;
        if (maxScroll <= 4) return;

        if (container.scrollLeft >= maxScroll - 2) {
            direction = -1;
        } else if (container.scrollLeft <= 2) {
            direction = 1;
        }
        container.scrollBy({ left: direction * step, behavior: 'smooth' });
    }, intervalMs);
}

function initCategoryAutoScroll() {
    attachHorizontalAutoScroll('category-scroll-container', 180, 2600);
    attachHorizontalAutoScroll('spotlight-filter-tabs', 140, 2800);
}

function scrollProducts(direction) {
    const grid = document.getElementById('products-grid');
    if (!grid) return;
    const step = Math.max(260, Math.round(grid.clientWidth * 0.75));
    const maxScroll = grid.scrollWidth - grid.clientWidth;

    if (direction > 0 && grid.scrollLeft >= maxScroll - 4) {
        grid.scrollTo({ left: 0, behavior: 'smooth' });
    } else if (direction < 0 && grid.scrollLeft <= 4) {
        grid.scrollTo({ left: maxScroll, behavior: 'smooth' });
    } else {
        grid.scrollBy({ left: direction * step, behavior: 'smooth' });
    }
}

function initProductSwipeTrack() {
    const grid = document.getElementById('products-grid');
    if (!grid || grid.dataset.swipeInit === 'true') return;
    grid.dataset.swipeInit = 'true';

    let isDown = false;
    let startX = 0;
    let startScrollLeft = 0;
    let paused = false;

    grid.addEventListener('mouseenter', () => { paused = true; });
    grid.addEventListener('mouseleave', () => {
        isDown = false;
        paused = false;
    });
    grid.addEventListener('touchstart', () => { paused = true; }, { passive: true });
    grid.addEventListener('touchend', () => {
        setTimeout(() => { paused = false; }, 2500);
    }, { passive: true });

    grid.addEventListener('mousedown', (e) => {
        if (e.target.closest('button, a')) return;
        isDown = true;
        startX = e.pageX - grid.offsetLeft;
        startScrollLeft = grid.scrollLeft;
    });

    window.addEventListener('mouseup', () => { isDown = false; });

    grid.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        e.preventDefault();
        const x = e.pageX - grid.offsetLeft;
        const walk = (x - startX) * 1.4;
        grid.scrollLeft = startScrollLeft - walk;
    });

    setInterval(() => {
        if (paused || isDown || document.hidden || currentView !== 'home') return;
        const maxScroll = grid.scrollWidth - grid.clientWidth;
        if (maxScroll <= 8) return;
        scrollProducts(1);
    }, 4500);
}

// ==================== CHAT ADMIN FIVE MART ====================

const CHAT_STORAGE_KEY = 'fivemart_admin_chat';

function getChatMessages() {
    const saved = loadStorage(CHAT_STORAGE_KEY, []);
    if (Array.isArray(saved) && saved.length > 0) return saved;
    return [
        {
            sender: 'admin',
            text: 'Halo! Selamat datang di Five Mart. Ada yang ingin ditanyakan seputar produk, stok, atau pengiriman?',
            time: 'Sekarang'
        }
    ];
}

function saveChatMessages(list) {
    saveStorage(CHAT_STORAGE_KEY, list.slice(-30));
}

function toggleChatAdminWidget(forceOpen) {
    const widget = document.getElementById('chat-admin-widget');
    if (!widget) return;
    const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : widget.classList.contains('hidden');
    widget.classList.toggle('hidden', !shouldOpen);
    if (shouldOpen) {
        renderChatMessages();
        const input = document.getElementById('chat-admin-input');
        if (input) setTimeout(() => input.focus(), 50);
    }
}

function openChatWithProduct() {
    const product = findProduct(currentProductId);
    toggleChatAdminWidget(true);
    const input = document.getElementById('chat-admin-input');
    if (input && product) {
        input.value = `Halo Admin, apakah produk "${product.name}" masih tersedia?`;
        input.focus();
    }
}

function renderChatMessages() {
    const container = document.getElementById('chat-admin-messages');
    if (!container) return;
    const msgs = getChatMessages();

    container.innerHTML = msgs.map(m => {
        const isUser = m.sender === 'user';
        return `
            <div class="flex ${isUser ? 'justify-end' : 'justify-start'}">
                <div class="max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                    isUser
                        ? 'bg-brand-blue text-white rounded-br-sm'
                        : 'bg-white text-gray-700 border border-gray-100 rounded-bl-sm'
                }">
                    <p>${escapeHtml(m.text)}</p>
                    <span class="block text-[10px] mt-1 ${isUser ? 'text-blue-100 text-right' : 'text-gray-400'}">${escapeHtml(m.time || '')}</span>
                </div>
            </div>
        `;
    }).join('');
    container.scrollTop = container.scrollHeight;
}

function buildAdminAutoReply(userText) {
    const q = userText.toLowerCase();
    const matchedProduct = PRODUCTS_CATALOG.find(p =>
        q.includes(p.name.toLowerCase()) ||
        p.name.toLowerCase().split(' ').some(w => w.length > 3 && q.includes(w))
    );

    if (matchedProduct) {
        return `Produk "${matchedProduct.name}" saat ini tersedia (stok: ${matchedProduct.stock}) dengan harga ${formatRupiah(matchedProduct.price)}. Silakan klik Tambah ke Keranjang ya!`;
    }
    if (q.includes('ongkir') || q.includes('kirim') || q.includes('gratis')) {
        return 'Untuk belanja Rp 100.000 ke atas otomatis GRATIS ongkir! Di bawah Rp 100.000 tarif mulai Rp 5.000 (Tembalang), Rp 12.000 (Semarang), Rp 18.000 (Jateng), atau Rp 28.000 (Luar Jateng).';
    }
    if (q.includes('alamat') || q.includes('jam') || q.includes('buka') || q.includes('lokasi')) {
        return 'Five Mart berlokasi di Jl. Galang Sewu Raya No.109, Tembalang, Semarang. Kami buka & melayani pesanan setiap hari pukul 08.00 – 21.00 WIB.';
    }
    if (q.includes('stok') || q.includes('produk')) {
        return `Saat ini ada ${PRODUCTS_CATALOG.length} produk aktif di katalog Five Mart. Sebutkan nama produk yang ingin ditanyakan atau buka langsung dari katalog ya!`;
    }
    return 'Terima kasih sudah menghubungi Admin Five Mart! Pesan Anda sudah kami terima. Untuk respon langsung via telepon/WA, hubungi +62 812-3456-7890.';
}

function sendQuickChat(text) {
    const input = document.getElementById('chat-admin-input');
    if (input) input.value = text;
    sendChatMessage();
}

function sendChatMessage(event) {
    if (event) event.preventDefault();
    const input = document.getElementById('chat-admin-input');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;

    const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const list = getChatMessages();
    list.push({ sender: 'user', text, time: now });
    saveChatMessages(list);
    input.value = '';
    renderChatMessages();

    setTimeout(() => {
        const replyList = getChatMessages();
        replyList.push({
            sender: 'admin',
            text: buildAdminAutoReply(text),
            time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        });
        saveChatMessages(replyList);
        renderChatMessages();
    }, 450);
}

// ==================== INITIALIZATION ====================

async function initApp() {
    initHeroBgFader();
    initCategoryAutoScroll();
    initProductSwipeTrack();
    initPromoCountdown();
    initSessionAndSettings();
    initCart();
    updateHeaderFavBadge();
    renderPromoSpotlightSection();
    syncViewFromHash();
    await fetchProductsFromAPI(true);
}

window.addEventListener('hashchange', syncViewFromHash);

document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('profile-dropdown');
    const authBtn = document.getElementById('header-auth-btn');
    if (dropdown && !dropdown.classList.contains('hidden')) {
        if (!dropdown.contains(e.target) && (!authBtn || !authBtn.contains(e.target))) {
            closeProfileDropdown();
        }
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeCartDrawer();
        closeFavoritesDrawer();
        closeCheckoutFormModal();
        closeCheckoutModal();
        closeFooterInfoModal();
        closeProfileDropdown();
    }
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
