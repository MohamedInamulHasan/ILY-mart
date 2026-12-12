import React from 'react';
import { motion } from 'framer-motion';
import { Clock, CheckCircle, Trash2, MapPin } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { formatOrderBannerTime, formatOrderDateTime } from '../utils/dateUtils';
import SwipeActionButton from './SwipeActionButton';

const DeliveryPorterCard = ({
    booking,
    onSelect,
    onDelete,
    buttonLabel
}) => {
    const { t } = useLanguage();
    const id = booking._id || booking.id;
    const shortId = String(id || '000000').slice(-6).toUpperCase();
    const status = booking.status || 'Pending';
    const isCancelled = status === 'Cancelled';
    const isCompleted = status === 'Completed';
    const isActiveTrip = status === 'In Progress' || status === 'Confirmed';

    const deliveryCharge = booking.deliveryCharge ?? 20;
    const distanceKm = booking.distanceKm;
    const bannerTime = formatOrderBannerTime(booking.createdAt) || formatOrderDateTime(booking.createdAt) || t('Porter Trip');

    return (
        <div
            className={`${
                isCancelled
                    ? 'bg-gray-100/90 dark:bg-gray-800/80 border-gray-200 dark:border-gray-700/80'
                    : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'
            } rounded-xl border overflow-hidden flex flex-col justify-between transition-all duration-200 shadow-xs hover:shadow-sm`}
        >
            {/* Top Header Row: Time Left & ID Right */}
            <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2 text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-800 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                    <Clock size={16} className="text-gray-500 dark:text-gray-400 shrink-0" />
                    <span className="text-sm sm:text-[15px] font-bold text-gray-500 dark:text-gray-400 tracking-wide truncate">
                        {bannerTime}
                    </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm sm:text-[15px] font-bold text-gray-500 dark:text-gray-400 font-mono">
                        #{shortId}
                    </span>
                    {isCancelled && onDelete && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onDelete(booking);
                            }}
                            title={t('Delete Cancelled Booking')}
                            className="p-1 -mr-1 hover:bg-red-50 dark:hover:bg-red-950/40 active:scale-90 rounded-full text-red-500 transition-all flex items-center justify-center cursor-pointer"
                        >
                            <Trash2 size={16} className="stroke-[2.2]" />
                        </button>
                    )}
                </div>
            </div>

            <div className="mx-4 h-px bg-gray-200 dark:bg-gray-700 shrink-0" />

            {/* Card Content: Delivery Charge in Center + Route Timeline */}
            <div className="pt-2.5 pb-2.5 px-3.5 sm:px-4">
                <div className="text-center py-1 mb-1.5 border-b border-gray-100 dark:border-gray-700/60">
                    <span className="text-[11px] sm:text-xs font-black uppercase tracking-widest text-black dark:text-white block mb-0.5">
                        {t('Delivery Charge')}
                    </span>
                    <div className="text-4xl sm:text-5xl font-black text-black dark:text-white tracking-tight font-sans">
                        ₹{deliveryCharge}
                    </div>
                    {distanceKm != null && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-500 dark:text-gray-400 mt-1">
                            <MapPin size={11} />
                            {distanceKm} km
                        </span>
                    )}
                </div>

                {/* Route Timeline: Green Pickup Dot -> Grey Line -> Red Drop Dot */}
                <div className="flex gap-3 text-left mt-3">
                    <div className="flex flex-col items-center pt-1.5 shrink-0">
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-950/80 shrink-0" />
                        <div className="w-[2px] flex-1 bg-gray-300 dark:bg-gray-600 my-1 min-h-[36px]" />
                        <div className="w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-red-100 dark:ring-red-950/80 shrink-0" />
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col justify-between space-y-2.5">
                        <div className="space-y-0.5">
                            <p className="text-xs sm:text-[13px] font-bold text-gray-900 dark:text-white leading-tight">
                                {t('Pickup')}
                            </p>
                            {booking.senderName && (
                                <p className="text-sm sm:text-[15px] font-bold text-gray-900 dark:text-white truncate leading-tight">
                                    {booking.senderName}
                                </p>
                            )}
                            <p className="text-xs sm:text-[13px] text-gray-500 dark:text-gray-400 font-medium line-clamp-2 leading-snug">
                                {booking.pickupAddress}
                            </p>
                        </div>

                        <div className="space-y-0.5">
                            <p className="text-xs sm:text-[13px] font-bold text-gray-900 dark:text-white leading-tight">
                                {t('Drop')}
                            </p>
                            {booking.serviceType !== 'book_ride' && booking.receiverName && (
                                <p className="text-sm sm:text-[15px] font-bold text-gray-900 dark:text-white truncate leading-tight">
                                    {booking.receiverName}
                                </p>
                            )}
                            <p className="text-xs sm:text-[13px] text-gray-500 dark:text-gray-400 font-medium line-clamp-2 leading-snug">
                                {booking.dropAddress}
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Action Button */}
            <div className="p-3 sm:p-3.5 bg-white dark:bg-gray-800 border-t border-gray-100 dark:border-gray-750">
                {isCompleted ? (
                    <button
                        type="button"
                        onClick={() => onSelect?.(booking)}
                        className="relative overflow-hidden w-full py-3.5 rounded-full bg-[#00C988] hover:bg-[#00b57a] active:scale-95 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md transition-all select-none cursor-pointer"
                    >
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
                        <span className="relative z-10">{t('Trip Completed Successfully')}</span>
                    </button>
                ) : isCancelled ? (
                    <div className="w-full py-3.5 text-center text-xs font-bold text-gray-400 bg-gray-50 dark:bg-gray-700/50 rounded-full">
                        {t('Cancelled')}
                    </div>
                ) : (
                    <SwipeActionButton
                        variant={isActiveTrip ? 'blue' : 'yellow'}
                        label={buttonLabel || t('VIEW TRIP')}
                        autoReset={true}
                        heightClass="h-[50px]"
                        knobSizeClass="w-[38px] h-[38px]"
                        onSuccess={() => onSelect?.(booking)}
                    />
                )}
            </div>
        </div>
    );
};

export default DeliveryPorterCard;
