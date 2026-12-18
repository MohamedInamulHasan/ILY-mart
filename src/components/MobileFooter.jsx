import { getUserRoles } from '../utils/userHelpers';
import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Link, useLocation } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';

const HomeIcon = ({ isActive, activeColor = 'white', size = 23 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path 
            d="M3.5 10.5C3.5 10.5 3.5 10.5 3.5 10.5V17.5C3.5 19.1569 4.84315 20.5 6.5 20.5H17.5C19.1569 20.5 20.5 19.1569 20.5 17.5V10.5C20.5 10.5 20.5 10.5 20.5 10.5" 
            stroke={isActive ? activeColor : "currentColor"} 
            strokeWidth="1.5" 
            strokeLinecap="round" 
        />
        <path 
            d="M2.5 11.5L10.4571 4.39824C11.3323 3.61528 12.6677 3.61528 13.5429 4.39824L21.5 11.5" 
            stroke={isActive ? activeColor : "currentColor"} 
            strokeWidth="1.5" 
            strokeLinecap="round" 
        />
        <path 
            d="M9.5 20.5V16.5C9.5 15.1193 10.6193 14 12 14C13.3807 14 14.5 15.1193 14.5 16.5V20.5" 
            stroke={isActive ? activeColor : "currentColor"} 
            strokeWidth="1.5" 
            strokeLinecap="round" 
        />
    </svg>
);

const StoreIcon = ({ isActive, activeColor = 'white', size = 23 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path 
            d="M4.5 8.5V16.5C4.5 18.7091 6.29086 20.5 8.5 20.5H15.5C17.7091 20.5 19.5 18.7091 19.5 16.5V8.5C19.5 7.39543 18.6046 6.5 17.5 6.5H6.5C5.39543 6.5 4.5 7.39543 4.5 8.5Z" 
            stroke={isActive ? activeColor : "currentColor"} 
            strokeWidth="1.5" 
        />
        <path 
            d="M8.5 6.5V6C8.5 4.067 10.067 2.5 12 2.5C13.933 2.5 15.5 4.067 15.5 6V6.5" 
            stroke={isActive ? activeColor : "currentColor"} 
            strokeWidth="1.5" 
            strokeLinecap="round" 
        />
        <path 
            d="M8.5 10.5H15.5" 
            stroke={isActive ? activeColor : "currentColor"} 
            strokeWidth="1.5" 
            strokeLinecap="round" 
        />
    </svg>
);

const CartIcon = ({ isActive, activeColor = 'white', size = 23 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path
            d="M3.5 4.5H5.5L7.6 14.2C7.8 15.1 8.6 15.7 9.5 15.7H17.6C18.5 15.7 19.3 15.1 19.5 14.2L20.8 8H6.3"
            stroke={isActive ? activeColor : "currentColor"}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
        <circle
            cx="9.5"
            cy="19"
            r="1.3"
            stroke={isActive ? activeColor : "currentColor"}
            strokeWidth="1.5"
        />
        <circle
            cx="17.5"
            cy="19"
            r="1.3"
            stroke={isActive ? activeColor : "currentColor"}
            strokeWidth="1.5"
        />
    </svg>
);

const ProfileIcon = ({ isActive, activeColor = 'white', size = 23 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle 
            cx="12" 
            cy="8" 
            r="3.5" 
            stroke={isActive ? activeColor : "currentColor"} 
            strokeWidth="1.5" 
        />
        <path 
            d="M5.5 19C5.5 16.5147 8.41015 14.5 12 14.5C15.5899 14.5 18.5 16.5147 18.5 19" 
            stroke={isActive ? activeColor : "currentColor"} 
            strokeWidth="1.5" 
            strokeLinecap="round" 
        />
    </svg>
);

const MobileFooter = () => {
    const location = useLocation();
    const { cartCount, showStoreReminder, setShowStoreReminder } = useCart();
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const activeIconColor = isDark ? '#111827' : 'white';
    const { user } = useAuth();
    const { t } = useLanguage();
    const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

    useEffect(() => {
        const handleResize = () => {
            const isKeyboardActive = window.innerHeight < window.screen.height - 150;
            setIsKeyboardOpen(isKeyboardActive);
        };

        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const isActive = (path) => {
        if (path === '/') return location.pathname === '/' || location.pathname.startsWith('/category/') || location.pathname.startsWith('/main-category');
        return location.pathname.startsWith(path);
    };

    const navItems = [
        { path: '/', icon: HomeIcon, label: 'Home' },
        { path: '/store', icon: StoreIcon, label: 'Store' },
        { path: '/cart', icon: CartIcon, label: 'Cart' },
        { path: '/profile', icon: ProfileIcon, label: 'Profile' },
    ];

    const roles = getUserRoles(user);
    const isDeliveryBoy = roles.includes('delivery_boy') && !roles.includes('admin');
    const isDeliverySessionActive = localStorage.getItem('delivery_session_active') === 'true' && localStorage.getItem('delivery_boy_logged_out') !== 'true';
    if (isDeliveryBoy && isDeliverySessionActive && location.pathname.startsWith('/admin')) {
        return null; // Delivery boy has no access to customer navigation footer while in active delivery session
    }

    const allowedFooterRoutes = ['/', '/store', '/cart', '/profile', '/categories'];
    const isAllowedRoute = (pathname) => allowedFooterRoutes.includes(pathname) || pathname.startsWith('/category/') || pathname.startsWith('/main-category');
    if ((!isAllowedRoute(location.pathname) && !showStoreReminder) || isKeyboardOpen) {
        return null;
    }

    return (
        <div 
            className={`fixed ${showStoreReminder ? 'z-[10000]' : 'z-50'} left-1/2 -translate-x-1/2 md:bottom-auto md:top-1/2 md:-translate-y-1/2 md:left-auto md:right-6 md:translate-x-0 select-none`}
            style={{ 
                bottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))',
                WebkitTapHighlightColor: 'transparent',
                outline: 'none'
            }}
        >
            <div 
                className="bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl border border-gray-200/90 dark:border-gray-800 rounded-full px-4 py-2 md:px-2.5 md:py-5 flex flex-row md:flex-col items-center gap-2.5 sm:gap-3.5 select-none"
                style={{ WebkitTapHighlightColor: 'transparent', outline: 'none' }}
            >
                {navItems.map((item) => {
                    const active = isActive(item.path);
                    const isCartItem = item.path === '/cart';
                    const highlightCart = isCartItem && showStoreReminder;
                    return (
                        <Link
                            key={item.label}
                            to={item.path}
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                                if (showStoreReminder) setShowStoreReminder(false);
                            }}
                            style={{ 
                                WebkitTapHighlightColor: 'transparent',
                                outline: 'none',
                                boxShadow: 'none',
                                userSelect: 'none',
                                WebkitUserSelect: 'none',
                                WebkitTouchCallout: 'none'
                            }}
                            className={`relative flex items-center justify-center outline-none focus:outline-none ring-0 border-0 no-underline select-none min-w-[56px] sm:min-w-[62px] h-[52px] sm:h-[56px] rounded-full transition-all duration-200 ${
                                highlightCart
                                    ? 'bg-[#CBF9B2] text-gray-900 ring-2 ring-[#2E5A2E] dark:ring-[#CBF9B2] shadow-[0_0_24px_rgba(203,249,178,0.95)] scale-110 z-20'
                                    : showStoreReminder
                                        ? 'opacity-35 pointer-events-none'
                                        : ''
                            }`}
                        >
                            {isCartItem && cartCount > 0 && (
                                <span className="absolute -top-0.5 right-0.5 z-20 bg-red-500 text-white text-[9.5px] font-bold h-[18px] min-w-[18px] px-1 rounded-full flex items-center justify-center shadow-sm border-2 border-white dark:border-gray-900 leading-none">
                                    {cartCount}
                                </span>
                            )}
                            {active && !highlightCart ? (
                                <div className="relative w-12 h-12 sm:w-[52px] sm:h-[52px] flex items-center justify-center">
                                    <motion.div 
                                        layoutId="footerActiveBubble"
                                        className="absolute inset-0 rounded-full bg-black dark:bg-[#CBF9B2]"
                                        style={{ borderRadius: 9999 }}
                                        transition={{ type: "spring", stiffness: 450, damping: 35 }}
                                    />
                                    <div className="relative z-10 flex items-center justify-center text-white dark:text-gray-900">
                                        <item.icon isActive={true} activeColor={activeIconColor} size={28} />
                                    </div>
                                </div>
                            ) : (
                                <div className={`flex flex-col items-center justify-center select-none ${highlightCart ? 'text-[#2E5A2E] font-bold' : 'text-black dark:text-white'}`}>
                                    <div className="w-6 h-6 sm:w-6.5 sm:h-6.5 flex items-center justify-center">
                                        <item.icon isActive={false} activeColor={activeIconColor} size={23} />
                                    </div>
                                    <span 
                                        className={`text-[9.5px] sm:text-[10px] tracking-tight leading-none mt-0.5 select-none whitespace-nowrap ${highlightCart ? 'font-bold' : 'font-normal'}`}
                                        style={{ WebkitTapHighlightColor: 'transparent' }}
                                    >
                                        {t(item.label)}
                                    </span>
                                </div>
                            )}
                        </Link>
                    );
                })}
            </div>
        </div>
    );
};

export default MobileFooter;
