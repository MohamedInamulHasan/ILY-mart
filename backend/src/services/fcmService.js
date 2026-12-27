import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import User from '../models/User.js';
import Order from '../models/Order.js';
import Store from '../models/Store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export let firebaseInitError = null;

// Initialize Firebase Admin SDK
export const initFirebaseAdmin = () => {
    if (getApps().length > 0) return true;

    try {
        let serviceAccount = null;
        if (process.env.FIREBASE_SERVICE_ACCOUNT) {
            let raw = process.env.FIREBASE_SERVICE_ACCOUNT.trim();
            if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
                raw = raw.slice(1, -1).trim();
            }

            let jsonText = raw;
            if (!raw.startsWith('{')) {
                // Base64 encoded string: strip any whitespace/newlines and decode
                const cleanB64 = raw.replace(/\s+/g, '');
                jsonText = Buffer.from(cleanB64, 'base64').toString('utf8');
            }

            try {
                serviceAccount = JSON.parse(jsonText);
            } catch (jsonErr) {
                // Robust fallback: extract required fields if JSON has bad escapes or control chars
                const proj = (jsonText.match(/"project_id"\s*:\s*"([^"]+)"/) || jsonText.match(/project_id['"]?\s*:\s*['"]([^'"]+)/) || [])[1];
                const email = (jsonText.match(/"client_email"\s*:\s*"([^"]+)"/) || jsonText.match(/client_email['"]?\s*:\s*['"]([^'"]+)/) || [])[1];
                const keyMatch = jsonText.match(/(-----BEGIN[\s\S]+?-----END[^\n\r"]+)/);

                if (proj && email && keyMatch) {
                    serviceAccount = {
                        project_id: proj,
                        client_email: email,
                        private_key: keyMatch[1].replace(/\\n/g, '\n').replace(/\\r/g, '') + '\n'
                    };
                } else {
                    const keys = [...jsonText.matchAll(/"([a-zA-Z0-9_-]+)"\s*:/g)].map(m => m[1]);
                    const snippet = jsonText.slice(Math.max(0, 160), 220).replace(/[\r\n]+/g, ' ');
                    throw new Error(`JSON.parse failed (${jsonErr.message}). Found keys: [${keys.join(', ')}]. Snippet@176: "${snippet}". hasBegin: ${jsonText.includes('BEGIN')}`);
                }
            }
        } else {
            const serviceAccountPath = join(__dirname, '../config/firebase-service-account.json');
            if (existsSync(serviceAccountPath)) {
                serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf8'));
            } else {
                console.warn('⚠️ No firebase-service-account.json found and FIREBASE_SERVICE_ACCOUNT env var not set.');
            }
        }

        if (serviceAccount) {
            // Fix private_key newlines (Render often escapes \n to \\n or vice versa)
            if (serviceAccount.private_key && typeof serviceAccount.private_key === 'string') {
                serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
            }

            initializeApp({
                credential: cert(serviceAccount)
            });
            console.log('✅ Firebase Admin SDK initialized successfully');
            firebaseInitError = null;
            return true;
        }
    } catch (err) {
        firebaseInitError = err.message;
        console.error('❌ Firebase Admin SDK initialization failed:', err.message);
        return false;
    }
    return false;
};

// Initial boot attempt
initFirebaseAdmin();

// Map order status to notification content
const getNotificationContent = (status) => {
    const normalized = (status || '').trim();
    const map = {
        'Processing':       { title: '✅ Order Placed!',         body: 'Your order has been placed successfully. We\'ll start preparing it soon.' },
        'Confirmed':        { title: '📦 Order Confirmed!',      body: 'Your order is confirmed and being packed for delivery.' },
        'Accepted':         { title: '🛵 Order Accepted!',       body: 'Your order has been accepted by our delivery partner.' },
        'Out for Delivery': { title: '🛵 Out for Delivery!',     body: 'Your delivery partner is on the way. Get ready!' },
        'Shipped':          { title: '🚚 Order Shipped!',        body: 'Your order is on its way to you.' },
        'Delivered':        { title: '🎉 Order Delivered!',      body: 'Your order has been delivered. Enjoy your purchase!' },
        'Cancelled':        { title: '❌ Order Cancelled',       body: 'Your order has been cancelled. We\'re sorry for the inconvenience.' },
    };
    return map[normalized] || { title: '📋 Order Update', body: `Your order status has been updated to: ${status}` };
};

/**
 * Send FCM push notification to a user for order status update
 * @param {string|ObjectId} userId  - The user's MongoDB ID
 * @param {string} orderId          - The order's MongoDB ID (string)
 * @param {string} status           - The new order status
 */
export const sendOrderPushNotification = async (userId, orderId, status) => {
    try {
        if (getApps().length === 0) {
            console.warn('⚠️ Firebase Admin not initialized, skipping FCM push');
            return;
        }

        const tokensSet = new Set();
        let resolvedUserId = userId;
        let customerPhone = null;

        // 1. Fetch direct FCM token, user ID, and customer phone from Order
        if (orderId) {
            try {
                const order = await Order.findById(orderId).select('fcmToken user shippingAddress');
                if (order?.fcmToken) {
                    tokensSet.add(order.fcmToken);
                }
                if (!resolvedUserId && order?.user) {
                    resolvedUserId = order.user;
                }
                const rawPhone = (order?.shippingAddress?.mobile || order?.shippingAddress?.phone || '').toString().replace(/\D/g, '');
                if (rawPhone) {
                    customerPhone = rawPhone.slice(-10);
                }
            } catch (orderErr) {
                console.warn('⚠️ Could not fetch order for FCM:', orderErr.message);
            }
        }

        // 2. Fetch user's FCM tokens by User ID and by Mobile Number
        const userOrConditions = [];
        if (resolvedUserId) {
            userOrConditions.push({ _id: resolvedUserId });
        }
        if (customerPhone) {
            const phoneRegex = new RegExp(`${customerPhone}$`);
            userOrConditions.push(
                { mobile: customerPhone },
                { mobile: '91' + customerPhone },
                { mobile: phoneRegex },
                { phone: customerPhone },
                { phone: phoneRegex }
            );
        }

        if (userOrConditions.length > 0) {
            try {
                const matchedUsers = await User.find({ $or: userOrConditions }).select('fcmTokens name mobile');
                matchedUsers.forEach(u => {
                    if (Array.isArray(u?.fcmTokens)) {
                        u.fcmTokens.forEach(t => { if (t) tokensSet.add(t); });
                    }
                });
            } catch (userErr) {
                console.warn('⚠️ Could not fetch user tokens for FCM:', userErr.message);
            }
        }

        const tokens = Array.from(tokensSet).filter(Boolean);
        if (tokens.length === 0) {
            console.log(`ℹ️ No FCM tokens for order ${orderId} (user ${resolvedUserId}), skipping push`);
            return;
        }

        const { title, body } = getNotificationContent(status);

        // Build the multicast message with full Android background support
        const message = {
            notification: { title, body },
            data: {
                orderId: orderId ? orderId.toString() : '',
                status: status || '',
                click_action: 'FLUTTER_NOTIFICATION_CLICK',
                type: 'order_update'
            },
            android: {
                notification: {
                    sound: 'default',
                    priority: 'high',
                    channelId: 'order_updates',
                    visibility: 'public',
                    defaultSound: true,
                    defaultVibrateTimings: true
                },
                priority: 'high'
            },
            tokens
        };

        const response = await getMessaging().sendEachForMulticast(message);
        console.log(`📲 FCM sent for order ${orderId} (${status}): ${response.successCount} success, ${response.failureCount} failed across ${tokens.length} token(s)`);

        // Remove invalid/expired tokens
        if (response.failureCount > 0 && resolvedUserId) {
            const expiredTokens = [];
            response.responses.forEach((resp, idx) => {
                if (!resp.success) {
                    const errCode = resp.error?.code;
                    if (
                        errCode === 'messaging/invalid-registration-token' ||
                        errCode === 'messaging/registration-token-not-registered'
                    ) {
                        expiredTokens.push(tokens[idx]);
                    }
                    console.warn(`⚠️ FCM token ${idx} failed:`, resp.error?.code);
                }
            });

            if (expiredTokens.length > 0) {
                await User.findByIdAndUpdate(resolvedUserId, {
                    $pull: { fcmTokens: { $in: expiredTokens } }
                });
                console.log(`🗑️ Removed ${expiredTokens.length} expired FCM token(s) for user ${resolvedUserId}`);
            }
        }
    } catch (err) {
        console.error('❌ sendOrderPushNotification error:', err.message);
    }
};

/**
 * Send high-priority FCM push notification to staff (Store Admin, Delivery Boys, Super Admins)
 * when a new order is placed so their Android device sounds alert even when app is closed!
 */
export const sendStaffNewOrderNotification = async (order) => {
    try {
        if (getApps().length === 0) return;
        if (!order) return;

        const tokensSet = new Set();
        const shortId = (order._id || order.id || '').toString().slice(-6).toUpperCase();
        const rawTotal = order.total ?? order.totalAmount ?? order.totalPrice ?? 0;
        const total = Number(rawTotal).toFixed(0);

        // 1. Identify all store IDs and store details for THIS specific order
        const orderStoreId = order.storeId ? (order.storeId._id || order.storeId).toString() : null;
        const itemStoreIds = (order.items || []).map(it => it.storeId ? (it.storeId._id || it.storeId).toString() : null).filter(Boolean);
        const orderStoreIds = Array.from(new Set([orderStoreId, ...itemStoreIds].filter(Boolean)));

        // Fetch mobiles only for stores in this specific order
        const targetStores = await Store.find({ _id: { $in: orderStoreIds } }).select('mobile _id name').lean();
        const orderStoreMobiles = targetStores.map(s => (s.mobile || '').replace(/\D/g, '').slice(-10)).filter(Boolean);
        const orderStoreMobilePatterns = orderStoreMobiles.map(m => new RegExp(`${m}$`));

        // 2. Super Admins and Delivery Boys (they need to see all orders to dispatch delivery)
        const superAdminAndDeliveryMobiles = [
            '9500171980', '9500171958', '9500171989', // Super Admins
            '9578654411', '9500179180'                // Delivery Boys
        ];
        const platformStaffPatterns = superAdminAndDeliveryMobiles.map(m => new RegExp(`${m}$`));

        // 3. Find recipients:
        // - Platform Delivery Boys and Super Admins (by role or known mobile)
        // - AND ONLY the Store Owners / Store Admins belonging to THIS order's store!
        const staffQuery = {
            $or: [
                { role: { $in: ['delivery_boy', 'admin'] } },
                { mobile: { $in: platformStaffPatterns } },
                // Store owners for THIS order only:
                { storeId: { $in: orderStoreIds } },
                ...(orderStoreMobilePatterns.length > 0 ? [{ mobile: { $in: orderStoreMobilePatterns } }] : [])
            ]
        };

        const staffUsers = await User.find(staffQuery).select('fcmTokens role storeId mobile');

        staffUsers.forEach(u => {
            if (Array.isArray(u?.fcmTokens)) {
                u.fcmTokens.forEach(t => { if (t) tokensSet.add(t); });
            }
        });

        const tokens = Array.from(tokensSet).filter(Boolean);
        if (tokens.length === 0) {
            console.log(`ℹ️ [FCM Staff] No staff FCM tokens found for order #${shortId}`);
            return;
        }

        // CRITICAL FOR ANDROID BACKGROUND EXECUTION:
        // Do NOT include a top-level 'notification' block for staff background alerts!
        // When 'notification' is included, Android System Tray intercepts the push and
        // NEVER invokes FirebaseMessagingService.onMessageReceived() when the app is in the background or closed!
        // A pure DATA-ONLY message with priority 'high' wakes up IlyMartMessagingService.onMessageReceived()
        // so it can acquire WakeLock, play continuous alarm, and display the Porter Order Alert Card over the screen!
        //
        // Keep order payload clean and compact to NEVER hit FCM's strict 4096-byte limit,
        // while including all fields required by FloatingLogoService for instantaneous rich display:
        const shipping = order.shippingAddress || {};
        const custName = (shipping.name || shipping.fullName || order.user?.name || 'Customer').trim();
        const street = (shipping.street || shipping.addressLine1 || shipping.address || '').trim();
        const city = (shipping.city || 'Ilayangudi').trim();
        const custPhone = (shipping.mobile || shipping.phone || order.user?.mobile || '').trim();
        const deliveryFee = Number(order.shipping ?? order.deliveryFee ?? order.deliveryCharge ?? 20);
        const schedTime = order.scheduledDeliveryTime ? new Date(order.scheduledDeliveryTime).toISOString() : (order.deliveryTime || shipping.deliveryTime || '');
        const primaryStore = targetStores[0]?.name || order.storeId?.name || (order.items?.[0]?.storeName) || (order.items?.[0]?.storeId?.name) || 'Store';

        const compactOrder = {
            _id: (order._id || order.id || '').toString(),
            shortId: String(shortId),
            total: Number(rawTotal || 0),
            status: order.status || 'Processing',
            shipping: deliveryFee,
            deliveryFee: deliveryFee,
            deliveryCharge: deliveryFee,
            scheduledDeliveryTime: schedTime,
            deliveryTime: schedTime,
            customerName: custName,
            customerPhone: custPhone,
            street: street,
            city: city,
            dropAddress: street ? `${street}, ${city}` : city,
            pickupStore: primaryStore,
            storeId: orderStoreId || '',
            storeName: primaryStore,
            itemCount: Array.isArray(order.items) ? order.items.length : 1,
            shippingAddress: {
                name: custName,
                street: street,
                city: city,
                mobile: custPhone,
                deliveryTime: schedTime
            },
            items: (order.items || []).slice(0, 5).map(it => ({
                name: it.name || 'Item',
                quantity: it.quantity || 1,
                price: it.price || 0,
                storeName: it.storeName || it.storeId?.name || ''
            })),
            createdAt: order.createdAt ? new Date(order.createdAt).toISOString() : new Date().toISOString()
        };

        const message = {
            tokens,
            data: {
                orderId: (order._id || order.id || '').toString(),
                type: 'NEW_ORDER',
                title: '🚨 New Order Received! #' + shortId,
                body: `New order #${shortId} for ₹${total}. Tap to view details.`,
                shortId: String(shortId),
                total: String(total),
                customerName: custName,
                dropAddress: street ? `${street}, ${city}` : city,
                deliveryCharge: String(deliveryFee),
                scheduledDeliveryTime: schedTime,
                orderJson: JSON.stringify(compactOrder),
                channelId: 'order_updates'
            },
            android: {
                priority: 'high',
                ttl: 300
            }
        };

        const response = await getMessaging().sendEachForMulticast(message);
        console.log(`📲 Staff FCM data alert sent for order #${shortId}: ${response.successCount} success across ${tokens.length} staff device(s)`);
    } catch (err) {
        console.warn('⚠️ sendStaffNewOrderNotification error:', err.message);
    }
};

/**
 * Dismiss the order alert card on staff devices when an order is accepted, cancelled, or delivered
 */
export const sendStaffOrderStatusNotification = async (order, status) => {
    try {
        if (getApps().length === 0) return;
        if (!order) return;

        const orderId = (order._id || order.id || '').toString();
        const shortId = orderId.slice(-6).toUpperCase();

        const orderStoreId = order.storeId ? (order.storeId._id || order.storeId).toString() : null;
        const itemStoreIds = (order.items || []).map(it => it.storeId ? (it.storeId._id || it.storeId).toString() : null).filter(Boolean);
        const orderStoreIds = Array.from(new Set([orderStoreId, ...itemStoreIds].filter(Boolean)));

        const targetStores = await Store.find({ _id: { $in: orderStoreIds } }).select('mobile _id').lean();
        const orderStoreMobiles = targetStores.map(s => (s.mobile || '').replace(/\D/g, '').slice(-10)).filter(Boolean);
        const orderStoreMobilePatterns = orderStoreMobiles.map(m => new RegExp(`${m}$`));

        const staffMobiles = ['9500171980', '9500171958', '9500171989', '9578654411', '9500179180', ...orderStoreMobiles];
        const mobilePatterns = staffMobiles.map(m => new RegExp(`${m}$`));

        const staffUsers = await User.find({
            $or: [
                { role: { $in: ['delivery_boy', 'admin'] } },
                { mobile: { $in: mobilePatterns } },
                { storeId: { $in: orderStoreIds } }
            ]
        }).select('fcmTokens');

        const tokensSet = new Set();
        staffUsers.forEach(u => {
            if (Array.isArray(u?.fcmTokens)) {
                u.fcmTokens.forEach(t => { if (t) tokensSet.add(t); });
            }
        });

        const tokens = Array.from(tokensSet).filter(Boolean);
        if (tokens.length === 0) return;

        const message = {
            tokens,
            data: {
                orderId: orderId,
                type: 'DISMISS_ORDER',
                status: String(status || ''),
                shortId: shortId
            },
            android: {
                priority: 'high',
                ttl: 60
            }
        };

        await getMessaging().sendEachForMulticast(message);
        console.log(`📲 Sent staff DISMISS_ORDER FCM for order #${shortId} (status: ${status})`);
    } catch (err) {
        console.warn('⚠️ sendStaffOrderStatusNotification error:', err.message);
    }
};

/**
 * Send high-priority FCM push alert to Delivery Boys & Super Admins for a new Porter booking
 */
export const sendStaffNewPorterNotification = async (booking) => {
    try {
        if (getApps().length === 0 || !booking) return;

        const staffMobiles = ['9500171980', '9500171958', '9500171989', '9578654411', '9500179180'];
        const mobilePatterns = staffMobiles.map(m => new RegExp(`${m}$`));

        const staffUsers = await User.find({
            $or: [
                { role: { $in: ['delivery_boy', 'admin'] } },
                { mobile: { $in: mobilePatterns } }
            ]
        }).select('fcmTokens');

        const tokensSet = new Set();
        staffUsers.forEach(u => {
            if (Array.isArray(u?.fcmTokens)) {
                u.fcmTokens.forEach(t => { if (t) tokensSet.add(t); });
            }
        });

        const tokens = Array.from(tokensSet).filter(Boolean);
        if (tokens.length === 0) return;

        const bookingId = (booking._id || booking.id || '').toString();
        const shortId = bookingId.slice(-6).toUpperCase();
        const charge = Number(booking.deliveryCharge ?? 20);
        const serviceLabel = booking.serviceLabel || booking.serviceType || 'Parcel & Ride';

        const compactOrder = {
            _id: bookingId,
            shortId,
            isPorter: true,
            bookingType: 'porter',
            serviceType: booking.serviceType,
            serviceLabel,
            total: charge,
            status: booking.status || 'Pending',
            shipping: charge,
            deliveryFee: charge,
            deliveryCharge: charge,
            distanceKm: booking.distanceKm ?? null,
            senderName: booking.senderName || 'Customer',
            senderMobile: booking.senderMobile || '',
            receiverName: booking.receiverName || '',
            receiverMobile: booking.receiverMobile || '',
            customerName: booking.senderName || 'Customer',
            customerPhone: booking.senderMobile || '',
            pickupAddress: booking.pickupAddress || '',
            street: booking.pickupAddress || '',
            city: 'Ilayangudi',
            dropAddress: booking.dropAddress || '',
            pickupStore: serviceLabel,
            storeName: serviceLabel,
            itemCount: 1,
            shippingAddress: {
                name: booking.senderName || 'Customer',
                street: `${booking.pickupAddress || ''} → ${booking.dropAddress || ''}`,
                city: booking.distanceKm != null ? `${booking.distanceKm} km` : 'Ilayangudi',
                mobile: booking.senderMobile || ''
            },
            createdAt: booking.createdAt ? new Date(booking.createdAt).toISOString() : new Date().toISOString()
        };

        const message = {
            tokens,
            data: {
                orderId: bookingId,
                porterId: bookingId,
                isPorter: 'true',
                type: 'NEW_ORDER',
                title: `🚚 New Parcel & Ride! #${shortId}`,
                body: `${serviceLabel} • ₹${charge} (${booking.pickupAddress || ''} → ${booking.dropAddress || ''})`,
                shortId,
                total: String(charge),
                customerName: booking.senderName || 'Customer',
                dropAddress: booking.dropAddress || '',
                deliveryCharge: String(charge),
                orderJson: JSON.stringify(compactOrder),
                channelId: 'order_updates'
            },
            android: {
                priority: 'high',
                ttl: 300
            }
        };

        const response = await getMessaging().sendEachForMulticast(message);
        console.log(`📲 Staff Porter FCM sent for #${shortId}: ${response.successCount} success`);
    } catch (err) {
        console.warn('⚠️ sendStaffNewPorterNotification error:', err.message);
    }
};

/**
 * Dismiss Porter alert on staff devices once accepted/completed/cancelled
 */
export const sendStaffPorterStatusNotification = async (booking, status) => {
    try {
        if (getApps().length === 0 || !booking) return;

        const staffMobiles = ['9500171980', '9500171958', '9500171989', '9578654411', '9500179180'];
        const mobilePatterns = staffMobiles.map(m => new RegExp(`${m}$`));

        const staffUsers = await User.find({
            $or: [
                { role: { $in: ['delivery_boy', 'admin'] } },
                { mobile: { $in: mobilePatterns } }
            ]
        }).select('fcmTokens');

        const tokensSet = new Set();
        staffUsers.forEach(u => {
            if (Array.isArray(u?.fcmTokens)) {
                u.fcmTokens.forEach(t => { if (t) tokensSet.add(t); });
            }
        });

        const tokens = Array.from(tokensSet).filter(Boolean);
        if (tokens.length === 0) return;

        const bookingId = (booking._id || booking.id || '').toString();
        const shortId = bookingId.slice(-6).toUpperCase();

        await getMessaging().sendEachForMulticast({
            tokens,
            data: {
                orderId: bookingId,
                porterId: bookingId,
                type: 'DISMISS_ORDER',
                status: String(status || ''),
                shortId
            },
            android: { priority: 'high', ttl: 60 }
        });
    } catch (err) {
        console.warn('⚠️ sendStaffPorterStatusNotification error:', err.message);
    }
};

const collectBroadcastTokens = async () => {
    const [users, orderTokens] = await Promise.all([
        User.find({
            $or: [
                { 'fcmTokens.0': { $exists: true } },
                { 'newAppFcmTokens.0': { $exists: true } }
            ]
        })
            .select('fcmTokens newAppFcmTokens')
            .lean(),
        Order.distinct('fcmToken', { fcmToken: { $nin: [null, ''] } })
    ]);

    const allSet = new Set();
    const updatedSet = new Set();

    users.forEach((u) => {
        if (Array.isArray(u.fcmTokens)) {
            u.fcmTokens.forEach((t) => {
                const clean = typeof t === 'string' ? t.trim() : '';
                if (clean) allSet.add(clean);
            });
        }
        if (Array.isArray(u.newAppFcmTokens)) {
            u.newAppFcmTokens.forEach((t) => {
                const clean = typeof t === 'string' ? t.trim() : '';
                if (clean) {
                    updatedSet.add(clean);
                    allSet.add(clean);
                }
            });
        }
    });

    if (Array.isArray(orderTokens)) {
        orderTokens.forEach((t) => {
            const clean = typeof t === 'string' ? t.trim() : '';
            if (clean) allSet.add(clean);
        });
    }

    const oldTokens = [];
    for (const token of allSet) {
        if (!updatedSet.has(token)) {
            oldTokens.push(token);
        }
    }

    return {
        allTokens: Array.from(allSet),
        updatedTokens: Array.from(updatedSet),
        oldTokens
    };
};

/**
 * Get summary counts of saved customer FCM tokens vs tokens already verified on new server (v9.6+)
 */
export const getBroadcastPushStats = async () => {
    if (getApps().length === 0) {
        initFirebaseAdmin();
    }
    const { allTokens, updatedTokens, oldTokens } = await collectBroadcastTokens();
    return {
        firebaseReady: getApps().length > 0,
        totalTokens: allTokens.length,
        updatedTokens: updatedTokens.length,
        oldTokens: oldTokens.length
    };
};

/**
 * Send a broadcast push notification to old-app tokens (default) or all saved tokens
 */
export const sendBroadcastPushNotification = async ({ title, body, target = 'old_only' }) => {
    if (getApps().length === 0) {
        initFirebaseAdmin();
    }
    if (getApps().length === 0) {
        throw new Error(firebaseInitError || 'Firebase Admin is not initialized');
    }

    const cleanTitle = String(title || '').trim();
    const cleanBody = String(body || '').trim();
    if (!cleanTitle || !cleanBody) {
        throw new Error('Notification title and message are required');
    }

    const { allTokens, updatedTokens, oldTokens } = await collectBroadcastTokens();
    const tokens = target === 'all' ? allTokens : oldTokens;

    if (tokens.length === 0) {
        return {
            targetedCount: 0,
            successCount: 0,
            failureCount: 0,
            skippedUpdatedCount: target === 'all' ? 0 : updatedTokens.length,
            removedInvalidCount: 0
        };
    }

    const messaging = getMessaging();
    const batchSize = 500;
    let successCount = 0;
    let failureCount = 0;
    const expiredTokens = [];

    for (let i = 0; i < tokens.length; i += batchSize) {
        const chunk = tokens.slice(i, i + batchSize);
        const message = {
            notification: {
                title: cleanTitle,
                body: cleanBody
            },
            android: {
                notification: {
                    sound: 'default',
                    priority: 'high',
                    channelId: 'order_updates',
                    visibility: 'public',
                    defaultSound: true,
                    defaultVibrateTimings: true
                },
                priority: 'high',
                ttl: 60 * 60 * 24 * 7
            },
            tokens: chunk
        };

        const response = await messaging.sendEachForMulticast(message);
        successCount += response.successCount;
        failureCount += response.failureCount;

        if (response.failureCount > 0) {
            response.responses.forEach((resp, idx) => {
                if (!resp.success) {
                    const errCode = resp.error?.code;
                    if (
                        errCode === 'messaging/invalid-registration-token' ||
                        errCode === 'messaging/registration-token-not-registered'
                    ) {
                        expiredTokens.push(chunk[idx]);
                    }
                }
            });
        }
    }

    if (expiredTokens.length > 0) {
        await Promise.all([
            User.updateMany(
                {
                    $or: [
                        { fcmTokens: { $in: expiredTokens } },
                        { newAppFcmTokens: { $in: expiredTokens } }
                    ]
                },
                {
                    $pull: {
                        fcmTokens: { $in: expiredTokens },
                        newAppFcmTokens: { $in: expiredTokens }
                    }
                }
            ),
            Order.updateMany(
                { fcmToken: { $in: expiredTokens } },
                { $set: { fcmToken: null } }
            )
        ]);
    }

    console.log(`📢 Broadcast FCM (${target}): ${successCount} sent, ${failureCount} failed (${expiredTokens.length} invalid removed)`);

    return {
        targetedCount: tokens.length,
        successCount,
        failureCount,
        skippedUpdatedCount: target === 'all' ? 0 : updatedTokens.length,
        removedInvalidCount: expiredTokens.length
    };
};
