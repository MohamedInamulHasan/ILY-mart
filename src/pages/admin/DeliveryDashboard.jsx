import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
    Package,
    Search,
    Truck,
    CheckCircle,
    Clock,
    RotateCcw,
    MapPin,
    RefreshCw,
    LogOut,
    Menu,
    X,
    ChevronRight,
    ChevronDown,
    ArrowLeft,
    ShoppingBag,
    ShoppingCart,
    Wrench,
    ClipboardList,
    Bell,
    Phone,
    Navigation,
    Store,
    CreditCard,
    Check,
    Layers
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useSocket } from '../../context/SocketContext';
import { useQueryClient } from '@tanstack/react-query';
import { useOrders, useUpdateOrderStatus } from '../../hooks/queries/useOrders';
import { usePorterRequests } from '../../hooks/queries/usePorterRequests';
import { useServiceRequests, useUpdateServiceRequestStatus } from '../../hooks/queries/useServiceRequests';
import { useStores } from '../../hooks/queries/useStores';
import { getStoreName, formatDeliveryRangeFromDate } from '../../utils/storeHelpers';
import { formatOrderDateTime, formatOrderBannerTime, formatDeliveryTime } from '../../utils/dateUtils';
import { openExternalLink } from '../../utils/linkHelper';
import { API_BASE_URL } from '../../utils/api';
import LogoutModal from '../../components/LogoutModal';
import { CartoonCoin } from '../../components/CartoonCoin';
import ShineActionButton from '../../components/ShineActionButton';
import SwipeActionButton from '../../components/SwipeActionButton';
import DeliveryPorterCard from '../../components/DeliveryPorterCard';
import { playSuccessSound, playOrderPlacedSound } from '../../utils/soundHelper';
import { motion, AnimatePresence } from 'framer-motion';
import PullToRefreshLayout from '../../components/PullToRefreshLayout';
import DeliveryOrdersFeedModal from '../../components/DeliveryOrdersFeedModal';
import DeliveryOrdersListFeed from '../../components/DeliveryOrdersListFeed';
import { 
    isNativeAndroid, 
    checkOverlayPermission, 
    requestOverlayPermission, 
    openOverlaySettings,
    showFloatingOverlay, 
    hideFloatingOverlay,
    setOverlayAuthToken,
    setOverlayOrdersState,
    setOverlayHasAcceptedOrder,
    setOverlayDeliverySessionActive
} from '../../utils/floatingOverlay';
import { registerModalBackHandler } from '../../utils/useBackButton';

const DeliveryDashboard = () => {
    const navigate = useNavigate();
    const { logout, user, setUser } = useAuth();
    const { t, language } = useLanguage();
    const { socket } = useSocket();
    const queryClient = useQueryClient();
    const { data: orders = [], isLoading: loadingOrders } = useOrders();
    const { data: porterRequests = [], isLoading: loadingPorter } = usePorterRequests();
    const { data: serviceRequests = [], isLoading: loadingServices } = useServiceRequests();
    const { data: stores = [] } = useStores();
    const { mutateAsync: updateOrderStatus } = useUpdateOrderStatus();
    const { mutateAsync: updateServiceRequestStatus } = useUpdateServiceRequestStatus();

    const [filterType, setFilterType] = useState('All'); // 'All' | 'Orders' | 'Porter'
    const [newPorterAlert, setNewPorterAlert] = useState(null);
    const [activeTab, setActiveTab] = useState(() => {
        return localStorage.getItem('delivery_dashboard_tab') || 'Out for Delivery';
    });

    useEffect(() => {
        localStorage.setItem('delivery_dashboard_tab', activeTab);
    }, [activeTab]);
    const [searchQuery, setSearchQuery] = useState('');
    const [showLogoutModal, setShowLogoutModal] = useState(false);
    const [isLoggingOut, setIsLoggingOut] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [showOrdersFeed, setShowOrdersFeed] = useState(false);
    const [updatingOrderId, setUpdatingOrderId] = useState(null);
    const [hasOverlayPermission, setHasOverlayPermission] = useState(true);

    // Check if delivery boy has an active order or active porter trip they should stay on
    useEffect(() => {
        const activeOrderId = localStorage.getItem('active_delivery_order_id');
        const activeStay = localStorage.getItem('active_delivery_stay');
        if (activeOrderId && activeStay !== 'false') {
            navigate(`/admin/delivery-order/${activeOrderId}`, { replace: true });
            return;
        }
        const activePorterId = localStorage.getItem('active_delivery_porter_id');
        const activePorterStay = localStorage.getItem('active_delivery_porter_stay');
        if (activePorterId && activePorterStay !== 'false') {
            navigate(`/admin/delivery-porter/${activePorterId}`, { replace: true });
        }
    }, [navigate]);

    // Lock navigation back from delivery panel: cannot go back to customer pages even on double back click
    useEffect(() => {
        window.history.pushState({ panel: 'delivery' }, '', window.location.href);

        const handlePopState = () => {
            const isDeliverySessionActive = localStorage.getItem('delivery_session_active') === 'true' && localStorage.getItem('delivery_boy_logged_out') !== 'true';
            if (isDeliverySessionActive) {
                window.history.pushState({ panel: 'delivery' }, '', '/delivery-dashboard');
            }
        };

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);


    // Listen for incoming orders and Porter bookings in real-time to alert delivery boy and refresh list
    useEffect(() => {
        if (!socket) return;
        const handleNewOrder = () => {
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
                navigator.vibrate([200, 100, 200]);
            }
        };
        const handleNewPorter = (booking) => {
            queryClient.invalidateQueries({ queryKey: ['porter'] });
            try {
                playOrderPlacedSound();
            } catch (_) {}
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
                navigator.vibrate([250, 100, 250]);
            }
            if (booking && (!booking.status || booking.status === 'Pending')) {
                setNewPorterAlert(booking);
            }
        };
        const handlePorterUpdated = (updated) => {
            queryClient.invalidateQueries({ queryKey: ['porter'] });
            if (updated && updated.status !== 'Pending') {
                setNewPorterAlert(prev => (prev && String(prev._id || prev.id) === String(updated._id || updated.id) ? null : prev));
            }
        };
        socket.on('order:created', handleNewOrder);
        socket.on('porter:created', handleNewPorter);
        socket.on('porter:updated', handlePorterUpdated);
        return () => {
            socket.off('order:created', handleNewOrder);
            socket.off('porter:created', handleNewPorter);
            socket.off('porter:updated', handlePorterUpdated);
        };
    }, [socket, queryClient]);

    const [isFloatingEnabled, setIsFloatingEnabled] = useState(() => {
        const saved = localStorage.getItem('delivery_floating_overlay_enabled');
        return saved !== null ? saved === 'true' : true;
    });

    // Mark delivery session as active in localStorage and native Android SharedPreferences
    useEffect(() => {
        localStorage.setItem('delivery_session_active', 'true');
        localStorage.removeItem('delivery_boy_logged_out');
        setOverlayDeliverySessionActive(true);
    }, []);

    // Popstate lock: prevent browser back from escaping to user screens
    useEffect(() => {
        window.history.pushState({ panel: 'delivery-dashboard' }, '', window.location.href);

        const handlePopState = () => {
            window.history.pushState({ panel: 'delivery-dashboard' }, '', window.location.href);
        };

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);

    // Android back button is strictly disabled on delivery panel and orders feed
    useEffect(() => {
        if (!showLogoutModal) return;
        return registerModalBackHandler(() => setShowLogoutModal(false));
    }, [showLogoutModal]);

    const toggleFloatingOverlay = async () => {
        const currentlyEnabled = isFloatingEnabled;
        if (currentlyEnabled) {
            // User swiped "Swipe to Disable": Turn off overlay and open Display over other apps settings
            setIsFloatingEnabled(false);
            localStorage.setItem('delivery_floating_overlay_enabled', 'false');
            window.dispatchEvent(new Event('delivery:floating-toggle'));
            await hideFloatingOverlay();

            if (isNativeAndroid()) {
                await openOverlaySettings();
            }
        } else {
            // User swiped "Swipe to Enable": Set enabled and open Display over other apps settings to turn on again
            setIsFloatingEnabled(true);
            localStorage.setItem('delivery_floating_overlay_enabled', 'true');
            window.dispatchEvent(new Event('delivery:floating-toggle'));

            if (isNativeAndroid()) {
                const granted = await checkOverlayPermission();
                setHasOverlayPermission(granted);
                if (granted) {
                    const currentToken = localStorage.getItem('authToken');
                    if (currentToken) {
                        await setOverlayAuthToken(currentToken);
                    }
                    const activeOrderId = localStorage.getItem('active_delivery_order_id') || '';
                    await setOverlayOrdersState({ hasActive: hasAcceptedCard, hasPending: hasPendingOrders, activeOrderId });
                    await setOverlayHasAcceptedOrder(hasAcceptedCard, activeOrderId);
                    await showFloatingOverlay();
                }
                // Open Android Settings so user can turn on Display over other apps
                await openOverlaySettings();
            }
        }
    };

    // Check if there is an accepted delivery card in the panel (Out for Delivery, Shipped, Accepted)
    // Only 'Accepted', 'Out for Delivery', and 'Shipped' are accepted cards FOR THIS DELIVERY BOY
    const hasAcceptedCard = useMemo(() => {
        const activeOrderId = localStorage.getItem('active_delivery_order_id');
        if (!activeOrderId) return false;
        const activeOrder = orders.find(o => String(o._id || o.id) === String(activeOrderId));
        if (activeOrder) {
            const s = String(activeOrder.status || '').toLowerCase().trim();
            return s === 'accepted' || s === 'out for delivery' || s === 'shipped';
        }
        return false;
    }, [orders]);

    // Check if there are pending/processing orders or pending Porter bookings waiting
    const hasPendingOrders = useMemo(() => {
        const orderPending = orders.some(o => ['Pending', 'Processing', 'Order Placed', 'Confirmed'].includes(o.status));
        const porterPending = porterRequests.some(p => !p.status || p.status === 'Pending');
        return orderPending || porterPending;
    }, [orders, porterRequests]);

    // Keep native overlay synced: hide floating icon when no active and no pending orders
    useEffect(() => {
        if (!isNativeAndroid()) return;
        const activeOrderId = localStorage.getItem('active_delivery_order_id') || '';
        setOverlayOrdersState({ hasActive: hasAcceptedCard, hasPending: hasPendingOrders, activeOrderId });
        setOverlayHasAcceptedOrder(hasAcceptedCard, activeOrderId);
    }, [hasAcceptedCard, hasPendingOrders]);

    // Porter Partner Style Floating Logo: check permission & sync state on mount and whenever user returns from Settings
    const syncOverlayPermissionState = async () => {
        if (!isNativeAndroid()) return;
        const granted = await checkOverlayPermission();
        setHasOverlayPermission(granted);

        if (!granted) {
            // If user turned OFF permission in Android Settings:
            setIsFloatingEnabled(false);
            localStorage.setItem('delivery_floating_overlay_enabled', 'false');
            await hideFloatingOverlay();
        } else {
            // If permission is granted in Android Settings:
            const savedState = localStorage.getItem('delivery_floating_overlay_enabled');
            const shouldBeEnabled = savedState !== 'false';
            setIsFloatingEnabled(shouldBeEnabled);

            if (shouldBeEnabled) {
                const currentToken = localStorage.getItem('authToken');
                if (currentToken) {
                    await setOverlayAuthToken(currentToken);
                }
                const activeOrderId = localStorage.getItem('active_delivery_order_id') || '';
                await setOverlayOrdersState({ hasActive: hasAcceptedCard, hasPending: hasPendingOrders, activeOrderId });
                await setOverlayHasAcceptedOrder(hasAcceptedCard, activeOrderId);
                await showFloatingOverlay();
            }
        }
    };

    useEffect(() => {
        syncOverlayPermissionState();

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                syncOverlayPermissionState();
            }
        };

        const handleWindowFocus = () => {
            syncOverlayPermissionState();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('focus', handleWindowFocus);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('focus', handleWindowFocus);
        };
    }, [hasAcceptedCard, hasPendingOrders]);

    const getItemImage = (item) => {
        if (item.image && typeof item.image === 'string' && (item.image.startsWith('http') || item.image.startsWith('/') || item.image.startsWith('data:'))) {
            return item.image;
        }
        const id = item.product?._id || item.product || item._id || item.id;
        if (id) {
            return `${API_BASE_URL}/products/${id}/image`;
        }
        return 'https://via.placeholder.com/150?text=Product';
    };

    const getItemStoreName = (item, order) => {
        if (item.storeName) return item.storeName;
        if (item.storeId) {
            const found = getStoreName(item.storeId, stores);
            if (found && found !== 'Unknown Store') return found;
        }
        if (item.storeId?.name) return item.storeId.name;
        if (order?.storeName) return order.storeName;
        return t('Ilayangudi Store');
    };
    const pendingPorterCount = porterRequests.filter(p => !p.status || p.status === 'Pending').length;
    const pendingOrdersCount = orders.filter(o => ['Processing', 'Pending', 'Order Placed'].includes(o.status)).length + pendingPorterCount;

    // Helper to get reliable order timestamp
    const getOrderTimeMs = (order) => {
        if (!order) return 0;
        if (order.createdAt) {
            const time = new Date(order.createdAt).getTime();
            if (!isNaN(time) && time > 0) return time;
        }
        if (order.date) {
            const time = new Date(order.date).getTime();
            if (!isNaN(time) && time > 0) return time;
        }
        if (order.timestamp) {
            const time = new Date(order.timestamp).getTime();
            if (!isNaN(time) && time > 0) return time;
        }
        if (order._id && typeof order._id === 'string' && order._id.length >= 8) {
            try {
                const ts = parseInt(order._id.substring(0, 8), 16) * 1000;
                if (!isNaN(ts) && ts > 0) return ts;
            } catch { }
        }
        return 0;
    };

    const getStatusRank = (status) => {
        switch (status) {
            case 'Accepted':
            case 'Out for Delivery':
            case 'Shipped':
                return 1;
            case 'Processing':
            case 'Pending':
                return 2;
            case 'Delivered':
            case 'Completed':
                return 3;
            case 'Cancelled':
                return 4;
            default:
                return 5;
        }
    };

    // Filter to delivery order cards in delivery panel
    const displayOrders = orders
        .filter(order => {
            const isSearching = Boolean(searchQuery && searchQuery.trim());

            // If not searching, show active delivery cards (Out for Delivery / Shipped)
            if (!isSearching) {
                const allowedStatuses = ['Out for Delivery', 'Shipped'];
                return allowedStatuses.includes(order.status);
            }

            // When searching: allow ANY status so typing an ID or customer always reveals the card
            const rawQ = searchQuery.toLowerCase().trim();
            const cleanQ = rawQ.replace(/^#+/, '').replace(/^order\s*(id)?\s*[:#-]?\s*/i, '').trim();

            // If user typed only '#', show all orders
            if (!cleanQ) return true;

            const orderId = String(order._id || order.id || '').toLowerCase();
            const orderIdShort = orderId.slice(-6);
            const fullDisplayId = `#${orderIdShort}`;
            const customOrderNum = String(order.orderNumber || order.orderId || '').toLowerCase();

            const customerName = (order.shippingAddress?.name || order.user || '').toLowerCase();
            const customerMobile = (order.shippingAddress?.mobile || '').toLowerCase();
            const status = (order.status || '').toLowerCase();

            const matchesId = (
                orderId.includes(cleanQ) ||
                orderIdShort.includes(cleanQ) ||
                customOrderNum.includes(cleanQ) ||
                fullDisplayId.includes(rawQ) ||
                cleanQ.includes(orderIdShort) ||
                rawQ.includes(orderIdShort)
            );

            const matchesCustomer = customerName.includes(rawQ) || customerMobile.includes(cleanQ);
            const matchesItems = order.items?.some(item => (item.name || '').toLowerCase().includes(rawQ));

            const matchesProcess = (rawQ.includes('process') || rawQ.includes('pend')) && ['processing', 'pending', 'order placed'].includes(status);
            const matchesCancelled = (rawQ.includes('cancel')) && status === 'cancelled';
            const matchesDelivered = (rawQ.includes('deliver') || rawQ.includes('complete')) && ['delivered', 'completed'].includes(status);
            const matchesAccepted = (rawQ.includes('accept') || rawQ.includes('ship')) && ['accepted', 'shipped', 'out for delivery'].includes(status);
            const matchesStatusDirect = status.includes(rawQ);

            return (
                matchesId ||
                matchesCustomer ||
                matchesItems ||
                matchesStatusDirect ||
                matchesProcess ||
                matchesCancelled ||
                matchesDelivered ||
                matchesAccepted
            );
        })
        .slice()
        .sort((a, b) => {
            // New orders (Pending/Processing) prioritized at the top of the list!
            const aIsPending = ['Pending', 'Processing', 'Order Placed'].includes(a.status);
            const bIsPending = ['Pending', 'Processing', 'Order Placed'].includes(b.status);
            if (aIsPending && !bIsPending) return -1;
            if (!aIsPending && bIsPending) return 1;

            // Within same status group, sort newest first so latest orders are at the top
            return getOrderTimeMs(b) - getOrderTimeMs(a);
        });

    const openPorterTrip = (booking) => {
        const pId = booking._id || booking.id;
        localStorage.setItem('active_delivery_porter_id', pId);
        localStorage.setItem('active_delivery_porter_stay', 'true');
        setNewPorterAlert(null);
        navigate(`/admin/delivery-porter/${pId}`, {
            state: { booking, status: booking.status }
        });
    };

    const displayActivePorterTrips = useMemo(() => {
        if (filterType === 'Orders') return [];
        const isSearching = Boolean(searchQuery && searchQuery.trim());
        return porterRequests.filter(p => {
            if (!isSearching) {
                return ['In Progress', 'Confirmed'].includes(p.status);
            }
            const cleanQ = searchQuery.toLowerCase().trim().replace(/^#+/, '');
            if (!cleanQ) return true;
            const pId = String(p._id || p.id || '').toLowerCase();
            return (
                pId.includes(cleanQ) ||
                pId.slice(-6).includes(cleanQ) ||
                (p.senderName || '').toLowerCase().includes(cleanQ) ||
                (p.senderMobile || '').toLowerCase().includes(cleanQ) ||
                (p.pickupAddress || '').toLowerCase().includes(cleanQ) ||
                (p.dropAddress || '').toLowerCase().includes(cleanQ) ||
                (p.serviceLabel || '').toLowerCase().includes(cleanQ) ||
                (p.status || '').toLowerCase().includes(cleanQ)
            );
        });
    }, [porterRequests, filterType, searchQuery]);

    const displayData = filterType === 'Porter' ? [] : displayOrders;
    const hasActiveCards = displayData.length > 0 || displayActivePorterTrips.length > 0;
    const isLoading = loadingOrders && loadingPorter;


    const getCardTheme = (status) => {
        switch (status) {
            case 'Processing':
            case 'Pending':
                return {
                    gradient: 'bg-gradient-to-b from-amber-400/25 via-amber-300/10 to-transparent dark:from-amber-600/20 dark:to-transparent',
                    textColor: 'text-amber-600 dark:text-amber-400',
                    labelColor: 'text-amber-700/70 dark:text-amber-300/70',
                    iconColor: 'text-amber-500 dark:text-amber-400',
                    buttonVariant: 'yellow'
                };
            case 'Out for Delivery':
            case 'Shipped':
                return {
                    gradient: 'bg-gradient-to-b from-sky-400/25 via-sky-300/10 to-transparent dark:from-sky-600/20 dark:to-transparent',
                    textColor: 'text-sky-600 dark:text-sky-400',
                    labelColor: 'text-sky-700/70 dark:text-sky-300/70',
                    iconColor: 'text-sky-500 dark:text-sky-400',
                    buttonVariant: 'blue'
                };
            case 'Delivered':
            case 'Completed':
                return {
                    gradient: 'bg-gradient-to-b from-emerald-400/25 via-emerald-300/10 to-transparent dark:from-emerald-600/20 dark:to-transparent',
                    textColor: 'text-[#2E5A2E] dark:text-[#CBF9B2]',
                    labelColor: 'text-[#2E5A2E]/70 dark:text-[#CBF9B2]/70',
                    iconColor: 'text-[#2E5A2E] dark:text-[#CBF9B2]',
                    buttonVariant: 'green'
                };
            case 'Cancelled':
            default:
                return {
                    gradient: 'bg-gradient-to-b from-rose-400/25 via-rose-300/10 to-transparent dark:from-rose-600/20 dark:to-transparent',
                    textColor: 'text-rose-600 dark:text-rose-400',
                    labelColor: 'text-rose-700/70 dark:text-rose-300/70',
                    iconColor: 'text-rose-500 dark:text-rose-400',
                    buttonVariant: 'red'
                };
        }
    };

    const getStatusColor = (status) => {
        switch (status) {
            case 'Delivered':
            case 'Completed': return 'text-[#2E5A2E] dark:text-[#8bc910] bg-green-50 dark:bg-green-900/20 border-green-100 dark:border-green-800';
            case 'Shipped':
            case 'Out for Delivery':
            case 'In Progress': return 'text-[#0284c7] dark:text-[#38bdf8] bg-[#f0f9ff] dark:bg-blue-900/20 border-[#bae6fd] dark:border-blue-800';
            case 'Processing':
            case 'Pending': return 'text-[#b45309] dark:text-[#fbbf24] bg-[#fffbeb] dark:bg-amber-900/20 border-[#fde68a] dark:border-amber-800';
            case 'Cancelled': return 'text-[#dc2626] dark:text-[#f87171] bg-[#fef2f2] dark:bg-red-900/20 border-[#fecaca] dark:border-red-800';
            default: return 'text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700';
        }
    };

    const getStatusIcon = (status) => {
        switch (status) {
            case 'Delivered':
            case 'Completed': return <CheckCircle size={14} className="mr-1" />;
            case 'Shipped':
            case 'Out for Delivery':
            case 'In Progress': return <Truck size={14} className="mr-1" />;
            case 'Processing':
            case 'Pending': return <Clock size={14} className="mr-1" />;
            case 'Cancelled': return <RotateCcw size={14} className="mr-1" />;
            default: return null;
        }
    };

    const handleCancelOrderClick = async (order) => {
        const orderIdShort = String(order._id || order.id || '000000').slice(-6).toUpperCase();
        const confirmed = window.confirm(`${t('Are you sure you want to cancel order')} #${orderIdShort}?`);
        if (!confirmed) return;

        try {
            await updateOrderStatus({ id: order._id || order.id, status: 'Cancelled' });
        } catch (error) {
            console.error('Error cancelling order:', error);
            alert(t('Failed to cancel order'));
        }
    };

    const updateStatus = async (id, newStatus) => {
        const confirmed = window.confirm(`${t('Are you sure you want to change status to')} ${t(newStatus)}?`);
        if (!confirmed) return;

        try {
            await updateOrderStatus({ id, status: newStatus });
        } catch (error) {
            console.error('Error updating status:', error);
            alert(t('Failed to update status'));
        }
    };

    const handleUpdateServiceStatus = async (id, newStatus) => {
        const confirmed = window.confirm(`${t('Are you sure you want to change status to')} ${t(newStatus)}?`);
        if (!confirmed) return;

        try {
            await updateServiceRequestStatus({ id, status: newStatus });
        } catch (error) {
            console.error('Error updating service status:', error);
            alert(t('Failed to update status'));
        }
    };

    return (
        <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 transition-colors duration-200 w-full relative pb-12">
            <LogoutModal
                isOpen={showLogoutModal}
                isLoggingOut={isLoggingOut}
                onClose={() => !isLoggingOut && setShowLogoutModal(false)}
                title={t('Exit Delivery Panel')}
                message={t('Exit delivery panel and return to normal user pages?')}
                subtitle={t('You will remain logged in as a normal user.')}
                confirmText={t('Exit to App')}
                cancelText={t('Cancel')}
                onConfirm={async () => {
                    setIsLoggingOut(true);
                    localStorage.setItem('delivery_boy_logged_out', 'true');
                    localStorage.removeItem('delivery_session_active');
                    localStorage.setItem('delivery_floating_overlay_enabled', 'false');
                    setIsFloatingEnabled(false);
                    await setOverlayDeliverySessionActive(false);
                    await hideFloatingOverlay();

                    // Restore customer session if backup exists
                    const backupToken = localStorage.getItem('customer_backup_token');
                    const backupUser = localStorage.getItem('customer_backup_user');
                    if (backupToken) {
                        localStorage.setItem('authToken', backupToken);
                        if (backupUser) {
                            try {
                                const parsed = JSON.parse(backupUser);
                                localStorage.setItem('userInfo', backupUser);
                                if (setUser) setUser(parsed);
                            } catch (_) {}
                        }
                        localStorage.removeItem('customer_backup_token');
                        localStorage.removeItem('customer_backup_user');
                    }
                    setShowLogoutModal(false);
                    setIsLoggingOut(false);
                    navigate('/profile', { replace: true });
                }}
            />

            {/* Header: Clean White Header */}
            <div className="fixed top-0 left-0 right-0 z-50 w-full bg-white dark:bg-gray-800 border-b border-gray-200/80 dark:border-gray-700 px-4 py-3.5 shadow-xs shrink-0">
                <div className="w-full flex items-center justify-between min-h-[40px]">
                    {/* Left: Bell button if active delivery cards exist, else spacer */}
                    {hasActiveCards ? (
                        <button
                            type="button"
                            onClick={() => setShowOrdersFeed(true)}
                            title={t('Orders List')}
                            className="relative p-1.5 text-gray-900 dark:text-white hover:opacity-70 transition-opacity active:scale-95"
                        >
                            <Bell size={22} className="stroke-[2.5]" />
                            {pendingOrdersCount > 0 && (
                                <span className="absolute -top-1 -right-1 w-5 h-5 min-w-[20px] bg-red-500 text-white text-[11px] font-black rounded-full flex items-center justify-center border-2 border-white dark:border-gray-800 shadow-xs">
                                    {pendingOrdersCount}
                                </span>
                            )}
                        </button>
                    ) : (
                        <div className="w-[30px]" />
                    )}

                    {/* Center: Title (Delivery Panel when cards exist, Orders List when no cards) */}
                    <h1 className="text-[16px] font-bold text-gray-900 dark:text-white tracking-tight leading-tight text-center">
                        {hasActiveCards ? t('Delivery Panel') : t('Orders List')}
                    </h1>

                    {/* Right: Exit button */}
                    <button
                        type="button"
                        onClick={() => setShowLogoutModal(true)}
                        title={t('Exit Delivery Panel')}
                        className="p-1.5 text-red-500 hover:opacity-70 transition-opacity active:scale-95"
                    >
                        <LogOut size={22} className="stroke-[2.5]" />
                    </button>
                </div>
            </div>

            <PullToRefreshLayout>
                <div className="pt-[72px]">
                    <div className="px-5 mt-2 max-w-3xl mx-auto pb-12">


                        {/* Display Over Other Apps Status Card (Allow when OFF, Turn Off when ON) */}
                        {isNativeAndroid() && (
                            !hasOverlayPermission ? (
                                <div className="mb-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <span className="text-xl shrink-0">⚠️</span>
                                        <div className="text-left min-w-0">
                                            <p className="text-xs font-bold text-amber-900 dark:text-amber-200 truncate">{t('Display Over Other Apps Required')}</p>
                                            <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-tight mt-0.5">{t('Enable permission so floating screen image and order alerts appear')}</p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={openOverlaySettings}
                                        className="shrink-0 px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                                    >
                                        {t('Allow')}
                                    </button>
                                </div>
                            ) : (
                                <div className="mb-4 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="w-7 h-7 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                            <CheckCircle size={16} />
                                        </div>
                                        <div className="text-left min-w-0">
                                            <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 truncate">{t('Display Over Other Apps Active')}</p>
                                            <p className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-tight mt-0.5">{t('Floating icon and alerts will show when outside the app')}</p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={openOverlaySettings}
                                        className="shrink-0 px-3.5 py-1.5 bg-red-500 hover:bg-red-600 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                                    >
                                        {t('Turn Off')}
                                    </button>
                                </div>
                            )
                        )}

                        {/* Real-time New Porter Booking Alert Card */}
                        <AnimatePresence>
                            {newPorterAlert && (
                                <motion.div
                                    initial={{ opacity: 0, y: -12, scale: 0.98 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: -10, scale: 0.98 }}
                                    className="mb-4 bg-white dark:bg-gray-800 border-2 border-amber-400 rounded-2xl p-4 shadow-lg"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0 animate-pulse">
                                                <Truck size={18} />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-xs font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">
                                                    {t('New Porter Booking!')} #{String(newPorterAlert._id || newPorterAlert.id || '').slice(-6).toUpperCase()}
                                                </p>
                                                <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                                    {t(newPorterAlert.serviceLabel || newPorterAlert.serviceType)} • ₹{newPorterAlert.deliveryCharge ?? 20}
                                                    {newPorterAlert.distanceKm != null ? ` (${newPorterAlert.distanceKm} km)` : ''}
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setNewPorterAlert(null)}
                                            className="p-1 text-gray-400 hover:text-gray-600 cursor-pointer"
                                            title={t('Dismiss')}
                                        >
                                            <X size={16} />
                                        </button>
                                    </div>
                                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-2 line-clamp-2">
                                        {newPorterAlert.pickupAddress} → {newPorterAlert.dropAddress}
                                    </p>
                                    <div className="flex items-center gap-2 mt-3">
                                        <button
                                            type="button"
                                            onClick={() => openPorterTrip(newPorterAlert)}
                                            className="flex-1 py-2.5 rounded-xl bg-[#2E5A2E] hover:bg-[#234623] text-white text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer"
                                        >
                                            {t('View & Accept Trip')}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setNewPorterAlert(null)}
                                            className="px-3.5 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-200 text-xs font-bold cursor-pointer"
                                        >
                                            {t('Later')}
                                        </button>
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* Zepto-style Search Bar like Order page */}
                        <div className="relative mb-3">
                            <input
                                type="text"
                                placeholder={t('Search ID, customer, item, status...')}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-11 sm:pl-12 pr-11 py-3.5 sm:py-4 text-[14.5px] sm:text-[15.5px] font-medium rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none focus:outline-none focus-visible:outline-none ring-0 focus:ring-0 focus-visible:ring-0 shadow-none transition-colors duration-200"
                            />
                            <Search className="absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 text-gray-400 stroke-[2.2]" size={20} />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-3 sm:right-3.5 top-1/2 -translate-y-1/2 p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 active:scale-90 transition-all rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center cursor-pointer"
                                    title={t('Clear')}
                                >
                                    <X size={18} className="stroke-[2.5]" />
                                </button>
                            )}
                        </div>

                        {/* Filter Tabs: All / Orders / Porter */}
                        <div className="flex items-center gap-2 mb-4">
                            {['All', 'Orders', 'Porter'].map((tab) => {
                                const isActive = filterType === tab;
                                return (
                                    <button
                                        key={tab}
                                        type="button"
                                        onClick={() => setFilterType(tab)}
                                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                                            isActive
                                                ? 'bg-[#2E5A2E] text-white shadow-xs'
                                                : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700'
                                        }`}
                                    >
                                        <span>{t(tab)}</span>
                                        {tab === 'Porter' && pendingPorterCount > 0 && (
                                            <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-amber-500 text-white font-black">
                                                {pendingPorterCount}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Orders List */}
                        <div className="space-y-2.5 sm:space-y-3">
                            {isLoading ? (
                                <div className="grid grid-cols-1 gap-4 lg:gap-6 w-full">
                                    {[1, 2, 3].map(i => (
                                        <div
                                            key={i}
                                            className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700/60 overflow-hidden flex flex-col justify-between shadow-xs"
                                        >
                                            {/* Top Header Row Skeleton: Time Left & ID Right */}
                                            <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-4 h-4 rounded-full blinkit-shimmer shrink-0" />
                                                    <div className="h-4 w-28 rounded-md blinkit-shimmer" />
                                                </div>
                                                <div className="h-4 w-16 rounded-md blinkit-shimmer shrink-0" />
                                            </div>

                                            {/* Divider Line */}
                                            <div className="mx-4 h-px bg-gray-100 dark:bg-gray-700/50 shrink-0" />

                                            {/* Card Content Skeleton */}
                                            <div className="pt-3 pb-3 px-4">
                                                {/* Delivery Charge in Center */}
                                                <div className="flex flex-col items-center py-1.5 mb-2 border-b border-gray-100 dark:border-gray-700/60">
                                                    <div className="h-3 w-28 rounded-full blinkit-shimmer mb-2" />
                                                    <div className="h-10 w-24 rounded-xl blinkit-shimmer" />
                                                </div>

                                                {/* Left-Aligned Details with Route Timeline */}
                                                <div className="flex gap-3 text-left mt-3">
                                                    {/* Timeline Track with dots and line */}
                                                    <div className="flex flex-col items-center pt-1.5 shrink-0">
                                                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/30 dark:bg-emerald-400/20 ring-2 ring-emerald-100 dark:ring-emerald-950/40 shrink-0" />
                                                        <div className="w-[2px] flex-1 bg-gray-200 dark:bg-gray-700 my-1 min-h-[44px]" />
                                                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/30 dark:bg-emerald-400/20 ring-2 ring-emerald-100 dark:ring-emerald-950/40 shrink-0" />
                                                    </div>

                                                    {/* Customer & Address lines */}
                                                    <div className="flex-1 min-w-0 space-y-2 py-0.5">
                                                        {/* Customer Name */}
                                                        <div className="h-4 w-36 rounded-md blinkit-shimmer" />
                                                        {/* Address Street */}
                                                        <div className="h-3 w-48 rounded-md blinkit-shimmer" />
                                                        {/* City */}
                                                        <div className="h-3 w-24 rounded-md blinkit-shimmer" />
                                                        {/* Items count */}
                                                        <div className="h-3 w-20 rounded-md blinkit-shimmer pt-0.5" />

                                                        {/* Scheduled Delivery Time block */}
                                                        <div className="pt-2 space-y-1.5">
                                                            <div className="h-2.5 w-24 rounded-full blinkit-shimmer" />
                                                            <div className="h-4 w-32 rounded-md blinkit-shimmer" />
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Bottom action button skeleton (Swipe button) */}
                                            <div className="p-3 sm:p-3.5 border-t border-gray-100 dark:border-gray-700/60">
                                                <div className="h-[50px] w-full rounded-full blinkit-shimmer" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (displayData.length > 0 || displayActivePorterTrips.length > 0) ? (
                                <div className="grid grid-cols-1 gap-4 lg:gap-6 w-full">
                                    {displayActivePorterTrips.map(booking => (
                                        <DeliveryPorterCard
                                            key={`active-porter-${booking._id || booking.id}`}
                                            booking={booking}
                                            onSelect={openPorterTrip}
                                        />
                                    ))}
                                    {displayData.map(order => {
                                        const orderIdShort = String(order._id || order.id || '000000').slice(-6).toUpperCase();
                                        const customerName = order.shippingAddress?.name || order.user || '';
                                        const street = order.shippingAddress?.street || '';
                                        const city = order.shippingAddress?.city || 'Ilayangudi';
                                        const locationSnippet = street ? `${street}, ${city}` : city;
                                        const deliveryCharge = order.shipping !== undefined && order.shipping !== null
                                            ? order.shipping
                                            : (order.deliveryCharge !== undefined ? order.deliveryCharge : 20);
                                        const isFreeDelivery = Number(deliveryCharge) <= 0;
                                        const orderTimeStr = formatOrderDateTime(order.createdAt || order.date);
                                        const isCancelled = order.status === 'Cancelled';
                                        const isDelivered = order.status === 'Delivered' || order.status === 'Completed';
                                        const isOutForDelivery = order.status === 'Out for Delivery' || order.status === 'Shipped';
                                        const isAccepted = order.status === 'Accepted';

                                        const shineVariant = isCancelled
                                            ? 'cancelled'
                                            : (isOutForDelivery || isAccepted)
                                                ? 'blue'
                                                : isDelivered
                                                    ? 'green'
                                                    : 'yellow';

                                    return (
                                        <div
                                            key={order._id || order.id}
                                            className={`${
                                                isCancelled
                                                    ? 'bg-gray-100/90 dark:bg-gray-800/80 border-gray-200 dark:border-gray-700/80'
                                                    : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'
                                            } rounded-xl border overflow-hidden flex flex-col justify-between transition-all duration-200 shadow-xs hover:shadow-sm`}
                                        >
                                            {/* Top Header Row: Time Left & ID Right in grey same thickness, light grey line like green dot line */}
                                            <div className="px-4 pt-3 pb-2 flex items-center justify-between text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-800 shrink-0">
                                                {/* Left: 🕒 Nov 6, 8.00 PM */}
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <Clock size={16} className="text-gray-500 dark:text-gray-400 shrink-0" />
                                                    <span className="text-sm sm:text-[15px] font-bold text-gray-500 dark:text-gray-400 tracking-wide truncate">
                                                        {formatOrderBannerTime(order.createdAt || order.date) || orderTimeStr || t('New Order')}
                                                    </span>
                                                </div>

                                                {/* Right: #Order ID (same font-bold thickness and grey color) */}
                                                <span className="text-sm sm:text-[15px] font-bold text-gray-500 dark:text-gray-400 font-mono shrink-0">
                                                    #{orderIdShort}
                                                </span>
                                            </div>
                                            {/* Light grey line matching green dot line */}
                                            <div className="mx-4 h-px bg-gray-200 dark:bg-gray-700 shrink-0" />

                                            {/* Card Content: Delivery Charge in center thick, Customer & address on left */}
                                            <div className="pt-2.5 pb-2.5 px-3.5 sm:px-4">
                                                {/* Delivery Charge and Price in Center Thick */}
                                                <div className="text-center py-1 mb-1.5 border-b border-gray-100 dark:border-gray-700/60">
                                                    <span className="text-[11px] sm:text-xs font-black uppercase tracking-widest text-black dark:text-white block mb-0.5">
                                                        {t('Delivery Charge')}
                                                    </span>
                                                    {isFreeDelivery ? (
                                                        <div className="flex items-center justify-center gap-2 py-0.5">
                                                            <span className="text-3xl sm:text-4xl font-black text-black dark:text-white tracking-tight uppercase">
                                                                {t('Free Delivery')}
                                                            </span>
                                                            <CartoonCoin size={28} />
                                                        </div>
                                                    ) : (
                                                        <div className="text-4xl sm:text-5xl font-black text-black dark:text-white tracking-tight font-sans">
                                                            ₹{deliveryCharge}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Left-Aligned Details with Route Timeline: Green dot before Name -> Black line -> Green dot before Time */}
                                                <div className="flex gap-3 text-left mt-3">
                                                    {/* Timeline Track: Green Dot -> Vertical Black Line -> Green Dot */}
                                                    <div className="flex flex-col items-center pt-1.5 shrink-0">
                                                        {/* Green dot before Name */}
                                                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-950/80 shrink-0" />

                                                        {/* Light grey line joining the two dots */}
                                                        <div className="w-[2px] flex-1 bg-gray-300 dark:bg-gray-600 my-1 min-h-[36px]" />

                                                        {/* Green dot before Time */}
                                                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-950/80 shrink-0" />
                                                    </div>

                                                    {/* Content: Customer details on top, Delivery time on bottom */}
                                                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                                                        {/* Customer Details */}
                                                        <div className="space-y-0.5">
                                                            {/* Customer Name */}
                                                            {customerName && (
                                                                <h3 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate leading-tight">
                                                                    {customerName}
                                                                </h3>
                                                            )}

                                                            {/* Address (Street) below Name */}
                                                            {street && (
                                                                <p className="text-xs sm:text-[13px] text-gray-500 dark:text-gray-400 font-medium truncate">
                                                                    {street}
                                                                </p>
                                                            )}

                                                            {/* City below Address */}
                                                            {city && (
                                                                <p className="text-xs sm:text-[13px] text-gray-500 dark:text-gray-400 font-medium truncate">
                                                                    {city}
                                                                </p>
                                                            )}

                                                            {/* Items below City */}
                                                            {order.items?.length > 0 && (
                                                                <p className="text-[11px] sm:text-xs font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-1.5 pt-0.5">
                                                                    <Package size={13} className="text-gray-400 shrink-0" />
                                                                    <span>{order.items.length} {order.items.length === 1 ? t('item') : t('items')}</span>
                                                                </p>
                                                            )}
                                                        </div>

                                                        {/* Scheduled Delivery Time (or Delivery Time) aligned with bottom green dot */}
                                                        {(() => {
                                                            const rawTime = order.scheduledDeliveryTime || order.deliveryTime || order.shippingAddress?.deliveryTime;
                                                            const isValidTime = rawTime && String(rawTime).trim().toLowerCase() !== 'null' && String(rawTime).trim().toLowerCase() !== 'undefined' && String(rawTime).trim() !== '';
                                                            const isScheduled = isValidTime && !String(rawTime).toLowerCase().includes('instant');
                                                            const timeLabel = isScheduled ? t('Scheduled Delivery') : t('Delivery Time');
                                                            const formatted = isValidTime ? formatDeliveryRangeFromDate(rawTime) : null;
                                                            const timeRange = isValidTime ? (formatted || rawTime) : t('Not Mentioned');

                                                            return (
                                                                <div className="mt-2.5 pt-1">
                                                                    <p className="text-xs sm:text-[13px] font-medium text-gray-500 dark:text-gray-400 leading-tight">
                                                                        {timeLabel}
                                                                    </p>
                                                                    <p className="text-sm sm:text-base font-bold text-gray-900 dark:text-white leading-tight mt-0.5">
                                                                        {timeRange}
                                                                    </p>
                                                                </div>
                                                            );
                                                        })()}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Action Button: Swipe to View Order with related status color */}
                                            <div className="p-3 sm:p-3.5 bg-white dark:bg-gray-800 border-t border-gray-100 dark:border-gray-750">
                                                {isDelivered ? (
                                                    <div className="relative overflow-hidden w-full py-3.5 rounded-full bg-[#00C988] text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md select-none">
                                                        {/* Animated sheen shine effect */}
                                                        <motion.div
                                                            className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent pointer-events-none"
                                                            animate={{ x: ['-100%', '200%'] }}
                                                            transition={{
                                                                repeat: Infinity,
                                                                duration: 2,
                                                                ease: 'easeInOut',
                                                                repeatDelay: 0.5
                                                            }}
                                                        />
                                                        <CheckCircle size={17} className="text-white stroke-[2.8] relative z-10" />
                                                        <span className="relative z-10">{t('Delivered Successfully')}</span>
                                                    </div>
                                                ) : isCancelled ? (
                                                    <div className="w-full py-3.5 text-center text-xs font-bold text-gray-400 bg-gray-50 dark:bg-gray-700/50 rounded-full">
                                                        {t('Cancelled')}
                                                    </div>
                                                ) : (
                                                    <SwipeActionButton
                                                        variant={(isOutForDelivery || isAccepted) ? 'blue' : 'yellow'}
                                                        label={t('VIEW ORDER')}
                                                        autoReset={true}
                                                        heightClass="h-[50px]"
                                                        knobSizeClass="w-[38px] h-[38px]"
                                                        onSuccess={() => {
                                                            const oId = order._id || order.id;
                                                            localStorage.setItem('active_delivery_order_id', oId);
                                                            localStorage.setItem('active_delivery_stay', 'true');
                                                            navigate(`/admin/delivery-order/${oId}`);
                                                        }}
                                                    />
                                                )}
                                            </div>
                                        </div>
                                    );
                                    })}
                                </div>
                            ) : searchQuery.trim() ? (
                                <div className="py-16 text-center bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-750 shadow-xs p-6">
                                    <Package size={40} className="mx-auto text-gray-400 mb-2.5 opacity-60" />
                                    <h3 className="text-sm font-bold text-gray-800 dark:text-gray-200">{t('No order cards found')}</h3>
                                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('No order matching')} "{searchQuery}"</p>
                                </div>
                            ) : (
                                /* When there is no card in the delivery panel, show Orders & Porter requests list */
                                <DeliveryOrdersListFeed
                                    orders={orders}
                                    porterRequests={porterRequests}
                                    filterType={filterType}
                                    searchQuery={searchQuery}
                                    paddingBottomClass="pb-12"
                                    onSelectOrder={(order) => {
                                        const oId = order._id || order.id;
                                        localStorage.setItem('active_delivery_order_id', oId);
                                        localStorage.setItem('active_delivery_stay', 'true');
                                        navigate(`/admin/delivery-order/${oId}`, {
                                            state: { order, status: order.status }
                                        });
                                    }}
                                    onSelectPorter={openPorterTrip}
                                />
                            )}
                        </div>
                    </div>
                </div>
            </PullToRefreshLayout>

            {/* Available Orders & Porter Feed Modal */}
            <DeliveryOrdersFeedModal
                isOpen={showOrdersFeed}
                onClose={() => setShowOrdersFeed(false)}
                orders={orders}
                porterRequests={porterRequests}
                onSelectOrder={(order) => {
                    setShowOrdersFeed(false);
                    const oId = order._id || order.id;
                    localStorage.setItem('active_delivery_order_id', oId);
                    localStorage.setItem('active_delivery_stay', 'true');
                    navigate(`/admin/delivery-order/${oId}`, {
                        state: { order, status: order.status }
                    });
                }}
                onSelectPorter={(booking) => {
                    setShowOrdersFeed(false);
                    openPorterTrip(booking);
                }}
            />
        </div>
    );
};

export default DeliveryDashboard;
