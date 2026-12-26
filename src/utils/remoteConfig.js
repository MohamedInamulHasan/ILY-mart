import { setOverlayApiBaseUrl } from './floatingOverlay';

export const APP_VERSION_CODE = 86;
export const APP_VERSION_NAME = '9.5';
export const DEFAULT_API_BASE_URL = 'https://ily-mart.onrender.com/api';
export const REMOTE_CONFIG_URL = 'https://homly-app.vercel.app/config.json';
export const DEFAULT_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.ilayangudimart.app';

const STORAGE_KEY_API_URL = 'ilymart_remote_api_base_url';
let apiUrlListener = null;

const normalizeApiBaseUrl = (url) => {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim().replace(/\/+$/, '');
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return '';
    // Never stick to old suspended Render domain
    if (trimmed.includes('homly-backend-aash.onrender.com')) return '';
    return trimmed;
};

export const getActiveApiBaseUrl = () => {
    try {
        const stored = normalizeApiBaseUrl(localStorage.getItem(STORAGE_KEY_API_URL));
        if (stored) return stored;
    } catch {}
    return DEFAULT_API_BASE_URL;
};

export const registerApiBaseUrlUpdater = (fn) => {
    apiUrlListener = fn;
};

export const applyRemoteApiBaseUrl = (nextUrl) => {
    const cleanUrl = normalizeApiBaseUrl(nextUrl);
    if (!cleanUrl) return false;

    const currentUrl = getActiveApiBaseUrl();
    try {
        localStorage.setItem(STORAGE_KEY_API_URL, cleanUrl);
    } catch {}

    setOverlayApiBaseUrl(cleanUrl);

    if (cleanUrl !== currentUrl) {
        if (typeof apiUrlListener === 'function') {
            try {
                apiUrlListener(cleanUrl);
            } catch {}
        }
        try {
            window.dispatchEvent(new CustomEvent('api-base-url:updated', { detail: cleanUrl }));
        } catch {}
        return true;
    }
    return false;
};

export const fetchRemoteConfig = async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);
    try {
        const res = await fetch(`${REMOTE_CONFIG_URL}?t=${Date.now()}`, {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
            headers: {
                Accept: 'application/json'
            }
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (data && typeof data === 'object') {
            if (data.apiBaseUrl) {
                applyRemoteApiBaseUrl(data.apiBaseUrl);
            }
            return data;
        }
        return null;
    } catch {
        return null;
    } finally {
        clearTimeout(timeoutId);
    }
};
