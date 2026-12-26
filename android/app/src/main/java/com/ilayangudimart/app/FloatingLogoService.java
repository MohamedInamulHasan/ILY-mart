package com.ilayangudimart.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.CountDownTimer;
import java.util.ArrayList;
import java.util.List;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Vibrator;
import android.os.VibrationEffect;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class FloatingLogoService extends Service {
    public static FloatingLogoService instance;
    public static boolean isRunning = false;

    private static boolean isSessionActive(SharedPreferences prefs) {
        if (prefs == null) return false;
        String token = prefs.getString("authToken", null);
        boolean hasToken = token != null && !token.trim().isEmpty();
        return prefs.getBoolean("delivery_session_active", false)
                || prefs.getBoolean("store_session_active", false)
                || prefs.getBoolean("floating_enabled", false)
                || hasToken;
    }

    public static boolean isPorterPayload(JSONObject order) {
        if (order == null) return false;
        return order.optBoolean("isPorter", false)
                || "porter".equalsIgnoreCase(order.optString("bookingType", ""))
                || (order.has("pickupAddress") && order.has("dropAddress"));
    }

    public static boolean isOrderForStore(JSONObject order, String filterStoreId, String filterStoreName) {
        if (order == null || isPorterPayload(order)) return false;
        boolean hasFilterId = filterStoreId != null && !filterStoreId.trim().isEmpty();
        boolean hasFilterName = filterStoreName != null && !filterStoreName.trim().isEmpty();
        if (!hasFilterId && !hasFilterName) {
            return true; // No store filter specified (e.g. Admin or all stores): allow order
        }

        // 1. Check order level storeId
        Object storeIdObj = order.opt("storeId");
        if (storeIdObj != null) {
            String sid = "";
            if (storeIdObj instanceof JSONObject) {
                sid = ((JSONObject) storeIdObj).optString("_id", ((JSONObject) storeIdObj).optString("id", ""));
            } else {
                sid = String.valueOf(storeIdObj);
            }
            if (!filterStoreId.isEmpty() && sid.trim().equalsIgnoreCase(filterStoreId.trim())) return true;
        }

        // 2. Check order level storeName
        String sName = order.optString("storeName", "").trim().toLowerCase();
        if (!filterStoreName.isEmpty() && !sName.isEmpty()) {
            if (sName.equals(filterStoreName) || sName.contains(filterStoreName) || filterStoreName.contains(sName)) {
                return true;
            }
        }

        // 3. Check items array
        JSONArray items = order.optJSONArray("items");
        if (items != null) {
            for (int j = 0; j < items.length(); j++) {
                JSONObject it = items.optJSONObject(j);
                if (it == null) continue;

                Object itSidObj = it.opt("storeId");
                if (itSidObj != null) {
                    String itSid = "";
                    if (itSidObj instanceof JSONObject) {
                        itSid = ((JSONObject) itSidObj).optString("_id", ((JSONObject) itSidObj).optString("id", ""));
                    } else {
                        itSid = String.valueOf(itSidObj);
                    }
                    if (!filterStoreId.isEmpty() && itSid.trim().equalsIgnoreCase(filterStoreId.trim())) return true;
                }

                String itSName = it.optString("storeName", "").trim().toLowerCase();
                if (!filterStoreName.isEmpty() && !itSName.isEmpty()) {
                    if (itSName.equals(filterStoreName) || itSName.contains(filterStoreName) || filterStoreName.contains(itSName)) {
                        return true;
                    }
                }
            }
        }
        return false;
    }
    public static boolean isAppInForeground = false;

    private WindowManager windowManager;
    private FrameLayout floatingCircleView;
    private WindowManager.LayoutParams circleParams;

    private View orderCardView;
    private WindowManager.LayoutParams cardParams;

    private int screenWidth;
    private int screenHeight;

    private MediaPlayer alertMediaPlayer;
    private Vibrator vibrator;
    private ScheduledExecutorService pollingExecutor;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Set<String> alertedOrderIds = new HashSet<>();
    private CountDownTimer orderCardTimer = null;
    private final List<JSONObject> pendingOrdersQueue = new ArrayList<>();
    private int currentPendingOrderIndex = 0;
    private boolean isGapWaiting = false;

    private static final String ORDERS_API_URL = "https://ily-mart.onrender.com/api/orders";
    private static final String PORTER_API_URL = "https://ily-mart.onrender.com/api/porter";
    private static final String NOTIFICATION_CHANNEL_ID = "ily_mart_delivery_partner_overlay";
    private static final String ALERT_CHANNEL_ID = "ily_mart_delivery_high_priority_alert";

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        isRunning = true;

        // CRITICAL: Always post foreground notification immediately on onCreate
        // to satisfy Android 8.0+ startForegroundService contract and avoid RemoteServiceException.
        try {
            startForegroundNotification();
        } catch (Throwable t) {
            t.printStackTrace();
        }

        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);

        DisplayMetrics metrics = new DisplayMetrics();
        windowManager.getDefaultDisplay().getMetrics(metrics);
        screenWidth = metrics.widthPixels;
        screenHeight = metrics.heightPixels;

        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("floating_enabled", false);
        boolean sessionActive = isSessionActive(prefs);
        if (!enabled || !sessionActive) {
            stopServiceAndHide();
            return;
        }

        createFloatingCircleView();
        startOrderPolling();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String action = intent.getAction();
            if ("STOP_SERVICE".equals(action)) {
                stopServiceAndHide();
                return START_NOT_STICKY;
            }
            if ("SHOW_ORDER_CARD".equals(action)) {
                String orderJsonStr = intent.getStringExtra("order_json");
                if (orderJsonStr != null) {
                    try {
                        JSONObject orderObj = new JSONObject(orderJsonStr);
                        mainHandler.post(() -> showPorterOrderCard(orderObj));
                    } catch (Exception e) {
                        e.printStackTrace();
                    }
                }
                // Trigger immediate background polling to ensure database has fully synchronized
                try {
                    new Thread(this::pollForPendingOrders).start();
                } catch (Exception ignored) {}
                return START_STICKY;
            } else if ("DISMISS_CARD".equals(action)) {
                mainHandler.post(this::dismissPorterOrderCard);
                return START_STICKY;
            }
        }

        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("floating_enabled", false);
        boolean sessionActive = isSessionActive(prefs);
        if (!enabled || !sessionActive) {
            stopServiceAndHide();
            return START_NOT_STICKY;
        }

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("floating_enabled", false);
        boolean sessionActive = isSessionActive(prefs);
        boolean hasActive = prefs.getBoolean("has_active_orders", false);
        boolean hasPending = prefs.getBoolean("has_pending_orders", false);
        boolean hasActiveOrPending = hasActive || hasPending;
        if (enabled && sessionActive) {
            isAppInForeground = false;
            mainHandler.post(() -> {
                if (hasActiveOrPending && orderCardView == null) {
                    showCircleBubble();
                } else {
                    hideCircleBubble();
                }
            });
            try {
                Intent restartServiceIntent = new Intent(getApplicationContext(), this.getClass());
                restartServiceIntent.setPackage(getPackageName());
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(restartServiceIntent);
                } else {
                    startService(restartServiceIntent);
                }
            } catch (Exception ignored) {}
        } else {
            stopServiceAndHide();
        }
        super.onTaskRemoved(rootIntent);
    }

    public static void setAppForegroundState(boolean inForeground) {
        isAppInForeground = inForeground;
        if (instance != null) {
            instance.mainHandler.post(() -> {
                SharedPreferences prefs = instance.getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
                boolean enabled = prefs.getBoolean("floating_enabled", false);
                boolean sessionActive = isSessionActive(prefs);
                boolean hasActive = prefs.getBoolean("has_active_orders", false);
                boolean hasPending = prefs.getBoolean("has_pending_orders", false);
                boolean hasActiveOrPending = hasActive || hasPending;

                if (!enabled || !sessionActive) {
                    instance.hideCircleBubble();
                    instance.dismissPorterOrderCard();
                    return;
                }

                if (inForeground || !hasActiveOrPending) {
                    // Inside the app or no active/pending orders: do not show floating icon
                    instance.hideCircleBubble();
                    if (!hasActiveOrPending) {
                        instance.dismissPorterOrderCard();
                    }
                } else {
                    // Out of the app with active or pending orders: show floating icon
                    if (hasActive) {
                        // When an order is accepted (delivery or store): dismiss any alert cards and just show floating icon
                        if (instance.orderCardView != null) {
                            instance.dismissPorterOrderCard();
                        }
                        instance.showCircleBubble();
                    } else if (instance.orderCardView == null) {
                        instance.showCircleBubble();
                    }
                }
            });
        }
    }

    public static void triggerCardFromJS(JSONObject orderJson) {
        if (instance != null && !isAppInForeground) {
            SharedPreferences prefs = instance.getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
            boolean isStore = prefs.getBoolean("store_session_active", false);
            String activeOrderId = prefs.getString("active_order_id", "").trim();
            boolean hasActive = prefs.getBoolean("has_active_orders", false) && (isStore || !activeOrderId.isEmpty());
            if (hasActive) {
                // When there is an accepted order: don't show alert card, just show floating icon
                instance.mainHandler.post(() -> {
                    instance.dismissPorterOrderCard();
                    instance.showCircleBubble();
                });
                return;
            }
            instance.mainHandler.post(() -> instance.showPorterOrderCard(orderJson));
        }
    }

    public static void dismissCardFromJS() {
        if (instance != null) {
            instance.mainHandler.post(instance::dismissPorterOrderCard);
        }
        if (OrderAlertActivity.currentInstance != null) {
            OrderAlertActivity.currentInstance.dismissAlert();
        }
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        );
    }

    /**
     * 1. Draggable Circular Floating Logo
     */
    private void createFloatingCircleView() {
        floatingCircleView = new FrameLayout(this);
        int sizeInPx = dp(65);

        ImageView logoImage = new ImageView(this);
        logoImage.setImageResource(R.drawable.floating_logo);
        logoImage.setScaleType(ImageView.ScaleType.CENTER_CROP);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            logoImage.setClipToOutline(true);
            logoImage.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setOval(0, 0, view.getWidth(), view.getHeight());
                }
            });
            floatingCircleView.setElevation(dp(8));
        }

        FrameLayout.LayoutParams imgParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        );
        floatingCircleView.addView(logoImage, imgParams);

        // Green border ring overlay
        View borderRing = new View(this);
        borderRing.setBackgroundResource(R.drawable.floating_circle_border);
        floatingCircleView.addView(borderRing, imgParams);

        int layoutType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        circleParams = new WindowManager.LayoutParams(
                sizeInPx,
                sizeInPx,
                layoutType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
        );

        circleParams.gravity = Gravity.TOP | Gravity.START;
        circleParams.x = screenWidth - sizeInPx - dp(10);
        circleParams.y = screenHeight / 3;

        floatingCircleView.setOnTouchListener(new View.OnTouchListener() {
            private int initialX;
            private int initialY;
            private float initialTouchX;
            private float initialTouchY;
            private long touchStartTime;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        touchStartTime = System.currentTimeMillis();
                        initialX = circleParams.x;
                        initialY = circleParams.y;
                        initialTouchX = event.getRawX();
                        initialTouchY = event.getRawY();
                        return true;

                    case MotionEvent.ACTION_MOVE:
                        circleParams.x = initialX + (int) (event.getRawX() - initialTouchX);
                        circleParams.y = initialY + (int) (event.getRawY() - initialTouchY);
                        if (floatingCircleView != null && windowManager != null) {
                            windowManager.updateViewLayout(floatingCircleView, circleParams);
                        }
                        return true;

                    case MotionEvent.ACTION_UP:
                        long duration = System.currentTimeMillis() - touchStartTime;
                        float diffX = Math.abs(event.getRawX() - initialTouchX);
                        float diffY = Math.abs(event.getRawY() - initialTouchY);

                        if (duration < 250 && diffX < 15 && diffY < 15) {
                            openApp(null);
                        } else {
                            // Snap to nearest screen edge
                            int targetX = (circleParams.x + (v.getWidth() / 2) < screenWidth / 2) ? dp(5) : (screenWidth - v.getWidth() - dp(5));
                            circleParams.x = targetX;
                            if (floatingCircleView != null && windowManager != null) {
                                windowManager.updateViewLayout(floatingCircleView, circleParams);
                            }
                        }
                        return true;
                }
                return false;
            }
        });

        // Add to windowManager only if app is not in foreground, enabled, sessionActive, and permitted
        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("floating_enabled", false);
        boolean sessionActive = isSessionActive(prefs);
        boolean canDraw = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || android.provider.Settings.canDrawOverlays(this);

        if (!isAppInForeground && enabled && sessionActive && canDraw) {
            try {
                if (floatingCircleView != null && !floatingCircleView.isAttachedToWindow() && windowManager != null) {
                    windowManager.addView(floatingCircleView, circleParams);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
    }

    public void hideCircleBubble() {
        if (floatingCircleView != null && floatingCircleView.isAttachedToWindow()) {
            try {
                windowManager.removeView(floatingCircleView);
            } catch (Exception ignored) {}
        }
    }

    public void showCircleBubble() {
        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("floating_enabled", false);
        boolean sessionActive = isSessionActive(prefs);

        if (!enabled || !sessionActive || isAppInForeground) {
            hideCircleBubble();
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !android.provider.Settings.canDrawOverlays(this)) {
            return;
        }

        if (floatingCircleView != null && !floatingCircleView.isAttachedToWindow()) {
            try {
                windowManager.addView(floatingCircleView, circleParams);
            } catch (Exception ignored) {}
        }
    }

    /**
     * 2. Porter Partner Style Floating Incoming Order Card
     */
    public synchronized void showPorterOrderCard(JSONObject order) {
        if (order == null || isAppInForeground) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !android.provider.Settings.canDrawOverlays(this)) {
            return;
        }

        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean isStore = prefs.getBoolean("store_session_active", false);
        boolean isDelivery = prefs.getBoolean("delivery_session_active", false);
        final boolean isPorter = isPorterPayload(order);
        if (isPorter && isStore && !isDelivery) {
            return;
        }
        String activeOrderId = prefs.getString("active_order_id", "").trim();
        boolean hasActive = prefs.getBoolean("has_active_orders", false) && (isStore || !activeOrderId.isEmpty());
        if (hasActive) {
            // When an accepted order exists (for either delivery boy or store admin), do not show alert popups; just show floating icon
            showCircleBubble();
            return;
        }

        // Wake screen up
        wakeUpScreen();

        // Start ringing alert sound & vibration
        startAlertEffects();

        // If circle is visible, remove it while order card is shown
        hideCircleBubble();

        // Remove old order card if exists
        dismissPorterOrderCardInternal();

        try {
            String orderId = order.optString("_id", order.optString("id", ""));
            if (!orderId.isEmpty()) {
                alertedOrderIds.add(orderId);
            }
            // Enqueue order for automatic repeat until accepted/swiped
            synchronized (pendingOrdersQueue) {
                boolean exists = false;
                for (int i = 0; i < pendingOrdersQueue.size(); i++) {
                    String eid = pendingOrdersQueue.get(i).optString("_id", pendingOrdersQueue.get(i).optString("id", ""));
                    if (eid.equals(orderId)) { exists = true; break; }
                }
                if (!exists) {
                    pendingOrdersQueue.add(order);
                }
            }
            String shortId = orderId.length() >= 6 ? orderId.substring(orderId.length() - 6).toUpperCase() : orderId;

            JSONObject shippingAddress = order.optJSONObject("shippingAddress");
            String customerName = "Customer";
            if (shippingAddress != null && shippingAddress.has("name") && !shippingAddress.optString("name").trim().isEmpty()) {
                customerName = shippingAddress.optString("name").trim();
            } else if (shippingAddress != null && shippingAddress.has("fullName") && !shippingAddress.optString("fullName").trim().isEmpty()) {
                customerName = shippingAddress.optString("fullName").trim();
            } else if (order.has("customerName") && !order.optString("customerName").trim().isEmpty()) {
                customerName = order.optString("customerName").trim();
            }

            String street = "";
            if (shippingAddress != null) {
                street = shippingAddress.optString("street", shippingAddress.optString("addressLine1", shippingAddress.optString("address", ""))).trim();
            }
            if (street.isEmpty() && order.has("street")) {
                street = order.optString("street", "").trim();
            }

            String city = "Ilayangudi";
            if (shippingAddress != null && !shippingAddress.optString("city", "").trim().isEmpty()) {
                city = shippingAddress.optString("city").trim();
            } else if (order.has("city") && !order.optString("city").trim().isEmpty()) {
                city = order.optString("city").trim();
            }

            String dropAddress = street.isEmpty() ? city : street + ", " + city;
            if (dropAddress.equals("Ilayangudi") && order.has("dropAddress") && !order.optString("dropAddress").trim().isEmpty()) {
                dropAddress = order.optString("dropAddress").trim();
            }

            JSONArray items = order.optJSONArray("items");
            int itemCount = order.optInt("itemCount", items != null ? items.length() : 0);
            if (itemCount == 0 && items != null) itemCount = items.length();

            String pickupStore = order.optString("pickupStore", order.optString("storeName", "Store Pickup"));
            if (items != null && items.length() > 0) {
                JSONObject firstItem = items.optJSONObject(0);
                if (firstItem != null) {
                    pickupStore = firstItem.optString("storeName", firstItem.optString("name", pickupStore));
                }
            }

            double deliveryCharge = -1.0;
            if (isPorter && order.has("deliveryCharge")) deliveryCharge = order.optDouble("deliveryCharge", -1.0);
            if (deliveryCharge < 0 && order.has("shipping")) deliveryCharge = order.optDouble("shipping", -1.0);
            if (deliveryCharge < 0 && order.has("deliveryFee")) deliveryCharge = order.optDouble("deliveryFee", -1.0);
            if (deliveryCharge < 0 && order.has("deliveryCharge")) deliveryCharge = order.optDouble("deliveryCharge", -1.0);
            if (deliveryCharge < 0) deliveryCharge = 20.0;
            String deliveryChargeStr = deliveryCharge <= 0 ? "FREE" : "₹" + (int) deliveryCharge;

            String porterSenderName = order.optString("senderName", customerName).trim();
            if (porterSenderName.isEmpty()) porterSenderName = customerName;
            String porterReceiverName = order.optString("receiverName", "").trim();
            String porterPickupAddr = order.optString("pickupAddress", street).trim();
            if (porterPickupAddr.isEmpty()) porterPickupAddr = "Pickup Location";
            String porterDropAddr = order.optString("dropAddress", dropAddress).trim();
            if (porterDropAddr.isEmpty()) porterDropAddr = "Drop Location";
            String porterServiceLabel = order.optString("serviceLabel", order.optString("pickupStore", "Parcel & Ride")).trim();
            if (porterServiceLabel.isEmpty()) porterServiceLabel = "Parcel & Ride";
            String porterDistanceStr = "";
            if (order.has("distanceKm") && !order.isNull("distanceKm")) {
                double distVal = order.optDouble("distanceKm", -1.0);
                if (distVal >= 0) {
                    porterDistanceStr = String.format(java.util.Locale.US, "%.2f", distVal).replaceAll("\\.?0+$", "") + " km";
                }
            }

            // --- BUILD THE CARD VIEW PROGRAMMATICALLY (EXACT SAME AS IN-APP CARD) ---
            LinearLayout cardLayout = new LinearLayout(this);
            cardLayout.setOrientation(LinearLayout.VERTICAL);

            // Card background: Rounded White Card with elevation
            GradientDrawable cardBg = new GradientDrawable();
            cardBg.setColor(Color.WHITE);
            cardBg.setCornerRadius(dp(14));
            cardBg.setStroke(dp(1), Color.parseColor("#E5E7EB"));
            cardLayout.setBackground(cardBg);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                cardLayout.setElevation(dp(28));
            }

            // Top Header: Pure white background with Time & ID on left, X on right
            LinearLayout headerLayout = new LinearLayout(this);
            headerLayout.setOrientation(LinearLayout.HORIZONTAL);
            headerLayout.setGravity(Gravity.CENTER_VERTICAL);
            headerLayout.setPadding(dp(18), dp(14), dp(18), dp(10));

            GradientDrawable headerBg = new GradientDrawable();
            headerBg.setColor(Color.WHITE);
            float r = dp(14);
            headerBg.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
            headerLayout.setBackground(headerBg);

            // Format order time (e.g. Nov 3, 1.09 AM)
            String formattedTime = "";
            try {
                String rawDate = order.optString("createdAt", order.optString("date", ""));
                if (!rawDate.isEmpty()) {
                    java.text.SimpleDateFormat isoFormat = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
                    isoFormat.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                    java.util.Date parsed = isoFormat.parse(rawDate);
                    if (parsed != null) {
                        java.text.SimpleDateFormat bannerFormat = new java.text.SimpleDateFormat("MMM d, h.mm a", java.util.Locale.US);
                        bannerFormat.setTimeZone(java.util.TimeZone.getDefault());
                        formattedTime = bannerFormat.format(parsed);
                    }
                }
            } catch (Exception ignored) {}
            if (formattedTime.isEmpty()) {
                java.text.SimpleDateFormat fallbackFormat = new java.text.SimpleDateFormat("MMM d, h.mm a", java.util.Locale.US);
                formattedTime = fallbackFormat.format(new java.util.Date());
            }

            // Left: Time with Clock Icon (same font-bold thickness and grey color)
            TextView headerTime = new TextView(this);
            headerTime.setText("🕒 " + formattedTime);
            headerTime.setTextColor(Color.parseColor("#6B7280"));
            headerTime.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            headerTime.setTypeface(Typeface.DEFAULT_BOLD);
            LinearLayout.LayoutParams timeParams = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            headerLayout.addView(headerTime, timeParams);

            // Right: #Order ID (same font-bold thickness and grey color, no X icon)
            TextView headerId = new TextView(this);
            headerId.setText("#" + shortId);
            headerId.setTextColor(Color.parseColor("#6B7280"));
            headerId.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            headerId.setTypeface(Typeface.DEFAULT_BOLD);
            headerLayout.addView(headerId);

            cardLayout.addView(headerLayout);

            // Thin horizontal light grey divider line below order ID and time
            View headDivider = new View(this);
            GradientDrawable lineBg = new GradientDrawable();
            lineBg.setColor(Color.parseColor("#E5E7EB"));
            headDivider.setBackground(lineBg);
            LinearLayout.LayoutParams divParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(1)
            );
            divParams.setMargins(dp(18), 0, dp(18), 0);
            cardLayout.addView(headDivider, divParams);

            // Content Container
            LinearLayout bodyLayout = new LinearLayout(this);
            bodyLayout.setOrientation(LinearLayout.VERTICAL);
            bodyLayout.setPadding(dp(18), dp(14), dp(18), dp(18));

            // Delivery Charge Header in Center Thick
            TextView chargeLabel = new TextView(this);
            chargeLabel.setText("DELIVERY CHARGE");
            chargeLabel.setTextColor(Color.parseColor("#000000"));
            chargeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            chargeLabel.setTypeface(Typeface.DEFAULT_BOLD);
            chargeLabel.setGravity(Gravity.CENTER);
            bodyLayout.addView(chargeLabel);

            TextView chargeAmount = new TextView(this);
            chargeAmount.setText(deliveryChargeStr);
            chargeAmount.setTextColor(Color.parseColor("#000000"));
            chargeAmount.setTextSize(TypedValue.COMPLEX_UNIT_SP, 38);
            chargeAmount.setTypeface(Typeface.DEFAULT_BOLD);
            chargeAmount.setGravity(Gravity.CENTER);
            bodyLayout.addView(chargeAmount);

            // Thin divider below charge
            View chargeDiv = new View(this);
            chargeDiv.setBackgroundColor(Color.parseColor("#F3F4F6"));
            LinearLayout.LayoutParams cDivParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(1)
            );
            cDivParams.setMargins(dp(10), dp(4), dp(10), dp(10));
            bodyLayout.addView(chargeDiv, cDivParams);

            // Route Timeline: Green dot before Name -> Grey line -> Green dot before Time
            LinearLayout routeRow = new LinearLayout(this);
            routeRow.setOrientation(LinearLayout.HORIZONTAL);
            routeRow.setGravity(Gravity.TOP);
            LinearLayout.LayoutParams routeRowParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
            );
            routeRowParams.setMargins(0, dp(4), 0, dp(14));
            routeRow.setLayoutParams(routeRowParams);

            // Timeline dots column
            LinearLayout dotsCol = new LinearLayout(this);
            dotsCol.setOrientation(LinearLayout.VERTICAL);
            dotsCol.setGravity(Gravity.CENTER_HORIZONTAL);
            dotsCol.setLayoutParams(new LinearLayout.LayoutParams(dp(16), LinearLayout.LayoutParams.MATCH_PARENT));

            // Top green dot
            View topDot = new View(this);
            GradientDrawable topDotBg = new GradientDrawable();
            topDotBg.setShape(GradientDrawable.OVAL);
            topDotBg.setColor(Color.parseColor("#10B981"));
            topDot.setBackground(topDotBg);
            LinearLayout.LayoutParams dotParams = new LinearLayout.LayoutParams(dp(10), dp(10));
            dotParams.setMargins(0, dp(4), 0, 0);
            topDot.setLayoutParams(dotParams);
            dotsCol.addView(topDot);

            // Connecting vertical line
            View vLine = new View(this);
            vLine.setBackgroundColor(Color.parseColor("#D1D5DB"));
            LinearLayout.LayoutParams lineParams = new LinearLayout.LayoutParams(dp(2), 0, 1f);
            lineParams.setMargins(0, dp(2), 0, dp(2));
            vLine.setLayoutParams(lineParams);
            dotsCol.addView(vLine);

            // Bottom green dot
            View bottomDot = new View(this);
            GradientDrawable bottomDotBg = new GradientDrawable();
            bottomDotBg.setShape(GradientDrawable.OVAL);
            bottomDotBg.setColor(Color.parseColor("#10B981"));
            bottomDot.setBackground(bottomDotBg);
            LinearLayout.LayoutParams bottomDotParams = new LinearLayout.LayoutParams(dp(10), dp(10));
            bottomDotParams.setMargins(0, 0, 0, dp(4));
            bottomDot.setLayoutParams(bottomDotParams);
            dotsCol.addView(bottomDot);

            routeRow.addView(dotsCol);

            // Details column
            LinearLayout detailsCol = new LinearLayout(this);
            detailsCol.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams detailsParams = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            detailsParams.setMargins(dp(10), 0, 0, 0);
            detailsCol.setLayoutParams(detailsParams);

            if (isPorter) {
                // 1. Pickup label + Sender Name (bold black matching app)
                TextView pickupTitleView = new TextView(this);
                pickupTitleView.setText("Pickup · " + porterSenderName);
                pickupTitleView.setTextColor(Color.parseColor("#111827"));
                pickupTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
                pickupTitleView.setTypeface(Typeface.DEFAULT_BOLD);
                detailsCol.addView(pickupTitleView);

                // 2. Pickup Address (grey)
                if (!porterPickupAddr.isEmpty()) {
                    TextView pickupAddrView = new TextView(this);
                    pickupAddrView.setText(porterPickupAddr);
                    pickupAddrView.setTextColor(Color.parseColor("#6B7280"));
                    pickupAddrView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                    detailsCol.addView(pickupAddrView);
                }

                // 3. Service Type & Distance
                TextView serviceInfoView = new TextView(this);
                serviceInfoView.setText("🚚  " + porterServiceLabel + (porterDistanceStr.isEmpty() ? "" : "  •  " + porterDistanceStr));
                serviceInfoView.setTextColor(Color.parseColor("#6B7280"));
                serviceInfoView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
                serviceInfoView.setTypeface(Typeface.DEFAULT_BOLD);
                LinearLayout.LayoutParams sInfoParams = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                );
                sInfoParams.setMargins(0, dp(2), 0, 0);
                serviceInfoView.setLayoutParams(sInfoParams);
                detailsCol.addView(serviceInfoView);

                // 4. Drop Label + Receiver (grey)
                TextView dropTitleView = new TextView(this);
                dropTitleView.setText(porterReceiverName.isEmpty() ? "Drop Location" : "Drop · " + porterReceiverName);
                dropTitleView.setTextColor(Color.parseColor("#6B7280"));
                dropTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                LinearLayout.LayoutParams dTitleParams = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                );
                dTitleParams.setMargins(0, dp(10), 0, 0);
                dropTitleView.setLayoutParams(dTitleParams);
                detailsCol.addView(dropTitleView);

                // 5. Drop Address (bold black matching name/time)
                TextView dropAddrView = new TextView(this);
                dropAddrView.setText(porterDropAddr);
                dropAddrView.setTextColor(Color.parseColor("#111827"));
                dropAddrView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
                dropAddrView.setTypeface(Typeface.DEFAULT_BOLD);
                detailsCol.addView(dropAddrView);
            } else {
                // 1. Customer Name (bold black matching app)
                TextView nameView = new TextView(this);
                nameView.setText(customerName);
                nameView.setTextColor(Color.parseColor("#111827"));
                nameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
                nameView.setTypeface(Typeface.DEFAULT_BOLD);
                detailsCol.addView(nameView);

                // 2. Street (address grey)
                if (!street.isEmpty()) {
                    TextView streetView = new TextView(this);
                    streetView.setText(street);
                    streetView.setTextColor(Color.parseColor("#6B7280"));
                    streetView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                    detailsCol.addView(streetView);
                }

                // 3. City (address grey)
                if (!city.isEmpty()) {
                    TextView cityView = new TextView(this);
                    cityView.setText(city);
                    cityView.setTextColor(Color.parseColor("#6B7280"));
                    cityView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                    detailsCol.addView(cityView);
                }

                // 4. Items count
                if (itemCount > 0) {
                    TextView itemsView = new TextView(this);
                    itemsView.setText("📦  " + itemCount + (itemCount == 1 ? " item" : " items"));
                    itemsView.setTextColor(Color.parseColor("#6B7280"));
                    itemsView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
                    itemsView.setTypeface(Typeface.DEFAULT_BOLD);
                    LinearLayout.LayoutParams itemsParams = new LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT
                    );
                    itemsParams.setMargins(0, dp(2), 0, 0);
                    itemsView.setLayoutParams(itemsParams);
                    detailsCol.addView(itemsView);
                }

                // 5. Scheduled Delivery Label (address grey)
                TextView schedLabel = new TextView(this);
                schedLabel.setTextColor(Color.parseColor("#6B7280"));
                schedLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                LinearLayout.LayoutParams schedLabelParams = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                );
                schedLabelParams.setMargins(0, dp(10), 0, 0);
                schedLabel.setLayoutParams(schedLabelParams);
                detailsCol.addView(schedLabel);

                // 6. Time Slot (bold black matching name - formatted range like '6 PM - 7 PM' or 'Not Mentioned')
                String rawScheduledTime = order.optString("scheduledDeliveryTime", order.optString("deliveryTime", ""));
                if (shippingAddress != null && (rawScheduledTime.isEmpty() || rawScheduledTime.equalsIgnoreCase("null"))) {
                    rawScheduledTime = shippingAddress.optString("deliveryTime", shippingAddress.optString("scheduledDeliveryTime", ""));
                }
                if (rawScheduledTime == null || rawScheduledTime.equalsIgnoreCase("null") || rawScheduledTime.equalsIgnoreCase("undefined")) {
                    rawScheduledTime = "";
                }
                boolean isScheduled = !rawScheduledTime.isEmpty() && !rawScheduledTime.toLowerCase().contains("instant") && !rawScheduledTime.equalsIgnoreCase("null") && !rawScheduledTime.equalsIgnoreCase("Not Mentioned");
                schedLabel.setText(isScheduled ? "Scheduled Delivery" : "Delivery Time");

                String scheduledTime = formatDeliveryRange(rawScheduledTime);
                if (scheduledTime == null || scheduledTime.trim().isEmpty() || scheduledTime.equalsIgnoreCase("null") || scheduledTime.equalsIgnoreCase("undefined")) {
                    scheduledTime = "Not Mentioned";
                }
                TextView schedTimeView = new TextView(this);
                schedTimeView.setText(scheduledTime);
                schedTimeView.setTextColor(Color.parseColor("#111827"));
                schedTimeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
                schedTimeView.setTypeface(Typeface.DEFAULT_BOLD);
                detailsCol.addView(schedTimeView);
            }

            routeRow.addView(detailsCol);
            bodyLayout.addView(routeRow);

            // Swipe To VIEW ORDER Track (matching SwipeActionButton yellow variant in order list card)
            FrameLayout swipeTrack = new FrameLayout(this);
            LinearLayout.LayoutParams swipeTrackParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(52)
            );
            swipeTrackParams.setMargins(0, dp(4), 0, 0);
            swipeTrack.setLayoutParams(swipeTrackParams);

            final GradientDrawable trackBg = new GradientDrawable();
            trackBg.setColor(Color.parseColor("#F59E0B")); // Amber 500
            trackBg.setCornerRadius(dp(26));
            swipeTrack.setBackground(trackBg);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                swipeTrack.setOutlineProvider(new ViewOutlineProvider() {
                    @Override
                    public void getOutline(View view, Outline outline) {
                        outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), dp(26));
                    }
                });
                swipeTrack.setClipToOutline(true);
            }

            // Continuous Sliding Light Sheen (Button shine effect)
            final View sheenView = new View(this);
            GradientDrawable sheenBg = new GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{
                            Color.TRANSPARENT,
                            Color.argb(90, 255, 255, 255),
                            Color.TRANSPARENT
                    }
            );
            sheenView.setBackground(sheenBg);
            FrameLayout.LayoutParams sheenParams = new FrameLayout.LayoutParams(
                    dp(130),
                    FrameLayout.LayoutParams.MATCH_PARENT
            );
            swipeTrack.addView(sheenView, sheenParams);

            final android.animation.ValueAnimator sheenAnim = android.animation.ValueAnimator.ofFloat(-dp(130), screenWidth);
            sheenAnim.setDuration(1800);
            sheenAnim.setRepeatCount(android.animation.ValueAnimator.INFINITE);
            sheenAnim.setRepeatMode(android.animation.ValueAnimator.RESTART);
            sheenAnim.setInterpolator(new android.view.animation.LinearInterpolator());
            sheenAnim.addUpdateListener(animation -> {
                float val = (float) animation.getAnimatedValue();
                sheenView.setTranslationX(val);
            });
            sheenAnim.start();

            // Centered Text Label: VIEW ORDER 8s / VIEW TRIP 8s
            final String swipeLabelPrefix = isPorter ? "VIEW TRIP  " : "VIEW ORDER  ";
            final TextView swipeLabel = new TextView(this);
            swipeLabel.setText(swipeLabelPrefix + "8s");
            swipeLabel.setTextColor(Color.WHITE);
            swipeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            swipeLabel.setTypeface(Typeface.DEFAULT_BOLD);
            swipeLabel.setGravity(Gravity.CENTER);
            FrameLayout.LayoutParams labelParams = new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
            );
            swipeTrack.addView(swipeLabel, labelParams);

            // White Circular Swipe Knob
            final FrameLayout swipeKnob = new FrameLayout(this);
            int knobSize = dp(42);
            FrameLayout.LayoutParams knobParams = new FrameLayout.LayoutParams(knobSize, knobSize);
            knobParams.gravity = Gravity.CENTER_VERTICAL | Gravity.START;
            knobParams.setMargins(dp(5), 0, 0, 0);
            swipeKnob.setLayoutParams(knobParams);

            GradientDrawable knobBg = new GradientDrawable();
            knobBg.setColor(Color.WHITE);
            knobBg.setCornerRadius(dp(21));
            swipeKnob.setBackground(knobBg);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                swipeKnob.setElevation(dp(4));
            }

            // Vector Chevron Arrow / Tick Icon inside Knob
            final KnobIconView knobIconView = new KnobIconView(this);
            FrameLayout.LayoutParams iconParams = new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
            );
            swipeKnob.addView(knobIconView, iconParams);
            swipeTrack.addView(swipeKnob);

            // Attention-grabbing shake/nudge animation on the swipe knob
            final android.animation.ObjectAnimator shakeAnim = android.animation.ObjectAnimator.ofFloat(
                    swipeKnob, "translationX", 0f, dp(14), 0f, dp(8), 0f
            );
            shakeAnim.setDuration(1200);
            shakeAnim.setRepeatCount(android.animation.ValueAnimator.INFINITE);
            shakeAnim.setRepeatMode(android.animation.ValueAnimator.RESTART);
            shakeAnim.setStartDelay(400);
            shakeAnim.start();

            // Touch Listener for swiping knob with pop-up tick animation
            final float[] startTouchX = {0};
            final float[] initialKnobX = {0};
            final boolean[] isCompleted = {false};
            final boolean[] isNearEnd = {false};

            View.OnTouchListener swipeListener = new View.OnTouchListener() {
                @Override
                public boolean onTouch(View v, MotionEvent event) {
                    if (isCompleted[0]) return true;

                    int maxDrag = swipeTrack.getWidth() - swipeKnob.getWidth() - dp(10);
                    if (maxDrag <= 0) maxDrag = dp(240);

                    switch (event.getAction()) {
                        case MotionEvent.ACTION_DOWN:
                            if (shakeAnim != null && shakeAnim.isRunning()) {
                                shakeAnim.cancel();
                            }
                            startTouchX[0] = event.getRawX();
                            initialKnobX[0] = swipeKnob.getTranslationX();
                            return true;

                        case MotionEvent.ACTION_MOVE:
                            float dx = event.getRawX() - startTouchX[0];
                            float newX = Math.max(0, Math.min(maxDrag, initialKnobX[0] + dx));
                            swipeKnob.setTranslationX(newX);
                            float progress = newX / (float) maxDrag;
                            swipeLabel.setAlpha(Math.max(0.1f, 1f - progress * 1.3f));

                            // Interactive tick transformation when nearing end
                            if (progress >= 0.72f && !isNearEnd[0]) {
                                isNearEnd[0] = true;
                                knobIconView.setTick(true);
                                knobIconView.setIconColor(Color.parseColor("#16A34A"));
                                swipeKnob.animate().scaleX(1.1f).scaleY(1.1f).setDuration(120).start();
                            } else if (progress < 0.72f && isNearEnd[0]) {
                                isNearEnd[0] = false;
                                knobIconView.setTick(false);
                                knobIconView.setIconColor(Color.parseColor("#D97706"));
                                swipeKnob.animate().scaleX(1.0f).scaleY(1.0f).setDuration(120).start();
                            }
                            return true;

                        case MotionEvent.ACTION_UP:
                        case MotionEvent.ACTION_CANCEL:
                            float finalX = swipeKnob.getTranslationX();
                            if (finalX >= maxDrag * 0.58f) {
                                isCompleted[0] = true;
                                if (shakeAnim != null) shakeAnim.cancel();
                                if (sheenAnim != null) sheenAnim.cancel();

                                // Pop up round tick mark animation
                                knobIconView.setTick(true);
                                knobIconView.setIconColor(Color.parseColor("#16A34A"));
                                trackBg.setColor(Color.parseColor("#16A34A"));
                                swipeLabel.setText("OPENING...");
                                swipeLabel.setAlpha(1f);

                                swipeKnob.animate().translationX(maxDrag).setDuration(120).start();
                                swipeKnob.setScaleX(0.7f);
                                swipeKnob.setScaleY(0.7f);
                                swipeKnob.animate()
                                        .scaleX(1.15f)
                                        .scaleY(1.15f)
                                        .setDuration(160)
                                        .withEndAction(new Runnable() {
                                            @Override
                                            public void run() {
                                                swipeKnob.animate()
                                                        .scaleX(1.0f)
                                                        .scaleY(1.0f)
                                                        .setDuration(100)
                                                        .start();

                                                if (orderCardTimer != null) {
                                                    orderCardTimer.cancel();
                                                    orderCardTimer = null;
                                                }
                                                stopAlertEffects();

                                                // Brief 200ms delay to display tick confirmation before dismissing overlay & opening app
                                                swipeKnob.postDelayed(new Runnable() {
                                                    @Override
                                                    public void run() {
                                                        dismissPorterOrderCardInternal();
                                                        removePendingOrder(orderId);
                                                        openApp(orderId, isPorter);
                                                    }
                                                }, 200);
                                            }
                                        }).start();
                            } else {
                                isNearEnd[0] = false;
                                knobIconView.setTick(false);
                                knobIconView.setIconColor(Color.parseColor("#D97706"));
                                swipeKnob.animate().translationX(0).scaleX(1.0f).scaleY(1.0f).setDuration(200).start();
                                swipeLabel.animate().alpha(1f).setDuration(200).start();
                                if (shakeAnim != null) {
                                    shakeAnim.start();
                                }
                            }
                            return true;
                    }
                    return false;
                }
            };

            swipeKnob.setOnTouchListener(swipeListener);
            swipeTrack.setOnTouchListener(swipeListener);

            if (orderCardTimer != null) {
                orderCardTimer.cancel();
                orderCardTimer = null;
            }
            orderCardTimer = new CountDownTimer(12000, 1000) {
                @Override
                public void onTick(long millisUntilFinished) {
                    int sec = (int) Math.ceil(millisUntilFinished / 1000.0);
                    swipeLabel.setText(swipeLabelPrefix + sec + "s");
                }

                @Override
                public void onFinish() {
                    repeatOrNextPendingOrder();
                }
            }.start();

            bodyLayout.addView(swipeTrack);

            // SKIP Button below VIEW ORDER (like Porter app)
            TextView skipBtn = new TextView(this);
            skipBtn.setText("SKIP");
            skipBtn.setTextColor(Color.parseColor("#9CA3AF"));
            skipBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            skipBtn.setTypeface(Typeface.DEFAULT_BOLD);
            skipBtn.setGravity(Gravity.CENTER);
            skipBtn.setPadding(dp(8), dp(10), dp(8), dp(4));
            skipBtn.setOnClickListener(v -> skipPorterOrderCard());
            bodyLayout.addView(skipBtn);
            cardLayout.addView(bodyLayout);

            orderCardView = cardLayout;

            int layoutType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;

            cardParams = new WindowManager.LayoutParams(
                    screenWidth - dp(32),
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    layoutType,
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                            | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                    PixelFormat.TRANSLUCENT
            );
            cardParams.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            cardParams.y = dp(50);

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || android.provider.Settings.canDrawOverlays(this)) {
                try {
                    windowManager.addView(orderCardView, cardParams);
                } catch (Exception e) {
                    e.printStackTrace();
                }
            }

            // Also post Heads-Up Notification
            String notifPickup = isPorter ? (porterServiceLabel + " (" + porterPickupAddr + ")") : pickupStore;
            String notifDrop = isPorter ? porterDropAddr : dropAddress;
            postHighPriorityOrderNotification(shortId, deliveryChargeStr, notifPickup, notifDrop, orderId, isPorter);

        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public synchronized void repeatOrNextPendingOrder() {
        if (orderCardTimer != null) {
            orderCardTimer.cancel();
            orderCardTimer = null;
        }
        stopAlertEffects();
        dismissPorterOrderCardInternal();
        if (isAppInForeground) return;

        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean isStore = prefs.getBoolean("store_session_active", false);
        String activeOrderId = prefs.getString("active_order_id", "").trim();
        boolean hasActive = prefs.getBoolean("has_active_orders", false) && (isStore || !activeOrderId.isEmpty());
        if (hasActive) {
            // When an accepted order exists: do not show repeat alarms, show quiet circle bubble
            showCircleBubble();
            return;
        }

        // When NO accepted order exists and there are pending/processing cards remaining:
        // Repeat alarm with next/remaining pending order after a 4-second gap
        isGapWaiting = true;
        mainHandler.postDelayed(() -> {
            isGapWaiting = false;
            currentPendingOrderIndex++;
            if (!isAppInForeground) {
                showNextPendingOrderIfAny();
            }
        }, 4000);
    }

    public synchronized void removePendingOrder(String orderId) {
        if (orderId == null || orderId.trim().isEmpty()) return;
        synchronized (pendingOrdersQueue) {
            for (int i = pendingOrdersQueue.size() - 1; i >= 0; i--) {
                JSONObject o = pendingOrdersQueue.get(i);
                if (o != null) {
                    String oid = o.optString("_id", o.optString("id", ""));
                    if (oid.equalsIgnoreCase(orderId.trim())) {
                        pendingOrdersQueue.remove(i);
                    }
                }
            }
            if (pendingOrdersQueue.isEmpty()) {
                dismissPorterOrderCard();
            }
        }
    }

    public synchronized void skipPorterOrderCard() {
        if (orderCardTimer != null) {
            orderCardTimer.cancel();
            orderCardTimer = null;
        }
        stopAlertEffects();
        dismissPorterOrderCardInternal();
        if (isAppInForeground) return;

        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean isStore = prefs.getBoolean("store_session_active", false);
        String activeOrderId = prefs.getString("active_order_id", "").trim();
        boolean hasActive = prefs.getBoolean("has_active_orders", false) && (isStore || !activeOrderId.isEmpty());
        if (hasActive) {
            showCircleBubble();
            return;
        }

        // When NO accepted order exists, skip to next remaining pending/processing order after 4s
        isGapWaiting = true;
        mainHandler.postDelayed(() -> {
            isGapWaiting = false;
            currentPendingOrderIndex++;
            if (!isAppInForeground) {
                showNextPendingOrderIfAny();
            }
        }, 4000);
    }

    public synchronized void showNextPendingOrderIfAny() {
        if (orderCardView != null || isGapWaiting || isAppInForeground) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !android.provider.Settings.canDrawOverlays(this)) {
            return;
        }
        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean isStore = prefs.getBoolean("store_session_active", false);
        String activeOrderId = prefs.getString("active_order_id", "").trim();
        boolean hasActive = prefs.getBoolean("has_active_orders", false) && (isStore || !activeOrderId.isEmpty());
        if (hasActive) {
            // When an accepted order exists (for either delivery boy or store admin), do not show alert popups; just show floating icon
            showCircleBubble();
            return;
        }
        synchronized (pendingOrdersQueue) {
            if (pendingOrdersQueue.isEmpty()) return;
            if (currentPendingOrderIndex >= pendingOrdersQueue.size()) {
                currentPendingOrderIndex = 0;
            }
            int idx = currentPendingOrderIndex % pendingOrdersQueue.size();
            JSONObject nextOrder = pendingOrdersQueue.get(idx);
            currentPendingOrderIndex = (currentPendingOrderIndex + 1) % pendingOrdersQueue.size();
            if (nextOrder != null) {
                showPorterOrderCard(nextOrder);
            }
        }
    }

    private String formatDeliveryRange(String raw) {
        if (raw == null || raw.trim().isEmpty() || raw.trim().equalsIgnoreCase("null") || raw.trim().equalsIgnoreCase("undefined")) {
            return "Not Mentioned";
        }
        String trimmed = raw.trim();
        if (trimmed.equalsIgnoreCase("null") || trimmed.equalsIgnoreCase("undefined") || trimmed.equalsIgnoreCase("Not Mentioned")) {
            return "Not Mentioned";
        }
        if (trimmed.toLowerCase().contains("instant") || trimmed.toLowerCase().contains("standard")) {
            return "Not Mentioned";
        }
        if (trimmed.contains("-") && (trimmed.contains("AM") || trimmed.contains("PM") || trimmed.contains("am") || trimmed.contains("pm"))) {
            return trimmed;
        }
        try {
            java.text.SimpleDateFormat isoFormat = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
            isoFormat.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            String cleaned = trimmed.replace(".000Z", "").replace("Z", "");
            java.util.Date date = isoFormat.parse(cleaned);
            if (date != null) {
                java.util.Calendar cal = java.util.Calendar.getInstance();
                cal.setTime(date);
                java.text.SimpleDateFormat hrFormat = new java.text.SimpleDateFormat("h a", java.util.Locale.US);
                hrFormat.setTimeZone(java.util.TimeZone.getDefault());
                String start = hrFormat.format(cal.getTime());
                cal.add(java.util.Calendar.HOUR_OF_DAY, 1);
                String end = hrFormat.format(cal.getTime());
                return start + " - " + end;
            }
        } catch (Exception ignored) {}
        return trimmed;
    }

    public synchronized void dismissPorterOrderCard() {
        stopAlertEffects();
        if (orderCardTimer != null) {
            orderCardTimer.cancel();
            orderCardTimer = null;
        }
        isGapWaiting = false;
        dismissPorterOrderCardInternal();
        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean hasActive = prefs.getBoolean("has_active_orders", false);
        boolean hasPending = prefs.getBoolean("has_pending_orders", false);
        boolean hasActiveOrPending = hasActive || hasPending;
        if (!isAppInForeground && hasActiveOrPending) {
            showCircleBubble();
        }
    }

    private void dismissPorterOrderCardInternal() {
        if (orderCardView != null) {
            try {
                if (orderCardView.isAttachedToWindow()) {
                    windowManager.removeView(orderCardView);
                }
            } catch (Exception ignored) {}
            orderCardView = null;
        }
    }

    private void startAlertEffects() {
        try {
            stopAlertEffects();

            // Play alert sound fully in loop for the entire 12s pop up duration
            Uri alertUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (alertUri == null) {
                alertUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }

            alertMediaPlayer = new MediaPlayer();
            alertMediaPlayer.setDataSource(this, alertUri);
            alertMediaPlayer.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            alertMediaPlayer.setVolume(1.0f, 1.0f);
            alertMediaPlayer.setLooping(true);
            alertMediaPlayer.prepare();
            alertMediaPlayer.start();
        } catch (Exception e) {
            e.printStackTrace();
        }

        try {
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = {0, 500, 200, 500, 200};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0)); // 0 = loop vibration fully
                } else {
                    vibrator.vibrate(pattern, 0); // 0 = loop vibration fully
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void stopAlertEffects() {
        if (alertMediaPlayer != null) {
            try {
                if (alertMediaPlayer.isPlaying()) {
                    alertMediaPlayer.stop();
                }
                alertMediaPlayer.release();
            } catch (Exception ignored) {}
            alertMediaPlayer = null;
        }

        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (Exception ignored) {}
        }
    }

    private void wakeUpScreen() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                PowerManager.WakeLock wakeLock = pm.newWakeLock(
                        PowerManager.FULL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
                        "ILYMart:PorterOrderAlert"
                );
                wakeLock.acquire(15000); // 15 seconds
            }
        } catch (Exception ignored) {}
    }

    private void openApp(String orderId) {
        openApp(orderId, false);
    }

    private void openApp(String orderId, boolean isPorter) {
        try {
            SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
            boolean isStore = prefs.getBoolean("store_session_active", false);
            String targetPanel;
            if (isPorter && !isStore) {
                targetPanel = (orderId != null && !orderId.trim().isEmpty()) ? "/admin/delivery-porter/" + orderId : "/delivery-dashboard";
            } else {
                targetPanel = isStore
                        ? (orderId != null && !orderId.trim().isEmpty() ? "/my-store?tab=orders&orderId=" + orderId : "/my-store")
                        : (orderId != null && !orderId.trim().isEmpty() ? "/admin/delivery-order/" + orderId : "/delivery-dashboard");
            }

            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            intent.putExtra("open_panel_from_floating", true);
            intent.putExtra("target_panel", targetPanel);
            intent.putExtra("is_porter", isPorter);
            if (orderId != null) {
                intent.putExtra("open_incoming_order", true);
                intent.putExtra("order_id", orderId);
            }
            startActivity(intent);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    /**
     * 3. Background Order Poller (Runs every 5 seconds even when app is closed)
     */
    
    public void updateAcceptedOrderState(boolean hasAccepted) {
        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean hasPending = prefs.getBoolean("has_pending_orders", false);
        updateOrdersState(hasAccepted, hasPending);
    }

    public void updateOrdersState(boolean hasActive, boolean hasPending) {
        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        prefs.edit()
                .putBoolean("has_active_orders", hasActive)
                .putBoolean("has_pending_orders", hasPending)
                .apply();
        mainHandler.post(() -> {
            boolean enabled = prefs.getBoolean("floating_enabled", false);
            boolean sessionActive = isSessionActive(prefs);
            if (!enabled || !sessionActive) {
                stopServiceAndHide();
                return;
            }
            boolean hasActiveOrPending = hasActive || hasPending;

            if (isAppInForeground || !hasActiveOrPending) {
                hideCircleBubble();
                if (!hasActiveOrPending) {
                    dismissPorterOrderCard();
                }
            } else {
                if (hasActive) {
                    // When order is accepted (delivery boy or store admin): dismiss any alert cards and just show floating bubble
                    if (orderCardView != null) {
                        dismissPorterOrderCard();
                    }
                    showCircleBubble();
                } else if (orderCardView == null) {
                    showCircleBubble();
                }
            }
        });
    }

    private void startOrderPolling() {
        pollingExecutor = Executors.newSingleThreadScheduledExecutor();
        pollingExecutor.scheduleWithFixedDelay(() -> {
            try {
                pollForPendingOrders();
            } catch (Exception e) {
                // Silently retry on next tick
            }
        }, 2, 5, TimeUnit.SECONDS);
    }

    private JSONArray fetchJsonArray(String apiUrl, String token) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(apiUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Content-Type", "application/json");

            if (token != null && !token.trim().isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + token.trim());
            }

            if (conn.getResponseCode() == 200) {
                BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                reader.close();

                String jsonResponse = sb.toString().trim();
                if (jsonResponse.startsWith("[")) {
                    return new JSONArray(jsonResponse);
                } else if (!jsonResponse.isEmpty()) {
                    JSONObject obj = new JSONObject(jsonResponse);
                    if (obj.has("data") && obj.optJSONArray("data") != null) {
                        return obj.optJSONArray("data");
                    }
                }
            }
        } catch (Exception ignored) {
            // Network failure or backend wake-up; ignore and retry next cycle
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
        return null;
    }

    private void pollForPendingOrders() {
        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("floating_enabled", false);
        boolean sessionActive = isSessionActive(prefs);
        if (!enabled || !sessionActive) {
            stopServiceAndHide();
            return;
        }
        String token = prefs.getString("authToken", null);
        String apiBaseUrl = prefs.getString("api_base_url", "https://ily-mart.onrender.com/api");
        if (apiBaseUrl == null || apiBaseUrl.trim().isEmpty() || apiBaseUrl.contains("homly-backend-aash.onrender.com")) {
            apiBaseUrl = "https://ily-mart.onrender.com/api";
        }
        apiBaseUrl = apiBaseUrl.trim().replaceAll("/+$", "");

        JSONArray ordersArray = fetchJsonArray(apiBaseUrl + "/orders", token);
        boolean isDeliveryMode = prefs.getBoolean("delivery_session_active", false);
        boolean isStoreMode = prefs.getBoolean("store_session_active", false) && !isDeliveryMode;
        JSONArray porterArray = !isStoreMode ? fetchJsonArray(apiBaseUrl + "/porter", token) : null;

        if (ordersArray == null && porterArray == null) {
            return;
        }

        String filterStoreId = prefs.getString("store_id", "");
        String filterStoreName = prefs.getString("store_name", "");
        String activeOrderId = prefs.getString("active_order_id", "").trim();

        boolean foundAccepted = false;
        boolean foundPending = false;
        Set<String> currentIds = new HashSet<>();

        synchronized (pendingOrdersQueue) {
            pendingOrdersQueue.clear();

            if (ordersArray != null) {
                for (int i = 0; i < ordersArray.length(); i++) {
                    JSONObject order = ordersArray.optJSONObject(i);
                    if (order == null) continue;

                    String oId = order.optString("_id", order.optString("id", "")).trim();
                    if (!oId.isEmpty()) currentIds.add(oId);

                    if (isStoreMode && !isOrderForStore(order, filterStoreId, filterStoreName)) {
                        continue;
                    }

                    String status = order.optString("status", "");
                    if (isStoreMode) {
                        if ("Accepted".equalsIgnoreCase(status) || "Out for Delivery".equalsIgnoreCase(status) || "Shipped".equalsIgnoreCase(status)) {
                            foundAccepted = true;
                        }
                    } else if (!activeOrderId.isEmpty() && activeOrderId.equals(oId)) {
                        if ("Accepted".equalsIgnoreCase(status) || "Out for Delivery".equalsIgnoreCase(status) || "Shipped".equalsIgnoreCase(status)) {
                            foundAccepted = true;
                        }
                    }

                    if ("Pending".equalsIgnoreCase(status)
                            || "Processing".equalsIgnoreCase(status)
                            || "Order Placed".equalsIgnoreCase(status)
                            || "Confirmed".equalsIgnoreCase(status)) {
                        foundPending = true;
                        pendingOrdersQueue.add(order);
                    }
                }
            }

            if (porterArray != null && !isStoreMode) {
                for (int i = 0; i < porterArray.length(); i++) {
                    JSONObject porter = porterArray.optJSONObject(i);
                    if (porter == null) continue;

                    String pId = porter.optString("_id", porter.optString("id", "")).trim();
                    if (!pId.isEmpty()) currentIds.add(pId);

                    try {
                        porter.put("isPorter", true);
                        porter.put("bookingType", "porter");
                    } catch (Exception ignored) {}

                    String status = porter.optString("status", "");
                    if (!activeOrderId.isEmpty() && activeOrderId.equals(pId)) {
                        if ("In Progress".equalsIgnoreCase(status) || "Confirmed".equalsIgnoreCase(status)) {
                            foundAccepted = true;
                        }
                    }

                    if ("Pending".equalsIgnoreCase(status)) {
                        foundPending = true;
                        pendingOrdersQueue.add(porter);
                    }
                }
            }
        }

        // Clean up alertedOrderIds for completed/cancelled items
        alertedOrderIds.retainAll(currentIds);

        final boolean finalActive = foundAccepted;
        final boolean finalPending = foundPending;
        mainHandler.post(() -> updateOrdersState(finalActive, finalPending));

        // Alert pending orders/trips if any outside the app (suppressed when delivery boy has an accepted order or trip)
        if (!foundAccepted && orderCardView == null && !isAppInForeground && !isGapWaiting && !pendingOrdersQueue.isEmpty()) {
            mainHandler.post(() -> showNextPendingOrderIfAny());
        }
    }

    private void startForegroundNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    NOTIFICATION_CHANNEL_ID,
                    "Delivery Partner Active Duty",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Keeps delivery partner online for incoming order alerts");
            channel.enableLights(false);
            channel.enableVibration(false);

            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                this,
                0,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        Notification notification = new NotificationCompat.Builder(this, NOTIFICATION_CHANNEL_ID)
                .setContentTitle("ILY Mart Partner Online 🟢")
                .setContentText("Watching for incoming delivery orders in background")
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(pendingIntent)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();

        if (Build.VERSION.SDK_INT >= 34) { // Build.VERSION_CODES.UPSIDE_DOWN_CAKE
            try {
                startForeground(2001, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } catch (Throwable t) {
                try {
                    startForeground(2001, notification);
                } catch (Throwable ignored) {}
            }
        } else {
            try {
                startForeground(2001, notification);
            } catch (Throwable ignored) {}
        }
    }

    private void postHighPriorityOrderNotification(String shortId, String earning, String pickup, String drop, String orderId) {
        postHighPriorityOrderNotification(shortId, earning, pickup, drop, orderId, false);
    }

    private void postHighPriorityOrderNotification(String shortId, String earning, String pickup, String drop, String orderId, boolean isPorter) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel alertChannel = new NotificationChannel(
                    ALERT_CHANNEL_ID,
                    "High Priority Order Alerts",
                    NotificationManager.IMPORTANCE_HIGH
            );
            alertChannel.setDescription("Rings loud for incoming orders");
            alertChannel.enableLights(true);
            alertChannel.setLightColor(Color.GREEN);
            alertChannel.enableVibration(true);

            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(alertChannel);
            }
        }

        SharedPreferences prefs = getSharedPreferences("ILYMartPrefs", Context.MODE_PRIVATE);
        boolean isStore = prefs.getBoolean("store_session_active", false);
        String targetPanel;
        if (isPorter && !isStore) {
            targetPanel = (orderId != null && !orderId.trim().isEmpty()) ? "/admin/delivery-porter/" + orderId : "/delivery-dashboard";
        } else {
            targetPanel = isStore
                    ? (orderId != null && !orderId.trim().isEmpty() ? "/my-store?tab=orders&orderId=" + orderId : "/my-store")
                    : (orderId != null && !orderId.trim().isEmpty() ? "/admin/delivery-order/" + orderId : "/delivery-dashboard");
        }

        Intent openOrderIntent = new Intent(this, MainActivity.class);
        openOrderIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        openOrderIntent.putExtra("open_panel_from_floating", true);
        openOrderIntent.putExtra("target_panel", targetPanel);
        openOrderIntent.putExtra("is_porter", isPorter);
        openOrderIntent.putExtra("open_incoming_order", true);
        openOrderIntent.putExtra("order_id", orderId);

        PendingIntent pi = PendingIntent.getActivity(
                this,
                (int) System.currentTimeMillis(),
                openOrderIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        String titlePrefix = isPorter ? "🚚 New Trip #" : "🚨 New Order #";
        Notification notif = new NotificationCompat.Builder(this, ALERT_CHANNEL_ID)
                .setContentTitle(titlePrefix + shortId + " (" + earning + ")")
                .setContentText(pickup + " ➔ " + drop)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_EVENT)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(3002, notif);
        }
    }

    public synchronized void stopServiceAndHide() {
        mainHandler.post(() -> {
            try {
                stopAlertEffects();
                dismissPorterOrderCardInternal();
                hideCircleBubble();
                if (pollingExecutor != null && !pollingExecutor.isShutdown()) {
                    pollingExecutor.shutdownNow();
                }
                try {
                    stopForeground(true);
                } catch (Exception ignored) {}
                stopSelf();
            } catch (Exception e) {
                e.printStackTrace();
            }
        });
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        isRunning = false;
        instance = null;

        stopAlertEffects();
        dismissPorterOrderCardInternal();
        hideCircleBubble();

        if (pollingExecutor != null && !pollingExecutor.isShutdown()) {
            pollingExecutor.shutdownNow();
        }
    }

    public static class KnobIconView extends View {
        private final android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Path path = new android.graphics.Path();
        private boolean isTick = false;
        private int iconColor = Color.parseColor("#D97706"); // Amber 600

        public KnobIconView(Context context) {
            super(context);
            paint.setStyle(android.graphics.Paint.Style.STROKE);
            paint.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            paint.setStrokeJoin(android.graphics.Paint.Join.ROUND);
        }

        public void setTick(boolean tick) {
            this.isTick = tick;
            invalidate();
        }

        public void setIconColor(int color) {
            this.iconColor = color;
            invalidate();
        }

        @Override
        protected void onDraw(android.graphics.Canvas canvas) {
            super.onDraw(canvas);
            paint.setColor(iconColor);
            float w = getWidth();
            float h = getHeight();
            float density = getResources().getDisplayMetrics().density;
            paint.setStrokeWidth(3.4f * density);

            path.reset();
            if (isTick) {
                // Smooth vector check / tick mark ✓
                path.moveTo(w * 0.28f, h * 0.52f);
                path.lineTo(w * 0.44f, h * 0.69f);
                path.lineTo(w * 0.74f, h * 0.33f);
            } else {
                // Lucide-style ChevronRight > with round caps
                float cx = w * 0.50f;
                float cy = h * 0.50f;
                float sz = 6.2f * density;
                path.moveTo(cx - sz * 0.55f, cy - sz);
                path.lineTo(cx + sz * 0.55f, cy);
                path.lineTo(cx - sz * 0.55f, cy + sz);
            }
            canvas.drawPath(path, paint);
        }
    }

}
