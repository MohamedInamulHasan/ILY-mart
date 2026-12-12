import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ArrowLeft,
    CheckCircle2,
    Loader2,
    Clock,
    ExternalLink
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { apiService } from '../utils/api';
import { safeNavigateBack, registerModalBackHandler } from '../utils/useBackButton';
import { openExternalLink } from '../utils/linkHelper';
import PorterMap, { calculateHaversineKm } from '../components/PorterMap';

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

const Porter = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { t } = useLanguage();

    const [selectedOption, setSelectedOption] = useState(null);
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

    const [formError, setFormError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submittedBooking, setSubmittedBooking] = useState(null);
    const [myRequests, setMyRequests] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);

    const fetchMyPorterHistory = useCallback(async () => {
        if (!localStorage.getItem('authToken')) return;
        setLoadingHistory(true);
        try {
            const res = await apiService.porter.getMy();
            if (res?.success && Array.isArray(res.data)) {
                setMyRequests(res.data);
            }
        } catch {
            // Ignore when unauthenticated
        } finally {
            setLoadingHistory(false);
        }
    }, []);

    useEffect(() => {
        fetchMyPorterHistory();
    }, [fetchMyPorterHistory]);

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
        setPickupCoords(null);
        setDropCoords(null);
        setRoadDistanceKm(null);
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

    // Pin rule:
    // - If Pickup is not set yet, add Pickup pin.
    // - Only after Pickup is picked, clicking on the map selects Drop pin.
    // - Does NOT overwrite or alter user-entered addresses.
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
            setFormError(t('Please enter pickup address'));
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
            setFormError(isRideMode ? t('Please enter drop address') : t('Please enter receiver address'));
            return;
        }

        const distanceKm = roadDistanceKm != null ? roadDistanceKm : calculateHaversineKm(pickupCoords, dropCoords);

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
                            <span className="font-bold text-gray-900 dark:text-white uppercase tracking-wider text-[10px]">
                                {submittedBooking.serviceType === 'book_ride' ? t('Pickup') : t('Sender / Pickup')}
                            </span>
                            <p className="font-bold text-gray-900 dark:text-white mt-0.5">{submittedBooking.senderName} ({submittedBooking.senderMobile})</p>
                            <p className="text-gray-600 dark:text-gray-300">{submittedBooking.pickupAddress}</p>
                        </div>

                        <div className="border-t border-gray-200/70 dark:border-gray-700 pt-2">
                            <span className="font-bold text-gray-900 dark:text-white uppercase tracking-wider text-[10px]">
                                {submittedBooking.serviceType === 'book_ride' ? t('Drop') : t('Receiver / Drop')}
                            </span>
                            {submittedBooking.serviceType !== 'book_ride' && (
                                <p className="font-bold text-gray-900 dark:text-white mt-0.5">{submittedBooking.receiverName} ({submittedBooking.receiverMobile})</p>
                            )}
                            <p className="text-gray-600 dark:text-gray-300">{submittedBooking.dropAddress}</p>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2.5 pt-1">
                        <button
                            type="button"
                            onClick={() => handleSendWhatsApp(submittedBooking)}
                            className="w-full py-3.5 rounded-full bg-[#25D366] text-white font-bold text-sm shadow-sm hover:opacity-95 active:scale-[0.98] transition-all"
                        >
                            {t('Send Booking on WhatsApp')}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setSubmittedBooking(null);
                                setSelectedOption(null);
                            }}
                            className="w-full py-3.5 rounded-full bg-black text-white font-bold text-sm shadow-sm hover:bg-gray-900 active:scale-[0.98] transition-all"
                        >
                            {t('Back to Porter')}
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    // Half Page Map + Half Page Form (My Address Page Design)
    if (selectedOption) {
        return (
            <div className="h-[100dvh] w-full flex flex-col bg-[#E8EAEF] dark:bg-gray-900 overflow-hidden">
                {/* Half Page Map */}
                <PorterMap
                    pickupCoords={pickupCoords}
                    dropCoords={dropCoords}
                    onMapClick={handleMapClick}
                    onRemovePin={handleRemovePin}
                    onPinDrag={handlePinDrag}
                    onDistanceChange={setRoadDistanceKm}
                    onBack={() => {
                        setSelectedOption(null);
                        setFormError('');
                    }}
                />

                {/* Half Page Form Styled Like My Address Page */}
                <div className="flex-1 overflow-y-auto rounded-t-3xl -mt-5 relative z-[500] bg-[#E8EAEF] dark:bg-gray-900 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] px-3.5 sm:px-4 pt-3 pb-10">
                    <div className="max-w-xl mx-auto">
                        <div className="w-10 h-1 bg-gray-300 dark:bg-gray-700 rounded-full mx-auto mb-3.5" />

                        <form onSubmit={handleSubmitBooking} className="space-y-3.5 sm:space-y-4">
                            {formError && (
                                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-900/30 border border-red-100 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
                                    {formError}
                                </div>
                            )}

                            {/* Sender / Rider Card (Matches EditAddress white rounded-2xl card) */}
                            <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-gray-700 space-y-4">
                                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                                    {isRideMode ? t('Book a Ride') : t('Sender Details')}
                                </h3>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                        {isRideMode ? t('Name') : t('Name')}
                                    </label>
                                    <input
                                        type="text"
                                        value={formData.senderName}
                                        onChange={(e) => setFormData({ ...formData, senderName: e.target.value })}
                                        placeholder={t('Enter full name')}
                                        className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm shadow-none"
                                        required
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                        {t('Mobile Number')}
                                    </label>
                                    <input
                                        type="tel"
                                        inputMode="numeric"
                                        maxLength={10}
                                        value={formData.senderMobile}
                                        onChange={(e) => setFormData({ ...formData, senderMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                                        placeholder={t('Enter 10-digit mobile number')}
                                        className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm shadow-none"
                                        required
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                        {isRideMode ? t('Pickup Address') : t('Address')}
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={formData.pickupAddress}
                                        onChange={(e) => setFormData({ ...formData, pickupAddress: e.target.value })}
                                        placeholder={t('House no, Flat, Street name, Landmark')}
                                        className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm resize-none shadow-none"
                                        required
                                    />
                                </div>

                                {isRideMode && (
                                    <div>
                                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                            {t('Drop Address')}
                                        </label>
                                        <textarea
                                            rows={2}
                                            value={formData.dropAddress}
                                            onChange={(e) => setFormData({ ...formData, dropAddress: e.target.value })}
                                            placeholder={t('Enter drop location address')}
                                            className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm resize-none shadow-none"
                                            required
                                        />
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
                                            type="text"
                                            value={formData.receiverName}
                                            onChange={(e) => setFormData({ ...formData, receiverName: e.target.value })}
                                            placeholder={t('Enter receiver name')}
                                            className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm shadow-none"
                                            required
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                            {t('Receiver Mobile')}
                                        </label>
                                        <input
                                            type="tel"
                                            inputMode="numeric"
                                            maxLength={10}
                                            value={formData.receiverMobile}
                                            onChange={(e) => setFormData({ ...formData, receiverMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                                            placeholder={t('Enter 10-digit receiver mobile')}
                                            className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm shadow-none"
                                            required
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                            {t('Receiver Address')}
                                        </label>
                                        <textarea
                                            rows={2}
                                            value={formData.dropAddress}
                                            onChange={(e) => setFormData({ ...formData, dropAddress: e.target.value })}
                                            placeholder={t('House no, Flat, Street name, Landmark')}
                                            className="w-full px-4 py-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white rounded-xl focus:ring-0 focus:border-[#2E5A2E] outline-none transition-all text-sm resize-none shadow-none"
                                            required
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Confirm Button Matching My Address Design */}
                            <div className="pt-1">
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="w-full bg-black text-white py-3.5 sm:py-4 rounded-full font-bold text-sm sm:text-base active:scale-[0.98] transition-all shadow-sm hover:bg-gray-900 disabled:opacity-60 flex items-center justify-center gap-2"
                                >
                                    {isSubmitting ? (
                                        <>
                                            <Loader2 size={18} className="animate-spin" />
                                            <span>{t('Submitting...')}</span>
                                        </>
                                    ) : (
                                        <span>{t('Confirm')} {t(selectedOption.title)}</span>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>
        );
    }

    // 4 Image Cards View (2 per row) - No Fast/Same Day/Instant/Express Tags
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
                                                <p className="truncate"><span className="font-bold text-gray-900 dark:text-white">{t('From')}:</span> {reqItem.pickupAddress}</p>
                                                <p className="truncate"><span className="font-bold text-gray-900 dark:text-white">{t('To')}:</span> {reqItem.dropAddress}</p>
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
                                                            className="text-gray-800 dark:text-gray-200 flex items-center gap-1 hover:underline"
                                                        >
                                                            <ExternalLink size={11} /> {t('Pickup Pin')}
                                                        </button>
                                                    )}
                                                    {reqItem.dropMapUrl && (
                                                        <button
                                                            type="button"
                                                            onClick={() => openExternalLink(reqItem.dropMapUrl)}
                                                            className="text-gray-800 dark:text-gray-200 flex items-center gap-1 hover:underline"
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
