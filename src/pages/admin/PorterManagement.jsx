import React, { useState } from 'react';
import { Truck, MapPin, Phone, Trash2, ExternalLink, RefreshCw, CheckCircle, Navigation, User } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { openExternalLink } from '../../utils/linkHelper';
import { formatOrderDateTime } from '../../utils/dateUtils';
import { usePorterRequests, useUpdatePorterStatus, useDeletePorterRequest } from '../../hooks/queries/usePorterRequests';

const PorterManagement = () => {
    const { t } = useLanguage();
    const { data: rawRequests = [], isLoading, refetch, isFetching } = usePorterRequests();
    const { mutateAsync: updatePorterStatus } = useUpdatePorterStatus();
    const { mutateAsync: deletePorterRequest } = useDeletePorterRequest();
    const [updatingId, setUpdatingId] = useState(null);

    const requests = Array.isArray(rawRequests) ? rawRequests : (rawRequests?.data || []);

    const handleStatusChange = async (id, status) => {
        setUpdatingId(id);
        try {
            await updatePorterStatus({ id, status });
        } catch {
            alert(t('Failed to update status'));
        } finally {
            setUpdatingId(null);
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm(t('Are you sure you want to delete this Parcel & Ride booking?'))) return;
        try {
            await deletePorterRequest(id);
        } catch {
            alert(t('Failed to delete Parcel & Ride booking'));
        }
    };

    const handleDeleteAll = async () => {
        if (requests.length === 0) return;
        if (!window.confirm(t('Are you sure you want to delete ALL Parcel & Ride bookings? This action cannot be undone.'))) return;
        try {
            await Promise.all(requests.map(r => deletePorterRequest(r._id || r.id)));
            alert(t('All Parcel & Ride bookings deleted successfully!'));
        } catch {
            alert(t('Failed to delete some bookings.'));
        }
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#2E5A2E]"></div>
            </div>
        );
    }

    const pendingRequests = requests.filter(r => !r.status || r.status === 'Pending');
    const activeRequests = requests.filter(r => r.status === 'Confirmed' || r.status === 'In Progress');
    const completedRequests = requests.filter(r => r.status === 'Completed');
    const cancelledRequests = requests.filter(r => r.status === 'Cancelled');

    const getStatusSelectStyle = (status) => {
        switch (status) {
            case 'Completed':
                return 'border-green-100 bg-green-50 text-green-700 dark:bg-green-900/30 dark:border-green-800 dark:text-green-300';
            case 'In Progress':
            case 'Confirmed':
                return 'border-[#CBF9B2] bg-[#E8F5E9] text-[#2E5A2E] dark:bg-emerald-900/30 dark:border-emerald-800 dark:text-[#CBF9B2]';
            case 'Cancelled':
                return 'border-gray-200 bg-gray-100 text-gray-500 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300';
            default:
                return 'border-amber-100 bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:border-amber-800 dark:text-amber-300';
        }
    };

    const renderGroup = (items, title, titleColorClass) => {
        if (items.length === 0) return null;

        return (
            <div key={title} className="mb-8">
                <h3 className={`text-lg font-semibold mb-4 ${titleColorClass}`}>
                    {t(title)} ({items.length})
                </h3>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {items.map(item => {
                        const id = item._id || item.id;
                        const shortId = String(id || '').slice(-6).toUpperCase();
                        const status = item.status || 'Pending';
                        const isRide = item.serviceType === 'book_ride';
                        const charge = item.deliveryCharge ?? 20;

                        return (
                            <div
                                key={id}
                                className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4 flex flex-col justify-between gap-3.5"
                            >
                                {/* Top Header: ID, Service, Time & Price */}
                                <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100 dark:border-gray-700">
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-xs font-mono font-bold text-[#2E5A2E] dark:text-[#7CA90E]">
                                                #{shortId}
                                            </span>
                                            <span className="inline-block px-2.5 py-0.5 rounded-lg bg-[#CBF9B2]/60 text-[#2E5A2E] dark:bg-[#CBF9B2]/20 dark:text-[#CBF9B2] text-xs font-extrabold">
                                                {t(item.serviceLabel || item.serviceType)}
                                            </span>
                                            {item.distanceKm != null && (
                                                <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                                                    {item.distanceKm} km
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                            {formatOrderDateTime(item.createdAt)}
                                        </div>
                                    </div>

                                    <div className="text-right shrink-0">
                                        <div className="text-xl font-black text-gray-900 dark:text-white leading-none">
                                            ₹{charge}
                                        </div>
                                        <span className="text-[10px] text-gray-400 font-medium">
                                            {t('COD')}
                                        </span>
                                    </div>
                                </div>

                                {/* Pickup & Drop Route Details */}
                                <div className="flex gap-3">
                                    <div className="flex flex-col items-center pt-1.5 shrink-0">
                                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-950" />
                                        <div className="w-[2px] flex-1 bg-gray-200 dark:bg-gray-700 my-1 min-h-[36px]" />
                                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-950" />
                                    </div>

                                    <div className="flex-1 min-w-0 space-y-3">
                                        {/* Pickup / Sender */}
                                        <div>
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                                                    {isRide ? t('Customer / Pickup') : t('Sender / Pickup')}
                                                </span>
                                                <a
                                                    href={`tel:${item.senderMobile}`}
                                                    className="inline-flex items-center gap-1 text-xs font-bold text-[#2E5A2E] dark:text-[#CBF9B2] hover:underline"
                                                >
                                                    <Phone size={11} />
                                                    {item.senderMobile}
                                                </a>
                                            </div>
                                            <div className="text-sm font-bold text-gray-900 dark:text-white">
                                                {item.senderName}
                                            </div>
                                            <div className="text-xs text-gray-600 dark:text-gray-300 leading-snug break-words">
                                                {item.pickupAddress}
                                            </div>
                                            {item.pickupMapUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => openExternalLink(item.pickupMapUrl)}
                                                    className="inline-flex items-center gap-1 text-xs font-bold text-[#2E5A2E] dark:text-[#CBF9B2] hover:underline mt-1 cursor-pointer"
                                                >
                                                    <MapPin size={12} />
                                                    {t('Open Pickup Pin')}
                                                    <ExternalLink size={10} />
                                                </button>
                                            )}
                                        </div>

                                        {/* Drop / Receiver */}
                                        <div>
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-[11px] font-bold text-red-600 dark:text-red-400 uppercase tracking-wider">
                                                    {isRide ? t('Drop') : t('Receiver / Drop')}
                                                </span>
                                                {!isRide && item.receiverMobile && (
                                                    <a
                                                        href={`tel:${item.receiverMobile}`}
                                                        className="inline-flex items-center gap-1 text-xs font-bold text-red-600 dark:text-red-400 hover:underline"
                                                    >
                                                        <Phone size={11} />
                                                        {item.receiverMobile}
                                                    </a>
                                                )}
                                            </div>
                                            {!isRide && item.receiverName && (
                                                <div className="text-sm font-bold text-gray-900 dark:text-white">
                                                    {item.receiverName}
                                                </div>
                                            )}
                                            <div className="text-xs text-gray-600 dark:text-gray-300 leading-snug break-words">
                                                {item.dropAddress}
                                            </div>
                                            {item.dropMapUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => openExternalLink(item.dropMapUrl)}
                                                    className="inline-flex items-center gap-1 text-xs font-bold text-red-600 dark:text-red-400 hover:underline mt-1 cursor-pointer"
                                                >
                                                    <MapPin size={12} />
                                                    {t('Open Drop Pin')}
                                                    <ExternalLink size={10} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {item.notes && (
                                    <p className="text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/40 rounded-lg px-2.5 py-1.5 italic">
                                        {item.notes}
                                    </p>
                                )}

                                {item.deliveredBy?.name && (
                                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#2E5A2E] dark:text-[#CBF9B2] bg-[#E8F5E9] dark:bg-emerald-900/30 px-2.5 py-1 rounded-lg w-fit">
                                        <User size={11} />
                                        <span>{t('Partner')}: {item.deliveredBy.name}</span>
                                    </div>
                                )}

                                {/* Footer: Quick Actions + Status Select + Delete */}
                                <div className="pt-3 border-t border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <select
                                            value={status}
                                            disabled={updatingId === id}
                                            onChange={(e) => handleStatusChange(id, e.target.value)}
                                            className={`px-3 py-1.5 rounded-lg border-2 text-xs font-bold transition-colors outline-none ${getStatusSelectStyle(status)}`}
                                        >
                                            <option value="Pending">{t('Pending')}</option>
                                            <option value="Confirmed">{t('Confirmed')}</option>
                                            <option value="In Progress">{t('In Progress')}</option>
                                            <option value="Completed">{t('Completed')}</option>
                                            <option value="Cancelled">{t('Cancelled')}</option>
                                        </select>

                                        {status === 'Pending' && (
                                            <button
                                                type="button"
                                                disabled={updatingId === id}
                                                onClick={() => handleStatusChange(id, 'In Progress')}
                                                className="px-3 py-1.5 rounded-lg bg-[#2E5A2E] hover:bg-[#234623] text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                            >
                                                <Navigation size={12} />
                                                {t('Accept')}
                                            </button>
                                        )}

                                        {(status === 'In Progress' || status === 'Confirmed') && (
                                            <button
                                                type="button"
                                                disabled={updatingId === id}
                                                onClick={() => handleStatusChange(id, 'Completed')}
                                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                            >
                                                <CheckCircle size={12} />
                                                {t('Trip End')}
                                            </button>
                                        )}
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => handleDelete(id)}
                                        className="p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors cursor-pointer"
                                        title={t('Delete')}
                                    >
                                        <Trash2 size={17} />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    };

    return (
        <div className="max-w-6xl">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <Truck className="text-[#2E5A2E] dark:text-[#CBF9B2]" />
                    {t('Parcel & Ride Requests')}
                </h2>
                <div className="flex items-center gap-2">
                    {requests.length > 0 && (
                        <button
                            type="button"
                            onClick={handleDeleteAll}
                            className="px-3 py-2 sm:px-4 bg-red-600 text-white rounded-xl hover:bg-red-700 transition-colors flex items-center gap-1.5 font-medium shadow-sm active:scale-95 cursor-pointer text-xs sm:text-sm"
                            title={t('Delete All Parcel & Ride Bookings')}
                        >
                            <Trash2 size={16} />
                            <span>{t('Delete All')}</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => refetch()}
                        className={`p-2 rounded-full hover:bg-[#E8F5E9] transition-colors text-[#2E5A2E] dark:text-[#7CA90E] ${isFetching ? 'animate-spin' : ''}`}
                        title={t('Refresh Parcel & Ride Requests')}
                    >
                        <RefreshCw size={22} />
                    </button>
                </div>
            </div>

            {renderGroup(pendingRequests, 'Pending Requests', 'text-amber-700 dark:text-amber-400')}
            {renderGroup(activeRequests, 'In Progress Trips', 'text-[#2E5A2E] dark:text-[#7CA90E]')}
            {renderGroup(completedRequests, 'Completed Trips', 'text-green-700 dark:text-green-400')}
            {renderGroup(cancelledRequests, 'Cancelled Requests', 'text-gray-500 dark:text-gray-400')}

            {requests.length === 0 && (
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-12 text-center">
                    <Truck size={40} className="mx-auto text-gray-300 dark:text-gray-600 mb-3" />
                    <p className="text-gray-500 dark:text-gray-400">{t('No Parcel & Ride bookings yet')}</p>
                </div>
            )}
        </div>
    );
};

export default PorterManagement;
