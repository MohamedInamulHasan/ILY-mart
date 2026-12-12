import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
    Clock,
    MapPin,
    Phone,
    Truck,
    CreditCard,
    CheckCircle,
    LogOut,
    ArrowLeft,
    AlertCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { usePorterRequests, usePorterRequest, useUpdatePorterStatus } from '../../hooks/queries/usePorterRequests';
import { formatOrderBannerTime, formatOrderDateTime } from '../../utils/dateUtils';
import SwipeActionButton from '../../components/SwipeActionButton';
import DeliveryStatusPopup from '../../components/DeliveryStatusPopup';
import { playSuccessSound, playOrderDeliveredSound } from '../../utils/soundHelper';
import { openExternalLink } from '../../utils/linkHelper';
import { dismissPorterOrderCard } from '../../utils/floatingOverlay';

const DeliveryPorterTrip = () => {
    const { id: paramId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { t } = useLanguage();
    const { user } = useAuth();

    const { data: porterRequests = [], isLoading: listLoading } = usePorterRequests();
    const { data: singleFetched, isLoading: singleLoading } = usePorterRequest(paramId);
    const { mutateAsync: updatePorterStatus } = useUpdatePorterStatus();

    const stateBooking = location.state?.booking;
    const [localBooking, setLocalBooking] = useState(stateBooking || null);
    const [localStatus, setLocalStatus] = useState(location.state?.status || stateBooking?.status || null);
    const [isActionLoading, setIsActionLoading] = useState(false);
    const [isCancelling, setIsCancelling] = useState(false);
    const [showCancelConfirmModal, setShowCancelConfirmModal] = useState(false);

    const [popupState, setPopupState] = useState({
        isOpen: false,
        type: 'accepted',
        title: '',
        subtitle: '',
        duration: 750
    });

    const activePorterId = paramId || stateBooking?._id || stateBooking?.id || localStorage.getItem('active_delivery_porter_id');

    const cachedBooking = useMemo(() => {
        if (!activePorterId) return null;
        return porterRequests.find(b => String(b._id || b.id) === String(activePorterId));
    }, [porterRequests, activePorterId]);

    const booking = localBooking || singleFetched || stateBooking || cachedBooking;

    useEffect(() => {
        if (activePorterId) {
            localStorage.setItem('active_delivery_porter_id', activePorterId);
            localStorage.setItem('active_delivery_porter_stay', 'true');
        }
    }, [activePorterId]);

    // Prevent escaping back from active trip screen without tapping Leave / Panel
    useEffect(() => {
        window.history.pushState({ panel: 'delivery-porter' }, '', window.location.href);
        const handlePopState = () => {
            window.history.pushState({ panel: 'delivery-porter' }, '', window.location.href);
        };
        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);

    const status = localStatus || booking?.status || 'Pending';
    const isPending = status === 'Pending';
    const isInProgress = status === 'In Progress' || status === 'Confirmed';
    const isCompleted = status === 'Completed';
    const isCancelled = status === 'Cancelled';

    const bookingIdShort = String(booking?._id || booking?.id || activePorterId || '000000').slice(-6).toUpperCase();
    const dateFormatted = formatOrderBannerTime(booking?.createdAt) || formatOrderDateTime(booking?.createdAt) || t('Porter Trip');
    const isRide = booking?.serviceType === 'book_ride';
    const charge = Number(booking?.deliveryCharge ?? 20);
    const distanceKm = booking?.distanceKm;
    const billedDistanceKm = booking?.billedDistanceKm ?? (distanceKm != null ? Number((Number(distanceKm) * 2).toFixed(2)) : null);

    const handleLeave = () => {
        localStorage.removeItem('active_delivery_porter_id');
        localStorage.setItem('active_delivery_porter_stay', 'false');
        navigate('/delivery-dashboard', { replace: true });
    };

    const handleAcceptTrip = async () => {
        if (isActionLoading || !activePorterId) return;
        setIsActionLoading(true);
        try {
            const res = await updatePorterStatus({
                id: activePorterId,
                status: 'In Progress',
                deliveredBy: user?._id
            });
            const updated = res?.data || { ...booking, status: 'In Progress' };
            setLocalStatus('In Progress');
            setLocalBooking(prev => ({ ...(prev || {}), ...updated, status: 'In Progress' }));
            dismissPorterOrderCard();
            playSuccessSound();

            setPopupState({
                isOpen: true,
                type: 'accepted',
                title: t('Trip Accepted!'),
                subtitle: t('Head to pickup location'),
                duration: 750
            });
        } catch (err) {
            alert(err?.response?.data?.message || t('Failed to accept trip. Please try again.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleTripEnd = async () => {
        if (isActionLoading || !activePorterId) return;
        setIsActionLoading(true);
        try {
            const res = await updatePorterStatus({
                id: activePorterId,
                status: 'Completed',
                deliveredBy: user?._id
            });
            const updated = res?.data || { ...booking, status: 'Completed' };
            setLocalStatus('Completed');
            setLocalBooking(prev => ({ ...(prev || {}), ...updated, status: 'Completed' }));
            localStorage.removeItem('active_delivery_porter_id');
            localStorage.setItem('active_delivery_porter_stay', 'false');
            dismissPorterOrderCard();
            playOrderDeliveredSound();

            setPopupState({
                isOpen: true,
                type: 'delivered',
                title: t('Trip Completed!'),
                subtitle: t('Porter trip ended successfully'),
                duration: 750
            });
        } catch (err) {
            alert(err?.response?.data?.message || t('Failed to end trip. Please try again.'));
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleCancelTrip = async () => {
        if (isCancelling || !activePorterId) return;
        setIsCancelling(true);
        setShowCancelConfirmModal(false);
        try {
            const res = await updatePorterStatus({ id: activePorterId, status: 'Cancelled' });
            const updated = res?.data || { ...booking, status: 'Cancelled' };
            setLocalStatus('Cancelled');
            setLocalBooking(prev => ({ ...(prev || {}), ...updated, status: 'Cancelled' }));
            localStorage.removeItem('active_delivery_porter_id');
            localStorage.removeItem('active_delivery_porter_stay');
            dismissPorterOrderCard();

            setPopupState({
                isOpen: true,
                type: 'cancelled',
                title: t('Trip Cancelled'),
                subtitle: t('Porter booking has been cancelled'),
                duration: 750
            });
        } catch (err) {
            alert(err?.response?.data?.message || t('Failed to cancel trip.'));
        } finally {
            setIsCancelling(false);
        }
    };

    const handlePopupComplete = () => {
        const completedType = popupState.type;
        setPopupState(prev => ({ ...prev, isOpen: false }));
        if (completedType === 'cancelled') {
            navigate('/delivery-dashboard', { replace: true });
        }
    };

    if (!booking && (listLoading || singleLoading)) {
        return (
            <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 flex flex-col items-center justify-center p-4">
                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#2E5A2E]" />
            </div>
        );
    }

    if (!booking) {
        return (
            <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 flex flex-col items-center justify-center p-4">
                <AlertCircle size={48} className="text-gray-400 mb-3" />
                <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{t('Porter Trip Not Found')}</h2>
                <button
                    onClick={handleLeave}
                    className="flex items-center gap-2 px-6 py-2.5 rounded-full bg-black text-white font-bold text-sm shadow-md active:scale-95 transition-transform mt-2 cursor-pointer"
                >
                    <ArrowLeft size={16} />
                    <span>{t('Back to Delivery Panel')}</span>
                </button>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 transition-colors duration-200 w-full relative select-none">
            <DeliveryStatusPopup
                isOpen={popupState.isOpen}
                type={popupState.type}
                title={popupState.title}
                subtitle={popupState.subtitle}
                onComplete={handlePopupComplete}
                duration={popupState.duration || 750}
            />

            {/* Cancel Confirmation Modal */}
            <AnimatePresence>
                {showCancelConfirmModal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => setShowCancelConfirmModal(false)}
                        className="fixed inset-0 z-[110000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            onClick={(e) => e.stopPropagation()}
                            className="bg-white dark:bg-gray-900 rounded-[2.2rem] max-w-sm w-full p-6 text-center shadow-2xl border border-gray-100 dark:border-gray-800 space-y-3"
                        >
                            <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
                                <AlertCircle size={32} />
                            </div>
                            <div>
                                <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                                    {t('Cancel Trip')} #{bookingIdShort}?
                                </h3>
                                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                    {t('Are you sure you want to cancel this Porter trip?')}
                                </p>
                            </div>
                            <div className="pt-2">
                                <SwipeActionButton
                                    variant="red"
                                    label={t('Swipe to Cancel')}
                                    loadingLabel={t('Cancelling...')}
                                    isLoading={isCancelling}
                                    heightClass="h-[60px]"
                                    knobSizeClass="w-[48px] h-[48px]"
                                    onSuccess={handleCancelTrip}
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowCancelConfirmModal(false)}
                                className="w-full py-1 text-center text-xs font-bold text-gray-400 hover:text-gray-600 uppercase tracking-wider cursor-pointer"
                            >
                                {t('Keep Trip')}
                            </button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Fixed Top Header */}
            <header className="fixed top-0 left-0 right-0 z-50 w-full bg-white dark:bg-gray-800 border-b border-gray-200/80 dark:border-gray-700 px-4 py-3 shadow-xs shrink-0">
                <div className="max-w-3xl mx-auto flex items-center justify-between gap-3 min-h-[42px]">
                    <div className="flex items-center gap-2 text-gray-900 dark:text-white min-w-0">
                        <Clock size={20} className="text-gray-700 dark:text-gray-200 stroke-[2.5] shrink-0" />
                        <span className="text-[17px] sm:text-[19px] font-black text-gray-900 dark:text-white tracking-tight truncate">
                            {dateFormatted}
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={handleLeave}
                        className={`flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider active:scale-95 transition-transform shadow-md select-none shrink-0 cursor-pointer ${
                            isCompleted || isCancelled
                                ? 'bg-black dark:bg-white text-white dark:text-black hover:opacity-90 border border-black/80'
                                : 'bg-red-600 hover:bg-red-700 text-white border border-red-700'
                        }`}
                    >
                        {isCompleted || isCancelled ? (
                            <>
                                <ArrowLeft size={14} className="stroke-[2.5]" />
                                <span>{t('Panel')}</span>
                            </>
                        ) : (
                            <>
                                <LogOut size={14} className="stroke-[2.5] text-white" />
                                <span>{t('Leave')}</span>
                            </>
                        )}
                    </button>
                </div>
            </header>

            {/* Main Content */}
            <main className={`pt-[84px] sm:pt-[90px] px-3.5 sm:px-4 max-w-3xl mx-auto space-y-3 sm:space-y-3.5 ${isPending ? 'pb-52 sm:pb-56' : 'pb-36 sm:pb-40'}`}>
                {/* CARD 1: Pickup Details */}
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-gray-50 dark:border-gray-700 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-green-50 dark:bg-[#CBF9B2]/20 rounded-lg text-[#2E5A2E] dark:text-[#CBF9B2]">
                                <MapPin size={18} />
                            </div>
                            <h3 className="font-medium text-gray-900 dark:text-white text-base">
                                {isRide ? t('Customer & Pickup') : t('Sender & Pickup')}
                            </h3>
                        </div>
                        {booking.senderMobile && (
                            <a
                                href={`tel:${booking.senderMobile}`}
                                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-black text-white text-xs font-black uppercase tracking-wider active:scale-95 transition-transform shadow-md select-none border border-black/80"
                            >
                                <Phone size={14} className="stroke-[2.5] text-white" />
                                <span>{t('Call')}</span>
                            </a>
                        )}
                    </div>
                    <div className="p-3.5 sm:p-4 pl-5 space-y-1">
                        <p className="font-bold text-[16px] text-gray-900 dark:text-white">
                            {booking.senderName}
                        </p>
                        {booking.senderMobile && (
                            <p className="text-[13px] font-semibold text-gray-600 dark:text-gray-300">
                                {booking.senderMobile}
                            </p>
                        )}
                        <p className="text-[13px] text-gray-500 dark:text-gray-400 leading-relaxed">
                            {booking.pickupAddress}
                        </p>
                        {booking.pickupMapUrl && (
                            <div className="pt-2">
                                <button
                                    type="button"
                                    onClick={() => openExternalLink(booking.pickupMapUrl)}
                                    className="relative overflow-hidden inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#2E5A2E] hover:bg-[#234623] text-white text-[12px] font-bold active:scale-95 transition-transform shadow-sm select-none border border-[#234623] cursor-pointer"
                                >
                                    <MapPin size={15} />
                                    <span>{t('Open Pickup Pin')}</span>
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {/* CARD 2: Drop Details */}
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-gray-50 dark:border-gray-700 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-red-50 dark:bg-red-900/20 rounded-lg text-red-600 dark:text-red-400">
                                <MapPin size={18} />
                            </div>
                            <h3 className="font-medium text-gray-900 dark:text-white text-base">
                                {isRide ? t('Drop Destination') : t('Receiver & Drop')}
                            </h3>
                        </div>
                        {!isRide && booking.receiverMobile && (
                            <a
                                href={`tel:${booking.receiverMobile}`}
                                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-black text-white text-xs font-black uppercase tracking-wider active:scale-95 transition-transform shadow-md select-none border border-black/80"
                            >
                                <Phone size={14} className="stroke-[2.5] text-white" />
                                <span>{t('Call')}</span>
                            </a>
                        )}
                    </div>
                    <div className="p-3.5 sm:p-4 pl-5 space-y-1">
                        {!isRide && booking.receiverName && (
                            <p className="font-bold text-[16px] text-gray-900 dark:text-white">
                                {booking.receiverName}
                            </p>
                        )}
                        {!isRide && booking.receiverMobile && (
                            <p className="text-[13px] font-semibold text-gray-600 dark:text-gray-300">
                                {booking.receiverMobile}
                            </p>
                        )}
                        <p className="text-[13px] text-gray-500 dark:text-gray-400 leading-relaxed">
                            {booking.dropAddress}
                        </p>
                        {booking.dropMapUrl && (
                            <div className="pt-2">
                                <button
                                    type="button"
                                    onClick={() => openExternalLink(booking.dropMapUrl)}
                                    className="relative overflow-hidden inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[12px] font-bold active:scale-95 transition-transform shadow-sm select-none border border-red-700 cursor-pointer"
                                >
                                    <MapPin size={15} />
                                    <span>{t('Open Drop Pin')}</span>
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {/* CARD 3: Trip & Payment Summary */}
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-3.5 sm:p-4 text-[14px]">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                            <CreditCard size={18} className="text-gray-400" />
                            {t('Trip & Payment Summary')}
                        </h3>
                        <span className="text-xs font-mono font-bold text-gray-400">
                            #{bookingIdShort}
                        </span>
                    </div>

                    <div className="space-y-2 text-sm">
                        <div className="flex justify-between text-gray-500 dark:text-gray-400">
                            <span>{t('Service')}</span>
                            <span className="font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
                                <Truck size={14} className="text-[#2E5A2E]" />
                                {t(booking.serviceLabel || booking.serviceType)}
                            </span>
                        </div>
                        {distanceKm != null && (
                            <div className="flex justify-between text-gray-500 dark:text-gray-400">
                                <span>{t('Distance')}</span>
                                <span className="font-medium text-gray-900 dark:text-white">{distanceKm} km</span>
                            </div>
                        )}
                        {billedDistanceKm != null && billedDistanceKm > 0 && (
                            <div className="flex justify-between text-gray-500 dark:text-gray-400">
                                <span>{t('Round Trip (×2)')}</span>
                                <span className="font-medium text-gray-900 dark:text-white">{billedDistanceKm} km × ₹7</span>
                            </div>
                        )}
                        <div className="flex justify-between text-gray-500 dark:text-gray-400">
                            <span>{t('Payment Method')}</span>
                            <span className="font-medium text-gray-900 dark:text-white">{t('Cash on Delivery')}</span>
                        </div>
                        <div className="pt-2.5 border-t border-gray-100 dark:border-gray-700 mt-2.5 flex justify-between items-end">
                            <span className="font-bold text-gray-900 dark:text-white">{t('Total to Collect')}</span>
                            <span className="text-2xl font-black text-gray-900 dark:text-white">
                                ₹{charge.toFixed(0)}
                            </span>
                        </div>
                    </div>
                </div>
            </main>

            {/* Bottom Fixed Action Footer */}
            <div
                className="fixed bottom-0 inset-x-0 z-40 w-full bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl border-t border-gray-200/80 dark:border-gray-800 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] pointer-events-auto select-none"
                style={{ paddingBottom: 'calc(1.2rem + env(safe-area-inset-bottom, 16px))', paddingTop: '0.85rem' }}
            >
                <div className="max-w-md mx-auto px-4 space-y-2">
                    {isInProgress ? (
                        <SwipeActionButton
                            variant="green"
                            label={t('TRIP END')}
                            loadingLabel={t('Completing Trip...')}
                            isLoading={isActionLoading}
                            heightClass="h-[68px] sm:h-[72px]"
                            knobSizeClass="w-[56px] h-[56px] sm:w-[60px] sm:h-[60px]"
                            onSuccess={handleTripEnd}
                        />
                    ) : isPending ? (
                        <div className="space-y-2.5 w-full">
                            <SwipeActionButton
                                variant="yellow"
                                label={t('ACCEPT TRIP')}
                                loadingLabel={t('Accepting...')}
                                isLoading={isActionLoading}
                                heightClass="h-[60px] sm:h-[64px]"
                                knobSizeClass="w-[48px] h-[48px] sm:w-[52px] sm:h-[52px]"
                                onSuccess={handleAcceptTrip}
                            />
                            <SwipeActionButton
                                variant="gray"
                                label={t('CANCEL')}
                                loadingLabel={t('Cancelling...')}
                                isLoading={isCancelling}
                                heightClass="h-[60px] sm:h-[64px]"
                                knobSizeClass="w-[48px] h-[48px] sm:w-[52px] sm:h-[52px]"
                                autoReset={true}
                                onSuccess={() => setShowCancelConfirmModal(true)}
                            />
                        </div>
                    ) : isCompleted ? (
                        <div className="relative overflow-hidden w-full py-3.5 rounded-2xl bg-[#00C988] text-white font-black text-sm flex items-center justify-center gap-2 shadow-md select-none">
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
                            <CheckCircle size={20} className="text-white stroke-[2.8] relative z-10" />
                            <span className="relative z-10">{t('Trip Completed Successfully')}</span>
                        </div>
                    ) : (
                        <div className="w-full py-3.5 rounded-full text-center text-xs font-bold bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                            {t(status)}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default DeliveryPorterTrip;
