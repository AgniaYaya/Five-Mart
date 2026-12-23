/**
 * Five Mart Shared Theme Controller (Light / Dark Mode)
 * Default: Light mode (preserves original Five Mart visual identity)
 * Preference persisted in localStorage ('fivemart_theme')
 */
(function () {
    const STORAGE_KEY = 'fivemart_theme';

    const DARK_CSS = `
        html.dark { color-scheme: dark; }

        html.dark body,
        html.dark .bg-gray-50,
        html.dark .bg-\\[\\#F1F5F9\\] {
            background-color: #0B1120 !important;
            color: #E2E8F0 !important;
        }

        /* Auth & Admin Login Gradient Backdrops (keep #hero-banner-section bright) */
        html.dark section.bg-gradient-to-br.from-brand-lightblue:not(#hero-banner-section) {
            background: linear-gradient(135deg, #0B1120 0%, #0F172A 60%, #172554 100%) !important;
        }
        html.dark #hero-banner-section .text-brand-darkblue {
            color: #1E3A8A !important;
        }
        html.dark #hero-banner-section .text-brand-blue {
            color: #2563EB !important;
        }
        html.dark #hero-banner-section .text-gray-600 {
            color: #4B5563 !important;
        }
        html.dark .bg-gradient-to-r.from-blue-50,
        html.dark .bg-brand-lightblue\\/60 {
            background: rgba(30, 58, 138, 0.25) !important;
        }

        /* Cards, Frosted Glass Header, Drawers, Modals, Dropdowns */
        html.dark header.glass-navbar,
        html.dark header {
            background: linear-gradient(180deg, rgba(15, 23, 42, 0.96) 0%, rgba(17, 24, 39, 0.92) 100%) !important;
            border-color: rgba(59, 130, 246, 0.22) !important;
            box-shadow: 0 8px 28px -8px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(148, 163, 184, 0.12) !important;
        }
        html.dark .bg-white,
        html.dark .bg-gray-50\\/70 {
            background-color: #111827 !important;
        }
        html.dark .bg-white\\/90,
        html.dark .bg-white\\/80,
        html.dark .bg-white\\/95 {
            background-color: rgba(17, 24, 39, 0.94) !important;
        }

        /* Clean white stage for product cutout JPGs inside dark cards */
        html.dark .product-img-stage {
            background-color: #FFFFFF !important;
        }

        /* Subtle Surfaces & Buttons */
        html.dark .bg-gray-100,
        html.dark button.bg-gray-50,
        html.dark .bg-blue-200\\/60 {
            background-color: #1E293B !important;
        }
        html.dark .bg-brand-lightblue {
            background-color: rgba(37, 99, 235, 0.18) !important;
        }
        html.dark .bg-blue-50 {
            background-color: rgba(37, 99, 235, 0.14) !important;
        }
        html.dark .bg-red-50 {
            background-color: rgba(239, 68, 68, 0.16) !important;
        }
        html.dark .bg-emerald-50,
        html.dark .bg-green-50,
        html.dark .bg-green-100 {
            background-color: rgba(16, 185, 129, 0.16) !important;
        }
        html.dark .bg-amber-50,
        html.dark .bg-yellow-50 {
            background-color: rgba(245, 158, 11, 0.16) !important;
        }

        /* Hover Surfaces */
        html.dark .hover\\:bg-gray-50:hover,
        html.dark .hover\\:bg-gray-100:hover,
        html.dark .hover\\:bg-gray-200:hover {
            background-color: #1E293B !important;
        }
        html.dark .hover\\:bg-brand-lightblue:hover,
        html.dark .hover\\:bg-brand-lightblue\\/50:hover,
        html.dark .hover\\:bg-blue-50:hover,
        html.dark .hover\\:bg-blue-100:hover {
            background-color: rgba(37, 99, 235, 0.28) !important;
        }
        html.dark .hover\\:bg-brand-blue:hover {
            background-color: #2563EB !important;
            color: #FFFFFF !important;
        }

        /* Borders */
        html.dark .border-gray-100,
        html.dark .border-gray-200,
        html.dark .border-gray-300,
        html.dark .border-blue-100,
        html.dark .border-blue-100\\/60,
        html.dark .border-blue-100\\/80,
        html.dark .border-blue-200,
        html.dark .border-brand-lightblue {
            border-color: #1F2937 !important;
        }
        html.dark .divide-gray-100 > :not([hidden]) ~ :not([hidden]),
        html.dark .divide-gray-200 > :not([hidden]) ~ :not([hidden]) {
            border-color: #1F2937 !important;
        }

        /* Typography */
        html.dark .text-gray-900,
        html.dark .text-gray-800 {
            color: #F1F5F9 !important;
        }
        html.dark .text-gray-700 {
            color: #E2E8F0 !important;
        }
        html.dark .text-gray-600,
        html.dark .text-gray-500,
        html.dark .text-gray-400 {
            color: #94A3B8 !important;
        }
        html.dark .text-brand-darkblue {
            color: #93C5FD !important;
        }
        html.dark .text-brand-blue {
            color: #60A5FA !important;
        }

        /* Preserve solid brand buttons & badges contrast */
        html.dark .bg-brand-blue,
        html.dark .bg-brand-blue * {
            color: #FFFFFF !important;
        }
        html.dark .bg-brand-yellow,
        html.dark .bg-brand-yellow.text-brand-darkblue,
        html.dark .bg-brand-yellow .text-brand-darkblue,
        html.dark .bg-yellow-400 .text-brand-darkblue {
            color: #1E3A8A !important;
        }
        html.dark .border-white {
            border-color: #111827 !important;
        }

        /* Form Controls */
        html.dark input:not([type="checkbox"]):not([type="radio"]),
        html.dark textarea,
        html.dark select {
            background-color: #1E293B !important;
            color: #F1F5F9 !important;
            border-color: #334155 !important;
        }
        html.dark input:focus,
        html.dark textarea:focus,
        html.dark select:focus {
            background-color: #0F172A !important;
            border-color: #3B82F6 !important;
        }
        html.dark input::placeholder,
        html.dark textarea::placeholder {
            color: #64748B !important;
        }

        /* Skeleton Shimmer */
        html.dark .skeleton-shimmer {
            background: linear-gradient(90deg, #1E293B 25%, #334155 50%, #1E293B 75%) !important;
            background-size: 200% 100% !important;
        }
    `;

    function injectDarkStyles() {
        if (document.getElementById('fivemart-dark-theme')) return;
        const style = document.createElement('style');
        style.id = 'fivemart-dark-theme';
        style.textContent = DARK_CSS;
        (document.head || document.documentElement).appendChild(style);
    }

    function isDarkPreferred() {
        try {
            return localStorage.getItem(STORAGE_KEY) === 'dark';
        } catch (e) {
            return false;
        }
    }

    function syncThemeButtons(isDark) {
        document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
            const icon = btn.querySelector('i');
            if (icon) {
                icon.className = isDark
                    ? 'fa-solid fa-sun text-brand-yellow text-sm sm:text-base'
                    : 'fa-solid fa-moon text-sm sm:text-base';
            }
            btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
            btn.setAttribute('title', isDark ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap');
        });
    }

    function applyFiveMartTheme(theme) {
        const isDark = theme === 'dark';
        injectDarkStyles();
        document.documentElement.classList.toggle('dark', isDark);
        try {
            localStorage.setItem(STORAGE_KEY, isDark ? 'dark' : 'light');
        } catch (e) {}
        syncThemeButtons(isDark);
    }

    window.toggleFiveMartTheme = function () {
        const currentlyDark = document.documentElement.classList.contains('dark');
        applyFiveMartTheme(currentlyDark ? 'light' : 'dark');
    };

    window.applyFiveMartTheme = applyFiveMartTheme;

    injectDarkStyles();
    if (isDarkPreferred()) {
        document.documentElement.classList.add('dark');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            syncThemeButtons(document.documentElement.classList.contains('dark'));
        });
    } else {
        syncThemeButtons(document.documentElement.classList.contains('dark'));
    }
})();
