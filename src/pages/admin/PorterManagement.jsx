import React, { useEffect, useState } from 'react';
import { Truck, MapPin, Phone, Trash2, ExternalLink, RefreshCw } from 'lucide-react';
import { apiService } from '../../utils/api';
import { useLanguage } from '../../context/LanguageContext';
import { openExternalLink } from '../../utils/linkHelper';

const PorterManagement = () => {
    const { t } = useLanguage();
    const [requests, setRequests] = useState([]);
    const [loading, setLoading] = useState(true);

    const loadRequests = async () => {
        setLoading(true);
        try {
            const res = await apiService.porter.getAll();
            if (res?.success && Array.isArray(res.data)) {
                setRequests(res.data);
            }
        } catch (err) {
            console.error('Failed to fetch Porter bookings:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadRequests();
    }, []);

    const handleStatusChange = async (id, status) => {
        try {
            const res = await apiService.porter.updateStatus(id, status);
            if (res?.success) {
                setRequests(prev => prev.map(r => (r._id === id ? { ...r, status } : r)));
            }
        } catch {
            alert(t('Failed to update status'));
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm(t('Are you sure you want to delete this Porter booking?'))) return;
        try {
            await apiService.porter.delete(id);
            setRequests(prev => prev.filter(r => r._id !== id));
        } catch {
            alert(t('Failed to delete Porter booking'));
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#2E5A2E]"></div>
            </div>
        );
    }

    return (
        <div className="max-w-6xl space-y-5">
            <div className="flex items-center justify-between gap-3">
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <Truck className="text-[#2E5A2E]" />
                    {t('Porter Requests')}
                </h2>
                <button
                    type="button"
                    onClick={loadRequests}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5 hover:bg-gray-50"
                >
                    <RefreshCw size={14} />
                    {t('Refresh')}
                </button>
            </div>

            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead className="bg-gray-50 dark:bg-gray-700/50 text-xs font-bold text-gray-500 dark:text-gray-400">
                            <tr>
                                <th className="p-4">{t('Service')}</th>
                                <th className="p-4">{t('Sender / Customer')}</th>
                                <th className="p-4">{t('Pickup & Drop')}</th>
                                <th className="p-4">{t('Receiver')}</th>
                                <th className="p-4">{t('Status')}</th>
                                <th className="p-4">{t('Actions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 dark:divide-gray-700 text-sm">
                            {requests.length === 0 ? (
                                <tr>
                                    <td colSpan="6" className="p-8 text-center text-gray-500 dark:text-gray-400">
                                        {t('No Porter bookings yet')}
                                    </td>
                                </tr>
                            ) : (
                                requests.map(item => (
                                    <tr key={item._id} className="hover:bg-gray-50/70 dark:hover:bg-gray-700/30">
                                        <td className="p-4 align-top">
                                            <span className="inline-block px-2.5 py-1 rounded-lg bg-[#CBF9B2]/60 text-[#2E5A2E] text-xs font-extrabold whitespace-nowrap">
                                                {item.serviceLabel || item.serviceType}
                                            </span>
                                            <div className="text-sm font-black text-gray-900 dark:text-white mt-1.5">
                                                ₹{item.deliveryCharge ?? 20}
                                            </div>
                                            {item.distanceKm != null && (
                                                <div className="text-[11px] font-semibold text-gray-500 mt-0.5">
                                                    {item.distanceKm} km
                                                </div>
                                            )}
                                            <div className="text-[11px] text-gray-400 mt-1 whitespace-nowrap">
                                                {new Date(item.createdAt).toLocaleString()}
                                            </div>
                                        </td>
                                        <td className="p-4 align-top">
                                            <div className="font-bold text-gray-900 dark:text-white">{item.senderName}</div>
                                            <a href={`tel:${item.senderMobile}`} className="text-xs text-[#2E5A2E] dark:text-[#CBF9B2] font-semibold flex items-center gap-1 mt-0.5">
                                                <Phone size={11} /> {item.senderMobile}
                                            </a>
                                            {item.notes && (
                                                <p className="text-xs text-gray-500 mt-1 italic">{item.notes}</p>
                                            )}
                                        </td>
                                        <td className="p-4 align-top space-y-2 max-w-xs">
                                            <div>
                                                <div className="text-[11px] font-bold text-emerald-600 uppercase">{t('Pickup')}</div>
                                                <div className="text-xs text-gray-800 dark:text-gray-200">{item.pickupAddress}</div>
                                                {item.pickupMapUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openExternalLink(item.pickupMapUrl)}
                                                        className="text-[11px] font-bold text-emerald-600 flex items-center gap-1 mt-0.5 hover:underline"
                                                    >
                                                        <MapPin size={11} /> {t('Open Pickup Pin')} <ExternalLink size={10} />
                                                    </button>
                                                )}
                                            </div>
                                            <div>
                                                <div className="text-[11px] font-bold text-red-600 uppercase">{t('Drop')}</div>
                                                <div className="text-xs text-gray-800 dark:text-gray-200">{item.dropAddress}</div>
                                                {item.dropMapUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => openExternalLink(item.dropMapUrl)}
                                                        className="text-[11px] font-bold text-red-600 flex items-center gap-1 mt-0.5 hover:underline"
                                                    >
                                                        <MapPin size={11} /> {t('Open Drop Pin')} <ExternalLink size={10} />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-4 align-top">
                                            {item.serviceType === 'book_ride' ? (
                                                <span className="text-xs text-gray-400">— ({t('Ride')})</span>
                                            ) : (
                                                <div>
                                                    <div className="font-bold text-gray-900 dark:text-white">{item.receiverName}</div>
                                                    <a href={`tel:${item.receiverMobile}`} className="text-xs text-red-600 font-semibold flex items-center gap-1 mt-0.5">
                                                        <Phone size={11} /> {item.receiverMobile}
                                                    </a>
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-4 align-top">
                                            <select
                                                value={item.status || 'Pending'}
                                                onChange={(e) => handleStatusChange(item._id, e.target.value)}
                                                className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-xs font-bold text-gray-800 dark:text-white outline-none"
                                            >
                                                <option value="Pending">{t('Pending')}</option>
                                                <option value="Confirmed">{t('Confirmed')}</option>
                                                <option value="In Progress">{t('In Progress')}</option>
                                                <option value="Completed">{t('Completed')}</option>
                                                <option value="Cancelled">{t('Cancelled')}</option>
                                            </select>
                                        </td>
                                        <td className="p-4 align-top">
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(item._id)}
                                                className="p-2 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                                                title={t('Delete')}
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default PorterManagement;
