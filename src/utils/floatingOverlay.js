import { Capacitor, registerPlugin } from '@capacitor/core';
import { formatOrderDeliveryTime } from './storeHelpers';

// Register the custom native plugin
export const FloatingOverlay = registerPlugin('FloatingOverlay');

/**
 * Checks if running on native Android device
 */
export const isNativeAndroid = () => {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
};

/**
 * Check if the "Display Over Other Apps" permission is granted
 */
export const checkOverlayPermission = async () => {
    if (!isNativeAndroid()) return true;
    try {
        const res = await FloatingOverlay.checkPermission();
        return !!res?.granted;
    } catch (err) {
        console.warn('Error checking overlay permission:', err);
        return false;
    }
};

/**
 * Request "Display Over Other Apps" permission (opens phone Settings)
 */
export const requestOverlayPermission = async () => {
    if (!isNativeAndroid()) return true;
    try {
        const res = await FloatingOverlay.requestPermission();
        return !!res?.granted;
    } catch (err) {
        console.warn('Error requesting overlay permission:', err);
        return false;
    }
};

/**
 * Directly open Android System Settings for "Display Over Other Apps"
 * Allows user to toggle permission ON or OFF.
 */
export const openOverlaySettings = async () => {
    if (!isNativeAndroid()) return false;
    try {
        const res = await FloatingOverlay.openOverlaySettings();
        return !!res?.success;
    } catch (err) {
        console.warn('Error opening overlay settings:', err);
        return false;
    }
};

/**
 * Show the Porter-style floating draggable logo on phone screen
 */
export const showFloatingOverlay = async () => {
    if (!isNativeAndroid()) return;
    try {
        await FloatingOverlay.show();
    } catch (err) {
        console.warn('Error showing floating overlay:', err);
    }
};

/**
 * Hide the floating logo when app is opened in foreground
 */
export const hideFloatingOverlay = async () => {
    if (!isNativeAndroid()) return;
    try {
        await FloatingOverlay.hide();
    } catch (err) {
        console.warn('Error hiding floating overlay:', err);
    }
};

/**
 * Porter Partner style: wake up screen and display incoming order alert on screen
 */
export const triggerIncomingOrderAlert = async () => {
    if (!isNativeAndroid()) return;
    try {
        await FloatingOverlay.triggerIncomingAlert();
    } catch (err) {
        console.warn('Error triggering incoming order alert:', err);
    }
};

/**
 * Save auth token to Android Native SharedPreferences so the background service
 * can poll for new orders when the app is swiped away / closed.
 */
export const setOverlayAuthToken = async (token) => {
    if (!isNativeAndroid() || !token) return;
    try {
        await FloatingOverlay.setAuthToken({ token });
    } catch (err) {
        console.warn('Error setting overlay auth token:', err);
    }
};

/**
 * Display the Porter-style floating alert card over other apps for a new order
 */
export const showPorterOrderCard = async (order) => {
    if (!isNativeAndroid() || !order) return;
    try {
        const rawTime = order.scheduledDeliveryTime || order.deliveryTime || order.shippingAddress?.deliveryTime;
        const isValid = rawTime && String(rawTime).trim().toLowerCase() !== 'null' && String(rawTime).trim().toLowerCase() !== 'undefined' && String(rawTime).trim() !== '';
        const timeDisplay = isValid ? (formatOrderDeliveryTime(order) || rawTime) : 'Not Mentioned';

        const sanitizedOrder = {
            ...order,
            scheduledDeliveryTime: timeDisplay,
            deliveryTime: timeDisplay,
            shippingAddress: order.shippingAddress ? {
                ...order.shippingAddress,
                deliveryTime: timeDisplay
            } : undefined
        };

        await FloatingOverlay.showPorterOrderCard(sanitizedOrder);
    } catch (err) {
        console.warn('Error showing Porter order card:', err);
    }
};

/**
 * Dismiss the floating Porter order card
 */
export const dismissPorterOrderCard = async () => {
    if (!isNativeAndroid()) return;
    try {
        await FloatingOverlay.dismissPorterOrderCard();
    } catch (err) {
        console.warn('Error dismissing Porter order card:', err);
    }
};

/**
 * Notify the native service whether there are active or pending delivery orders.
 * The floating logo will ONLY display when hasActive || hasPending is true.
 */
export const setOverlayOrdersState = async ({ hasActive, hasPending, activeOrderId }) => {
    if (!isNativeAndroid()) return;
    try {
        await FloatingOverlay.setOrdersState({
            hasActive: !!hasActive,
            hasPending: !!hasPending,
            activeOrderId: activeOrderId || localStorage.getItem('active_delivery_order_id') || ''
        });
    } catch (err) {
        console.warn('Error setting overlay orders state:', err);
    }
};

/**
 * Notify the native service whether there is an active accepted delivery order.
 * Kept for backward compatibility.
 */
export const setOverlayHasAcceptedOrder = async (hasAcceptedOrder, activeOrderId) => {
    if (!isNativeAndroid()) return;
    try {
        await FloatingOverlay.setHasAcceptedOrder({ 
            hasAcceptedOrder: !!hasAcceptedOrder,
            activeOrderId: activeOrderId || localStorage.getItem('active_delivery_order_id') || ''
        });
    } catch (err) {
        console.warn('Error setting overlay accepted order state:', err);
    }
};

/**
 * Notify the native service whether a delivery panel session is currently active.
 * When false, the background service is completely stopped and will not poll or alert.
 */
export const setOverlayDeliverySessionActive = async (active) => {
    if (!isNativeAndroid()) return;
    try {
        await FloatingOverlay.setDeliverySessionActive({ active: !!active });
    } catch (err) {
        console.warn('Error setting overlay delivery session active:', err);
    }
};

/**
 * Notify the native service whether a store admin panel session is currently active.
 * Sets the active storeId and storeName so native background polling only alerts for this store.
 */
export const setOverlayStoreSessionActive = async (active, storeId = '', storeName = '') => {
    if (!isNativeAndroid()) return;
    try {
        await FloatingOverlay.setStoreSessionActive({ 
            active: !!active,
            storeId: String(storeId || ''),
            storeName: String(storeName || '')
        });
    } catch (err) {
        console.warn('Error setting overlay store session active:', err);
    }
};

/**
 * Safely open external URLs (like Google Maps) using native Android Intent.ACTION_VIEW.
 * This guarantees the URL opens in Google Maps or default browser and NEVER crashes WebView.
 */
export const openExternalUrlNative = async (url) => {
    if (!isNativeAndroid() || !url) return false;
    try {
        await FloatingOverlay.openExternalUrl({ url: String(url).trim() });
        return true;
    } catch (err) {
        console.warn('Native openExternalUrl failed:', err);
        return false;
    }
};

/**
 * Directly fetch device hardware GPS / Network location via Android LocationManager.
 * Instant response using cached location if available, or direct single update.
 */
export const getNativeDeviceLocation = async () => {
    if (!isNativeAndroid()) return null;
    try {
        const res = await FloatingOverlay.getNativeLocation();
        if (res && typeof res.latitude === 'number' && typeof res.longitude === 'number') {
            return {
                latitude: res.latitude,
                longitude: res.longitude,
                accuracy: res.accuracy || 10,
                provider: res.provider || 'native_android'
            };
        }
    } catch (err) {
        console.warn('Native getNativeLocation error:', err);
    }
    return null;
};

/**
 * Prompts user to turn ON device location (GPS) via Google Play Services resolution popup:
 * "To continue, turn on device location, which uses Google's location service" with [No thanks] and [OK].
 * When the user taps [OK], Android turns on location automatically without leaving the app!
 */
export const promptDeviceLocationEnable = async () => {
    if (!isNativeAndroid()) return { enabled: true };
    try {
        const res = await FloatingOverlay.promptEnableLocation();
        return res || { enabled: false };
    } catch (err) {
        console.warn('Native promptEnableLocation error:', err);
        return { enabled: false };
    }
};

/**
 * Requests location runtime permission from Android OS if not granted:
 * "Allow ILY-mart to access this device's location?"
 */
export const requestDeviceLocationPermission = async () => {
    if (!isNativeAndroid()) return { granted: true };
    try {
        const res = await FloatingOverlay.requestLocationPermission();
        return res || { granted: false };
    } catch (err) {
        console.warn('Native requestLocationPermission error:', err);
        return { granted: false };
    }
};

export const setOverlayApiBaseUrl = async (apiBaseUrl) => {
    if (!isNativeAndroid() || !apiBaseUrl) return;
    try {
        await FloatingOverlay.setApiBaseUrl({ apiBaseUrl });
    } catch (err) {
        console.warn('Error setting overlay API base URL:', err);
    }
};
