import React from 'react';
import { Download, Sparkles, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { useLanguage } from '../context/LanguageContext';
import { APP_VERSION_NAME, DEFAULT_PLAY_STORE_URL } from '../utils/remoteConfig';
import { openExternalLink } from '../utils/linkHelper';

const AppUpdateModal = ({
    config,
    isForced = false,
    onDismiss
}) => {
    const { t } = useLanguage();
    if (!config) return null;

    const title = config.updateTitle || (isForced ? t('Update Required') : t('Update Available'));
    const message = config.updateMessage || t('A new version of ILY mart is available with improvements and important fixes. Please update from Google Play Store.');
    const playStoreUrl = config.playStoreUrl || DEFAULT_PLAY_STORE_URL;
    const latestVersionName = config.latestVersionName || '';

    const handleUpdateNow = () => {
        openExternalLink(playStoreUrl);
    };

    return (
        <div className="fixed inset-0 z-[120001] flex items-center justify-center p-4 select-none transform-gpu overflow-hidden">
            {/* Backdrop */}
            <div
                className="absolute inset-0 bg-black/75 backdrop-blur-xs transition-opacity"
                onClick={!isForced ? onDismiss : undefined}
            />

            {/* Modal Card */}
            <motion.div
                initial={{ scale: 0.9, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 12 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="bg-white dark:bg-gray-800 rounded-3xl sm:rounded-[2rem] shadow-2xl max-w-sm w-full p-6 sm:p-7 relative overflow-hidden text-center border border-gray-100 dark:border-gray-700 z-10"
            >
                {!isForced && typeof onDismiss === 'function' && (
                    <button
                        type="button"
                        onClick={onDismiss}
                        className="absolute top-4 right-4 p-2 rounded-full bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-600 dark:text-gray-300 transition-colors cursor-pointer"
                        aria-label={t('Close')}
                    >
                        <X size={16} />
                    </button>
                )}

                <div className="w-20 h-20 mx-auto mb-4 rounded-3xl bg-[#CBF9B2] flex items-center justify-center shadow-inner relative">
                    <Download size={36} className="text-[#2E5A2E]" strokeWidth={2.3} />
                    <span className="absolute -top-1.5 -right-1.5 w-7 h-7 rounded-full bg-[#2E5A2E] text-white flex items-center justify-center shadow-sm">
                        <Sparkles size={14} />
                    </span>
                </div>

                <h2 className="text-xl font-extrabold text-gray-900 dark:text-white tracking-tight mb-2">
                    {title}
                </h2>

                <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed mb-4">
                    {message}
                </p>

                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-gray-100 dark:bg-gray-700/70 text-[11.5px] font-semibold text-gray-600 dark:text-gray-300 mb-5">
                    <span>v{APP_VERSION_NAME}</span>
                    {latestVersionName && (
                        <>
                            <span>→</span>
                            <span className="text-[#2E5A2E] dark:text-[#CBF9B2] font-bold">v{latestVersionName}</span>
                        </>
                    )}
                </div>

                <div className="flex flex-col gap-2.5">
                    <button
                        type="button"
                        onClick={handleUpdateNow}
                        className="w-full py-3.5 px-5 bg-[#2E5A2E] hover:bg-[#234723] text-white font-bold text-sm rounded-2xl shadow-md active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                        <Download size={18} />
                        <span>{t('Update Now')}</span>
                    </button>

                    {!isForced && typeof onDismiss === 'function' && (
                        <button
                            type="button"
                            onClick={onDismiss}
                            className="w-full py-2.5 px-4 text-xs font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors cursor-pointer"
                        >
                            {t('Later')}
                        </button>
                    )}
                </div>
            </motion.div>
        </div>
    );
};

export default AppUpdateModal;
