import React, { useState } from 'react';
import {
    ArrowLeft,
    Package,
    Truck,
    CheckCircle,
    Clock,
    RotateCcw,
    CreditCard,
    ExternalLink,
    MapPin
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { openExternalLink } from '../utils/linkHelper';
import { apiService } from '../utils/api';
import CancelOrderModal from './CancelOrderModal';

const getStatusIcon = (status) => {
    switch (status) {
        case 'Completed':
        case 'Delivered':
            return <CheckCircle size={20} />;
        case 'Confirmed':
        case 'In Progress':
            return <Truck size={20} />;
        case 'Pending':
            return <Clock size={20} />;
        case 'Cancelled':
            return <RotateCcw size={20} />;
        default:
            return <Clock size={20} />;
    }
};

const getTimelineSteps = (status) => {
    const steps = [
        { id: 'Pending', label: 'Requested', icon: Package },
        { id: 'In Progress', id2: 'Confirmed', label: 'Accepted', icon: Truck },
        { id: 'Completed', label: 'Completed', icon: CheckCircle }
    ];

    const statusOrder = ['Pending', 'Confirmed', 'In Progress', 'Completed'];
    const currentIdx = statusOrder.indexOf(status === 'Cancelled' ? 'Pending' : (status || 'Pending'));

    return steps.map((step, idx) => ({
        ...step,
        completed: idx <= (currentIdx === 1 || currentIdx === 2 ? 1 : currentIdx >= 3 ? 2 : currentIdx) && status !== 'Cancelled'
    }));
};

const PorterBookingDetails = ({ booking, charge, onBack, onCancelled }) => {
    const { t } = useLanguage();
    const [cancelConfirmation, setCancelConfirmation] = useState(false);
    const [isCancelling, setIsCancelling] = useState(false);
    if (!booking) return null;

    const bookingId = booking._id || booking.id;
    const shortId = String(bookingId || '000000').slice(-6).toUpperCase();
    const status = booking.status || 'Pending';
    const displayStatus = (status === 'In Progress' || status === 'Confirmed') ? 'Accepted' : status;
    const isRide = booking.serviceType === 'book_ride';
    const timelineSteps = getTimelineSteps(status);
    const createdDate = booking.createdAt ? new Date(booking.createdAt) : null;
    const distanceKm = booking.distanceKm;

    const confirmCancelBooking = async () => {
        if (isCancelling || !bookingId) return;
        setIsCancelling(true);
        try {
            const res = await apiService.porter.cancel(bookingId);
            const updated = res?.data || { ...booking, status: 'Cancelled' };
            setCancelConfirmation(false);
            if (onCancelled) {
                onCancelled(updated);
            } else if (onBack) {
                onBack();
            }
        } catch (error) {
            console.error('Failed to cancel booking:', error);
            alert(error?.message || error?.data?.message || error?.response?.data?.message || t('Failed to cancel booking. Please try again.'));
            setCancelConfirmation(false);
        } finally {
            setIsCancelling(false);
        }
    };
    const billedKm = booking.billedDistanceKm ?? (distanceKm != null ? Number((Number(distanceKm) * 2).toFixed(2)) : null);

    return (
        <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 transition-colors duration-200 w-full relative pb-16">
            {/* Green Header matching OrderDetails */}
            <div className="fixed top-0 left-0 right-0 z-[100] w-full bg-[#CBF9B2] dark:bg-[#CBF9B2] rounded-b-[2.5rem] px-4 pt-3.5 pb-3.5 shadow-sm overflow-hidden">
                <div className="absolute -top-24 -right-24 w-64 h-64 bg-white/30 dark:bg-[#CBF9B2]/20 rounded-full blur-3xl pointer-events-none" />
                <div className="relative z-10">
                    <div className="w-full px-4 relative flex items-center justify-center min-h-[38px]">
                        <div className="absolute left-2 top-1/2 -translate-y-1/2">
                            <button
                                type="button"
                                onClick={onBack}
                                className="w-[38px] h-[38px] flex items-center justify-center bg-white dark:bg-white/80 rounded-full text-gray-900 transition-transform active:scale-95 shadow-sm border border-gray-100/50 cursor-pointer"
                                aria-label={t('Back')}
                            >
                                <ArrowLeft size={19} />
                            </button>
                        </div>
                        <div className="flex flex-col text-center">
                            <h1 className="text-[14.5px] font-bold text-gray-900 tracking-tight leading-tight">{t('Booking Details')}</h1>
                            <p className="text-[10px] font-semibold text-gray-700 mt-0.5">#{shortId}</p>
                        </div>
                        <div className="absolute right-2 top-1/2 -translate-y-1/2">
                            <div className="w-[38px] h-[38px]" />
                        </div>
                    </div>
                </div>
            </div>

            <div className="pt-[88px] max-w-3xl mx-auto px-4 sm:px-5 space-y-3 sm:space-y-3.5">
                {/* Status Card & Timeline */}
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
                    <div className={`p-5 sm:p-6 flex items-center justify-between ${
                        status === 'Cancelled' ? 'bg-[#fef2f2] dark:bg-red-900/10' :
                        status === 'Completed' ? 'bg-[#f0fdf4] dark:bg-[#CBF9B2]/5' :
                        status === 'Pending' ? 'bg-[#fffbeb] dark:bg-amber-900/10' :
                        'bg-[#f0f9ff] dark:bg-blue-900/10'
                    }`}>
                        <div>
                            <p className="text-sm font-medium opacity-80 mb-1 dark:text-gray-300">
                                {t('Booking ID')}: #{shortId}
                            </p>
                            <h2 className={`text-xl sm:text-2xl font-bold ${
                                status === 'Cancelled' ? 'text-[#dc2626] dark:text-[#f87171]' :
                                status === 'Completed' ? 'text-[#2E5A2E] dark:text-[#CBF9B2]' :
                                status === 'Pending' ? 'text-[#b45309] dark:text-[#fbbf24]' :
                                'text-[#0284c7] dark:text-[#38bdf8]'
                            }`}>
                                {t(displayStatus)}
                            </h2>
                            {createdDate && (
                                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                                    {createdDate.toLocaleDateString()} • {createdDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                                </p>
                            )}
                        </div>
                        <div className={`w-12 h-12 rounded-full flex items-center justify-center ${
                            status === 'Cancelled' ? 'bg-[#fecaca] text-[#dc2626] dark:bg-red-900/30' :
                            status === 'Completed' ? 'bg-green-100 text-[#2E5A2E] dark:bg-[#CBF9B2]/20' :
                            status === 'Pending' ? 'bg-[#fde68a] text-[#b45309] dark:bg-amber-900/30' :
                            'bg-[#bae6fd] text-[#0284c7] dark:bg-blue-900/30'
                        }`}>
                            {getStatusIcon(status)}
                        </div>
                    </div>

                    {status !== 'Cancelled' && (
                        <div className="px-3 sm:px-4 py-3.5">
                            <div className="relative flex justify-between items-start">
                                {timelineSteps.map((step, idx) => (
                                    <div key={idx} className="flex-1 flex flex-col items-center relative">
                                        {idx < timelineSteps.length - 1 && (
                                            <div className="absolute top-[18px] -translate-y-1/2 left-[50%] right-[-50%] h-1 bg-gray-100 dark:bg-gray-700 overflow-hidden z-0">
                                                <div
                                                    className="h-full bg-[#2E5A2E] dark:bg-[#CBF9B2] transition-all duration-700 ease-out"
                                                    style={{ width: timelineSteps[idx + 1]?.completed ? '100%' : '0%' }}
                                                />
                                            </div>
                                        )}
                                        <div className={`w-9 h-9 rounded-full flex items-center justify-center border-4 transition-all duration-300 z-10 relative ${
                                            step.completed
                                                ? 'bg-[#2E5A2E] dark:bg-[#CBF9B2] border-white dark:border-gray-800 text-white dark:text-gray-900 shadow-sm'
                                                : 'bg-white dark:bg-gray-700 border-gray-100 dark:border-gray-600 text-gray-300'
                                        }`}>
                                            <step.icon size={14} strokeWidth={3} />
                                        </div>
                                        <p className={`text-xs mt-2 font-bold text-center leading-tight px-1 max-w-[90px] ${
                                            step.completed ? 'text-gray-900 dark:text-white' : 'text-gray-400 dark:text-gray-600'
                                        }`}>
                                            {t(step.label)}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Pickup & Drop Details Card */}
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-gray-50 dark:border-gray-700 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-green-50 dark:bg-[#CBF9B2]/10 rounded-lg text-[#2E5A2E] dark:text-[#CBF9B2]">
                                <MapPin size={18} />
                            </div>
                            <h3 className="font-bold text-gray-900 dark:text-white">{t('Delivery Details')}</h3>
                        </div>
                        <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                            {t(booking.serviceLabel || booking.serviceType)}
                        </span>
                    </div>

                    <div className="p-4 sm:p-5">
                        <div className="flex gap-3 text-left">
                            <div className="flex flex-col items-center pt-1.5 shrink-0">
                                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-950/80 shrink-0" />
                                <div className="w-[2px] flex-1 bg-gray-300 dark:bg-gray-600 my-1.5 min-h-[48px]" />
                                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-950/80 shrink-0" />
                            </div>
                            <div className="flex-1 min-w-0 flex flex-col justify-between space-y-4">
                                <div className="space-y-1">
                                    <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                                        {isRide ? t('Pickup') : t('Sender Details')}
                                    </p>
                                    <p className="text-[15.5px] font-bold text-gray-900 dark:text-white leading-tight">{booking.senderName}</p>
                                    {booking.senderMobile && (
                                        <p className="text-[13.5px] font-medium text-gray-500 dark:text-gray-400">{booking.senderMobile}</p>
                                    )}
                                    <p className="text-[13.5px] font-medium text-gray-500 dark:text-gray-400 break-words leading-snug">{booking.pickupAddress}</p>
                                    {booking.pickupMapUrl && (
                                        <button
                                            type="button"
                                            onClick={() => openExternalLink(booking.pickupMapUrl)}
                                            className="inline-flex items-center gap-1 text-[13px] font-bold text-[#228B22] dark:text-[#7CA90E] pt-0.5 hover:underline"
                                        >
                                            <span>{t('Pickup Pin')}</span>
                                            <ExternalLink size={12} />
                                        </button>
                                    )}
                                </div>

                                <div className="space-y-1">
                                    <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                                        {isRide ? t('Drop') : t('Receiver Details')}
                                    </p>
                                    {!isRide && booking.receiverName && (
                                        <>
                                            <p className="text-[15.5px] font-bold text-gray-900 dark:text-white leading-tight">{booking.receiverName}</p>
                                            {booking.receiverMobile && (
                                                <p className="text-[13.5px] font-medium text-gray-500 dark:text-gray-400">{booking.receiverMobile}</p>
                                            )}
                                        </>
                                    )}
                                    <p className="text-[13.5px] font-medium text-gray-500 dark:text-gray-400 break-words leading-snug">{booking.dropAddress}</p>
                                    {booking.dropMapUrl && (
                                        <button
                                            type="button"
                                            onClick={() => openExternalLink(booking.dropMapUrl)}
                                            className="inline-flex items-center gap-1 text-[13px] font-bold text-[#228B22] dark:text-[#7CA90E] pt-0.5 hover:underline"
                                        >
                                            <span>{t('Drop Pin')}</span>
                                            <ExternalLink size={12} />
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Payment Summary Card */}
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4 sm:p-5 text-[14px]">
                    <h3 className="font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                        <CreditCard size={18} className="text-gray-400" />
                        {t('Payment Summary')}
                    </h3>
                    <div className="space-y-2 text-sm">
                        <div className="flex justify-between text-gray-500 dark:text-gray-400">
                            <span>{t('Service')}</span>
                            <span className="font-medium text-gray-900 dark:text-white">{t(booking.serviceLabel || booking.serviceType)}</span>
                        </div>
                        {distanceKm != null && (
                            <div className="flex justify-between text-gray-500 dark:text-gray-400">
                                <span>{t('Distance')}</span>
                                <span className="font-medium text-gray-900 dark:text-white">{distanceKm} km</span>
                            </div>
                        )}
                        <div className="pt-2.5 border-t border-gray-100 dark:border-gray-700 mt-2.5 flex justify-between items-end">
                            <span className="font-bold text-gray-900 dark:text-white">{t('Total Amount')}</span>
                            <span className="text-xl font-bold text-gray-900 dark:text-white">₹{charge}</span>
                        </div>
                    </div>
                </div>

                {/* Cancel Booking Button (Matching OrderDetails when status is Pending) */}
                {status === 'Pending' && (
                    <div className="pt-4">
                        <button
                            type="button"
                            onClick={() => setCancelConfirmation(true)}
                            className="w-full py-3 sm:py-3.5 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400 rounded-2xl font-bold text-sm transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                        >
                            <RotateCcw size={18} />
                            {t('Cancel Booking')}
                        </button>
                    </div>
                )}
            </div>

            <CancelOrderModal
                order={booking}
                isOpen={cancelConfirmation}
                onClose={() => !isCancelling && setCancelConfirmation(false)}
                onConfirmCancel={confirmCancelBooking}
                onConfirm={confirmCancelBooking}
                isLoading={isCancelling}
                isCancelling={isCancelling}
                title={t('Cancel Booking')}
                message={t('Are you sure you want to cancel this booking?')}
            />
        </div>
    );
};

export default PorterBookingDetails;
