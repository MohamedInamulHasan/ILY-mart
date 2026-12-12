import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ArrowLeft,
    MapPin,
    Phone,
    User,
    Navigation,
    CheckCircle2,
    Package,
    Truck,
    Bike,
    Store,
    Loader2,
    Clock,
    ExternalLink
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { apiService } from '../utils/api';
import { getCurrentLocation, reverseGeocode } from '../utils/locationHelpers';
import { safeNavigateBack, registerModalBackHandler } from '../utils/useBackButton';
import { openExternalLink } from '../utils/linkHelper';
import PorterMap, { calculateHaversineKm } from '../components/PorterMap';

const PORTER_OPTIONS = [
    {
        id: 'parcel',
        title: 'Send a Parcel',
        subtitle: 'Safe door-to-door parcel delivery',
        image: '/porter/parcel.jpg',
        bgClass: 'bg-[#F3FAF0] dark:bg-emerald-950/30',
        borderClass: 'border-emerald-200/80 dark:border-emerald-800/50',
        badgeText: 'Fast',
        icon: Package
    },
    {
        id: 'pickup_drop',
        title: 'Pickup & Drop',
        subtitle: 'Pick up & drop anything locally',
        image: '/porter/pickup-drop.jpg',
        bgClass: 'bg-[#EFF6FF] dark:bg-blue-950/30',
        borderClass: 'border-blue-200/80 dark:border-blue-800/50',
        badgeText: 'Same Day',
        icon: Truck
    },
    {
        id: 'book_ride',
        title: 'Book a Ride',
        subtitle: 'Quick local bike & auto ride',
        image: '/porter/book-ride.jpg',
        bgClass: 'bg-[#FFFBEB] dark:bg-amber-950/30',
        borderClass: 'border-amber-200/80 dark:border-amber-800/50',
        badgeText: 'Instant',
        icon: Bike
    },
    {
        id: 'shop_delivery',
        title: 'Shop Delivery',
        subtitle: 'Collect orders from any local shop',
        image: '/porter/shop-delivery.jpg',
        bgClass: 'bg-[#FDF2F8] dark:bg-pink-950/30',
        borderClass: 'border-pink-200/80 dark:border-pink-800/50',
        badgeText: 'Express',
        icon: Store
    }
];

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

    const street = savedFallback?.address?.street || user?.address?.street || '';
    const city = savedFallback?.address?.city || user?.address?.city || '';
    const addressText = [street, city].filter(Boolean).join(', ');

    return { name: cleanName, mobile: cleanMobile, address: addressText };
};

const Porter = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { t } = useLanguage();

    const [selectedOption, setSelectedOption] = useState(null);
    const [activePinMode, setActivePinMode] = useState('pickup'); // 'pickup' | 'drop'
    const [pickupCoords, setPickupCoords] = useState(null);
    const [dropCoords, setDropCoords] = useState(null);
    const [isDetectingGps, setIsDetectingGps] = useState(false);

    const [formData, setFormData] = useState({
        senderName: '',
        senderMobile: '',
        pickupAddress: '',
        receiverName: '',
        receiverMobile: '',
        dropAddress: '',
        notes: ''
    });

    const [formError, setFormError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submittedBooking, setSubmittedBooking] = useState(null);
    const [myRequests, setMyRequests] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);

    // Load user's Porter request history on landing screen
    const fetchMyPorterHistory = useCallback(async () => {
        if (!localStorage.getItem('authToken')) return;
        setLoadingHistory(true);
        try {
            const res = await apiService.porter.getMy();
            if (res?.success && Array.isArray(res.data)) {
                setMyRequests(res.data);
            }
        } catch (err) {
            // Silently ignore if not logged in or backend offline
        } finally {
            setLoadingHistory(false);
        }
    }, []);

    useEffect(() => {
        fetchMyPorterHistory();
    }, [fetchMyPorterHistory]);

    // Register back button handling when booking view or confirmation modal is open
    useEffect(() => {
        if (submittedBooking) {
            return registerModalBackHandler(() => {
                setSubmittedBooking(null);
                setSelectedOption(null);
            });
        }
        if (selectedOption) {
            return registerModalBackHandler(() => {
                setSelectedOption(null);
                setFormError('');
            });
        }
    }, [selectedOption, submittedBooking]);

    const handleSelectOption = (option) => {
        const defaults = parseSavedUserDefaults(user);
        setSelectedOption(option);
        setActivePinMode('pickup');
        setPickupCoords(null);
        setDropCoords(null);
        setFormError('');
        setFormData({
            senderName: defaults.name,
            senderMobile: defaults.mobile,
            pickupAddress: defaults.address,
            receiverName: '',
            receiverMobile: '',
            dropAddress: '',
            notes: ''
        });
    };

    const handlePinPlaced = useCallback(async (type, lat, lng) => {
        const cleanLat = Number(lat.toFixed(6));
        const cleanLng = Number(lng.toFixed(6));

        if (type === 'pickup') {
            setPickupCoords({ lat: cleanLat, lng: cleanLng });
            // Auto-switch to drop pin next if drop hasn't been pinned yet
            setActivePinMode((prev) => (!dropCoords ? 'drop' : prev));
        } else {
            setDropCoords({ lat: cleanLat, lng: cleanLng });
        }

        try {
            const geo = await reverseGeocode(cleanLat, cleanLng);
            const resolvedAddr = geo?.street
                ? [geo.street, geo.city].filter(Boolean).join(', ')
                : (geo?.fullAddress || `${cleanLat}, ${cleanLng}`);

            if (resolvedAddr) {
                setFormData((prev) => ({
                    ...prev,
                    [type === 'pickup' ? 'pickupAddress' : 'dropAddress']: resolvedAddr
                }));
            }
        } catch {
            const coordFallback = `${cleanLat}, ${cleanLng}`;
            setFormData((prev) => ({
                ...prev,
                [type === 'pickup' ? 'pickupAddress' : 'dropAddress']:
                    prev[type === 'pickup' ? 'pickupAddress' : 'dropAddress'] || coordFallback
            }));
        }
    }, [dropCoords]);

    const handleDetectGps = async () => {
        setIsDetectingGps(true);
        try {
            const coords = await getCurrentLocation();
            if (coords?.latitude && coords?.longitude) {
                await handlePinPlaced(activePinMode, coords.latitude, coords.longitude);
            }
        } catch (err) {
            setFormError(err?.message || t('Unable to detect current GPS location. Please tap on the map to drop a pin.'));
        } finally {
            setIsDetectingGps(false);
        }
    };

    const isRideMode = selectedOption?.id === 'book_ride';

    const handleSubmitBooking = async (e) => {
        e.preventDefault();
        setFormError('');

        const cleanSenderMobile = formData.senderMobile.replace(/\D/g, '').slice(-10);
        const cleanReceiverMobile = formData.receiverMobile.replace(/\D/g, '').slice(-10);

        if (!formData.senderName.trim()) {
            setFormError(t('Please enter name'));
            return;
        }
        if (cleanSenderMobile.length !== 10) {
            setFormError(t('Please enter a valid 10-digit mobile number'));
            return;
        }
        if (!formData.pickupAddress.trim()) {
            setFormError(t('Please enter or pin pickup address on the map'));
            return;
        }

        if (!isRideMode) {
            if (!formData.receiverName.trim()) {
                setFormError(t('Please enter receiver name'));
                return;
            }
            if (cleanReceiverMobile.length !== 10) {
                setFormError(t('Please enter a valid 10-digit receiver mobile number'));
                return;
            }
        }

        if (!formData.dropAddress.trim()) {
            setFormError(isRideMode ? t('Please enter or pin drop address on the map') : t('Please enter or pin receiver address on the map'));
            return;
        }

        const distanceKm = calculateHaversineKm(pickupCoords, dropCoords);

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
            distanceKm,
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
            setSubmittedBooking(bookingData);
            fetchMyPorterHistory();
        } catch (err) {
            const msg = err?.response?.data?.message || t('Failed to submit Porter booking. Please try again.');
            setFormError(msg);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSendWhatsApp = (booking) => {
        if (!booking) return;
        const lines = [
            `*ILY mart Porter - ${booking.serviceLabel || selectedOption?.title}*`,
            `Name: ${booking.senderName} (${booking.senderMobile})`,
            `Pickup: ${booking.pickupAddress}`,
            booking.pickupCoordinates?.lat != null ? `Pickup Pin: https://www.google.com/maps?q=${booking.pickupCoordinates.lat},${booking.pickupCoordinates.lng}` : null,
            booking.serviceType !== 'book_ride' ? `Receiver: ${booking.receiverName} (${booking.receiverMobile})` : null,
            `Drop: ${booking.dropAddress}`,
            booking.dropCoordinates?.lat != null ? `Drop Pin: https://www.google.com/maps?q=${booking.dropCoordinates.lat},${booking.dropCoordinates.lng}` : null,
            booking.distanceKm != null ? `Est. Distance: ~${booking.distanceKm} km` : null,
            booking.notes ? `Note: ${booking.notes}` : null
        ].filter(Boolean).join('\n');

        const url = `https://wa.me/919500171980?text=${encodeURIComponent(lines)}`;
        openExternalLink(url);
    };

    // Confirmation Screen
    if (submittedBooking) {
        const shortId = String(submittedBooking._id || submittedBooking.id || '000000').slice(-6).toUpperCase();
        return (
            <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 flex flex-col items-center justify-center p-4">
                <div className="w-full max-w-md bg-white dark:bg-gray-800 rounded-3xl p-6 shadow-xl border border-gray-100 dark:border-gray-700 text-center space-y-4">
                    <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                        <CheckCircle2 size={36} />
                    </div>
                    <div>
                        <h2 className="text-xl font-extrabold text-gray-900 dark:text-white">{t('Booking Submitted!')}</h2>
                        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mt-1">
                            {t(submittedBooking.serviceLabel || selectedOption?.title)} • #{shortId}
                        </p>
                    </div>

                    <div className="bg-gray-50 dark:bg-gray-750 rounded-2xl p-4 text-left space-y-2.5 text-xs border border-gray-100 dark:border-gray-700">
                        <div>
                            <span className="font-bold text-emerald-600 uppercase tracking-wider text-[10px]">
                                {submittedBooking.serviceType === 'book_ride' ? t('Pickup') : t('Sender / Pickup')}
                            </span>
                            <p className="font-bold text-gray-900 dark:text-white mt-0.5">{submittedBooking.senderName} ({submittedBooking.senderMobile})</p>
                            <p className="text-gray-600 dark:text-gray-300">{submittedBooking.pickupAddress}</p>
                        </div>

                        <div className="border-t border-gray-200/70 dark:border-gray-700 pt-2">
                            <span className="font-bold text-red-600 uppercase tracking-wider text-[10px]">
                                {submittedBooking.serviceType === 'book_ride' ? t('Drop') : t('Receiver / Drop')}
                            </span>
                            {submittedBooking.serviceType !== 'book_ride' && (
                                <p className="font-bold text-gray-900 dark:text-white mt-0.5">{submittedBooking.receiverName} ({submittedBooking.receiverMobile})</p>
                            )}
                            <p className="text-gray-600 dark:text-gray-300">{submittedBooking.dropAddress}</p>
                        </div>

                        {submittedBooking.distanceKm != null && (
                            <p className="text-[11px] font-bold text-[#2E5A2E] dark:text-[#CBF9B2] pt-1">
                                {t('Estimated Distance')}: ~{submittedBooking.distanceKm} km
                            </p>
                        )}
                    </div>

                    <div className="flex flex-col gap-2.5 pt-1">
                        <button
                            type="button"
                            onClick={() => handleSendWhatsApp(submittedBooking)}
                            className="w-full py-3 rounded-2xl bg-[#25D366] text-white font-bold text-sm shadow-sm hover:opacity-95 active:scale-[0.98] transition-all"
                        >
                            {t('Send Booking on WhatsApp')}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setSubmittedBooking(null);
                                setSelectedOption(null);
                            }}
                            className="w-full py-3 rounded-2xl bg-[#2E5A2E] text-white font-bold text-sm shadow-sm hover:bg-[#1a3d1a] active:scale-[0.98] transition-all"
                        >
                            {t('Back to Porter')}
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    // Half Map + Half Form View
    if (selectedOption) {
        return (
            <div className="h-[100dvh] w-full flex flex-col bg-white dark:bg-gray-900 overflow-hidden">
                {/* Half Page Map */}
                <PorterMap
                    serviceTitle={selectedOption.title}
                    activePinMode={activePinMode}
                    onChangePinMode={setActivePinMode}
                    pickupCoords={pickupCoords}
                    dropCoords={dropCoords}
                    onPinPlaced={handlePinPlaced}
                    onDetectGps={handleDetectGps}
                    isDetectingGps={isDetectingGps}
                    onBack={() => {
                        setSelectedOption(null);
                        setFormError('');
                    }}
                />

                {/* Half Page Form Sheet */}
                <div className="flex-1 overflow-y-auto rounded-t-3xl -mt-5 relative z-[500] bg-white dark:bg-gray-900 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] border-t border-gray-100 dark:border-gray-800">
                    <div className="max-w-2xl mx-auto px-4 pt-3 pb-8">
                        <div className="w-10 h-1 bg-gray-300 dark:bg-gray-700 rounded-full mx-auto mb-3" />

                        <form onSubmit={handleSubmitBooking} className="space-y-4">
                            {formError && (
                                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                                    {formError}
                                </div>
                            )}

                            {/* Sender / Rider Pickup Section */}
                            <div className="bg-emerald-50/40 dark:bg-gray-800/70 rounded-2xl p-3.5 border border-emerald-100 dark:border-gray-700 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-emerald-600" />
                                        {isRideMode ? t('Rider & Pickup Details') : t('Sender Details')}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setActivePinMode('pickup')}
                                        className={`text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1 transition-colors ${
                                            activePinMode === 'pickup'
                                                ? 'bg-emerald-600 text-white'
                                                : 'bg-white dark:bg-gray-700 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-gray-600'
                                        }`}
                                    >
                                        <MapPin size={11} />
                                        {pickupCoords ? t('Pickup Pinned') : t('Pin Pickup')}
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div className="relative">
                                        <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                        <input
                                            type="text"
                                            value={formData.senderName}
                                            onChange={(e) => setFormData({ ...formData, senderName: e.target.value })}
                                            placeholder={isRideMode ? t('Name') : t('Sender Name')}
                                            className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-600 outline-none"
                                            required
                                        />
                                    </div>
                                    <div className="relative">
                                        <Phone size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                        <input
                                            type="tel"
                                            inputMode="numeric"
                                            maxLength={10}
                                            value={formData.senderMobile}
                                            onChange={(e) => setFormData({ ...formData, senderMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                                            placeholder={t('Mobile Number')}
                                            className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-600 outline-none"
                                            required
                                        />
                                    </div>
                                </div>

                                <div className="relative">
                                    <MapPin size={15} className="absolute left-3 top-3 text-emerald-600" />
                                    <textarea
                                        rows={2}
                                        value={formData.pickupAddress}
                                        onChange={(e) => setFormData({ ...formData, pickupAddress: e.target.value })}
                                        onFocus={() => setActivePinMode('pickup')}
                                        placeholder={isRideMode ? t('Pickup Address (or tap map to pin Pickup)') : t('Address (or tap map to pin Pickup)')}
                                        className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-600 outline-none resize-none"
                                        required
                                    />
                                </div>
                            </div>

                            {/* Receiver Details (for Parcel, Pickup & Drop, Shop Delivery) OR Drop Address only (for Book a Ride) */}
                            <div className="bg-red-50/40 dark:bg-gray-800/70 rounded-2xl p-3.5 border border-red-100 dark:border-gray-700 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-extrabold uppercase tracking-wider text-red-700 dark:text-red-400 flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-red-600" />
                                        {isRideMode ? t('Drop Destination') : t('Receiver Details')}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setActivePinMode('drop')}
                                        className={`text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1 transition-colors ${
                                            activePinMode === 'drop'
                                                ? 'bg-red-600 text-white'
                                                : 'bg-white dark:bg-gray-700 text-red-700 dark:text-red-300 border border-red-200 dark:border-gray-600'
                                        }`}
                                    >
                                        <MapPin size={11} />
                                        {dropCoords ? t('Drop Pinned') : t('Pin Drop')}
                                    </button>
                                </div>

                                {!isRideMode && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                        <div className="relative">
                                            <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                            <input
                                                type="text"
                                                value={formData.receiverName}
                                                onChange={(e) => setFormData({ ...formData, receiverName: e.target.value })}
                                                placeholder={t('Receiver Name')}
                                                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-red-500 outline-none"
                                                required
                                            />
                                        </div>
                                        <div className="relative">
                                            <Phone size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                            <input
                                                type="tel"
                                                inputMode="numeric"
                                                maxLength={10}
                                                value={formData.receiverMobile}
                                                onChange={(e) => setFormData({ ...formData, receiverMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                                                placeholder={t('Receiver Mobile')}
                                                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-red-500 outline-none"
                                                required
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="relative">
                                    <MapPin size={15} className="absolute left-3 top-3 text-red-600" />
                                    <textarea
                                        rows={2}
                                        value={formData.dropAddress}
                                        onChange={(e) => setFormData({ ...formData, dropAddress: e.target.value })}
                                        onFocus={() => setActivePinMode('drop')}
                                        placeholder={isRideMode ? t('Drop Address (or tap map to pin Drop)') : t('Receiver Address (or tap map to pin Drop)')}
                                        className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-red-500 outline-none resize-none"
                                        required
                                    />
                                </div>
                            </div>

                            {/* Optional notes */}
                            <input
                                type="text"
                                value={formData.notes}
                                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                                placeholder={isRideMode ? t('Landmark / Ride note (optional)') : t('Item / package note (optional)')}
                                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none"
                            />

                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="w-full py-3.5 rounded-2xl bg-[#2E5A2E] hover:bg-[#1a3d1a] text-white font-bold text-sm sm:text-base shadow-md active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                            >
                                {isSubmitting ? (
                                    <>
                                        <Loader2 size={18} className="animate-spin" />
                                        <span>{t('Submitting Booking...')}</span>
                                    </>
                                ) : (
                                    <>
                                        <Navigation size={18} />
                                        <span>{t('Confirm')} {t(selectedOption.title)}</span>
                                    </>
                                )}
                            </button>
                        </form>
                    </div>
                </div>
            </div>
        );
    }

    // 4 Image Cards View (2 per row)
    return (
        <div className="min-h-screen bg-[#E8EAEF] dark:bg-gray-900 pb-16 transition-colors duration-200">
            {/* Header matching Profile/Orders */}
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
                        {PORTER_OPTIONS.map((option) => {
                            const IconComp = option.icon;
                            return (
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
                                        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-white/90 dark:bg-gray-900/90 text-[10px] font-extrabold text-[#2E5A2E] dark:text-[#CBF9B2] shadow-xs flex items-center gap-1">
                                            <IconComp size={11} />
                                            {t(option.badgeText)}
                                        </span>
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
                            );
                        })}
                    </div>
                </div>

                {/* Recent Porter Requests */}
                {(loadingHistory || myRequests.length > 0) && (
                    <div>
                        <h2 className="text-sm font-extrabold text-gray-800 dark:text-gray-200 mb-2.5 px-0.5 flex items-center gap-1.5">
                            <Clock size={14} className="text-[#2E5A2E] dark:text-[#CBF9B2]" />
                            {t('My Recent Bookings')}
                        </h2>
                        {loadingHistory ? (
                            <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 flex justify-center">
                                <Loader2 size={20} className="animate-spin text-[#2E5A2E]" />
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {myRequests.map((reqItem) => {
                                    const isRide = reqItem.serviceType === 'book_ride';
                                    return (
                                        <div
                                            key={reqItem._id}
                                            className="bg-white dark:bg-gray-800 rounded-2xl p-3.5 border border-gray-100 dark:border-gray-700 shadow-xs space-y-2"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-extrabold text-gray-900 dark:text-white">
                                                    {t(reqItem.serviceLabel)}
                                                </span>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    reqItem.status === 'Completed'
                                                        ? 'bg-emerald-100 text-emerald-700'
                                                        : reqItem.status === 'Cancelled'
                                                            ? 'bg-red-100 text-red-700'
                                                            : 'bg-amber-100 text-amber-800'
                                                }`}>
                                                    {t(reqItem.status || 'Pending')}
                                                </span>
                                            </div>
                                            <div className="text-xs text-gray-600 dark:text-gray-300 space-y-1">
                                                <p className="truncate"><span className="font-bold text-emerald-600">{t('From')}:</span> {reqItem.pickupAddress}</p>
                                                <p className="truncate"><span className="font-bold text-red-600">{t('To')}:</span> {reqItem.dropAddress}</p>
                                                {!isRide && reqItem.receiverName && (
                                                    <p className="text-[11px] text-gray-400">
                                                        {t('Receiver')}: {reqItem.receiverName} ({reqItem.receiverMobile})
                                                    </p>
                                                )}
                                            </div>
                                            {(reqItem.pickupMapUrl || reqItem.dropMapUrl) && (
                                                <div className="flex items-center gap-3 pt-1 text-[11px] font-bold">
                                                    {reqItem.pickupMapUrl && (
                                                        <button
                                                            type="button"
                                                            onClick={() => openExternalLink(reqItem.pickupMapUrl)}
                                                            className="text-emerald-600 flex items-center gap-1 hover:underline"
                                                        >
                                                            <ExternalLink size={11} /> {t('Pickup Pin')}
                                                        </button>
                                                    )}
                                                    {reqItem.dropMapUrl && (
                                                        <button
                                                            type="button"
                                                            onClick={() => openExternalLink(reqItem.dropMapUrl)}
                                                            className="text-red-600 flex items-center gap-1 hover:underline"
                                                        >
                                                            <ExternalLink size={11} /> {t('Drop Pin')}
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default Porter;
