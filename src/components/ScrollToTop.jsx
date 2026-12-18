import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const restoreScrollPosition = (targetY) => {
    if (isNaN(targetY) || targetY <= 0) return () => {};

    let cancelled = false;
    const cancel = () => {
        cancelled = true;
        cleanupEvents();
    };
    const cleanupEvents = () => {
        window.removeEventListener('wheel', cancel);
        window.removeEventListener('touchstart', cancel);
        window.removeEventListener('pointerdown', cancel);
    };

    window.addEventListener('wheel', cancel, { passive: true, once: true });
    window.addEventListener('touchstart', cancel, { passive: true, once: true });
    window.addEventListener('pointerdown', cancel, { passive: true, once: true });

    window.scrollTo(0, targetY);
    const timers = [50, 120, 250, 450].map((delay) =>
        setTimeout(() => {
            if (!cancelled) {
                window.scrollTo(0, targetY);
            }
        }, delay)
    );

    return () => {
        cancelled = true;
        timers.forEach(clearTimeout);
        cleanupEvents();
    };
};

const ScrollToTop = () => {
    const { pathname, state } = useLocation();
    const prevPathRef = useRef(pathname);

    useEffect(() => {
        if ('scrollRestoration' in window.history) {
            window.history.scrollRestoration = 'manual';
        }
    }, []);

    useLayoutEffect(() => {
        const prevPath = prevPathRef.current;
        const fromGroup = prevPath.startsWith('/product-group/');
        prevPathRef.current = pathname;

        // Restore exact Home scroll position when returning via Back (unless explicitly resetting)
        if (pathname === '/' && prevPath !== '/' && !state?.resetHomeScroll) {
            try {
                if (fromGroup) {
                    sessionStorage.removeItem('groupCardReturnScroll');
                    sessionStorage.removeItem('groupCardReturnPath');
                }
                const savedHomeScroll = sessionStorage.getItem('homeReturnScroll');
                if (savedHomeScroll !== null) {
                    const targetY = parseInt(savedHomeScroll, 10);
                    if (!isNaN(targetY) && targetY > 0) {
                        return restoreScrollPosition(targetY);
                    }
                }
            } catch (e) {}
        }

        if (pathname === '/' && state?.resetHomeScroll) {
            try {
                sessionStorage.removeItem('homeReturnScroll');
            } catch (e) {}
        }

        // For groupcard on non-Home pages: restore scroll position where user was instead of top of page
        if (fromGroup && !pathname.startsWith('/product/') && pathname !== '/') {
            try {
                const savedScroll = sessionStorage.getItem('groupCardReturnScroll');
                if (savedScroll !== null) {
                    const targetY = parseInt(savedScroll, 10);
                    sessionStorage.removeItem('groupCardReturnScroll');
                    sessionStorage.removeItem('groupCardReturnPath');
                    if (!isNaN(targetY) && targetY > 0) {
                        return restoreScrollPosition(targetY);
                    }
                }
            } catch (e) {}
        }

        // For all other pages: standard scroll to top
        window.scrollTo(0, 0);
    }, [pathname, state]);

    return null;
};

export default ScrollToTop;
