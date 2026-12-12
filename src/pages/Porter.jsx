import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import {
    ArrowLeft,
    Clock,
    ExternalLink,
    MapPin,
    Package,
    Truck,
    CheckCircle,
    RotateCcw,
    X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useLanguage } from '../context/LanguageContext';
import { apiService } from '../utils/api';
import { formatOrderDateTime } from '../utils/dateUtils';
import { safeNavigateBack, registerModalBackHandler } from '../utils/useBackButton';
import { openExternalLink } from '../utils/linkHelper';
import { playOrderPlacedSound, unlockAudio } from '../utils/soundHelper';
import PorterMap, { calculateHaversineKm } from '../components/PorterMap';
import PorterBookingDetails from '../components/PorterBookingDetails';

const PORTER_OPTIONS = [
    {
        id: 'parcel',
        title: 'Send a Parcel',
        subtitle: 'Safe door-to-door parcel delivery',
        image: '/porter/parcel.jpg',
        bgClass: 'bg-[#F3FAF0] dark:bg-emerald-950/30'
    },
    {
        id: 'pickup_drop',
        title: 'Pickup & Drop',
        subtitle: 'Pick up & drop anything locally',
        image: '/porter/pickup-drop.jpg',
        bgClass: 'bg-[#EFF6FF] dark:bg-blue-950/30'
    },
    {
        id: 'book_ride',
        title: 'Book a Ride',
        subtitle: 'Quick local bike & auto ride',
        image: '/porter/book-ride.jpg',
        bgClass: 'bg-[#FFFBEB] dark:bg-amber-950/30'
    },
    {
        id: 'shop_delivery',
        title: 'Shop Delivery',
        subtitle: 'Collect orders from any local shop',
        image: '/porter/shop-delivery.jpg',
        bgClass: 'bg-[#FDF2F8] dark:bg-pink-950/30'
    }
];

export const calculatePorterCharge = (distanceKm) => {
    const km = Number(distanceKm) || 0;
    const billedKm = Number((km * 2).toFixed(2));
    const deliveryCharge = Math.max(20, Math.round(billedKm * 7));
    return { oneWayKm: Number(km.toFixed(2)), billedKm, deliveryCharge };
};

const parseSavedUserDefaults = (user) => {
    let savedFallback = null;
    try {
        savedFallback = JSON.parse(localStorage.getItem('user_saved_address') || 'null');
    } catch {}

    const rawName = savedFallback?.fullName || user?.fullName || user?.name || '';
    const isGuestName = !rawName || rawName === 'Guest User' || rawName.startsWith('User_');
    const cleanName = isGuestName ? '' : rawName;

    const rawMobile = savedFallback?.mobile || user?.mobile || user?.phone || '';
    const cleanMobile = String(rawMobile).replace(/\D/g, '').slice(-10);

    return { name: cleanName, mobile: cleanMobile };
};

const CashOnDeliveryIcon = () => (
    <div className="shrink-0 flex items-center justify-center mr-1">
        <svg viewBox="0 0 42 32" className="w-10 h-8" fill="none" xmlns="http://www.w3.org/2000/svg">
            <g transform="rotate(14 21 16)">
                <rect x="6" y="3" width="28" height="15" rx="3" fill="#00B329" stroke="#000000" strokeWidth="1.6" />
                <circle cx="20" cy="10.5" r="2.8" stroke="#000000" strokeWidth="1.1" fill="none" />
                <circle cx="10.5" cy="10.5" r="1" fill="#000000" />
                <circle cx="29.5" cy="10.5" r="1" fill="#000000" />
            </g>
            <g transform="rotate(7 21 16)">
                <rect x="5" y="6" width="29" height="16" rx="3" fill="#00B329" stroke="#000000" strokeWidth="1.6" />
                <circle cx="19.5" cy="14" r="3" stroke="#000000" strokeWidth="1.1" fill="none" />
                <circle cx="9.5" cy="14" r="1.1" fill="#000000" />
                <circle cx="29.5" cy="14" r="1.1" fill="#000000" />
            </g>
            <g>
                <rect x="5" y="10" width="31" height="17.5" rx="3.2" fill="#00B329" stroke="#000000" strokeWidth="1.8" />
                <circle cx="20.5" cy="18.7" r="3.5" stroke="#000000" strokeWidth="1.2" fill="none" />
                <circle cx="10" cy="18.7" r="1.2" fill="#000000" />
                <circle cx="31" cy="18.7" r="1.2" fill="#000000" />
                <rect x="7.5" y="12" width="26" height="13.5" rx="2" stroke="#000000" strokeWidth="0.8" strokeDasharray="1.5 1.5" fill="none" opacity="0.85" />
            </g>
        </svg>
    </div>
);

const Porter = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { socket } = useSocket();
    const { t, language } = useLanguage();

    const active10DigitMobile = useMemo(() => {
        let fallbackSavedMobile = '';
        try {
            const saved = JSON.parse(localStorage.getItem('user_saved_address') || 'null');
            fallbackSavedMobile = saved?.mobile || saved?.phone || '';
        } catch {}

        let userInfoMobile = '';
        try {
            const u = JSON.parse(localStorage.getItem('userInfo') || 'null');
            userInfoMobile = u?.mobile || u?.phone || u?.address?.mobile || '';
        } catch {}

        const currentMobile = (
            user?.mobile ||
            user?.phone ||
            user?.address?.mobile ||
            user?.address?.phone ||
            user?.shippingAddress?.mobile ||
            fallbackSavedMobile ||
            userInfoMobile ||
            ''
        ).toString();

        return currentMobile ? currentMobile.replace(/\D/g, '').slice(-10) : '';
    }, [user]);

    const senderNameRef = useRef(null);
    const senderMobileRef = useRef(null);
    const pickupAddressRef = useRef(null);
    const receiverNameRef = useRef(null);
    const receiverMobileRef = useRef(null);
    const dropAddressRef = useRef(null);
    const splitContainerRef = useRef(null);
    const dragStateRef = useRef({ active: false, startY: 0, startPct: 50, moved: false });

    const [selectedOption, setSelectedOption] = useState(null);
    const [selectedBookingDetails, setSelectedBookingDetails] = useState(null);
    const [isCheckoutStep, setIsCheckoutStep] = useState(false);
    const [mapHeightPct, setMapHeightPct] = useState(50);
    const [pickupCoords, setPickupCoords] = useState(null);
    const [dropCoords, setDropCoords] = useState(null);
    const [roadDistanceKm, setRoadDistanceKm] = useState(null);

    const [formData, setFormData] = useState({
        senderName: '',
        senderMobile: '',
        pickupAddress: '',
        receiverName: '',
        receiverMobile: '',
        dropAddress: '',
        notes: ''
    });

    const [fieldErrors, setFieldErrors] = useState({});
    const [pinAlert, setPinAlert] = useState(null); // null | 'pickup' | 'drop'
    const [rideWarningOption, setRideWarningOption] = useState(null);
    const [formError, setFormError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submittedBooking, setSubmittedBooking] = useState(null);
    const [myRequests, setMyRequests] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);

    const fetchMyPorterHistory = useCallback(async () => {
        if (!localStorage.getItem('authToken')) {
            setMyRequests([]);
            return;
        }
        setLoadingHistory(true);
        try {
            const res = await apiService.porter.getMy({ mobile: active10DigitMobile });
            if (res?.success && Array.isArray(res.data)) {
                setMyRequests(res.data);
            } else {
                setMyRequests([]);
            }
        } catch {
            // Ignore when unauthenticated
        } finally {
            setLoadingHistory(false);
        }
    }, [active10DigitMobile]);

    useEffect(() => {
        setMyRequests([]);
        fetchMyPorterHistory();
    }, [fetchMyPorterHistory, user?._id]);

    useEffect(() => {
        if (!socket) return;
        const handlePorterUpdated = () => {
            fetchMyPorterHistory();
        };
        socket.on('porter:updated', handlePorterUpdated);
        return () => socket.off('porter:updated', handlePorterUpdated);
    }, [socket, fetchMyPorterHistory]);

    // Strictly enforce showing Porter bookings only for the matching Sender user (never everyone)
    const visibleMyRequests = useMemo(() => {
        return myRequests.filter((reqItem) => {
            const bookingSenderPhone = String(reqItem.senderMobile || '').replace(/\D/g, '').slice(-10);
            if (active10DigitMobile) {
                return bookingSenderPhone === active10DigitMobile;
            }
            if (user?._id) {
                const reqUserId = typeof reqItem.user === 'object' ? reqItem.user?._id : reqItem.user;
                return Boolean(reqUserId) && String(reqUserId) === String(user._id);
            }
            return false;
        });
    }, [myRequests, active10DigitMobile, user?._id]);

    useEffect(() => {
        if (rideWarningOption) {
            return registerModalBackHandler(() => {
                setRideWarningOption(null);
            });
        }
        if (pinAlert) {
            return registerModalBackHandler(() => {
                setPinAlert(null);
            });
        }
        if (submittedBooking) {
            return registerModalBackHandler(() => {
                setSubmittedBooking(null);
                setIsCheckoutStep(false);
                setSelectedOption(null);
            });
        }
        if (isCheckoutStep) {
            return registerModalBackHandler(() => {
                setIsCheckoutStep(false);
                setFormError('');
            });
        }
        if (selectedBookingDetails) {
            return registerModalBackHandler(() => {
                setSelectedBookingDetails(null);
            });
        }
        if (selectedOption) {
            return registerModalBackHandler(() => {
                setSelectedOption(null);
                setFieldErrors({});
                setPinAlert(null);
                setFormError('');
            });
        }
    }, [selectedOption, isCheckoutStep, submittedBooking, pinAlert, selectedBookingDetails, rideWarningOption]);

    const openPorterOption = (option) => {
        const defaults = parseSavedUserDefaults(user);
        setSelectedOption(option);
        setIsCheckoutStep(false);
        setPickupCoords(null);
        setDropCoords(null);
        setRoadDistanceKm(null);
        setFieldErrors({});
        setPinAlert(null);
        setFormError('');
        setFormData({
            senderName: defaults.name,
            senderMobile: defaults.mobile,
            pickupAddress: '',
            receiverName: '',
            receiverMobile: '',
            dropAddress: '',
            notes: ''
        });
    };

    const handleSelectOption = (option) => {
        if (option?.id === 'book_ride') {
            setRideWarningOption(option);
            return;
        }
        openPorterOption(option);
    };

    // Pin rule:
    // - If Pickup is not set yet, add Pickup pin.
    // - Only after Pickup is picked, clicking on the map selects Drop pin.
    // - Does NOT alter user-entered addresses.
    const handleMapClick = useCallback((lat, lng) => {
        const coords = {
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6))
        };
        if (!pickupCoords) {
            setPickupCoords(coords);
        } else if (!dropCoords) {
            setDropCoords(coords);
        }
    }, [pickupCoords, dropCoords]);

    const handleRemovePin = useCallback((type) => {
        if (type === 'pickup') {
            setPickupCoords(null);
        } else if (type === 'drop') {
            setDropCoords(null);
        }
    }, []);

    const handlePinDrag = useCallback((type, lat, lng) => {
        const coords = {
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6))
        };
        if (type === 'pickup') {
            setPickupCoords(coords);
        } else if (type === 'drop') {
            setDropCoords(coords);
        }
    }, []);

    const isRideMode = selectedOption?.id === 'book_ride';
    const effectiveDistanceKm = roadDistanceKm != null ? roadDistanceKm : calculateHaversineKm(pickupCoords, dropCoords);
    const { oneWayKm, billedKm, deliveryCharge } = calculatePorterCharge(effectiveDistanceKm);

    const handleNextToCheckout = (e) => {
        e.preventDefault();
        try { unlockAudio(); } catch {}
        setFormError('');
        setPinAlert(null);

        const cleanSenderMobile = formData.senderMobile.replace(/\D/g, '').slice(-10);
        const cleanReceiverMobile = formData.receiverMobile.replace(/\D/g, '').slice(-10);

        // 1. Check all form fields FIRST (My Address style inline tooltips)
        const errors = {};
        if (!formData.senderName.trim()) errors.senderName = true;
        if (cleanSenderMobile.length !== 10) errors.senderMobile = true;
        if (!formData.pickupAddress.trim()) errors.pickupAddress = true;

        if (!isRideMode) {
            if (!formData.receiverName.trim()) errors.receiverName = true;
            if (cleanReceiverMobile.length !== 10) errors.receiverMobile = true;
        }
        if (!formData.dropAddress.trim()) errors.dropAddress = true;

        if (Object.keys(errors).length > 0) {
            setFieldErrors(errors);
            if (errors.senderName) senderNameRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            else if (errors.senderMobile) senderMobileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            else if (errors.pickupAddress) pickupAddressRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            else if (errors.receiverName) receiverNameRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            else if (errors.receiverMobile) receiverMobileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            else if (errors.dropAddress) dropAddressRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }

        setFieldErrors({});

        // 2. Next check Pickup & Drop pins on the map (My Address alert modal style)
        if (!pickupCoords) {
            setPinAlert('pickup');
            return;
        }
        if (!dropCoords) {
            setPinAlert('drop');
            return;
        }

        setIsCheckoutStep(true);
    };

    const handleConfirmBooking = async () => {
        setFormError('');
        try { unlockAudio(); } catch {}
        const cleanSenderMobile = formData.senderMobile.replace(/\D/g, '').slice(-10);
        const cleanReceiverMobile = formData.receiverMobile.replace(/\D/g, '').slice(-10);

        const payload = {
            serviceType: selectedOption.id,
            senderName: formData.senderName.trim(),
            senderMobile: cleanSenderMobile,
            pickupAddress: formData.pickupAddress.trim(),
            pickupCoordinates: pickupCoords,
            receiverName: isRideMode ? '' : formData.receiverName.trim(),
            receiverMobile: isRideMode ? '' : cleanReceiverMobile,
            dropAddress: formData.dropAddress.trim(),
            dropCoordinates: dropCoords,
            distanceKm: oneWayKm,
            billedDistanceKm: billedKm,
            deliveryCharge,
            notes: formData.notes.trim()
        };

        setIsSubmitting(true);
        try {
            const res = await apiService.porter.create(payload);
            const bookingData = res?.data || {
                ...payload,
                serviceLabel: selectedOption.title,
                _id: `PTR${Date.now().toString().slice(-6)}`,
                status: 'Pending',
                createdAt: new Date().toISOString()
            };
            try { playOrderPlacedSound(); } catch {}
            setSubmittedBooking(bookingData);
            setIsCheckoutStep(false);
            setSelectedOption(null);
            fetchMyPorterHistory();
        } catch (err) {
            const msg = err?.response?.data?.message || t('Failed to submit Porter booking. Please try again.');
            setFormError(msg);
        } finally {
            setIsSubmitting(false);
        }
    };

    // 2. Porter Summary Page (Route Timeline -> Cash on Delivery -> Payment Summary)
    if (selectedOption && isCheckoutStep) {
        const pickupPinUrl = pickupCoords ? `https://www.google.com/maps?q=${pickupCoords.lat},${pickupCoords.lng}` : '';
        const dropPinUrl = dropCoords ? `https://www.google.com/maps?q=${dropCoords.lat},${dropCoords.lng}` : '';

        return (
            <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 pb-20 transition-colors duration-200">
                {/* Checkout-style Header */}
                <div className="fixed top-0 left-0 right-0 z-[100] w-full bg-[#CBF9B2] dark:bg-[#CBF9B2] rounded-b-[2.5rem] px-4 pt-3.5 pb-3.5 shadow-sm overflow-hidden">
                    <div className="relative z-10 w-full px-2 flex items-center justify-center min-h-[38px]">
                        <div className="absolute left-1 top-1/2 -translate-y-1/2">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsCheckoutStep(false);
                                    setFormError('');
                                }}
                                className="w-[38px] h-[38px] flex items-center justify-center bg-white rounded-full text-gray-900 transition-transform active:scale-95 shadow-sm border border-gray-100/50"
                            >
                                <ArrowLeft size={19} />
                            </button>
                        </div>
                        <div className="flex flex-col text-center">
                            <h1 className="text-[15px] font-bold text-gray-900 tracking-tight leading-tight">{t(selectedOption.title)}</h1>
                            <p className="text-[10px] font-semibold text-gray-700 mt-0.5">{t('Porter Booking')}</p>
                        </div>
                    </div>
                </div>

                <div className="pt-[88px] max-w-xl mx-auto px-3.5 sm:px-4 space-y-4">
                    {formError && (
                        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-900/30 border border-red-100 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
                            {formError}
                        </div>
                    )}

                    {/* First Card: Clean Route Timeline */}
                    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 overflow-hidden shadow-xs p-4 sm:p-5">
                        <div className="flex gap-3 text-left">
                            <div className="flex flex-col items-center pt-1.5 shrink-0">
                                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-950/80 shrink-0" />
                                <div className="w-[2px] flex-1 bg-gray-300 dark:bg-gray-600 my-1.5 min-h-[48px]" />
                                <div className="w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-red-100 dark:ring-red-950/80 shrink-0" />
                            </div>

                            <div className="flex-1 min-w-0 flex flex-col justify-between space-y-4">
                                {/* Top: Sender / Pickup Details */}
                                <div className="space-y-1">
                                    <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                                        {isRideMode ? t('Pickup') : t('Sender Details')}
                                    </p>
                                    <p className="text-[15.5px] font-bold text-gray-900 dark:text-white leading-tight">{formData.senderName}</p>
                                    <p className="text-[13.5px] font-medium text-gray-500 dark:text-gray-400">{formData.senderMobile}</p>
                                    <p className="text-[13.5px] font-medium text-gray-500 dark:text-gray-400 break-words leading-snug">{formData.pickupAddress}</p>
                                    {pickupPinUrl && (
                                        <button
                                            type="button"
                                            onClick={() => openExternalLink(pickupPinUrl)}
                                            className="inline-flex items-center gap-1 text-[13px] font-bold text-[#228B22] dark:text-[#7CA90E] pt-0.5 hover:underline"
                                        >
                                            <span>{t('Pickup Pin')}</span>
                                            <ExternalLink size={12} />
                                        </button>
                                    )}
                                </div>

                                {/* Bottom: Receiver / Drop Details */}
                                <div className="space-y-1">
                                    <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                                        {isRideMode ? t('Drop') : t('Receiver Details')}
                                    </p>
                                    {!isRideMode && (
                                        <>
                                            <p className="text-[15.5px] font-bold text-gray-900 dark:text-white leading-tight">{formData.receiverName}</p>
                                            <p className="text-[13.5px] font-medium text-gray-500 dark:text-gray-400">{formData.receiverMobile}</p>
                                        </>
                                    )}
                                    <p className="text-[13.5px] font-medium text-gray-500 dark:text-gray-400 break-words leading-snug">{formData.dropAddress}</p>
                                    {dropPinUrl && (
                                        <button
                                            type="button"
                                            onClick={() => openExternalLink(dropPinUrl)}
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

                    {/* Second Card: Cash on Delivery (Checkout.jsx Style) */}
                    <div className="bg-white dark:bg-gray-800 rounded-2xl p-4 sm:p-5 border border-gray-100 dark:border-gray-700 space-y-3">
                        <h3 className="text-[16px] font-bold text-gray-900 dark:text-white">{t('Payment Method')}</h3>
                        <div className="flex items-center gap-3.5 pt-1">
                            <CashOnDeliveryIcon />
                            <div className="flex-1">
                                <span className="block font-bold text-[15px] leading-tight text-gray-900 dark:text-white">
                                    {t('Cash on Delivery')}
                                </span>
                                <span className="block text-[12px] font-medium mt-0.5 text-gray-500 dark:text-gray-400">
                                    {t('Pay when pickup or delivery arrives')}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Third Card: Payment Summary (Distance, Round Trip, Total & Confirm Button - No separate Delivery Charge row) */}
                    <div className="bg-white dark:bg-gray-800 rounded-2xl p-4 sm:p-5 border border-gray-100 dark:border-gray-700">
                        <div className="flex justify-between items-center mb-3.5">
                            <h2 className="text-[17px] font-bold text-gray-900 dark:text-white">{t('Payment Summary')}</h2>
                            <span className="text-[12px] font-semibold text-gray-400">{t(selectedOption.title)}</span>
                        </div>

                        <div className="space-y-2.5 mb-5">
                            <div className="flex justify-between items-center">
                                <span className="text-[14px] text-gray-500 font-medium">{t('Distance')}</span>
                                <span className="text-[15px] font-bold text-gray-900 dark:text-white">{oneWayKm} km</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-[14px] text-gray-500 font-medium">
                                    {t('Round Trip')} (×2)
                                </span>
                                <span className="text-[14px] font-semibold text-gray-700 dark:text-gray-300">
                                    {billedKm} km × ₹7
                                </span>
                            </div>
                            <div className="pt-2 border-t border-gray-100 dark:border-gray-700 flex justify-between items-center">
                                <span className="text-[15px] text-gray-900 dark:text-white font-bold">{t('Total')}</span>
                                <span className="text-[18px] font-extrabold text-gray-900 dark:text-white">₹{deliveryCharge}</span>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={handleConfirmBooking}
                            disabled={isSubmitting}
                            className="w-full bg-black text-white rounded-full py-3.5 flex items-center justify-center font-bold text-sm active:scale-[0.98] transition-transform disabled:opacity-50"
                        >
                            {isSubmitting ? (
                                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                                t('Confirm')
                            )}
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    // 3. Half Page Map + Half Page Form (My Address Page Design) with Next Button
    if (selectedOption) {
        const renderFieldError = (show, msg) => {
            if (!show) return null;
            return (
                <div className="relative mt-2 bg-white dark:bg-gray-850 border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-gray-800 dark:text-gray-200 text-[13px] font-normal flex items-center gap-2.5 w-fit shadow-md z-10">
                    <div className="absolute -top-[5px] left-4 w-2 h-2 bg-white dark:bg-gray-855 border-t border-l border-gray-300 dark:border-gray-600 rotate-45 transform"></div>
                    <div className="w-5 h-5 rounded bg-[#F59E0B] text-white flex items-center justify-center text-[12px] font-black flex-shrink-0">!</div>
                    <span>{msg || (language === 'ta' ? 'தயவுசெய்து இந்த புலத்தை நிரப்பவும்.' : 'Please fill out this field.')}</span>
                </div>
            );
        };

        const startSheetDrag = (clientY) => {
            dragStateRef.current = {
                active: true,
                startY: clientY,
                startPct: mapHeightPct,
                moved: false
            };

            const onMove = (ev) => {
                if (!dragStateRef.current.active) return;
                const currentY = ev.touches ? ev.touches[0].clientY : ev.clientY;
                const containerHeight = splitContainerRef.current?.clientHeight || window.innerHeight || 700;
                const deltaY = currentY - dragStateRef.current.startY;
                if (Math.abs(deltaY) > 4) {
                    dragStateRef.current.moved = true;
                }
                const deltaPct = (deltaY / containerHeight) * 100;
                const nextPct = Math.min(78, Math.max(50, dragStateRef.current.startPct + deltaPct));
                setMapHeightPct(nextPct);
                if (ev.cancelable) ev.preventDefault();
            };

            const onEnd = () => {
                const wasMoved = dragStateRef.current.moved;
                dragStateRef.current.active = false;
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onEnd);
                window.removeEventListener('touchmove', onMove);
                window.removeEventListener('touchend', onEnd);
                window.removeEventListener('touchcancel', onEnd);

                // Tap handle toggles between half screen (50%) and collapsed low (76%)
                if (!wasMoved) {
                    setMapHeightPct(prev => (prev > 62 ? 50 : 76));
                }
            };

            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onEnd);
            window.addEventListener('touchmove', onMove, { passive: false });
            window.addEventListener('touchend', onEnd);
            window.addEventListener('touchcancel', onEnd);
        };

        return (
            <div ref={splitContainerRef} className="h-[100dvh] w-full flex flex-col bg-[#E8EAEF] dark:bg-gray-900 overflow-hidden">
                {/* Half Page Map */}
                <PorterMap
                    heightPct={mapHeightPct}
                    pickupCoords={pickupCoords}
                    dropCoords={dropCoords}
                    onMapClick={handleMapClick}
                    onRemovePin={handleRemovePin}
                    onPinDrag={handlePinDrag}
                    onDistanceChange={setRoadDistanceKm}
                    onBack={() => {
                        setSelectedOption(null);
                        setMapHeightPct(50);
                        setFieldErrors({});
                        setPinAlert(null);
                        setFormError('');
                    }}
                />

                {/* Draggable Bottom Form Sheet Styled Like My Address Page */}
                <div className="flex-1 min-h-0 flex flex-col rounded-t-3xl -mt-5 relative z-[500] bg-[#E8EAEF] dark:bg-gray-900 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] overflow-hidden">
                    {/* Drag Handle Bar */}
                    <div
                        onMouseDown={(e) => startSheetDrag(e.clientY)}
                        onTouchStart={(e) => {
                            if (e.touches?.[0]) startSheetDrag(e.touches[0].clientY);
                        }}
                        role="slider"
                        aria-label={t('Drag to resize form')}
                        aria-valuenow={Math.round(100 - mapHeightPct)}
                        className="w-full pt-3 pb-2.5 flex flex-col items-center justify-center shrink-0 cursor-grab active:cursor-grabbing touch-none select-none"
                    >
                        <div className="w-12 h-1.5 bg-gray-300 dark:bg-gray-600 rounded-full" />
                    </div>

                    <div className="flex-1 overflow-y-auto px-3.5 sm:px-4 pb-10">
                        <div className="max-w-xl mx-auto">

                        <form onSubmit={handleNextToCheckout} noValidate className="space-y-3.5 sm:space-y-4">
                            {/* Sender / Rider Card */}
                            <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-gray-700 space-y-4">
                                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                                    {isRideMode ? t('Book a Ride') : t('Sender Details')}
                                </h3>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                        {t('Name')}
                                    </label>
                                    <input
                                        ref={senderNameRef}
                                        type="text"
                                        value={formData.senderName}
                                        onChange={(e) => {
                                            setFormData({ ...formData, senderName: e.target.value });
                                            if (fieldErrors.senderName) setFieldErrors(p => ({ ...p, senderName: false }));
                                        }}
                                        placeholder={t('Enter full name')}
                                        className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm shadow-none"
                                    />
                                    {renderFieldError(fieldErrors.senderName)}
                                </div>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                        {t('Mobile Number')}
                                    </label>
                                    <input
                                        ref={senderMobileRef}
                                        type="tel"
                                        inputMode="numeric"
                                        maxLength={10}
                                        value={formData.senderMobile}
                                        onChange={(e) => {
                                            setFormData({ ...formData, senderMobile: e.target.value.replace(/\D/g, '').slice(0, 10) });
                                            if (fieldErrors.senderMobile) setFieldErrors(p => ({ ...p, senderMobile: false }));
                                        }}
                                        placeholder={t('Enter 10-digit mobile number')}
                                        className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm shadow-none"
                                    />
                                    {renderFieldError(
                                        fieldErrors.senderMobile,
                                        formData.senderMobile ? t('Please enter a valid 10-digit mobile number') : null
                                    )}
                                </div>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                        {isRideMode ? t('Pickup Address') : t('Address')}
                                    </label>
                                    <textarea
                                        ref={pickupAddressRef}
                                        rows={2}
                                        value={formData.pickupAddress}
                                        onChange={(e) => {
                                            setFormData({ ...formData, pickupAddress: e.target.value });
                                            if (fieldErrors.pickupAddress) setFieldErrors(p => ({ ...p, pickupAddress: false }));
                                        }}
                                        placeholder={t('House no, Flat, Street name, Landmark')}
                                        className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm resize-none shadow-none"
                                    />
                                    {renderFieldError(fieldErrors.pickupAddress)}
                                </div>

                                {isRideMode && (
                                    <div>
                                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                            {t('Drop Address')}
                                        </label>
                                        <textarea
                                            ref={dropAddressRef}
                                            rows={2}
                                            value={formData.dropAddress}
                                            onChange={(e) => {
                                                setFormData({ ...formData, dropAddress: e.target.value });
                                                if (fieldErrors.dropAddress) setFieldErrors(p => ({ ...p, dropAddress: false }));
                                            }}
                                            placeholder={t('Enter drop location address')}
                                            className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm resize-none shadow-none"
                                        />
                                        {renderFieldError(fieldErrors.dropAddress)}
                                    </div>
                                )}
                            </div>

                            {/* Receiver Details Card (for Parcel, Pickup & Drop, Shop Delivery) */}
                            {!isRideMode && (
                                <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-gray-700 space-y-4">
                                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                                        {t('Receiver Details')}
                                    </h3>

                                    <div>
                                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                            {t('Receiver Name')}
                                        </label>
                                        <input
                                            ref={receiverNameRef}
                                            type="text"
                                            value={formData.receiverName}
                                            onChange={(e) => {
                                                setFormData({ ...formData, receiverName: e.target.value });
                                                if (fieldErrors.receiverName) setFieldErrors(p => ({ ...p, receiverName: false }));
                                            }}
                                            placeholder={t('Enter receiver name')}
                                            className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm shadow-none"
                                        />
                                        {renderFieldError(fieldErrors.receiverName)}
                                    </div>

                                    <div>
                                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                            {t('Receiver Mobile')}
                                        </label>
                                        <input
                                            ref={receiverMobileRef}
                                            type="tel"
                                            inputMode="numeric"
                                            maxLength={10}
                                            value={formData.receiverMobile}
                                            onChange={(e) => {
                                                setFormData({ ...formData, receiverMobile: e.target.value.replace(/\D/g, '').slice(0, 10) });
                                                if (fieldErrors.receiverMobile) setFieldErrors(p => ({ ...p, receiverMobile: false }));
                                            }}
                                            placeholder={t('Enter 10-digit receiver mobile')}
                                            className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm shadow-none"
                                        />
                                        {renderFieldError(
                                            fieldErrors.receiverMobile,
                                            formData.receiverMobile ? t('Please enter a valid 10-digit mobile number') : null
                                        )}
                                    </div>

                                    <div>
                                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                            {t('Receiver Address')}
                                        </label>
                                        <textarea
                                            ref={dropAddressRef}
                                            rows={2}
                                            value={formData.dropAddress}
                                            onChange={(e) => {
                                                setFormData({ ...formData, dropAddress: e.target.value });
                                                if (fieldErrors.dropAddress) setFieldErrors(p => ({ ...p, dropAddress: false }));
                                            }}
                                            placeholder={t('House no, Flat, Street name, Landmark')}
                                            className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm resize-none shadow-none"
                                        />
                                        {renderFieldError(fieldErrors.dropAddress)}
                                    </div>
                                </div>
                            )}

                            {/* Next Button */}
                            <div className="pt-1">
                                <button
                                    type="submit"
                                    className="w-full bg-black text-white py-3.5 sm:py-4 rounded-full font-bold text-sm sm:text-base active:scale-[0.98] transition-all shadow-sm hover:bg-gray-900"
                                >
                                    {t('Next')}
                                </button>
                            </div>
                        </form>
                        </div>
                    </div>
                </div>

                {/* My Address Style Map Pin Alert Modal */}
                <AnimatePresence>
                    {pinAlert && (
                        <div className="fixed inset-0 z-[99998] flex items-end sm:items-center justify-center p-4 pb-6">
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="absolute inset-0 bg-black/50"
                                onClick={() => setPinAlert(null)}
                            />
                            <motion.div
                                initial={{ y: 60, opacity: 0, scale: 0.95 }}
                                animate={{ y: 0, opacity: 1, scale: 1 }}
                                exit={{ y: 60, opacity: 0, scale: 0.95 }}
                                transition={{ type: 'spring', damping: 20, stiffness: 300 }}
                                className="relative bg-white dark:bg-gray-900 w-full max-w-sm rounded-3xl shadow-2xl border border-gray-100 dark:border-gray-800 p-6 text-center z-10"
                            >
                                <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 ${
                                    pinAlert === 'pickup'
                                        ? 'bg-emerald-50 dark:bg-emerald-900/30'
                                        : 'bg-red-50 dark:bg-red-900/30'
                                }`}>
                                    <MapPin size={30} className={pinAlert === 'pickup' ? 'text-emerald-600' : 'text-red-500'} />
                                </div>
                                <h3 className="text-base font-bold text-gray-900 dark:text-white mb-1.5">
                                    {pinAlert === 'pickup' ? t('Pin Pickup Location') : t('Pin Drop Location')}
                                </h3>
                                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5 leading-relaxed">
                                    {pinAlert === 'pickup'
                                        ? t('Please tap on the map above to pin your Pickup location first.')
                                        : t('Please tap on the map above to pin your Drop location.')}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setPinAlert(null)}
                                    className="w-full py-3 bg-black text-white font-bold rounded-full text-sm active:scale-95 transition-transform"
                                >
                                    {t('OK')}
                                </button>
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>
            </div>
        );
    }

    // Booking Details Page (Matches OrderDetails.jsx when clicking a booking card)
    if (selectedBookingDetails) {
        const detailCharge = selectedBookingDetails.deliveryCharge ?? calculatePorterCharge(selectedBookingDetails.distanceKm).deliveryCharge;
        return (
            <PorterBookingDetails
                booking={selectedBookingDetails}
                charge={detailCharge}
                onBack={() => setSelectedBookingDetails(null)}
            />
        );
    }

    // 4. Four Image Cards View (2 per row) + Orders-Page-Style Recent Bookings
    return (
        <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 pb-16 transition-colors duration-200">
            <div className="fixed top-0 left-0 right-0 z-[100] w-full bg-[#CBF9B2] dark:bg-[#CBF9B2] rounded-b-[2.5rem] px-4 pt-3.5 pb-3.5 shadow-sm overflow-hidden">
                <div className="relative z-10 w-full px-2 flex items-center justify-center min-h-[38px]">
                    <div className="absolute left-1 top-1/2 -translate-y-1/2">
                        <button
                            onClick={() => safeNavigateBack(navigate, '/profile')}
                            className="w-[38px] h-[38px] flex items-center justify-center bg-white rounded-full text-gray-900 transition-transform active:scale-95 shadow-sm border border-gray-100/50"
                        >
                            <ArrowLeft size={19} />
                        </button>
                    </div>
                    <div className="flex flex-col text-center">
                        <h1 className="text-[15px] font-bold text-gray-900 tracking-tight leading-tight">{t('Porter')}</h1>
                        <p className="text-[10px] font-semibold text-gray-700 mt-0.5">{t('Parcel, Pickup & Drop, Ride & Shop')}</p>
                    </div>
                </div>
            </div>

            <div className="pt-[88px] px-4 max-w-2xl mx-auto space-y-6">
                <div>
                    <h2 className="text-sm font-extrabold text-gray-800 dark:text-gray-200 mb-3 px-0.5">
                        {t('Choose Porter Service')}
                    </h2>

                    <div className="grid grid-cols-2 gap-3.5 sm:gap-4">
                        {PORTER_OPTIONS.map((option) => (
                            <button
                                key={option.id}
                                type="button"
                                onClick={() => handleSelectOption(option)}
                                className="group bg-white dark:bg-gray-800 rounded-2xl overflow-hidden shadow-sm hover:shadow-md border border-gray-100 dark:border-gray-700 text-left transition-all active:scale-[0.98] flex flex-col"
                            >
                                <div className={`relative w-full aspect-square overflow-hidden ${option.bgClass}`}>
                                    <img
                                        src={option.image}
                                        alt={t(option.title)}
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                    />
                                </div>
                                <div className="p-3 sm:p-3.5 flex-1 flex flex-col justify-between">
                                    <div>
                                        <h3 className="text-sm sm:text-[15px] font-extrabold text-gray-900 dark:text-white leading-tight">
                                            {t(option.title)}
                                        </h3>
                                        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 leading-snug line-clamp-2">
                                            {t(option.subtitle)}
                                        </p>
                                    </div>
                                </div>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Recent Porter Requests (Strictly scoped to matching Sender user) */}
                {(loadingHistory || visibleMyRequests.length > 0) && (
                    <div>
                        <h2 className="text-sm font-extrabold text-gray-800 dark:text-gray-200 mb-2.5 px-0.5 flex items-center gap-1.5">
                            <Clock size={14} className="text-gray-700 dark:text-gray-300" />
                            {t('My Recent Bookings')}
                        </h2>
                        {loadingHistory ? (
                            <div className="space-y-3.5">
                                {[1, 2].map((i) => (
                                    <div
                                        key={i}
                                        className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700/60 p-4 sm:p-5 shadow-sm"
                                    >
                                        {/* Upper Row: Icon + ID/Date + Status Badge Skeleton */}
                                        <div className="flex justify-between items-center gap-2 mb-3 pb-2.5 border-b border-gray-100/80 dark:border-gray-700/40">
                                            <div className="flex items-center gap-2.5 flex-1 min-w-0">
                                                <div className="w-8 h-8 rounded-lg blinkit-shimmer flex-shrink-0" />
                                                <div className="space-y-1.5 flex-1 min-w-0">
                                                    <div className="h-4 w-20 rounded-md blinkit-shimmer" />
                                                    <div className="h-3 w-32 rounded-md blinkit-shimmer" />
                                                </div>
                                            </div>
                                            <div className="h-6 w-20 rounded-md blinkit-shimmer flex-shrink-0" />
                                        </div>

                                        {/* Body Row: Service Thumbnail + Service Title & Route Skeleton */}
                                        <div className="py-1 flex items-center gap-3">
                                            <div className="h-14 w-14 rounded-xl blinkit-shimmer flex-shrink-0" />
                                            <div className="flex-1 space-y-1.5 min-w-0">
                                                <div className="h-4 w-32 rounded-md blinkit-shimmer" />
                                                <div className="h-3 w-3/4 rounded-md blinkit-shimmer" />
                                                <div className="h-3 w-16 rounded-md blinkit-shimmer" />
                                            </div>
                                        </div>

                                        {/* Bottom Footer Row: Total Amount + Details Skeleton */}
                                        <div className="mt-2.5 pt-2.5 border-t border-gray-100 dark:border-gray-700/80 flex justify-between items-center">
                                            <div className="space-y-1">
                                                <div className="h-2.5 w-16 rounded-full blinkit-shimmer" />
                                                <div className="h-5 w-16 rounded-md blinkit-shimmer" />
                                            </div>
                                            <div className="h-4 w-12 rounded-md blinkit-shimmer" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="space-y-3.5">
                                {visibleMyRequests.map((reqItem) => {
                                    const shortId = String(reqItem._id || '000000').slice(-6).toUpperCase();
                                    const charge = reqItem.deliveryCharge ?? calculatePorterCharge(reqItem.distanceKm).deliveryCharge;
                                    const status = reqItem.status || 'Pending';
                                    const optionMeta = PORTER_OPTIONS.find(o => o.id === reqItem.serviceType) || PORTER_OPTIONS[0];

                                    const statusBadgeColor =
                                        status === 'Completed' ? 'bg-emerald-600/80 text-white' :
                                        status === 'Cancelled' ? 'bg-rose-600/80 text-white' :
                                        (status === 'Confirmed' || status === 'In Progress') ? 'bg-sky-600/80 text-white' :
                                        'bg-amber-500/80 text-white';

                                    const renderBadgeIcon = () => {
                                        if (status === 'Completed') return <CheckCircle size={13} className="mr-1 stroke-[2.5] text-white" />;
                                        if (status === 'Confirmed' || status === 'In Progress') return <Truck size={13} className="mr-1 stroke-[2.5] text-white" />;
                                        if (status === 'Cancelled') return <RotateCcw size={13} className="mr-1 stroke-[2.5] text-white" />;
                                        return <Clock size={13} className="mr-1 stroke-[2.5] text-white" />;
                                    };

                                    return (
                                        <div
                                            key={reqItem._id}
                                            onClick={() => setSelectedBookingDetails(reqItem)}
                                            className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 overflow-hidden transition-all duration-300 cursor-pointer group relative"
                                        >
                                            <div className="p-4 sm:p-5">
                                                {/* Upper Row: Icon + ID + Date/Time on Left & Status Tag on Right */}
                                                <div className="flex justify-between items-center gap-2 mb-3 pb-2.5 border-b border-gray-100/60 dark:border-gray-700/40">
                                                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                                                        <div className="p-1.5 bg-green-50 dark:bg-[#CBF9B2]/10 rounded-lg text-[#2E5A2E] dark:text-[#CBF9B2] flex-shrink-0">
                                                            <Package size={18} />
                                                        </div>
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs md:text-sm font-semibold text-gray-900 dark:text-white truncate">#{shortId}</p>
                                                            <p className="text-[11px] md:text-xs text-gray-500 dark:text-gray-400 truncate">
                                                                {formatOrderDateTime(reqItem.createdAt)}
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-2 flex-shrink-0">
                                                        <div className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] md:text-xs font-bold shadow-xs select-none ${statusBadgeColor}`}>
                                                            {renderBadgeIcon()}
                                                            <span className="font-bold text-white">
                                                                {(status === 'In Progress' || status === 'Confirmed') ? t('Accepted') : t(status)}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Body Row: Service Thumbnail + Service Method & Pickup -> Drop */}
                                                <div className="py-1 flex items-center gap-3">
                                                    <div className={`h-14 w-14 rounded-xl border border-gray-100 dark:border-gray-700 overflow-hidden flex-shrink-0 ${optionMeta.bgClass}`}>
                                                        <img
                                                            src={optionMeta.image}
                                                            alt={t(reqItem.serviceLabel || optionMeta.title)}
                                                            className="h-full w-full object-cover"
                                                        />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <h4 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                                                            {t(reqItem.serviceLabel || optionMeta.title)}
                                                        </h4>
                                                        <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
                                                            {reqItem.pickupAddress} → {reqItem.dropAddress}
                                                        </p>
                                                        {reqItem.distanceKm != null && (
                                                            <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
                                                                {reqItem.distanceKm} km
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Bottom Footer Row: Total Amount Left & Details Right */}
                                                <div className="mt-2.5 pt-2.5 border-t border-gray-100 dark:border-gray-700/80 flex justify-between items-center">
                                                    <div>
                                                        <p className="text-[11px] text-gray-500 dark:text-gray-400 font-medium leading-none mb-1">{t('Total Amount')}</p>
                                                        <p className="font-bold text-[15px] sm:text-[16px] text-gray-900 dark:text-white leading-tight">₹{charge}</p>
                                                    </div>
                                                    <div className="text-[#2E5A2E] dark:text-[#CBF9B2] text-xs font-semibold hover:opacity-80 transition-opacity">
                                                        {t('Details')}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Order-Confirm-Style Animated Booking Confirmation Modal (GPay Scalloped Starburst + SFX) */}
            <AnimatePresence>
                {submittedBooking && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.16, ease: 'easeOut' }}
                        className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/75 transform-gpu"
                    >
                        <motion.div
                            initial={{ scale: 0.88, opacity: 0, y: 12 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.88, opacity: 0, y: 12 }}
                            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                            className="bg-white dark:bg-gray-800 rounded-3xl sm:rounded-[2rem] shadow-2xl max-w-sm w-full p-6 sm:p-7 relative overflow-hidden transform-gpu will-change-transform"
                        >
                            <div className="text-center">
                                <div className="relative w-32 h-32 sm:w-36 sm:h-36 mx-auto mb-3 flex items-center justify-center">
                                    {/* Green star burst rotating ONLY during the entrance movement like GPay */}
                                    <motion.div
                                        initial={{ rotate: -40, scale: 0.2, opacity: 0 }}
                                        animate={{ rotate: 30, scale: 1, opacity: 1 }}
                                        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                                        className="absolute inset-0 pointer-events-none flex items-center justify-center"
                                    >
                                        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle, i) => (
                                            <motion.div
                                                key={angle}
                                                initial={{ scale: 0, opacity: 0 }}
                                                animate={{ scale: [0, 1.25, 1], opacity: [0, 1, 0.95] }}
                                                transition={{ duration: 0.5, delay: 0.1 + i * 0.02, ease: 'easeOut' }}
                                                style={{
                                                    transform: `rotate(${angle}deg) translateY(-76px)`,
                                                    transformOrigin: 'center center'
                                                }}
                                                className="absolute"
                                            >
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="#22C55E">
                                                    <path d="M12 0L14.5 9.5L24 12L14.5 14.5L12 24L9.5 14.5L0 12L9.5 9.5L12 0Z" />
                                                </svg>
                                            </motion.div>
                                        ))}
                                    </motion.div>

                                    {/* Expanding soft ring */}
                                    <motion.div
                                        initial={{ scale: 0.8, opacity: 0.8 }}
                                        animate={{ scale: 1.45, opacity: 0 }}
                                        transition={{ duration: 0.8, ease: 'easeOut', delay: 0.1 }}
                                        className="absolute w-32 h-32 sm:w-36 sm:h-36 rounded-full border-2 border-green-500/40 pointer-events-none"
                                    />

                                    {/* GPay Scalloped Flower Badge */}
                                    <motion.div
                                        initial={{ scale: 0 }}
                                        animate={{ scale: [0, 1.15, 1] }}
                                        transition={{ duration: 0.5, ease: [0.34, 1.56, 0.64, 1], delay: 0.05 }}
                                        className="w-28 h-28 sm:w-32 sm:h-32 flex items-center justify-center relative z-10"
                                    >
                                        <svg
                                            viewBox="16 16 68 68"
                                            className="w-full h-full"
                                            fill="none"
                                            xmlns="http://www.w3.org/2000/svg"
                                        >
                                            <path
                                                d="M 79.70 42.04 A 11.5 11.5 0 0 1 79.70 57.96 A 11.5 11.5 0 0 1 71.74 71.74 A 11.5 11.5 0 0 1 57.96 79.70 A 11.5 11.5 0 0 1 42.04 79.70 A 11.5 11.5 0 0 1 28.26 71.74 A 11.5 11.5 0 0 1 20.30 57.96 A 11.5 11.5 0 0 1 20.30 42.04 A 11.5 11.5 0 0 1 28.26 28.26 A 11.5 11.5 0 0 1 42.04 20.30 A 11.5 11.5 0 0 1 57.96 20.30 A 11.5 11.5 0 0 1 71.74 28.26 A 11.5 11.5 0 0 1 79.70 42.04 Z"
                                                fill="#1EA34B"
                                            />
                                            <motion.path
                                                d="M 36 50.5 L 45.5 59 L 63 41.5"
                                                stroke="#FFFFFF"
                                                strokeWidth="6.5"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                initial={{ pathLength: 0, opacity: 0 }}
                                                animate={{ pathLength: 1, opacity: 1 }}
                                                transition={{ duration: 0.45, delay: 0.25, ease: 'easeOut' }}
                                            />
                                        </svg>
                                    </motion.div>
                                </div>
                                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white mb-1">
                                    {t('Booking Confirmed!')}
                                </h2>
                                <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 font-medium">
                                    {t('Your Porter booking has been placed successfully.')}
                                </p>
                                <div className="bg-gray-50 dark:bg-gray-700/50 rounded-2xl p-3 sm:p-3.5 mb-4 sm:mb-5 border border-gray-100 dark:border-gray-600/50">
                                    <p className="text-[10px] text-gray-400 dark:text-gray-500 mb-0.5 tracking-widest uppercase font-bold">{t('Booking ID')}</p>
                                    <p className="font-mono font-bold text-gray-900 dark:text-white text-lg sm:text-xl">
                                        #{String(submittedBooking._id || submittedBooking.id || '000').slice(-6).toUpperCase()}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSubmittedBooking(null)}
                                    className="w-full bg-black text-white py-3 sm:py-3.5 px-6 rounded-full font-medium text-sm sm:text-base shadow-lg shadow-gray-200 dark:shadow-gray-900/20 active:scale-[0.98] transition-transform"
                                >
                                    {t('Done')}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Book a Ride Eligibility Notice Popup */}
            <AnimatePresence>
                {rideWarningOption && (
                    <div
                        className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
                        onClick={() => setRideWarningOption(null)}
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.92, y: 10 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.92, y: 10 }}
                            transition={{ duration: 0.18 }}
                            onClick={(e) => e.stopPropagation()}
                            className="relative bg-white dark:bg-gray-800 rounded-3xl max-w-xs w-full p-6 text-center shadow-2xl border border-gray-100 dark:border-gray-700"
                        >
                            <button
                                type="button"
                                onClick={() => setRideWarningOption(null)}
                                aria-label={t('Close')}
                                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300 flex items-center justify-center hover:bg-gray-200 dark:hover:bg-gray-600 active:scale-95 transition-all cursor-pointer"
                            >
                                <X size={16} strokeWidth={2.5} />
                            </button>

                            <div className="w-16 h-16 rounded-full bg-gray-100/90 dark:bg-gray-700/60 flex items-center justify-center mx-auto mb-3.5">
                                <svg viewBox="0 0 56 38" className="w-12 h-9" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    {/* Standing Male Figure */}
                                    <circle cx="15" cy="6.5" r="3.2" fill="#2563EB" />
                                    <path
                                        d="M10.5 11.5C9.4 11.5 8.5 12.4 8.5 13.5V21.5C8.5 22.3 9.1 22.8 9.8 22.8C10.5 22.8 11 22.3 11 21.5V15H12V33.2C12 34.1 12.7 34.8 13.5 34.8C14.3 34.8 15 34.1 15 33.2V23H15.4V33.2C15.4 34.1 16.1 34.8 16.9 34.8C17.7 34.8 18.4 34.1 18.4 33.2V15H19.4V21.5C19.4 22.3 19.9 22.8 20.6 22.8C21.3 22.8 21.9 22.3 21.9 21.5V13.5C21.9 12.4 21 11.5 19.9 11.5H10.5Z"
                                        fill="#2563EB"
                                    />

                                    {/* Center Divider */}
                                    <line x1="27.5" y1="5" x2="27.5" y2="33" stroke="#D1D5DB" strokeWidth="1.4" strokeLinecap="round" />

                                    {/* Standing Female Figure with Slash */}
                                    <circle cx="40.5" cy="6.5" r="3.2" fill="#DC2626" />
                                    <path
                                        d="M36.3 11.5C35.3 11.5 34.4 12.2 34 13.2L31.4 20.3C31.1 21 31.5 21.8 32.2 22C32.9 22.3 33.6 21.9 33.9 21.2L35.7 16L36.5 18.4L33.5 26.2H37.2V33.3C37.2 34.1 37.8 34.8 38.6 34.8C39.4 34.8 40 34.1 40 33.3V26.2H41V33.3C41 34.1 41.6 34.8 42.4 34.8C43.2 34.8 43.8 34.1 43.8 33.3V26.2H47.5L44.5 18.4L45.3 16L47.1 21.2C47.4 21.9 48.1 22.3 48.8 22C49.5 21.8 49.9 21 49.6 20.3L47 13.2C46.6 12.2 45.7 11.5 44.7 11.5H36.3Z"
                                        fill="#DC2626"
                                    />
                                    <path d="M30.5 30.5L50.5 7.5" stroke="#F3F4F6" strokeWidth="5" strokeLinecap="round" />
                                    <path d="M30.5 30.5L50.5 7.5" stroke="#DC2626" strokeWidth="2.8" strokeLinecap="round" />
                                </svg>
                            </div>
                            <h3 className="text-base font-bold text-gray-900 dark:text-white mb-1.5">
                                {t('Ride Notice')}
                            </h3>
                            <p className="text-sm text-gray-500 dark:text-gray-400 mb-5 leading-relaxed">
                                {t('This ride service is not available for girls. Only boys/men passengers can book a ride.')}
                            </p>
                            <button
                                type="button"
                                onClick={() => {
                                    const opt = rideWarningOption;
                                    setRideWarningOption(null);
                                    openPorterOption(opt);
                                }}
                                className="w-full py-3 bg-black text-white font-bold rounded-full text-sm active:scale-95 transition-transform cursor-pointer"
                            >
                                {t('Continue')}
                            </button>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default Porter;
