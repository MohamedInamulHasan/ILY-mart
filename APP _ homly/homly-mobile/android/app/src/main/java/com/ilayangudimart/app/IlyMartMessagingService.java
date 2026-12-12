package com.ilayangudimart.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;
import java.util.Map;

public class IlyMartMessagingService extends MessagingService {

    private static final String ALERT_CHANNEL_ID = "ily_mart_delivery_high_priority_alert";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        if (data != null && !data.isEmpty()) {
            String type = data.get("type");
            String status = data.get("status");
            String orderId = data.get("orderId");

            // 1. If order was accepted, delivered, or cancelled: dismiss alert immediately
            if ("DISMISS_ORDER".equalsIgnoreCase(type)
                    || "order_update".equalsIgnoreCase(type)
                    || (status != null && (status.equalsIgnoreCase("accepted")
                    || status.equalsIgnoreCase("out for delivery")
                    || status.equalsIgnoreCase("delivered")
                    || status.equalsIgnoreCase("cancelled")))) {

                handleDismissOrderAlert(orderId);
                return;
            }

            // 2. ONLY show new order alert when type is explicitly "NEW_ORDER"
            if ("NEW_ORDER".equalsIgnoreCase(type)) {
                handleNewOrderAlert(data);
            }
        }
    }

    private void handleDismissOrderAlert(String orderId) {
        try {
            if (FloatingLogoService.instance != null) {
                FloatingLogoService.instance.dismissPorterOrderCard();
                if (orderId != null && !orderId.trim().isEmpty()) {
                    FloatingLogoService.instance.removePendingOrder(orderId.trim());
                }
            }
            if (OrderAlertActivity.currentInstance != null) {
                OrderAlertActivity.currentInstance.dismissAlert();
            }
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(3002);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void handleNewOrderAlert(Map<String, String> data) {
        try {
            // 1. Build order JSON
            String orderJsonStr = data.get("orderJson");
            JSONObject orderObj = null;
            if (orderJsonStr != null && !orderJsonStr.trim().isEmpty()) {
                try {
                    orderObj = new JSONObject(orderJsonStr);
                } catch (Exception ignored) {}
            }
            if (orderObj == null) {
                orderObj = new JSONObject();
                for (Map.Entry<String, String> entry : data.entrySet()) {
                    try {
                        orderObj.put(entry.getKey(), entry.getValue());
                    } catch (Exception ignored) {}
                }
            }

            // Synthesize missing shippingAddress from orderObj/data fields if not present
            if (orderObj != null) {
                if (!orderObj.has("shippingAddress")) {
                    try {
                        JSONObject ship = new JSONObject();
                        ship.put("name", orderObj.optString("customerName", data.containsKey("customerName") ? data.get("customerName") : "Customer"));
                        ship.put("street", orderObj.optString("street", ""));
                        ship.put("city", orderObj.optString("city", "Ilayangudi"));
                        ship.put("mobile", orderObj.optString("customerPhone", ""));
                        ship.put("deliveryTime", orderObj.optString("scheduledDeliveryTime", data.containsKey("scheduledDeliveryTime") ? data.get("scheduledDeliveryTime") : ""));
                        orderObj.put("shippingAddress", ship);
                    } catch (Exception ignored) {}
                }
                if (!orderObj.has("shipping") && !orderObj.has("deliveryFee") && data.containsKey("deliveryCharge")) {
                    try {
                        orderObj.put("shipping", Double.parseDouble(data.get("deliveryCharge")));
                    } catch (Exception ignored) {}
                }
            }

            // 2. CRITICAL STORE OWNER ISOLATION:
            // If the user on this phone is a Store Owner, verify if the order belongs to THEIR store!
            // Delivery boys deliver for ALL stores and must NEVER be filtered by store!
            SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
            boolean isStoreSession = prefs.getBoolean("store_session_active", false);
            boolean isDeliverySession = prefs.getBoolean("delivery_session_active", false);
            String myStoreId = prefs.getString("store_id", "");
            String myStoreName = prefs.getString("store_name", "");
            boolean isPorterPayload = "true".equalsIgnoreCase(data.get("isPorter")) || FloatingLogoService.isPorterPayload(orderObj);

            if (isStoreSession && !isDeliverySession) {
                if (isPorterPayload) {
                    // Store owners do not accept Porter trip requests
                    return;
                }
                if (!myStoreId.isEmpty() || !myStoreName.isEmpty()) {
                    if (!FloatingLogoService.isOrderForStore(orderObj, myStoreId, myStoreName)) {
                        // This order belongs to another store! Do NOT alert this store owner!
                        return;
                    }
                }
            }

            // If delivery partner has an active/accepted order, do not show alert pop-up or loud alarm; just ensure floating icon is active
            String activeOrderId = prefs.getString("active_order_id", "").trim();
            boolean hasActive = prefs.getBoolean("has_active_orders", false) && !activeOrderId.isEmpty();
            if (hasActive && !isStoreSession) {
                Intent serviceIntent = new Intent(this, FloatingLogoService.class);
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        ContextCompat.startForegroundService(this, serviceIntent);
                    } else {
                        startService(serviceIntent);
                    }
                } catch (Exception ignored) {}
                return;
            }

            // 3. Wake up screen
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                PowerManager.WakeLock wakeLock = pm.newWakeLock(
                        PowerManager.FULL_WAKE_LOCK
                                | PowerManager.ACQUIRE_CAUSES_WAKEUP
                                | PowerManager.ON_AFTER_RELEASE,
                        "ILYMart:IncomingOrderWakeLock"
                );
                wakeLock.acquire(20000);
            }

            // 4. Persist active state in ILYMartPrefs so background service stays alive
            prefs.edit()
                    .putBoolean("floating_enabled", true)
                    .putBoolean("has_pending_orders", true)
                    .apply();

            // 5. Check overlay permission and active accepted orders:
            // Strictly follow rules:
            // 1. When Display Over Other Apps is turned OFF -> DO NOT show pop up alert or repeat alert!
            // 2. When there is an accepted order (for delivery boy or store admin) -> DO NOT show pop up alert!
            boolean hasOverlay = (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || android.provider.Settings.canDrawOverlays(this));
            boolean hasAcceptedOrder = prefs.getBoolean("has_active_orders", false) && !activeOrderId.isEmpty();

            if (hasOverlay && !hasAcceptedOrder) {
                Intent serviceIntent = new Intent(this, FloatingLogoService.class);
                serviceIntent.setAction("SHOW_ORDER_CARD");
                serviceIntent.putExtra("order_json", orderObj.toString());
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        ContextCompat.startForegroundService(this, serviceIntent);
                    } else {
                        startService(serviceIntent);
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                }
            }

            // 6. Post standard single notification (tap opens order detail directly)
            postOrderNotification(data, orderObj.toString());

        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void postOrderNotification(Map<String, String> data, String orderJsonStr) {
        String orderId = data.get("orderId");
        if (orderId == null) orderId = "";
        boolean isPorter = "true".equalsIgnoreCase(data.get("isPorter"));
        String shortId = data.containsKey("shortId") ? data.get("shortId") : (orderId.length() >= 6 ? orderId.substring(orderId.length() - 6).toUpperCase() : orderId);
        String total = data.containsKey("total") ? data.get("total") : "";
        String title = (isPorter ? "🚚 New Trip #" : "🚨 New Order #") + shortId + (total.isEmpty() ? "" : " (₹" + total + ")");
        String body = data.containsKey("body") ? data.get("body") : (isPorter ? "Incoming Parcel & Ride trip! Tap to view." : "Incoming delivery order! Tap to accept.");

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        Uri alertSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (alertSound == null) {
            alertSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    ALERT_CHANNEL_ID,
                    "High Priority Order Alerts",
                    NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Incoming order alerts for delivery boys and store owners");
            channel.enableLights(true);
            channel.setLightColor(Color.RED);
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[]{0, 250, 150, 250});
            AudioAttributes audioAttributes = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .build();
            channel.setSound(alertSound, audioAttributes);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(channel);
        }

        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean isStore = prefs.getBoolean("store_session_active", false);
        String targetPanel;
        if (isPorter && !isStore) {
            targetPanel = !orderId.isEmpty() ? "/admin/delivery-porter/" + orderId : "/delivery-dashboard";
        } else {
            targetPanel = isStore
                    ? (!orderId.isEmpty() ? "/my-store?tab=orders&orderId=" + orderId : "/my-store")
                    : (!orderId.isEmpty() ? "/admin/delivery-order/" + orderId : "/delivery-dashboard");
        }

        // Tapping notification opens MainActivity directly to order details
        Intent appIntent = new Intent(this, MainActivity.class);
        appIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        appIntent.putExtra("open_incoming_order", true);
        appIntent.putExtra("order_id", orderId);
        appIntent.putExtra("is_porter", isPorter);
        appIntent.putExtra("open_panel_from_floating", true);
        appIntent.putExtra("target_panel", targetPanel);

        PendingIntent contentPendingIntent = PendingIntent.getActivity(
                this,
                (int) System.currentTimeMillis(),
                appIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        Intent fullScreenIntent = new Intent(this, OrderAlertActivity.class);
        fullScreenIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        fullScreenIntent.putExtra("order_json", orderJsonStr);
        PendingIntent fullScreenPendingIntent = PendingIntent.getActivity(
                this,
                (int) System.currentTimeMillis() + 1,
                fullScreenIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, ALERT_CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_EVENT)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(contentPendingIntent)
                .setAutoCancel(true)
                .setSound(alertSound)
                .setVibrate(new long[]{0, 250, 150, 250})
                .setOngoing(false);

        boolean hasOverlay = (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || android.provider.Settings.canDrawOverlays(this));
        String activeOrderId = prefs.getString("active_order_id", "").trim();
        boolean hasAcceptedOrder = prefs.getBoolean("has_active_orders", false) && !activeOrderId.isEmpty();
        if (hasOverlay && !hasAcceptedOrder) {
            builder.setFullScreenIntent(fullScreenPendingIntent, true);
        }

        nm.notify(3002, builder.build());
    }
}
