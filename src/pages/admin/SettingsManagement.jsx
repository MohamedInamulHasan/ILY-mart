import { useState, useEffect, useMemo, useCallback } from 'react';
import { Save, Eye, CheckCircle, AlertCircle, Wrench, Clock, Check, Bell, Send, RefreshCw } from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useLanguage } from '../../context/LanguageContext';
import { formatHalfHourRange } from '../../utils/storeHelpers';
import { apiService } from '../../utils/api';
import MaintenanceScreen from '../../components/MaintenanceScreen';

const SettingsManagement = () => {
    const {
        settings,
        updateMaintenanceMode,
        updateMaintenanceMessage,
        updateGlobalDeliverySettings
    } = useData();
    const { t } = useLanguage();

    const [loadingMode, setLoadingMode] = useState(false);
    const [savingMaintenance, setSavingMaintenance] = useState(false);
    const [savingTiming, setSavingTiming] = useState(false);
    const [message, setMessage] = useState({ type: '', text: '' });

    const [maintenanceMode, setMaintenanceMode] = useState(false);
    const [maintenanceMessage, setMaintenanceMessage] = useState('');
    const [hasInitialized, setHasInitialized] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const [isTimingDirty, setIsTimingDirty] = useState(false);
    const [showPreviewModal, setShowPreviewModal] = useState(false);

    // Push Broadcast Reminder State
    const [pushStats, setPushStats] = useState({ totalTokens: 0, updatedTokens: 0, oldTokens: 0, firebaseReady: true });
    const [loadingPushStats, setLoadingPushStats] = useState(false);
    const [sendingPush, setSendingPush] = useState(false);
    const [pushTitle, setPushTitle] = useState('Update Available – ILY mart');
    const [pushBody, setPushBody] = useState('Please open Google Play Store and update ILY mart app to continue ordering.');
    const [pushTarget, setPushTarget] = useState('old_only');
    const [pushResult, setPushResult] = useState(null);

    const loadPushStats = useCallback(async () => {
        setLoadingPushStats(true);
        try {
            const res = await apiService.admin.getPushBroadcastStats();
            if (res?.data?.data) {
                setPushStats(res.data.data);
            }
        } catch (err) {
            console.warn('Could not load push stats:', err?.message || err);
        } finally {
            setLoadingPushStats(false);
        }
    }, []);

    useEffect(() => {
        loadPushStats();
    }, [loadPushStats]);

    const handleSendPushBroadcast = async () => {
        if (!pushTitle.trim() || !pushBody.trim()) {
            setMessage({ type: 'error', text: t('Please enter both notification title and message.') });
            return;
        }
        setSendingPush(true);
        setPushResult(null);
        try {
            const res = await apiService.admin.sendPushBroadcast({
                title: pushTitle.trim(),
                body: pushBody.trim(),
                target: pushTarget
            });
            const result = res?.data?.data || {};
            setPushResult(result);
            setMessage({
                type: 'success',
                text: `Notification sent to ${result.successCount || 0} device(s)${result.skippedUpdatedCount ? ` (${result.skippedUpdatedCount} already on new app skipped)` : ''}.`
            });
            loadPushStats();
        } catch (error) {
            const errText = error?.response?.data?.message || error?.message || t('Failed to send push notification.');
            setMessage({ type: 'error', text: errText });
        } finally {
            setSendingPush(false);
            setTimeout(() => setMessage({ type: '', text: '' }), 5000);
        }
    };

    const allTimeSlots = useMemo(() => {
        const slots = [];
        for (let i = 0; i < 24; i++) {
            for (let j = 0; j < 60; j += 30) {
                const hour = i.toString().padStart(2, '0');
                const minute = j.toString().padStart(2, '0');
                const id = `${hour}:${minute}`;
                slots.push({ id, label: formatHalfHourRange(id), hour: i });
            }
        }
        return slots;
    }, []);

    const [allowedSlots, setAllowedSlots] = useState(() => allTimeSlots.map(s => s.id));

    useEffect(() => {
        if (settings && Object.keys(settings).length > 0) {
            if (!hasInitialized) {
                if (settings.maintenanceMode !== undefined) {
                    setMaintenanceMode(settings.maintenanceMode);
                }
                if (settings.maintenanceMessage !== undefined) {
                    setMaintenanceMessage(settings.maintenanceMessage);
                }
                if (Array.isArray(settings.globalDeliveryTimes) && settings.globalDeliveryTimes.length > 0) {
                    setAllowedSlots(settings.globalDeliveryTimes.filter(s => s !== '__NONE__'));
                } else {
                    setAllowedSlots(allTimeSlots.map(s => s.id));
                }
                setHasInitialized(true);
            } else {
                if (!isDirty) {
                    if (settings.maintenanceMode !== undefined) {
                        setMaintenanceMode(settings.maintenanceMode);
                    }
                    if (settings.maintenanceMessage !== undefined) {
                        setMaintenanceMessage(settings.maintenanceMessage);
                    }
                }
                if (!isTimingDirty && Array.isArray(settings.globalDeliveryTimes)) {
                    if (settings.globalDeliveryTimes.length > 0) {
                        setAllowedSlots(settings.globalDeliveryTimes.filter(s => s !== '__NONE__'));
                    } else {
                        setAllowedSlots(allTimeSlots.map(s => s.id));
                    }
                }
            }
        }
    }, [settings, hasInitialized, isDirty, isTimingDirty, allTimeSlots]);

    // Toggle Maintenance On/Off
    const toggleMaintenanceMode = async () => {
        setLoadingMode(true);
        try {
            const newState = !maintenanceMode;
            await Promise.all([
                updateMaintenanceMode(newState),
                updateMaintenanceMessage(maintenanceMessage)
            ]);
            setMaintenanceMode(newState);
            setIsDirty(false);
            setMessage({
                type: 'success',
                text: newState
                    ? t('Maintenance mode is now active (Store Closed).')
                    : t('Store is now open and taking orders!')
            });
        } catch (error) {
            console.error('Error toggling maintenance mode:', error);
            const errText = error?.response?.data?.message || error?.message || t('Failed to update maintenance status.');
            setMessage({ type: 'error', text: errText });
        } finally {
            setLoadingMode(false);
            setTimeout(() => setMessage({ type: '', text: '' }), 4000);
        }
    };

    // Save Maintenance Message & Mode
    const handleSaveMaintenance = async () => {
        setSavingMaintenance(true);
        try {
            await Promise.all([
                updateMaintenanceMode(maintenanceMode),
                updateMaintenanceMessage(maintenanceMessage)
            ]);
            setIsDirty(false);
            setMessage({ type: 'success', text: t('Maintenance settings saved successfully!') });
        } catch (error) {
            console.error('Error saving maintenance message:', error);
            const errText = error?.response?.data?.message || error?.message || t('Failed to save maintenance settings.');
            setMessage({ type: 'error', text: errText });
        } finally {
            setSavingMaintenance(false);
            setTimeout(() => setMessage({ type: '', text: '' }), 4000);
        }
    };

    const toggleTimingSlot = (slotId) => {
        setIsTimingDirty(true);
        setAllowedSlots(prev =>
            prev.includes(slotId)
                ? prev.filter(id => id !== slotId)
                : [...prev, slotId].sort()
        );
    };

    const handleTimingPreset = (preset) => {
        setIsTimingDirty(true);
        if (preset === 'all') {
            setAllowedSlots(allTimeSlots.map(s => s.id));
        } else if (preset === 'clear') {
            setAllowedSlots([]);
        } else if (preset === 'working') {
            setAllowedSlots(allTimeSlots.filter(s => s.hour >= 9 && s.hour < 21).map(s => s.id));
        }
    };

    const handleSaveTiming = async () => {
        setSavingTiming(true);
        try {
            const payload = allowedSlots.length > 0 ? allowedSlots : ['__NONE__'];
            await updateGlobalDeliverySettings(payload);
            setIsTimingDirty(false);
            setMessage({ type: 'success', text: t('Global delivery timing settings saved!') });
        } catch (error) {
            console.error('Error saving timing settings:', error);
            const errText = error?.response?.data?.message || error?.message || t('Failed to save timing settings.');
            setMessage({ type: 'error', text: errText });
        } finally {
            setSavingTiming(false);
            setTimeout(() => setMessage({ type: '', text: '' }), 4000);
        }
    };

    return (
        <div className="max-w-3xl mx-auto space-y-6 pb-12">
            {/* Header */}
            <div>
                <h2 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white">{t('Settings')}</h2>
                <p className="text-xs sm:text-sm text-gray-400 mt-0.5">{t('Manage store maintenance status and platform operations')}</p>
            </div>

            {/* Notification Toast */}
            {message.text && (
                <div className={`p-4 rounded-2xl flex items-center gap-2.5 text-sm font-bold ${
                    message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}>
                    {message.type === 'success' ? <CheckCircle size={18} className="shrink-0" /> : <AlertCircle size={18} className="shrink-0" />}
                    <span>{message.text}</span>
                </div>
            )}

            {/* CARD 1: Maintenance Status (Simple Card) */}
            <div className="bg-white dark:bg-gray-800 rounded-3xl p-5 sm:p-6 border border-gray-100 dark:border-gray-700 space-y-5 shadow-sm">
                <div className="flex items-center justify-between gap-4 flex-wrap sm:flex-nowrap">
                    <div className="flex items-center gap-3">
                        <div className={`p-2.5 rounded-2xl ${maintenanceMode ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>
                            <Wrench size={22} />
                        </div>
                        <div>
                            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">{t('Maintenance')}</span>
                            <div className="flex items-center gap-2 mt-0.5">
                                <h3 className="font-bold text-gray-900 dark:text-white text-base sm:text-lg">
                                    {maintenanceMode ? t('Maintenance Active (Closed)') : t('Store Online (Open)')}
                                </h3>
                                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${maintenanceMode ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`} />
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Preview Button */}
                        <button
                            type="button"
                            onClick={() => setShowPreviewModal(true)}
                            className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 transition-colors flex items-center gap-1.5"
                            title={t('Preview customer view')}
                        >
                            <Eye size={16} />
                            <span>{t('Preview')}</span>
                        </button>

                        {/* Toggle Mode Button */}
                        <button
                            type="button"
                            onClick={toggleMaintenanceMode}
                            disabled={loadingMode}
                            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 flex items-center gap-2 shadow-sm ${
                                maintenanceMode
                                    ? 'bg-amber-500 text-white hover:bg-amber-600'
                                    : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                        >
                            {loadingMode && <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                            <span>{maintenanceMode ? t('Turn Online') : t('Turn Maintenance On')}</span>
                        </button>
                    </div>
                </div>

                {/* Input Field and Save Button */}
                <div className="space-y-2">
                    <label className="block text-xs sm:text-sm font-bold text-gray-700 dark:text-gray-300">
                        {t('Maintenance Message')}
                    </label>
                    <div className="flex items-center gap-2.5">
                        <input
                            type="text"
                            value={maintenanceMessage}
                            onChange={(e) => {
                                setIsDirty(true);
                                setMaintenanceMessage(e.target.value);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    handleSaveMaintenance();
                                }
                            }}
                            placeholder={t('e.g., We are closed for updates. Reopening at 5 PM.')}
                            className="flex-1 min-w-0 px-4 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2E5A2E]"
                        />
                        <button
                            type="button"
                            onClick={handleSaveMaintenance}
                            disabled={savingMaintenance}
                            className="px-5 py-3 bg-[#2E5A2E] text-white text-sm font-bold rounded-xl hover:bg-[#1a3d1a] transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0 shadow-sm active:scale-95"
                        >
                            {savingMaintenance ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Save size={16} />}
                            <span>{t('Save')}</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* CARD 2: App Update Reminder (Push Notification Broadcast) */}
            <div className="bg-white dark:bg-gray-800 rounded-3xl p-5 sm:p-6 border border-gray-100 dark:border-gray-700 space-y-5 shadow-sm">
                <div className="flex items-start justify-between gap-4 flex-wrap sm:flex-nowrap">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-300">
                            <Bell size={22} />
                        </div>
                        <div>
                            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">{t('Push Notification')}</span>
                            <h3 className="font-bold text-gray-900 dark:text-white text-base sm:text-lg mt-0.5">
                                {t('Notify Old App Users to Update')}
                            </h3>
                            <p className="text-xs text-gray-500 mt-0.5">
                                {t('Automatically skips phones that have already opened the updated v9.6 app.')}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={loadPushStats}
                        disabled={loadingPushStats}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 transition-colors flex items-center gap-1.5 shrink-0"
                    >
                        <RefreshCw size={14} className={loadingPushStats ? 'animate-spin' : ''} />
                        <span>{t('Refresh Count')}</span>
                    </button>
                </div>

                {/* Token Count Pills */}
                <div className="grid grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40">
                        <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 uppercase">{t('Old App (Pending)')}</div>
                        <div className="text-lg sm:text-xl font-black text-amber-900 dark:text-amber-100 mt-0.5">{pushStats.oldTokens}</div>
                    </div>
                    <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
                        <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase">{t('Updated (v9.6+)')}</div>
                        <div className="text-lg sm:text-xl font-black text-emerald-900 dark:text-emerald-100 mt-0.5">{pushStats.updatedTokens}</div>
                    </div>
                    <div className="p-3 rounded-2xl bg-gray-50 dark:bg-gray-700/60 border border-gray-200 dark:border-gray-600">
                        <div className="text-[11px] font-bold text-gray-500 dark:text-gray-300 uppercase">{t('Total Saved')}</div>
                        <div className="text-lg sm:text-xl font-black text-gray-900 dark:text-white mt-0.5">{pushStats.totalTokens}</div>
                    </div>
                </div>

                {/* Target Audience Toggle */}
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setPushTarget('old_only')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
                            pushTarget === 'old_only'
                                ? 'bg-[#2E5A2E] text-white border-[#2E5A2E]'
                                : 'bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600'
                        }`}
                    >
                        {t('Old App Only')} ({pushStats.oldTokens})
                    </button>
                    <button
                        type="button"
                        onClick={() => setPushTarget('all')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
                            pushTarget === 'all'
                                ? 'bg-[#2E5A2E] text-white border-[#2E5A2E]'
                                : 'bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600'
                        }`}
                    >
                        {t('All App Users')} ({pushStats.totalTokens})
                    </button>
                </div>

                {/* Title & Body Inputs */}
                <div className="space-y-3">
                    <div>
                        <label className="block text-xs sm:text-sm font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                            {t('Notification Title')}
                        </label>
                        <input
                            type="text"
                            value={pushTitle}
                            onChange={(e) => setPushTitle(e.target.value)}
                            placeholder="Update Available – ILY mart"
                            className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2E5A2E]"
                        />
                    </div>
                    <div>
                        <label className="block text-xs sm:text-sm font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                            {t('Notification Message')}
                        </label>
                        <textarea
                            rows={2}
                            value={pushBody}
                            onChange={(e) => setPushBody(e.target.value)}
                            placeholder="Please open Google Play Store and update ILY mart app to continue ordering."
                            className="w-full px-4 py-2.5 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2E5A2E]"
                        />
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-gray-500">
                        {pushResult ? (
                            <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                Last send: {pushResult.successCount} delivered, {pushResult.failureCount} failed
                                {pushResult.removedInvalidCount > 0 ? `, ${pushResult.removedInvalidCount} old uninstalled removed` : ''}
                            </span>
                        ) : (
                            <span>{t('Sends immediately to customers’ notification tray.')}</span>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={handleSendPushBroadcast}
                        disabled={sendingPush || !pushStats.firebaseReady}
                        className="px-5 py-3 bg-[#2E5A2E] text-white text-sm font-bold rounded-xl hover:bg-[#1a3d1a] transition-all flex items-center justify-center gap-2 disabled:opacity-50 shrink-0 shadow-sm active:scale-95"
                    >
                        {sendingPush ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Send size={16} />}
                        <span>{sendingPush ? t('Sending...') : t('Send Notification Now')}</span>
                    </button>
                </div>
            </div>

            {/* Global Delivery Timing List */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm overflow-hidden">
                <div className="p-5 sm:p-6 border-b border-gray-100 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="p-2.5 rounded-xl bg-emerald-50 text-[#2E5A2E] dark:bg-emerald-900/30 dark:text-emerald-400">
                            <Clock size={22} />
                        </div>
                        <div>
                            <h3 className="text-base font-black text-gray-900 dark:text-white">{t('Global Delivery Timing List')}</h3>
                            <p className="text-xs text-gray-500 mt-0.5">
                                {t('Only selected time slots will appear in the checkout schedule timing list across all stores')}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => handleTimingPreset('all')}
                            className="px-3 py-1.5 text-xs font-bold bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg transition-colors"
                        >
                            {t('All')}
                        </button>
                        <button
                            type="button"
                            onClick={() => handleTimingPreset('working')}
                            className="px-3 py-1.5 text-xs font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/30 text-[#2E5A2E] dark:text-emerald-300 rounded-lg transition-colors"
                        >
                            9 AM – 9 PM
                        </button>
                        <button
                            type="button"
                            onClick={() => handleTimingPreset('clear')}
                            className="px-3 py-1.5 text-xs font-bold bg-rose-50 hover:bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-300 rounded-lg transition-colors"
                        >
                            {t('Clear')}
                        </button>
                    </div>
                </div>

                <div className="p-5 sm:p-6 space-y-5">
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                        {allTimeSlots.map((slot) => {
                            const isSelected = allowedSlots.includes(slot.id);
                            return (
                                <button
                                    key={slot.id}
                                    type="button"
                                    onClick={() => toggleTimingSlot(slot.id)}
                                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition-all ${
                                        isSelected
                                            ? 'bg-emerald-50 dark:bg-emerald-900/30 border-[#2E5A2E] text-[#2E5A2E] dark:text-emerald-300 shadow-xs'
                                            : 'bg-gray-50 dark:bg-gray-700/50 border-gray-200 dark:border-gray-600 text-gray-400 dark:text-gray-400 hover:border-gray-300'
                                    }`}
                                >
                                    <span className="truncate">{slot.label}</span>
                                    <span className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 ${
                                        isSelected ? 'bg-[#2E5A2E] text-white' : 'bg-gray-200 dark:bg-gray-600'
                                    }`}>
                                        {isSelected && <Check size={11} strokeWidth={3} />}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-gray-100 dark:border-gray-700">
                        <p className="text-xs font-medium text-gray-500">
                            {allowedSlots.length} / {allTimeSlots.length} {t('slots enabled')}
                        </p>
                        <button
                            type="button"
                            onClick={handleSaveTiming}
                            disabled={savingTiming}
                            className="px-5 py-2.5 bg-[#2E5A2E] text-white text-sm font-bold rounded-xl hover:bg-[#1a3d1a] transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0 shadow-sm active:scale-95"
                        >
                            {savingTiming ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Save size={16} />}
                            <span>{t('Save Timing Settings')}</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Maintenance Screen Preview Modal */}
            {showPreviewModal && (
                <MaintenanceScreen
                    isPreview={true}
                    previewMessage={maintenanceMessage}
                    onClose={() => setShowPreviewModal(false)}
                />
            )}
        </div>
    );
};

export default SettingsManagement;
