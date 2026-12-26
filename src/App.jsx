import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, useNavigate, Navigate, Link } from 'react-router-dom';
import PullToRefresh from 'react-simple-pull-to-refresh';
import Navbar from './components/Navbar';
import Home from './pages/Home';
import Shop from './pages/Shop';
import ProductDetails from './pages/ProductDetails';
import StoreProducts from './pages/StoreProducts';
import Profile from './pages/Profile';
import Cart from './pages/Cart';
import Checkout from './pages/Checkout';
import Orders from './pages/Orders';
import OrderDetails from './pages/OrderDetails';
import OrderConfirmation from './pages/OrderConfirmation';
import News from './pages/News';
import Services from './pages/Services'; import Porter from './pages/Porter';
import SavedProducts from './pages/SavedProducts';
import AdminDashboard from './pages/admin/AdminDashboard';
import BulkImportProducts from './pages/admin/BulkImportProducts';
import DeliveryDashboard from './pages/admin/DeliveryDashboard';
import DeliveryActiveOrder from './pages/admin/DeliveryActiveOrder';
import DeliveryPorterTrip from './pages/admin/DeliveryPorterTrip';
import CategoryProducts from './pages/CategoryProducts';
import MainCategoryProducts from './pages/MainCategoryProducts';
import ProductGroupProducts from './pages/ProductGroupProducts';
import MyStore from './pages/MyStore';


import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import MyService from './pages/MyService';
import Categories from './pages/Categories';
import EditAddress from './pages/EditAddress';
import PrivacyPolicy from './pages/PrivacyPolicy';
import DeleteAccount from './pages/DeleteAccount';
import Games from './pages/Games'; // Added for Mind Match

import MobileFooter from './components/MobileFooter';
import InstallPrompt from './components/InstallPrompt';
import IntroAnimation from './components/IntroAnimation';
import NotificationOverlay from './components/NotificationOverlay';
import { CartProvider, useCart } from './context/CartContext';
import { AuthProvider } from './context/AuthContext';
import { useLanguage } from './context/LanguageContext';
import { Bike } from 'lucide-react';
import { SocketProvider, useSocket } from './context/SocketContext';
import { useData } from './context/DataContext';
import { useAuth } from './context/AuthContext';
import { initFCM, syncFcmTokenWithUser } from './utils/fcm';
import MaintenanceScreen from './components/MaintenanceScreen';
import AppUpdateModal from './components/AppUpdateModal';
import { APP_VERSION_CODE, fetchRemoteConfig } from './utils/remoteConfig';
import useBackButton from './utils/useBackButton';
import { setOverlayAuthToken, hideFloatingOverlay, setOverlayDeliverySessionActive, setOverlayStoreSessionActive } from './utils/floatingOverlay';
import PrivateRoute from './components/PrivateRoute';
import OfflineScreen from './components/OfflineScreen';
import ConnectionStatus from './components/ConnectionStatus';
import { useState } from 'react';

import ScrollToTop from './components/ScrollToTop';
import ErrorBoundary from './components/ErrorBoundary';
import { getUserRoles, hasAdminAccess } from './utils/userHelpers';
import LoadingSpinner from './components/LoadingSpinner';


const HomeWithRedirect = () => {
    const isDeliverySessionActive = localStorage.getItem('delivery_session_active') === 'true';
    const isDeliveryBoyLoggedOut = localStorage.getItem('delivery_boy_logged_out') === 'true';

    // Immediate strict delivery lock: If entered as delivery boy, NEVER show Home page
    if (isDeliverySessionActive && !isDeliveryBoyLoggedOut) {
        const activeOrderId = localStorage.getItem('active_delivery_order_id');
        const activeStay = localStorage.getItem('active_delivery_stay');
        if (activeOrderId && activeStay !== 'false') {
            return <Navigate to={`/admin/delivery-order/${activeOrderId}`} replace />;
        }
        const activePorterId = localStorage.getItem('active_delivery_porter_id');
        const activePorterStay = localStorage.getItem('active_delivery_porter_stay');
        if (activePorterId && activePorterStay !== 'false') {
            return <Navigate to={`/admin/delivery-porter/${activePorterId}`} replace />;
        }
        return <Navigate to="/delivery-dashboard" replace />;
    }

    return <Home />;
};

const AdminOrDeliveryDashboard = () => {
    const { user, loading } = useAuth();
    if (loading && !hasAdminAccess(user)) return <LoadingSpinner />;

    const roles = getUserRoles(user);
    const isAdmin = roles.includes('admin') || roles.includes('store_admin') || roles.includes('service_admin');

    // Admin always gets Admin Dashboard! Never redirect admin to delivery dashboard
    if (isAdmin) {
        return <AdminDashboard />;
    }

    const isDeliveryBoy = roles.includes('delivery_boy');
    const isDeliveryBoyLoggedOut = localStorage.getItem('delivery_boy_logged_out') === 'true';
    const isDeliverySessionActive = localStorage.getItem('delivery_session_active') === 'true';

    // If active delivery session
    if (isDeliveryBoy && isDeliverySessionActive && !isDeliveryBoyLoggedOut) {
        return <DeliveryDashboard />;
    }

    // Otherwise, return to profile
    return <Navigate to="/profile" replace />;
};

const RoleRedirectHandler = () => {
    const navigate = useNavigate();
    const location = useLocation();

    useEffect(() => {
        const isDeliverySessionActive = localStorage.getItem('delivery_session_active') === 'true';
        const isDeliveryBoyLoggedOut = localStorage.getItem('delivery_boy_logged_out') === 'true';
        const isDeliveryMode = isDeliverySessionActive && !isDeliveryBoyLoggedOut;

        // Strict delivery lock: When entered as delivery boy, cannot access customer shopping, profile, or admin pages
        if (isDeliveryMode) {
            const isDeliveryRoute = location.pathname.startsWith('/delivery-dashboard') || location.pathname.startsWith('/admin/delivery');
            if (!isDeliveryRoute) {
                const activeOrderId = localStorage.getItem('active_delivery_order_id');
                const activeStay = localStorage.getItem('active_delivery_stay');
                if (activeOrderId && activeStay !== 'false') {
                    navigate(`/admin/delivery-order/${activeOrderId}`, { replace: true });
                } else {
                    const activePorterId = localStorage.getItem('active_delivery_porter_id');
                    const activePorterStay = localStorage.getItem('active_delivery_porter_stay');
                    if (activePorterId && activePorterStay !== 'false') {
                        navigate(`/admin/delivery-porter/${activePorterId}`, { replace: true });
                    } else {
                        navigate('/delivery-dashboard', { replace: true });
                    }
                }
                return;
            }

            // Delivery boy has NO connection to /admin
            if (location.pathname === '/admin') {
                navigate('/delivery-dashboard', { replace: true });
            }
        }
    }, [location.pathname, navigate]);

    return null;
};

const Layout = ({ children, onRefresh }) => {
    const location = useLocation();
    const navigate = useNavigate();
    const { user } = useAuth();
    // Use back button handler for Android navigation
    useBackButton();

    // Handle navigation when floating icon or native alert is clicked
    useEffect(() => {
        const handleNativeNavigate = (e) => {
            const targetPath = e.detail?.path;
            if (targetPath && location.pathname !== targetPath) {
                navigate(targetPath, { replace: true });
            }
        };
        window.addEventListener('native:navigate-panel', handleNativeNavigate);
        return () => window.removeEventListener('native:navigate-panel', handleNativeNavigate);
    }, [navigate, location.pathname]);

    // Initialize Firebase Push Notifications on native Android
    useEffect(() => {
        initFCM(navigate);
    }, [navigate]);

    // Keep FCM token synced when user authenticates
    useEffect(() => {
        if (user) {
            syncFcmTokenWithUser();
        }
    }, [user]);

    useEffect(() => {
        const roles = getUserRoles(user);
        const isDeliveryUser = roles.includes('delivery_boy') || roles.includes('deliveryboy');
        const isStoreAdmin = roles.includes('store_admin');
        const isAdmin = roles.includes('admin');
        const token = localStorage.getItem('authToken');

        // Always sync auth token with native Android overlay so background polling works for staff!
        if (token && (isDeliveryUser || isStoreAdmin || isAdmin)) {
            setOverlayAuthToken(token);
        }

        const isDeliverySessionActive = localStorage.getItem('delivery_session_active') === 'true';
        const isDeliveryBoyLoggedOut = localStorage.getItem('delivery_boy_logged_out') === 'true';
        const isDeliveryMode = isDeliveryUser && isDeliverySessionActive && !isDeliveryBoyLoggedOut;

        const myStoreId = localStorage.getItem('my_store_id') || user?.storeId?._id || user?.storeId || '';

        if (isDeliveryMode) {
            try {
                setOverlayDeliverySessionActive(true);
            } catch (e) {}
        }
        if (isStoreAdmin || isAdmin) {
            try {
                setOverlayStoreSessionActive(true, String(myStoreId || ''), '');
            } catch (e) {}
        }
    }, [user]);
    // Only hide footer on order confirmation and auth pages
    const isAuthPage = location.pathname === '/forgot-password' ||
        location.pathname.startsWith('/reset-password');

    const isAdminRoute = location.pathname.startsWith('/admin');

    const { settings, isFooterHidden, updateMaintenanceMode } = useData();
    const { cartItems, deliveryCharge } = useCart();
    const { t } = useLanguage();
    const [showAdminPreview, setShowAdminPreview] = useState(false);
    const [remoteUpdateConfig, setRemoteUpdateConfig] = useState(null);
    const [updateDismissed, setUpdateDismissed] = useState(false);

    useEffect(() => {
        let lastCheck = 0;
        const checkRemote = async () => {
            const now = Date.now();
            if (now - lastCheck < 30000) return;
            lastCheck = now;
            const cfg = await fetchRemoteConfig();
            if (cfg) {
                setRemoteUpdateConfig(cfg);
            }
        };
        checkRemote();
        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                checkRemote();
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, []);

    const isNativeApp = typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.() === true;
    const minVerCode = Number(remoteUpdateConfig?.minVersionCode || 0);
    const latestVerCode = Number(remoteUpdateConfig?.latestVersionCode || 0);
    const isForcedUpdate = Boolean(
        isNativeApp &&
        remoteUpdateConfig &&
        (remoteUpdateConfig.forceUpdate === true || (minVerCode > 0 && APP_VERSION_CODE < minVerCode))
    );
    const isOptionalUpdate = Boolean(
        isNativeApp &&
        remoteUpdateConfig &&
        !isForcedUpdate &&
        !updateDismissed &&
        latestVerCode > APP_VERSION_CODE
    );

    const { isMaintenance: isLiveMaintenance } = useSocket();
    const isMaintenanceMode = settings?.maintenanceMode === true || isLiveMaintenance;
    const roles = getUserRoles(user);
    const isAdmin = roles.includes('admin');

    if (isForcedUpdate) {
        return <AppUpdateModal config={remoteUpdateConfig} isForced={true} />;
    }

    const isExemptRoute =
        location.pathname === '/forgot-password' ||
        location.pathname.startsWith('/reset-password') ||
        location.pathname.startsWith('/admin') ||
        location.pathname === '/profile' ||
        location.pathname === '/edit-address';
    const shouldBlock = isMaintenanceMode && !isAdmin && !isExemptRoute;

    if (shouldBlock) {
        return <MaintenanceScreen />;
    }

    // Footer Visibility: Only show on top-level navigation pages
    const isAllowedFooterRoute = (pathname) => {
        const allowed = ['/', '/store', '/cart', '/profile', '/categories'];
        return allowed.includes(pathname) || pathname.startsWith('/category/') || pathname.startsWith('/store/');
    };
    const isDeliveryScreen = location.pathname.startsWith('/admin') || location.pathname.startsWith('/delivery-dashboard');
    const showMobileFooter = isAllowedFooterRoute(location.pathname) && !isFooterHidden && !isDeliveryScreen;

    const showFloatingDeliveryBadge = false;

    return (
        <div className="flex flex-col min-h-screen bg-[#E8EAEF] dark:bg-gray-900 transition-colors duration-200">
            <ScrollToTop />
            {showAdminPreview && (
                <MaintenanceScreen
                    isPreview={true}
                    previewMessage={settings?.maintenanceMessage}
                    onClose={() => setShowAdminPreview(false)}
                />
            )}
            {/* {showNavbar && <Navbar />} */}
            {/* <PullToRefresh onRefresh={onRefresh} resistance={2.5} className="flex-grow flex flex-col"> */}
            <main className={`flex-grow flex flex-col ${showMobileFooter ? 'pb-24 md:pb-0 md:pr-28' : ''}`}>
                {children}
            </main>
            {/* </PullToRefresh> */}

            {/* Floating Delivery Charge Card - right side (Solid Red - Showcase only, not clickable) */}
            {showFloatingDeliveryBadge && (
                <div
                    className="fixed right-0 top-[25%] -translate-y-1/2 z-[90] select-none pointer-events-none"
                    aria-hidden="true"
                >
                    <div
                        className="rounded-l-2xl py-2 px-3 flex flex-col items-center shadow-lg border-2 border-r-0 border-white text-center bg-red-600"
                    >
                        <span className="text-[10px] font-bold text-white uppercase tracking-wider mb-0.5 select-none leading-none">
                            {t('Delivery')}
                        </span>
                        <span className="text-[14px] font-black text-white select-none leading-none">
                            {deliveryCharge === 0 ? t('Free') : `₹${deliveryCharge}`}
                        </span>
                    </div>
                </div>
            )}

            {isOptionalUpdate && (
                <AppUpdateModal
                    config={remoteUpdateConfig}
                    isForced={false}
                    onDismiss={() => setUpdateDismissed(true)}
                />
            )}
            {showMobileFooter && <MobileFooter />}
            {!isAuthPage && <InstallPrompt />}
        </div>
    );
};



function App() {
    const { initialLoading, refreshData } = useData();
    const [isOffline, setIsOffline] = useState(!navigator.onLine);

    // Global listener for Android/iOS deep links (handles OAuth callback cold starts)
    useEffect(() => {
        const setupAppListener = async () => {
            try {
                // Only import on native platforms
                const { Capacitor } = await import('@capacitor/core');
                if (!Capacitor.isNativePlatform()) return;

                const { App: CapApp } = await import('@capacitor/app');
                const { Browser } = await import('@capacitor/browser');

                CapApp.addListener('appUrlOpen', async (data) => {
                    console.log('App received deep link URL:', data.url);
                    const urlString = data.url || '';
                    
                    // Safe string-based token extraction
                    if (urlString.includes('access_token=')) {
                        const tokenMatch = urlString.match(/access_token=([^&#\s?]+)/);
                        if (tokenMatch && tokenMatch[1]) {
                            const accessToken = tokenMatch[1];
                            localStorage.setItem('pending_google_access_token', accessToken);
                            
                            // Close the secure Chrome tab
                            await Browser.close().catch(() => {});
                            
                            // Dispatch event to notify active Login component
                            window.dispatchEvent(new Event('pendingTokenReceived'));
                        }
                    }
                });
            } catch (err) {
                console.error('Failed to setup global deep link listener:', err);
            }
        };

        setupAppListener();
    }, []);

    useEffect(() => {
        const handleOnline = () => setIsOffline(false);
        const handleOffline = () => setIsOffline(true);

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    const handleRefresh = async () => {
        if (refreshData) {
            await refreshData();
        }
    };

    return (
        <AuthProvider>
            <SocketProvider>
                <Router>
                    <RoleRedirectHandler />
                    <NotificationOverlay />

                    
                    {/* Show offline screen first if no internet */}
                    {isOffline && <OfflineScreen />}

                    {/* Show intro animation during initial load if online */}
                    {!isOffline && initialLoading && <IntroAnimation />}

                    {/* Main app content - hidden during intro or offline */}
                    <div style={{ display: (initialLoading || isOffline) ? 'none' : 'block' }}>
                        <CartProvider>
                            <Layout onRefresh={handleRefresh}>
                                <ErrorBoundary>
                                <Routes>
                                    <Route path="/" element={
                                        <HomeWithRedirect />
                                    } />
                                    <Route path="/store" element={<Shop />} />
                                    <Route path="/shop" element={<Navigate to="/store" replace />} />
                                    <Route path="/store/:id" element={<StoreProducts />} />
                                    <Route path="/product/:id" element={<ProductDetails />} />
                                    <Route path="/news" element={<News />} />
                                    <Route path="/services" element={<Services />} /> <Route path="/porter" element={<PrivateRoute><Porter /></PrivateRoute>} />
                                    <Route path="/login" element={<Navigate to="/" replace />} />
                                    <Route path="/signup" element={<Navigate to="/" replace />} />
                                    <Route path="/forgot-password" element={<ForgotPassword />} />
                                    <Route path="/reset-password/:token" element={<ResetPassword />} />

                                    {/* Protected Routes */}
                                    <Route
                                        path="/profile"
                                        element={
                                            <PrivateRoute>
                                                <Profile />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/edit-address"
                                        element={
                                            <PrivateRoute>
                                                <EditAddress />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/cart"
                                        element={
                                            <PrivateRoute>
                                                <Cart />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/checkout"
                                        element={
                                            <PrivateRoute>
                                                <Checkout />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/orders"
                                        element={
                                            <PrivateRoute>
                                                <Orders />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/orders/:id"
                                        element={
                                            <PrivateRoute>
                                                <OrderDetails />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/order-confirmation"
                                        element={
                                            <PrivateRoute>
                                                <OrderConfirmation />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/saved-products"
                                        element={
                                            <PrivateRoute>
                                                <SavedProducts />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/my-store"
                                        element={
                                            <PrivateRoute>
                                                <MyStore />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/my-service"
                                        element={
                                            <PrivateRoute>
                                                <MyService />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/games"
                                        element={
                                            <PrivateRoute>
                                                <Games />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                                    <Route path="/delete-account" element={<DeleteAccount />} />
                                    <Route path="/categories" element={<Categories />} />
                                    <Route path="/category/:categoryName" element={<CategoryProducts />} />
                                    <Route path="/main-category/:mainCategoryName" element={<MainCategoryProducts />} />
                                    <Route path="/main-category" element={<MainCategoryProducts />} />
                                    <Route path="/product-group/:productName" element={<ProductGroupProducts />} />
                                    <Route
                                        path="/admin"
                                        element={
                                            <PrivateRoute adminOnly={true}>
                                                <AdminOrDeliveryDashboard />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/admin/bulk-import"
                                        element={
                                            <PrivateRoute adminOnly={true}>
                                                <BulkImportProducts />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/delivery-dashboard"
                                        element={
                                            <PrivateRoute adminOnly={true}>
                                                <DeliveryDashboard />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/admin/delivery"
                                        element={
                                            <PrivateRoute adminOnly={true}>
                                                <DeliveryDashboard />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/admin/delivery-order/:id"
                                        element={
                                            <PrivateRoute adminOnly={true}>
                                                <DeliveryActiveOrder />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/admin/delivery-order"
                                        element={
                                            <PrivateRoute adminOnly={true}>
                                                <DeliveryActiveOrder />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/admin/delivery-porter/:id"
                                        element={
                                            <PrivateRoute adminOnly={true}>
                                                <DeliveryPorterTrip />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route
                                        path="/admin/delivery-porter"
                                        element={
                                            <PrivateRoute adminOnly={true}>
                                                <DeliveryPorterTrip />
                                            </PrivateRoute>
                                        }
                                    />
                                    <Route path="*" element={<Navigate to="/" replace />} />
                                </Routes>
                                </ErrorBoundary>
                            </Layout>
                        </CartProvider>
                    </div>
                </Router>
            </SocketProvider>
        </AuthProvider>
    );
}

export default App;
