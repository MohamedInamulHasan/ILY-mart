import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useParams, Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, MapPin, Clock, Phone, ChevronRight, AlertCircle, Zap, Search, ListFilter, ShoppingCart, X, Store } from 'lucide-react';
import { useData } from '../context/DataContext';
import { useCart } from '../context/CartContext';
import { useLanguage } from '../context/LanguageContext';
import { safeNavigateBack } from '../utils/useBackButton';
import { useAds } from '../hooks/queries/useAds';
import { useProducts } from '../hooks/queries/useProducts';
import { useStores } from '../hooks/queries/useStores';
import { useCategories } from '../hooks/queries/useCategories';
import { getCleanCategoryName, stripEmojis, normCategoryKey, areCategoriesMatching, findCanonicalCategory, normSubcategoryKey, areSubcategoriesMatching } from '../utils/categoryHelpers';
import { isStoreOpen, isProductScheduled } from '../utils/storeHelpers';
import PullToRefreshLayout from '../components/PullToRefreshLayout';
import { API_BASE_URL } from '../utils/api';
import { groupProducts } from '../utils/productGrouping';
import ProductCard from '../components/ProductCard';
import SimpleProductCard from '../components/SimpleProductCard';
import SortDropdown from '../components/SortDropdown';
import CartHeaderButton from '../components/CartHeaderButton';
import useTypewriterPlaceholder, { cleanSearchTitle } from '../hooks/useTypewriterPlaceholder';
import { getAdButtonText, renderBilingualTitle } from '../utils/titleHelpers';

const ProductSkeleton = ({ fastMode }) => (
    <div className="bg-white dark:bg-gray-800 rounded-2xl p-3 shadow-sm border border-gray-100 dark:border-gray-700/60 flex flex-col justify-between space-y-2.5 h-full">
        <div className="aspect-square w-full rounded-xl blinkit-shimmer"></div>
        <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-full rounded-lg blinkit-shimmer"></div>
            <div className="h-3 w-2/3 rounded-lg blinkit-shimmer"></div>
        </div>
        <div className="flex items-center justify-between pt-1">
            <div className="h-5 w-14 rounded-md blinkit-shimmer"></div>
            <div className="h-8 w-8 rounded-full blinkit-shimmer"></div>
        </div>
    </div>
);


const StoreAdsBanner = ({ ads, t, storeId, store, layout = 'carousel' }) => {
    const [currentSlide, setCurrentSlide] = useState(0);
    const scrollRef = useRef(null);
    const navigate = useNavigate();

    const handleOrderNow = (e, ad) => {
        if (e) e.stopPropagation();

        // 1. If ad has a specific link, navigate to it
        if (ad.link) {
            if (ad.link.startsWith('/')) {
                navigate(ad.link);
                return;
            } else if (ad.link.startsWith('http')) {
                window.open(ad.link, '_blank');
                return;
            }
        }

        // 2. If ad has a price, navigate directly to checkout (matching HeroBanner direct purchase)
        if (ad.price && Number(ad.price) > 0) {
            const adItem = {
                id: ad._id || ad.id,
                product: ad._id || ad.id,
                title: ad.offerTitle || ad.title || 'Special Offer',
                name: ad.offerTitle || ad.title || 'Special Offer',
                price: Number(ad.price),
                quantity: 1,
                image: ad.image || `${API_BASE_URL}/ads/${ad._id || ad.id}/image`,
                storeId: ad.storeId?._id || ad.storeId || storeId,
                storeName: ad.storeName || ad.storeId?.name || store?.name || '',
                isFromAd: true,
                adTitle: ad.offerTitle || ad.title,
                unit: ad.unit || ''
            };
            navigate('/checkout', {
                state: {
                    directPurchase: {
                        items: [adItem],
                        total: adItem.price
                    }
                }
            });
            return;
        }

        // 3. If ad references a product
        if (ad.productId) {
            navigate(`/product/${ad.productId}`);
            return;
        }

        // 4. Default: navigate to checkout
        navigate('/checkout');
    };

    useEffect(() => {
        if (!ads || ads.length <= 1) return;
        const interval = setInterval(() => {
            setCurrentSlide(prev => {
                const next = (prev + 1) % ads.length;
                if (scrollRef.current) {
                    const width = scrollRef.current.offsetWidth;
                    scrollRef.current.scrollTo({
                        left: width * next,
                        behavior: 'smooth'
                    });
                }
                return next;
            });
        }, 4000);
        return () => clearInterval(interval);
    }, [ads]);

    const handleScroll = () => {
        if (scrollRef.current) {
            const width = scrollRef.current.offsetWidth;
            const newIndex = Math.round(scrollRef.current.scrollLeft / width);
            if (newIndex !== currentSlide) {
                setCurrentSlide(newIndex);
            }
        }
    };

    if (!ads || ads.length === 0) return null;

    const renderAdSlide = (ad, idx, isRow = false) => (
        <div
            key={ad._id || ad.id || idx}
            onClick={(e) => handleOrderNow(e, ad)}
            className={isRow
                ? 'relative w-full aspect-[16/9] rounded-2xl overflow-hidden shadow-sm border border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-800 cursor-pointer'
                : 'w-full h-full flex-shrink-0 snap-center relative aspect-[16/9] cursor-pointer'
            }
        >
            <img
                src={ad.image || `${API_BASE_URL}/ads/${ad._id || ad.id}/image`}
                alt={ad.title || 'Store Ad'}
                className="w-full h-full object-cover"
                onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = 'https://placehold.co/800x350?text=Special+Offer';
                }}
            />
            {/* Continuous light sheen shine effect */}
            <motion.div
                className="absolute inset-0 bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none z-[15]"
                animate={{ x: ['-100%', '150%'] }}
                transition={{ repeat: Infinity, duration: 2.2, ease: 'linear' }}
            />

            {/* Action Button (Order Now or Pre Order) in the right side of image: white card, black thick text */}
            {(() => {
                const btnText = getAdButtonText(ad);
                if (!btnText) return null;
                return (
                    <button
                        type="button"
                        onClick={(e) => handleOrderNow(e, ad)}
                        className="absolute right-3.5 bottom-3.5 sm:right-4 sm:bottom-4 z-20 bg-white text-black font-extrabold text-[11px] sm:text-[12px] px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl shadow-lg flex items-center gap-1.5 select-none active:scale-95 transition-transform cursor-pointer border border-black/5"
                    >
                        <span>{btnText === 'Pre Order' ? t('Pre Order') : t('Order Now')}</span>
                    </button>
                );
            })()}
        </div>
    );

    if (layout === 'rows') {
        return (
            <div className="flex flex-col gap-3.5 w-full">
                {ads.map((ad, idx) => renderAdSlide(ad, idx, true))}
            </div>
        );
    }

    return (
        <div className="relative w-full aspect-[16/9] rounded-2xl overflow-hidden shadow-sm border border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-800">
            <div
                ref={scrollRef}
                onScroll={handleScroll}
                className="flex overflow-x-auto scrollbar-hide snap-x snap-mandatory w-full h-full"
                style={{ scrollSnapType: 'x mandatory' }}
            >
                {ads.map((ad, idx) => renderAdSlide(ad, idx, false))}
            </div>

            {/* Pagination dots if multiple ads */}
            {ads.length > 1 && (
                <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 flex gap-1.5">
                    {ads.map((_, i) => (
                        <div
                            key={i}
                            className={`h-1.5 rounded-full transition-all duration-300 ${
                                i === currentSlide ? 'w-4 bg-white' : 'w-1.5 bg-white/50'
                            }`}
                        />
                    ))}
                </div>
            )}
        </div>
    );
};

const StoreProducts = () => {
    const { id } = useParams();
    const { products: dataProducts, stores: dataStores, categories: dataCategories, loading, fastMode, toggleFastMode, globalSortOrder, setGlobalSortOrder, refreshData, settings } = useData();
    const { data: rawProducts = [], isLoading: loadingProducts, refetch: refetchProducts } = useProducts();
    const { data: rawStores = [], refetch: refetchStores } = useStores();
    const { data: rawCategories = [], refetch: refetchCategories } = useCategories();
    const { cartCount } = useCart();
    const { t, language } = useLanguage();
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const isFromHome = location.state?.from === 'home';
    const storeId = id;
    const sessionKey = `store_sub_${id}`;

    const [selectedSubcategory, setSelectedSubcategory] = useState(() => {
        const queryCat = searchParams.get('category') || location.state?.category;
        if (queryCat) return queryCat;
        try {
            return sessionStorage.getItem(sessionKey) || null;
        } catch (e) {
            return null;
        }
    });
    const [searchQuery, setSearchQuery] = useState('');

    const handleSelectCategory = useCallback((name) => {
        setSelectedSubcategory(name);
        try {
            if (name && normSubcategoryKey(name) !== 'all') {
                sessionStorage.setItem(sessionKey, name);
                setSearchParams(prev => {
                    const next = new URLSearchParams(prev);
                    next.set('category', name);
                    return next;
                }, { replace: true });
            } else {
                sessionStorage.removeItem(sessionKey);
                setSearchParams(prev => {
                    const next = new URLSearchParams(prev);
                    next.delete('category');
                    return next;
                }, { replace: true });
            }
        } catch (e) {}
    }, [sessionKey, setSearchParams]);

    // Keep state in sync if URL query parameter changes externally
    useEffect(() => {
        const cat = searchParams.get('category');
        if (cat && cat !== selectedSubcategory) {
            setSelectedSubcategory(cat);
        }
    }, [searchParams, selectedSubcategory]);

    // Prioritize React Query cached/live data over legacy DataContext state
    const stores = useMemo(() => {
        if (Array.isArray(rawStores) && rawStores.length > 0) return rawStores;
        return Array.isArray(dataStores) ? dataStores : [];
    }, [rawStores, dataStores]);

    const products = useMemo(() => {
        if (Array.isArray(rawProducts) && rawProducts.length > 0) return rawProducts;
        return Array.isArray(dataProducts) ? dataProducts : [];
    }, [rawProducts, dataProducts]);

    const categories = useMemo(() => {
        if (Array.isArray(rawCategories) && rawCategories.length > 0) return rawCategories;
        return Array.isArray(dataCategories) ? dataCategories : [];
    }, [rawCategories, dataCategories]);

    const { data: allAds = [], refetch: refetchAds } = useAds();

    // Refetch on mount/store change to ensure fresh product, category, store, and ad data
    useEffect(() => {
        refetchProducts?.();
        refetchCategories?.();
        refetchStores?.();
        refetchAds?.();
    }, [storeId]);

    // Find store and its products
    const store = stores.find(s => (s._id || s.id) === storeId);

    // Matching ads mentioning this store
    const storeAds = useMemo(() => {
        if (!Array.isArray(allAds) || allAds.length === 0) return [];
        const sName = (store?.name || '').toLowerCase().trim();
        const sId = String(storeId || store?._id || store?.id || '').trim().toLowerCase();
        
        return allAds.filter(ad => {
            if (ad.isActive === false) return false;
            
            // 1. Direct ID match (ad.storeId can be object or string ID)
            const adStoreId = String(ad.storeId?._id || ad.storeId || '').trim().toLowerCase();
            if (sId && adStoreId && adStoreId === sId) return true;
            
            // 2. Name match (either from ad.storeName or ad.storeId.name)
            const adStoreName = String(ad.storeName || ad.storeId?.name || '').toLowerCase().trim();
            if (sName && adStoreName && (adStoreName === sName || sName.includes(adStoreName) || adStoreName.includes(sName))) return true;
            
            // 3. Ad Title match
            const adTitle = String(ad.title || ad.offerTitle || '').toLowerCase().trim();
            if (sName && adTitle && (adTitle.includes(sName) || sName.includes(adTitle))) return true;
            
            // 4. Link match (if link contains store id or store path)
            const adLink = String(ad.link || '').toLowerCase();
            if (sId && (adLink.includes(sId) || adLink.includes(`/store/${sId}`))) return true;
            
            return false;
        });
    }, [allAds, store, storeId]);

    // All products for this store (INCLUDE closed for search)
    const storeProducts = useMemo(() => {
        return products.filter(p => {
            const pStoreId = p.storeId?._id || p.storeId;
            return pStoreId == storeId || String(pStoreId) === String(storeId);
        });
    }, [products, storeId]);

    // Check if the product is open/available
    const checkProductOpen = (p, s) => {
        if (p.isAvailable === false) return false;
        if (!isStoreOpen(s)) return false;
        return true; // Timed products show with availability overlay on card
    };

    // Filtered products for main display (include timed-out ones for overlay display)
    const availableStoreProducts = useMemo(() => {
        return storeProducts.filter(p => checkProductOpen(p, store));
    }, [storeProducts, store]);

    // Group products by title with centralized utility
    const groupedStoreProducts = useMemo(() => {
        return groupProducts(availableStoreProducts, stores, { forcedStoreId: storeId });
    }, [availableStoreProducts, stores, storeId]);

    // Zepto-style typewriter animated placeholder with store's actual products list
    const searchWords = useMemo(() => {
        if (!storeProducts || storeProducts.length === 0) return [];
        const titles = storeProducts.map(p => {
            const raw = (language === 'ta' && p.title_ta) ? p.title_ta : (p.title || p.name || '');
            return cleanSearchTitle(raw, language);
        }).filter(w => w && w.length > 1);
        return Array.from(new Set(titles));
    }, [storeProducts, language]);

    const searchPlaceholder = useTypewriterPlaceholder(
        searchWords,
        language === 'ta' ? 'தேடுக' : 'Search'
    );

    // Clean subcategory normalization without corrupting subcategory names or emoji surrogate pairs
    const normalizeSub = (s) => {
        if (!s) return '';
        return String(s).trim();
    };

    const normKey = (s) => stripEmojis(String(s || '')).trim().toLowerCase();

    // Resolves category display name with uploaded emoji for the store page (removes emoji/icon if image is present)
    const getCategoryDisplayName = (name, hasImage = false) => {
        if (!name) return '';
        const keepEmoji = !hasImage;
        if (normSubcategoryKey(name) === 'all') {
            return getCleanCategoryName('All', language, null, { keepEmoji });
        }
        // Check if matching official subcategory in categories
        for (const cat of categories) {
            if (Array.isArray(cat?.subcategories)) {
                const foundSub = cat.subcategories.find(s => areSubcategoriesMatching(s, name));
                if (foundSub) {
                    return getCleanCategoryName(foundSub, language, null, { keepEmoji });
                }
            }
        }
        // Or if matching category
        const foundCat = findCanonicalCategory(name, categories);
        if (foundCat) {
            return getCleanCategoryName(foundCat, language, null, { keepEmoji });
        }
        return getCleanCategoryName(name, language, null, { keepEmoji });
    };

    const getSubcategoryImage = (subName) => {
        if (!subName || normSubcategoryKey(subName) === 'all') return null;

        // 1. Check subcategory images from categories (category subcat image)
        for (const cat of categories) {
            if (cat?.subcategoryImages && typeof cat.subcategoryImages === 'object') {
                if (cat.subcategoryImages[subName]) return cat.subcategoryImages[subName];
                for (const [key, url] of Object.entries(cat.subcategoryImages)) {
                    if (url && !key.startsWith('__store__') && !key.startsWith('store:') && areSubcategoriesMatching(key, subName)) {
                        return url;
                    }
                }
            }
        }

        // 2. Check store-specific subcategory image
        for (const cat of categories) {
            if (cat?.subcategoryStoreImages && typeof cat.subcategoryStoreImages === 'object') {
                for (const [key, url] of Object.entries(cat.subcategoryStoreImages)) {
                    if (url && areSubcategoriesMatching(key, subName)) {
                        return url;
                    }
                }
            }
            if (cat?.subcategoryImages && typeof cat.subcategoryImages === 'object') {
                for (const [key, url] of Object.entries(cat.subcategoryImages)) {
                    if (url && (key.startsWith('__store__') || key.startsWith('store:'))) {
                        const cleanKey = key.replace(/^__store__|^store:/, '');
                        if (areSubcategoriesMatching(cleanKey, subName)) {
                            return url;
                        }
                    }
                }
            }
        }

        // 3. Category image - Prioritize category storeImage as requested ("put the category store image")
        const directCat = findCanonicalCategory(subName, categories);
        if (directCat) {
            if (directCat.storeImage) return directCat.storeImage;
            const cid = directCat._id || directCat.id;
            if (cid) return `${API_BASE_URL}/categories/${cid}/store-image`;
            if (directCat.image) return directCat.image;
        }

        // 4. Parent category storeImage or image
        for (const cat of categories) {
            if (Array.isArray(cat?.subcategories) && cat.subcategories.some(s => areSubcategoriesMatching(s, subName))) {
                if (cat.storeImage) return cat.storeImage;
                const cid = cat._id || cat.id;
                if (cid) return `${API_BASE_URL}/categories/${cid}/store-image`;
                if (cat.image) return cat.image;
            }
        }

        // 5. Final fallback: Product image from this category/subcategory
        const prodMatch = groupedStoreProducts.find(p => {
            const subs = Array.isArray(p.subcategory) ? p.subcategory : [p.subcategory];
            return subs.some(s => areSubcategoriesMatching(s, subName)) || areCategoriesMatching(p.category, subName);
        });
        if (prodMatch?.image) return prodMatch.image;

        return null;
    };

    // All active official subcategories defined in Admin categories (excluding hidden categories)
    const officialSubcategories = useMemo(() => {
        const result = [];
        (categories || []).forEach(cat => {
            if (!cat.isHidden && !cat.isHomeHidden && Array.isArray(cat?.subcategories)) {
                cat.subcategories.forEach(sub => {
                    if (sub && typeof sub === 'string' && sub.trim() !== '' && !result.some(os => areSubcategoriesMatching(os, sub))) {
                        result.push(sub.trim());
                    }
                });
            }
        });
        return result;
    }, [categories]);

    // Extract unique categories and subcategories for the store page category scroller
    const { subcategoryData, subcategorySortOrder, getSubcategorySortIndex } = useMemo(() => {
        const itemMap = new Map();

        // 1. Determine categories relevant to this store (from store.type and product categories)
        const storeTypes = Array.isArray(store?.type) ? store.type : (store?.type ? [store.type] : []);
        const productCategoryRefs = [...new Set(groupedStoreProducts.map(p => p.category).filter(Boolean))];

        // Match categories from the admin categories array, preserving their admin-defined order
        const isCatRelevant = (cat) => 
            !cat.isHidden && !cat.isHomeHidden &&
            (storeTypes.some(t => areCategoriesMatching(t, cat)) ||
            productCategoryRefs.some(pc => areCategoriesMatching(pc, cat)));

        const relevantCats = categories.filter(isCatRelevant);
        const otherCats = categories.filter(c => !c.isHidden && !c.isHomeHidden && !isCatRelevant(c));

        // Prioritize store-relevant categories in admin order, then other categories in admin order
        const orderedCats = [...relevantCats, ...otherCats];

        // 2. Build ordered list of official subcategories and categories
        const sortOrder = [];

        orderedCats.forEach(cat => {
            if (Array.isArray(cat?.subcategories)) {
                cat.subcategories.forEach(sub => {
                    if (sub) {
                        const n = normSubcategoryKey(sub);
                        if (n && !sortOrder.includes(n)) {
                            sortOrder.push(n);
                        }
                    }
                });
            }
            const catNorm = normCategoryKey(cat.name);
            if (catNorm && !sortOrder.includes(catNorm)) {
                sortOrder.push(catNorm);
            }
        });

        const getSortIndex = (name) => {
            if (!name) return 99999;
            const normKey = normSubcategoryKey(name);
            const directIdx = sortOrder.indexOf(normKey);
            if (directIdx !== -1) return directIdx;

            const fuzzyIdx = sortOrder.findIndex(key => 
                areSubcategoriesMatching(key, name) || areCategoriesMatching(key, name)
            );
            if (fuzzyIdx !== -1) return fuzzyIdx;
            return 99999;
        };

        // 3. Count matching products and merge identical categories/subcategories
        groupedStoreProducts.forEach(p => {
            const rawSubs = (Array.isArray(p.subcategory) ? p.subcategory : [p.subcategory])
                .filter(s => s && typeof s === 'string' && s.trim() !== '');

            // Only recognize subcategories that exist in officialSubcategories!
            // If a subcategory was deleted from the admin category, it must NOT appear in the store page!
            const validSubs = rawSubs
                .map(s => officialSubcategories.find(os => areSubcategoriesMatching(os, s)))
                .filter(Boolean);

            if (validSubs.length > 0) {
                const seenForThisProduct = new Set();
                validSubs.forEach(officialSub => {
                    const nKey = normSubcategoryKey(officialSub);
                    if (!nKey || seenForThisProduct.has(nKey)) return;
                    seenForThisProduct.add(nKey);

                    if (!itemMap.has(nKey)) {
                        itemMap.set(nKey, { name: officialSub, count: 1 });
                    } else {
                        itemMap.get(nKey).count += 1;
                    }
                });
            } else if (p.category) {
                // If product has no active subcategories (or its subcategory was deleted),
                // fall back to its active parent category!
                const canonicalCat = findCanonicalCategory(p.category, categories);
                if (canonicalCat && !canonicalCat.isHidden && !canonicalCat.isHomeHidden) {
                    const catName = canonicalCat.name;
                    const nKey = normCategoryKey(catName);
                    if (nKey) {
                        if (!itemMap.has(nKey)) {
                            itemMap.set(nKey, { name: catName, count: 1 });
                        } else {
                            itemMap.get(nKey).count += 1;
                        }
                    }
                }
            }
        });

        // Fallback: If itemMap is empty and store has types
        if (itemMap.size === 0 && store?.type) {
            const types = Array.isArray(store.type) ? store.type : [store.type];
            types.filter(Boolean).forEach(t => {
                const canonicalCat = findCanonicalCategory(t, categories)?.name || String(t).trim();
                const nKey = normCategoryKey(canonicalCat);
                if (nKey && !itemMap.has(nKey)) {
                    itemMap.set(nKey, { name: canonicalCat, count: 1 });
                }
            });
        }

        const result = Array.from(itemMap.values());

        // Sort based on category and subcategory order arranged in admin/database
        const sorted = result.sort((a, b) => {
            const indexA = getSortIndex(a.name);
            const indexB = getSortIndex(b.name);
            return indexA - indexB;
        });

        // Return categories/subcategories directly without prepending 'All'
        const finalData = sorted;

        return { 
            subcategoryData: finalData, 
            subcategorySortOrder: sortOrder,
            getSubcategorySortIndex: getSortIndex
        };
    }, [groupedStoreProducts, categories, store, officialSubcategories]);

    const totalProductCount = useMemo(() => groupedStoreProducts.length, [groupedStoreProducts]);

    const effectiveSubcategory = useMemo(() => {
        if (subcategoryData.length > 1) {
            if (selectedSubcategory && subcategoryData.some(s => areSubcategoriesMatching(s.name, selectedSubcategory) || areCategoriesMatching(s.name, selectedSubcategory))) {
                return selectedSubcategory;
            }
            return subcategoryData[0]?.name || null;
        }
        return null;
    }, [subcategoryData, selectedSubcategory]);

    // Clear stale or deleted subcategories from state and session storage
    useEffect(() => {
        if (subcategoryData.length > 0 && selectedSubcategory) {
            const isValid = subcategoryData.some(s => 
                areSubcategoriesMatching(s.name, selectedSubcategory) || 
                areCategoriesMatching(s.name, selectedSubcategory)
            );
            if (!isValid) {
                const fallback = subcategoryData[0]?.name || null;
                setSelectedSubcategory(fallback);
                try {
                    sessionStorage.removeItem(sessionKey);
                } catch {}
            }
        }
    }, [subcategoryData, selectedSubcategory, sessionKey]);

    // Group and sort logic
    const sections = useMemo(() => {
        // Pre-filter by search query to allow "No results" feedback in the main grid
        const filteredList = searchQuery.trim()
            ? groupedStoreProducts.filter(p =>
                p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                (p.description && p.description.toLowerCase().includes(searchQuery.toLowerCase()))
            )
            : groupedStoreProducts;

        if (!effectiveSubcategory || normSubcategoryKey(effectiveSubcategory) === 'all') {
            const allItems = [...filteredList];
            if (allItems.length === 0) return [];

            if (globalSortOrder !== 'none') {
                allItems.sort((a, b) => {
                    const priceA = Number(a.price || 0);
                    const priceB = Number(b.price || 0);
                    return globalSortOrder === 'lowToHigh' ? priceA - priceB : priceB - priceA;
                });
            } else if (subcategorySortOrder && subcategorySortOrder.length > 0) {
                // Arrange products in the same order as subcategories are arranged in admin
                allItems.sort((a, b) => {
                    const getSubIndex = (p) => {
                        const rawSubs = Array.isArray(p.subcategory) ? p.subcategory : (p.subcategory ? [p.subcategory] : []);
                        for (const s of rawSubs) {
                            const idx = getSubcategorySortIndex ? getSubcategorySortIndex(s) : subcategorySortOrder.indexOf(normSubcategoryKey(s));
                            if (idx !== -1 && idx !== 99999) return idx;
                        }
                        if (p.category) {
                            const idx = getSubcategorySortIndex ? getSubcategorySortIndex(p.category) : subcategorySortOrder.indexOf(normCategoryKey(p.category));
                            if (idx !== -1 && idx !== 99999) return idx;
                        }
                        return 99999;
                    };
                    return getSubIndex(a) - getSubIndex(b);
                });
            }
            return [['_all_', allItems]];
        }

        const filteredProducts = filteredList
            .filter(p => {
                const rawSubs = (Array.isArray(p.subcategory) ? p.subcategory : [p.subcategory])
                    .filter(s => s && typeof s === 'string' && s.trim() !== '');
                const validSubs = rawSubs.filter(s => officialSubcategories.some(os => areSubcategoriesMatching(os, s)));
                const matchSub = validSubs.some(s => areSubcategoriesMatching(s, effectiveSubcategory));
                const matchCat = areCategoriesMatching(p.category, effectiveSubcategory);
                return matchSub || matchCat;
            })
            .sort((a, b) => {
                if (globalSortOrder !== 'none') {
                    const priceA = Number(a.price || 0);
                    const priceB = Number(b.price || 0);
                    return globalSortOrder === 'lowToHigh' ? priceA - priceB : priceB - priceA;
                }
                return 0;
            });

        return [[effectiveSubcategory, filteredProducts]];
    }, [groupedStoreProducts, effectiveSubcategory, globalSortOrder, searchQuery, subcategorySortOrder, officialSubcategories]);

    // Keep displayProducts for simple count checks
    const displayProducts = useMemo(() => sections.flatMap(s => s[1]), [sections]);

    useEffect(() => {
        const activePill = document.getElementById('active-sub-pill');
        if (activePill) {
            activePill.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
    }, [effectiveSubcategory]);

    const handleHeaderBack = useCallback(() => {
        safeNavigateBack(navigate, '/');
    }, [navigate]);

    if (!store || store.isActive === false) {
        return (
            <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex flex-col items-center justify-center p-4">
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">{t('Store not found')}</h2>
                <button 
                    onClick={handleHeaderBack}
                    className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 flex items-center gap-2 cursor-pointer font-medium"
                >
                    <ArrowLeft size={20} />
                    {t('Back to Stores')}
                </button>
            </div>
        );
    }

    const storeIsOpen = isStoreOpen(store);

    const storePillImage = store?.image || (store?._id || store?.id ? `${API_BASE_URL}/stores/${store._id || store.id}/image` : null);

    return (
        <PullToRefreshLayout>
            <div className="flex-1 bg-[#E8EAEF] dark:bg-gray-900 pb-8 transition-colors duration-200 w-full relative">
                {/* Premium Light Green Header Card (Fixed Header) */}
                <div className="fixed top-0 left-0 right-0 z-[100] w-full bg-[#CBF9B2] dark:bg-[#CBF9B2] rounded-b-[2.5rem] px-4 pt-3.5 pb-3.5 shadow-sm overflow-hidden">
                    <div className="absolute -top-24 -right-24 w-64 h-64 bg-white/30 dark:bg-[#CBF9B2]/20 rounded-full blur-3xl pointer-events-none"></div>
                    
                    <div className="relative z-10">
                        <div className="w-full px-4 relative flex items-center justify-center min-h-[38px]">
                            <div className="absolute left-2 top-1/2 -translate-y-1/2">
                                <button 
                                    onClick={handleHeaderBack} 
                                    className="w-[38px] h-[38px] flex items-center justify-center bg-white dark:bg-white/80 rounded-full text-gray-900 dark:text-gray-900 transition-transform active:scale-95 shadow-sm border border-gray-100/50 dark:border-gray-200/50"
                                >
                                    <ArrowLeft size={19} />
                                </button>
                            </div>
                            <div className="flex flex-col items-center text-center px-10 min-w-0">
                                <h1 className="text-[14.5px] font-bold text-gray-900 tracking-tight leading-tight truncate max-w-[220px] sm:max-w-[320px]">
                                    {t(store?.name || 'Store')}
                                </h1>
                                <p className="text-[10px] font-semibold text-gray-700 mt-0.5 truncate max-w-[200px] sm:max-w-[280px]">
                                    {t(store?.address || store?.location || 'Ilayangudi')}
                                </p>
                            </div>
                            <div className="absolute right-2 top-1/2 -translate-y-1/2">
                                <CartHeaderButton className="w-[38px] h-[38px] flex items-center justify-center bg-white dark:bg-white/80 rounded-full text-gray-900 dark:text-gray-900 transition-transform active:scale-95 shadow-sm border border-black/5 dark:border-gray-200/50 relative" />
                            </div>
                        </div>
                    </div>
                </div>

                <div className="pt-[88px]">

                {((loadingProducts || loading.products) && products.length === 0) ? (
                    <div className="max-w-7xl mx-auto px-4 pt-1 sm:pt-2 pb-4">
                        <div className={`grid gap-3 sm:gap-4 ${fastMode ? 'grid-cols-2 md:grid-cols-4 lg:grid-cols-6' : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'}`}>
                            {[...Array(10)].map((_, i) => (
                                <ProductSkeleton key={i} fastMode={fastMode} />
                            ))}
                        </div>
                    </div>
                ) : availableStoreProducts.length === 0 ? (
                    storeAds.length > 0 ? (
                        <div className="max-w-2xl mx-auto px-4 pt-1 pb-6">
                            <StoreAdsBanner ads={storeAds} t={t} storeId={storeId} store={store} layout="rows" />
                        </div>
                    ) : (
                        <div className="max-w-7xl mx-auto px-4 py-16 text-center">
                            <div className="bg-white dark:bg-gray-800 rounded-full w-16 h-16 flex items-center justify-center mx-auto mb-4 shadow-sm">
                                <Search className="text-gray-400 dark:text-gray-500" size={32} />
                            </div>
                            <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                                {t('No products found')}
                            </h3>
                            <p className="text-sm text-gray-500 dark:text-gray-400">
                                {t('This store has no products yet.')}
                            </p>
                        </div>
                    )
                ) : (
                    <>
                {/* Ads mentioning this store - normal horizontal scroll banner */}
                {storeAds.length > 0 && (
                    <div className="max-w-2xl mx-auto px-4 mb-3 sm:mb-3.5">
                        <StoreAdsBanner ads={storeAds} t={t} storeId={storeId} store={store} layout="carousel" />
                    </div>
                )}

                {/* Store Search & Filter (Now Below the Design) */}
                <section className="px-4 relative z-20 mb-3.5 sm:mb-4">
                    <div className="flex items-center gap-2.5 sm:gap-3 max-w-2xl mx-auto relative">
                    <div className="relative group flex-1">
                        <form onSubmit={(e) => e.preventDefault()}>
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder={searchPlaceholder}
                                className="w-full pl-11 sm:pl-12 pr-11 py-3.5 sm:py-4 text-[14.5px] sm:text-[15.5px] font-medium rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none focus:outline-none focus-visible:outline-none ring-0 focus:ring-0 focus-visible:ring-0 shadow-none transition-colors duration-200"
                            />
                            <Search className="absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-[#2E5A2E] dark:group-focus-within:text-[#CBF9B2] stroke-[2.2] transition-colors" size={20} />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-3 sm:right-3.5 top-1/2 -translate-y-1/2 p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 active:scale-90 transition-all rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-center cursor-pointer"
                                    title={t('Clear')}
                                >
                                    <X size={18} className="stroke-[2.5]" />
                                </button>
                            )}
                        </form>
                    </div>
                    
                    {/* Sort Dropdown */}
                    <SortDropdown currentSort={globalSortOrder} onSortChange={setGlobalSortOrder} />

                    {/* Store Search Results Dropdown (Wider/Full-container width like Home) */}
                    {searchQuery.trim() && (
                        <div className="absolute top-[calc(100%+12px)] left-0 right-0 bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 max-h-96 overflow-y-auto z-[200] animate-in fade-in slide-in-from-top-2 duration-300 shadow-xl">
                            {(() => {
                                const q = searchQuery.toLowerCase();
                                const results = storeProducts
                                    .filter(p => {
                                        if (p.isAvailable === false || p.isHidden === true) return false;
                                        return (
                                            p.title?.toLowerCase().includes(q) ||
                                            p.title_ta?.toLowerCase().includes(q)
                                        );
                                    })
                                    .sort((a, b) => {
                                        const aOpen = checkProductOpen(a, store);
                                        const bOpen = checkProductOpen(b, store);
                                        
                                        // 1. Available products first
                                        if (aOpen && !bOpen) return -1;
                                        if (!aOpen && bOpen) return 1;
                                        
                                        // 2. Starts with query prioritization
                                        const aTitle = a.title?.toLowerCase() || '';
                                        const bTitle = b.title?.toLowerCase() || '';
                                        
                                        const aStarts = aTitle.startsWith(q);
                                        const bStarts = bTitle.startsWith(q);
                                        
                                        if (aStarts && !bStarts) return -1;
                                        if (!aStarts && bStarts) return 1;
                                        return 0;
                                    })
                                    .slice(0, 10);

                                if (results.length === 0) {
                                    return (
                                        <div className="p-8 text-center text-gray-500 dark:text-gray-400 font-medium whitespace-nowrap overflow-hidden">
                                            {t('No products found')}
                                        </div>
                                    );
                                }

                                return results.map(product => {
                                    const productId = product._id || product.id;
                                    const productOpen = checkProductOpen(product, store);
                                    const isClosed = !productOpen;
                                    const title = t(product, 'title');

                                    return (
                                        <Link
                                            key={productId}
                                            to={isClosed ? '#' : `/product/${productId}`}
                                            onClick={(e) => {
                                                if (isClosed) {
                                                    e.preventDefault();
                                                    return;
                                                }
                                                setSearchQuery('');
                                            }}
                                            className={`flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50/80 dark:hover:bg-gray-700/50 transition-colors border-b border-gray-50 dark:border-gray-700 last:border-b-0 ${isClosed ? 'cursor-not-allowed opacity-80' : ''}`}
                                        >
                                            <div className="relative flex-shrink-0">
                                                <div className={`w-12 h-12 rounded-lg bg-gray-50 dark:bg-gray-700 p-1 flex items-center justify-center overflow-hidden border border-gray-100 dark:border-gray-600 ${isClosed ? 'blur-[1px]' : ''}`}>
                                                    <img
                                                        src={product.image || `${API_BASE_URL}/products/${productId}/image`}
                                                        onError={(e) => { e.target.onerror = null; e.target.src = 'https://placehold.co/100x100?text=No+Image'; }}
                                                        alt={product.title}
                                                        className="w-full h-full object-contain"
                                                    />
                                                </div>
                                                {isClosed && (
                                                    <div className="absolute inset-0 flex items-center justify-center bg-black/10 rounded-lg">
                                                        <span className="bg-red-500 text-white text-[8px] font-bold px-1.5 py-0.5 rounded-full uppercase tracking-tighter">
                                                            {t('Closed')}
                                                        </span>
                                                    </div>
                                                )}
                                                {product.unit && !isClosed && (
                                                    <div className="absolute -bottom-1 -right-1 bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 rounded-lg px-2 py-0.5 shadow-sm">
                                                        <p className="text-gray-500 dark:text-gray-400 text-[9px] font-bold">
                                                            {product.unit}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex flex-col gap-0.5">
                                                    <div className={`font-normal text-gray-800 dark:text-gray-200 text-[13px] tracking-tight leading-tight min-w-0 ${isClosed ? 'opacity-60' : ''}`}>{renderBilingualTitle(title, language, { mainClassName: 'truncate w-full', subClassName: 'text-[11px] text-gray-500 dark:text-gray-400 font-medium' })}</div>
                                                    {(store?.name || product.storeName) && (
                                                        <p className="text-[11px] text-gray-400 dark:text-gray-500 truncate leading-tight font-normal">
                                                            {store?.name || product.storeName}
                                                        </p>
                                                    )}
                                                    <div className="flex items-center gap-1.5 mt-0.5">
                                                        <span className={`text-[#2E5A2E] dark:text-[#CBF9B2] font-medium text-[11px] ${isClosed ? 'grayscale opacity-50' : ''}`}>₹{Number(product.price).toFixed(0)}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </Link>
                                    );
                                });
                            })()}
                        </div>
                    )}
                </div>
            </section>

            {subcategoryData.length > 1 && (
                <div className="max-w-7xl mx-auto px-4 mb-3 sm:mb-4">
                    <div className="flex items-stretch gap-2 overflow-x-auto scrollbar-hide py-1">
                        {subcategoryData.map(({ name }) => {
                            const isSelected = normSubcategoryKey(effectiveSubcategory) === normSubcategoryKey(name) || areCategoriesMatching(effectiveSubcategory, name);
                            const subImg = getSubcategoryImage(name);
                            const matchedCat = findCanonicalCategory(name, categories) || categories.find(c => Array.isArray(c?.subcategories) && c.subcategories.some(s => areSubcategoriesMatching(s, name)));
                            const catId = matchedCat?._id || matchedCat?.id;
                            const categoryStoreImg = matchedCat?.storeImage || (catId ? `${API_BASE_URL}/categories/${catId}/store-image` : matchedCat?.image);
                            const finalCardImg = subImg || categoryStoreImg;
                            const cleanTitle = getCategoryDisplayName(name, true);

                            return (
                                <button
                                    key={name}
                                    id={isSelected ? 'active-sub-pill' : undefined}
                                    type="button"
                                    onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleSelectCategory(name);
                                        e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                                    }}
                                    className={`w-[calc((100%-24px)/4)] min-w-[calc((100%-24px)/4)] max-w-[calc((100%-24px)/4)] sm:w-auto sm:min-w-[88px] h-[114px] sm:h-[126px] px-1 pt-2 pb-1.5 sm:px-2.5 sm:pt-2.5 sm:pb-2 rounded-xl flex flex-col items-center justify-start flex-shrink-0 cursor-pointer select-none active:scale-95 transition-all border outline-none ${
                                        isSelected
                                            ? 'bg-white dark:bg-gray-800 shadow-xs border-gray-200/90 dark:border-gray-700'
                                            : 'bg-transparent border-transparent hover:bg-white/40 dark:hover:bg-gray-800/40'
                                    }`}
                                >
                                    <div className="w-[62px] h-[62px] sm:w-[70px] sm:h-[70px] aspect-square flex items-center justify-center bg-transparent pointer-events-none flex-shrink-0">
                                        {finalCardImg ? (
                                            <img
                                                src={finalCardImg}
                                                alt={cleanTitle}
                                                draggable={false}
                                                className="w-full h-full object-contain filter drop-shadow-[0_2px_3px_rgba(0,0,0,0.06)] pointer-events-none select-none"
                                                onError={(e) => {
                                                    if (categoryStoreImg && e.target.src !== categoryStoreImg) {
                                                        e.target.src = categoryStoreImg;
                                                    } else {
                                                        e.target.onerror = null;
                                                        e.target.style.opacity = '0';
                                                    }
                                                }}
                                            />
                                        ) : (
                                            <div className="w-full h-full rounded-lg bg-gray-50 dark:bg-gray-700/50 flex items-center justify-center" />
                                        )}
                                    </div>
                                    <div className="flex items-start justify-center text-center mt-1.5 w-full px-0.5 pointer-events-none h-[28px] sm:h-[32px] overflow-hidden">
                                        <span 
                                            className={`leading-[14px] sm:leading-[15px] text-center w-full transition-colors text-[11px] sm:text-[12px] ${
                                                isSelected 
                                                    ? 'font-bold text-gray-900 dark:text-white' 
                                                    : 'font-semibold text-gray-700 dark:text-gray-300'
                                            }`} 
                                            style={{
                                                display: '-webkit-box',
                                                WebkitLineClamp: 2,
                                                WebkitBoxOrient: 'vertical',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                wordBreak: 'break-word',
                                                maxHeight: '28px',
                                                lineHeight: '14px'
                                            }}
                                            title={cleanTitle}
                                        >
                                            {cleanTitle}
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}



            {/* Store Closed Banner (Moved here) */}
            {!storeIsOpen && (
                <div className="max-w-7xl mx-auto px-4 mb-2">
                    <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-3 flex items-center gap-3">
                        <AlertCircle className="text-red-600 dark:text-red-400 flex-shrink-0" size={20} />
                        <div>
                            <p className="font-semibold text-red-900 dark:text-red-200 text-sm">{t('Store Closed')}</p>
                            {store.timingType !== 'permanent' && (
                                <p className="text-xs text-red-700 dark:text-red-300">
                                    {t('Opens')} {store.openingTime || '9:00 AM'}
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            )}



            {/* Content Area */}
            <div className="max-w-7xl mx-auto px-4 pt-1 sm:pt-2 pb-4">
                {/* Loading State Skeleton */}
                {loading.products ? (
                    <div className={`grid gap-3 sm:gap-4 ${fastMode ? 'grid-cols-2 md:grid-cols-4 lg:grid-cols-6' : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'}`}>
                        {[...Array(10)].map((_, i) => (
                            <ProductSkeleton key={i} fastMode={fastMode} />
                        ))}
                    </div>
                ) : sections.length > 0 ? (
                    <div className="space-y-3.5 sm:space-y-4">
                        {sections.map(([groupName, groupProducts]) => (
                            <div key={groupName}>
                                {groupName !== '_all_' && !effectiveSubcategory && (
                                    <div className="flex justify-between items-center mb-3.5 bg-gray-100/80 dark:bg-gray-800/80 backdrop-blur-sm -mx-4 px-4 py-2.5">
                                        <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                                            <div className="w-1.5 h-6 bg-[#2E5A2E] dark:bg-[#8bc910] rounded-full"></div>
                                            {getCategoryDisplayName(groupName)}
                                        </h2>
                                    </div>
                                )}
                                <div className={`grid gap-3 sm:gap-4 ${fastMode ? 'grid-cols-2 md:grid-cols-4 lg:grid-cols-6' : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'}`}>
                                    {groupProducts.map((product) => (
                                        (fastMode) ? (
                                            <SimpleProductCard key={product._id || product.id} product={product} isFastPurchase={fastMode} />
                                        ) : (
                                            <ProductCard key={product._id || product.id} product={product} showCartControls={true} />
                                        )
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="text-center py-12">
                        <div className="bg-white dark:bg-gray-800 rounded-full w-16 h-16 flex items-center justify-center mx-auto mb-4 shadow-sm">
                            <Search className="text-gray-400 dark:text-gray-500" size={32} />
                        </div>
                        <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                            {searchQuery.trim() || effectiveSubcategory ? t('No matches found') : t('Store is Empty')}
                        </h3>
                        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                            {searchQuery.trim() || effectiveSubcategory 
                                ? t('Try adjusting your search or category filter.')
                                : t('This store has no products yet.')}
                        </p>
                        {(searchQuery.trim() || (effectiveSubcategory && subcategoryData.length >= 2 && effectiveSubcategory !== subcategoryData[0]?.name)) && (
                            <button
                                onClick={() => {
                                    setSearchQuery('');
                                    if (subcategoryData.length >= 2) {
                                        handleSelectCategory(subcategoryData[0]?.name);
                                    } else {
                                        handleSelectCategory(null);
                                    }
                                }}
                                className="px-6 py-2 bg-[#2E5A2E] dark:bg-[#CBF9B2] text-white dark:text-gray-900 rounded-xl font-bold text-sm active:scale-95 transition-all shadow-sm"
                            >
                                {t('Clear All')}
                            </button>
                        )}
                    </div>
                )}
                    </div>
                    </>
                )}
                </div>
            </div>
        </PullToRefreshLayout>
    );
};

export default StoreProducts;
