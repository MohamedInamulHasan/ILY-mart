// Helper function to get store name by storeId
// Add this to any component that needs to display store names
// Usage: const storeName = getStoreName(item.storeId, stores);

export const getStoreName = (storeId, stores) => {
    // Handle missing parameters
    if (!storeId) {
        // console.warn('getStoreName: storeId is missing'); // Remove warning to reduce noise
        return 'Unknown Store';
    }

    // Check if storeId is likely a populated object (has name field)
    if (typeof storeId === 'object' && storeId.name) {
        return storeId.name;
    }

    // Check if storeId is an object but maybe just has _id (unlikely with select: 'name' but possible)
    const idToSearch = (typeof storeId === 'object' && (storeId._id || storeId.id))
        ? (storeId._id || storeId.id)
        : storeId;

    if (!stores || !Array.isArray(stores)) {
        // console.warn('getStoreName: stores array is missing or invalid');
        return 'Unknown Store';
    }

    // Find the store by ID
    const store = stores.find(s => {
        const sId = s._id || s.id;
        return sId === idToSearch || String(sId) === String(idToSearch);
    });

    if (!store) {
        // console.warn(`getStoreName: Store not found for storeId: ${idToSearch}`);
        return 'Unknown Store';
    }

    return store.name || 'Unknown Store';
};

// Parse time string (HH:MM) to minutes since midnight
export const parseTime = (timeString) => {
    if (!timeString) return null;
    const [hours, minutes] = timeString.split(':').map(Number);
    if (isNaN(hours) || isNaN(minutes)) return null;
    return hours * 60 + minutes;
};

// Convert HH:mm to 12-hour format (e.g., "13:00" -> "1:00 PM")
export const formatTime12h = (time24) => {
    if (!time24) return '';
    try {
        const [hours, minutes] = time24.split(':');
        const h = parseInt(hours);
        const ampm = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 || 12;
        return `${h12}:${minutes} ${ampm}`;
    } catch (e) {
        return time24;
    }
};

// Convert HH:mm or period|HH:mm to 12-hour range format (e.g., "13:00" -> "1 PM - 2 PM", "today|11:00" -> "Today, 11 AM - 12 PM")
export const formatDeliveryRange = (time24, language = 'en') => {
    if (!time24 || String(time24).trim().toLowerCase() === 'null' || String(time24).trim().toLowerCase() === 'undefined') return '';
    try {
        let rawTime = time24;
        let prefix = '';

        if (typeof time24 === 'string' && time24.includes('|')) {
            const parts = time24.split('|');
            const period = parts[0].trim().toLowerCase();
            rawTime = parts[1];
            if (period === 'today') {
                prefix = language === 'ta' ? 'இன்று, ' : 'Today, ';
            } else if (period === 'tomorrow') {
                prefix = language === 'ta' ? 'நாளை, ' : 'Tomorrow, ';
            }
        }

        const [hours, minutes] = String(rawTime).split(':');
        const hStart = parseInt(hours, 10);
        if (isNaN(hStart)) {
            const trimmed = String(time24).trim();
            if (trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'undefined') return '';
            return trimmed;
        }
        const hEnd = (hStart + 1) % 24;

        const formatShortTime = (h, m) => {
            const ampmStr = h >= 12 ? ' PM' : ' AM';
            const h12 = h % 12 || 12;
            const mStr = parseInt(m, 10) === 0 ? '' : `:${m}`;
            return `${h12}${mStr}${ampmStr}`;
        };

        const range = `${formatShortTime(hStart, minutes)} - ${formatShortTime(hEnd, minutes)}`;
        return `${prefix}${range}`;
    } catch (e) {
        return '';
    }
};

// Convert Date or ISO string or period|HH:mm string to 12-hour range format
export const formatDeliveryRangeFromDate = (date, language = 'en') => {
    if (!date || String(date).trim().toLowerCase() === 'null' || String(date).trim().toLowerCase() === 'undefined') return '';
    try {
        if (typeof date === 'string' && date.includes('|')) {
            return formatDeliveryRange(date, language);
        }

        const d = new Date(date);
        if (isNaN(d.getTime())) return formatDeliveryRange(String(date), language);

        const now = new Date();
        const isToday = d.toDateString() === now.toDateString();
        const tomorrow = new Date(now);
        tomorrow.setDate(tomorrow.getDate() + 1);
        const isTomorrow = d.toDateString() === tomorrow.toDateString();

        const hStart = d.getHours();
        const mStart = d.getMinutes().toString().padStart(2, '0');
        const hEnd = (hStart + 1) % 24;

        const formatShortTime = (h, m) => {
            const ampmStr = h >= 12 ? ' PM' : ' AM';
            const h12 = h % 12 || 12;
            const mStr = parseInt(m, 10) === 0 ? '' : `:${m}`;
            return `${h12}${mStr}${ampmStr}`;
        };

        const timeStr = `${formatShortTime(hStart, mStart)} - ${formatShortTime(hEnd, mStart)}`;
        if (isTomorrow) {
            return language === 'ta' ? `நாளை, ${timeStr}` : `Tomorrow, ${timeStr}`;
        }
        if (isToday) {
            return language === 'ta' ? `இன்று, ${timeStr}` : `Today, ${timeStr}`;
        }
        return timeStr;
    } catch (e) {
        return '';
    }
};

/**
 * Calculates available delivery schedule timing slots.
 * Rules:
 * - Uses configured delivery times if available, or default operating hours (09:00 - 21:00).
 * - Slots are sorted chronologically.
 * - For today: a slot HH:mm is available if current time has at least 30 mins remaining
 *   in the delivery window (window ends at slot + 60 mins -> currentMinutes <= slotStartMinutes + 30).
 * - If today has available time slots, returns ONLY today's slots (does not show tomorrow).
 * - If all slots for today have passed (no today slots left), ONLY then returns tomorrow's slots.
 */
export const getAvailableDeliverySlots = (configuredTimes, period = 'today') => {
    const defaultWorkingHours = [
        '09:00', '10:00', '11:00', '12:00', '13:00', '14:00',
        '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'
    ];

    let rawTimes = [];
    if (Array.isArray(configuredTimes) && configuredTimes.length > 0) {
        rawTimes = [...configuredTimes];
    } else {
        rawTimes = defaultWorkingHours;
    }

    // Sort chronologically
    rawTimes.sort((a, b) => {
        const cleanA = a.includes('|') ? a.split('|')[1] : a;
        const cleanB = b.includes('|') ? b.split('|')[1] : b;
        const [hA, mA] = cleanA.split(':').map(Number);
        const [hB, mB] = cleanB.split(':').map(Number);
        return (hA * 60 + (mA || 0)) - (hB * 60 + (mB || 0));
    });

    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    // Today's available slots:
    // Slot window is 60 minutes long. A slot is available if there is at least 30 minutes left before window ends
    // i.e., currentMinutes <= slotStartMinutes + 30
    const todaySlots = rawTimes.filter(slot => {
        const cleanSlot = slot.includes('|') ? slot.split('|')[1] : slot;
        const [h, m] = cleanSlot.split(':').map(Number);
        const slotStartMinutes = h * 60 + (m || 0);
        return currentMinutes <= slotStartMinutes + 30;
    });

    const result = [];

    // If caller specifically requested 'tomorrow'
    if (period === 'tomorrow') {
        rawTimes.forEach(slot => {
            const cleanSlot = slot.includes('|') ? slot.split('|')[1] : slot;
            result.push(`tomorrow|${cleanSlot}`);
        });
        return result;
    }

    // If today has available time slots, show ONLY today's slots (never show tomorrow)
    if (todaySlots.length > 0) {
        todaySlots.forEach(slot => {
            const cleanSlot = slot.includes('|') ? slot.split('|')[1] : slot;
            result.push(`today|${cleanSlot}`);
        });
        return result;
    }

    // If NO today time slots are available (all have passed or none available today), ONLY then show tomorrow
    rawTimes.forEach(slot => {
        const cleanSlot = slot.includes('|') ? slot.split('|')[1] : slot;
        result.push(`tomorrow|${cleanSlot}`);
    });

    return result;
};

// Get current time in minutes since midnight
export const getCurrentTimeInMinutes = () => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
};

// Helper to resolve opening & closing minutes from store object (supports 24h fields & timing string)
export const getStoreOpenCloseMinutes = (store) => {
    if (!store) return null;

    if (store.openingTime && store.closingTime) {
        const openingMinutes = parseTime(store.openingTime);
        const closingMinutes = parseTime(store.closingTime);
        if (openingMinutes !== null && closingMinutes !== null) {
            return { openingMinutes, closingMinutes };
        }
    }

    if (store.timing) {
        const match = store.timing.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
        if (match) {
            let openHour = parseInt(match[1]);
            const openMin = parseInt(match[2]);
            const openPeriod = match[3];
            let closeHour = parseInt(match[4]);
            const closeMin = parseInt(match[5]);
            const closePeriod = match[6];

            if (openPeriod && openPeriod.toUpperCase() === 'PM' && openHour !== 12) {
                openHour += 12;
            } else if (openPeriod && openPeriod.toUpperCase() === 'AM' && openHour === 12) {
                openHour = 0;
            }

            if (closePeriod && closePeriod.toUpperCase() === 'PM' && closeHour !== 12) {
                closeHour += 12;
            } else if (closePeriod && closePeriod.toUpperCase() === 'AM' && closeHour === 12) {
                closeHour = 0;
            }

            return {
                openingMinutes: openHour * 60 + openMin,
                closingMinutes: closeHour * 60 + closeMin
            };
        }
    }

    return null;
};

// Check if current time falls within store opening and closing hours
export const isWithinStoreHours = (store) => {
    if (!store) return true;
    if (store.timingType === 'permanent') return true;

    const bounds = getStoreOpenCloseMinutes(store);
    if (!bounds) return true;

    const { openingMinutes, closingMinutes } = bounds;
    const currentMinutes = getCurrentTimeInMinutes();

    if (closingMinutes < openingMinutes) {
        return currentMinutes >= openingMinutes || currentMinutes < closingMinutes;
    } else if (closingMinutes === openingMinutes) {
        return true;
    } else {
        return currentMinutes >= openingMinutes && currentMinutes < closingMinutes;
    }
};

// Stores are NOT marked closed based on opening/closing schedule; users can browse & search anytime
// Only explicit manual close (isManuallyClosed) closes a store
export const isStoreOpen = (store) => {
    if (!store) return true;
    if (store.isManuallyClosed) return false;
    return true;
};

// Generate 1-hour schedule slots (e.g. 5 PM - 9 PM -> ['17:00', '18:00', '19:00', '20:00']) from store opening/closing hours
export const getStoreOperatingSlots = (store) => {
    const bounds = getStoreOpenCloseMinutes(store);
    if (!bounds) return [];

    let { openingMinutes, closingMinutes } = bounds;
    if (closingMinutes === openingMinutes) return [];
    if (closingMinutes < openingMinutes) {
        closingMinutes += 24 * 60;
    }

    const slots = [];
    let cur = openingMinutes;
    while (cur + 60 <= closingMinutes) {
        const normalized = cur % (24 * 60);
        const h = Math.floor(normalized / 60).toString().padStart(2, '0');
        const m = (normalized % 60).toString().padStart(2, '0');
        slots.push(`${h}:${m}`);
        cur += 60;
    }

    // Fallback if total duration is < 60 mins
    if (slots.length === 0 && openingMinutes < closingMinutes) {
        const h = Math.floor((openingMinutes % (24 * 60)) / 60).toString().padStart(2, '0');
        const m = (openingMinutes % 60).toString().padStart(2, '0');
        slots.push(`${h}:${m}`);
    }

    return slots;
};

// True if a daily-timed store is currently outside its opening hours (used to show schedule timing in Checkout)
export const isStoreOutsideHours = (store) => {
    if (!store) return false;
    if (store.timingType === 'permanent') return false;
    return !isWithinStoreHours(store);
};

// True if store requires schedule timing at checkout (either explicitly scheduled OR currently outside daily hours)
export const isStoreScheduledForCheckout = (store) => {
    if (!store) return false;
    return isStoreScheduled(store) || isStoreOutsideHours(store);
};

// Resolve the effective delivery slot array for a store at checkout / product details
export const getStoreEffectiveDeliverySlots = (store) => {
    if (!store) return null;
    if (isStoreScheduled(store) && Array.isArray(store.deliveryTimes) && store.deliveryTimes.length > 0) {
        return store.deliveryTimes;
    }
    if (store.timingType !== 'permanent') {
        const operatingSlots = getStoreOperatingSlots(store);
        if (operatingSlots.length > 0) return operatingSlots;
    }
    if (Array.isArray(store.deliveryTimes) && store.deliveryTimes.length > 0) {
        return store.deliveryTimes;
    }
    if (Array.isArray(store.scheduleTimes) && store.scheduleTimes.length > 0) {
        return store.scheduleTimes;
    }
    return null;
};

// Check if a product is currently scheduled to be available
export const isProductScheduled = (product) => {
    if (!product || !product.useTimeLimit) return true;
    
    const openingMinutes = parseTime(product.openingTime || '00:00');
    const closingMinutes = parseTime(product.closingTime || '23:59');
    const currentMinutes = getCurrentTimeInMinutes();

    if (openingMinutes === null || closingMinutes === null) return true;

    if (openingMinutes <= closingMinutes) {
        return currentMinutes >= openingMinutes && currentMinutes < closingMinutes;
    } else {
        return currentMinutes >= openingMinutes || currentMinutes < closingMinutes;
    }
};

// Get the formatted availability label for a timed product
// e.g. "10:00 AM – 2:00 PM"
export const getProductTimeLabel = (product) => {
    if (!product || !product.useTimeLimit) return null;
    const open = formatTime12h(product.openingTime || '00:00');
    const close = formatTime12h(product.closingTime || '23:59');
    return `${open} – ${close}`;
};

// Get the formatted availability label for a timed store
// e.g. "9:00 AM – 9:00 PM"
export const getStoreTimeLabel = (store) => {
    if (!store || store.timingType === 'permanent' || store.isManuallyClosed) return null;
    if (store.openingTime && store.closingTime) {
        return `${formatTime12h(store.openingTime)} – ${formatTime12h(store.closingTime)}`;
    }
    return null;
};

export const calculateDeliveryCharge = (items, stores = []) => {
    try {
        if (!items || !Array.isArray(items) || items.length === 0) return 0;

        const resolveStoreDeliveryCharge = (item) => {
            if (!item) return null;
            if (item.storeId && typeof item.storeId === 'object' && item.storeId.deliveryCharge !== undefined && item.storeId.deliveryCharge !== null) {
                return Number(item.storeId.deliveryCharge);
            }
            const rawStoreId = item.storeId?._id || item.storeId || item.product?.storeId?._id || item.product?.storeId;
            if (rawStoreId && Array.isArray(stores) && stores.length > 0) {
                const matched = stores.find(s => String(s._id || s.id) === String(rawStoreId));
                if (matched && matched.deliveryCharge !== undefined && matched.deliveryCharge !== null) {
                    return Number(matched.deliveryCharge);
                }
            }
            if (item.storeName && Array.isArray(stores) && stores.length > 0) {
                const cleanName = String(item.storeName).trim().toLowerCase();
                const matched = stores.find(s => String(s.name || '').trim().toLowerCase() === cleanName);
                if (matched && matched.deliveryCharge !== undefined && matched.deliveryCharge !== null) {
                    return Number(matched.deliveryCharge);
                }
            }
            return null;
        };

        const uniqueStoreIds = new Set();
        let firstResolvedCharge = null;

        items.forEach(item => {
            if (!item) return;
            const rawStoreId = item.storeId?._id || item.storeId || item.product?.storeId?._id || item.product?.storeId;
            if (rawStoreId) {
                const str = typeof rawStoreId === 'object' ? (rawStoreId._id || String(rawStoreId)) : String(rawStoreId);
                uniqueStoreIds.add(str);
            }
            if (firstResolvedCharge === null) {
                const resolved = resolveStoreDeliveryCharge(item);
                if (resolved !== null && !isNaN(resolved)) {
                    firstResolvedCharge = Math.max(0, resolved);
                }
            }
        });

        const baseCharge = firstResolvedCharge !== null ? firstResolvedCharge : 20;
        const storeCount = uniqueStoreIds.size;
        if (storeCount <= 1) return baseCharge;
        return baseCharge + (storeCount - 1) * 10;
    } catch (err) {
        console.warn('calculateDeliveryCharge fallback error:', err);
        return 20;
    }
};

// Check if a store is active and not hidden
export const isStoreActiveAndVisible = (store) => {
    if (!store) return false;
    if (store.isActive === false) return false;
    if (store.isHidden === true) return false;
    if (store.isHomeHidden === true) return false;
    return true;
};

// Check if a product belongs to an active, non-hidden store
export const isProductFromActiveStore = (product, stores = []) => {
    if (!product) return false;
    // Check product's own availability/hidden flags
    if (product.isAvailable === false || product.isHidden === true) return false;

    // Check populated storeId object if available
    if (product.storeId && typeof product.storeId === 'object') {
        if (!isStoreActiveAndVisible(product.storeId)) return false;
    }

    // Check against stores array if available
    const storeId = String(product.storeId?._id || product.storeId || '');
    if (storeId && Array.isArray(stores) && stores.length > 0) {
        const found = stores.find(s => String(s._id || s.id) === storeId);
        // If the store is explicitly known in stores array and is hidden/inactive:
        if (found && !isStoreActiveAndVisible(found)) return false;
        // If stores list has active stores and this store is missing from active stores:
        const activeStores = stores.filter(isStoreActiveAndVisible);
        if (activeStores.length > 0 && !activeStores.some(s => String(s._id || s.id) === storeId)) {
            return false;
        }
    }

    return true;
};

/**
 * Checks whether a store is configured for "Schedule Timing" (versus Instant Delivery).
 * Supports both modern deliveryType field and fallback timing field encoded tag [scheduled].
 */
export const isStoreScheduled = (store) => {
    if (!store) return false;
    if (store.deliveryType === 'scheduled') return true;
    if (store.deliveryType === 'instant') return false;
    if (typeof store.timing === 'string' && store.timing.includes('[scheduled]')) return true;
    return false;
};
