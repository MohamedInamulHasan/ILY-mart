import RichDescriptionEditor from '../../components/RichDescriptionEditor';
import { parseProductDescription, serializeProductDescription } from '../../utils/descriptionHelper';
import { useData } from '../../context/DataContext';
import { API_BASE_URL, apiService } from '../../utils/api';
import { openExternalLink } from '../../utils/linkHelper';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { isStoreOpen, formatTime12h, isProductScheduled, isStoreScheduled, formatDeliveryRange, getStoreOperatingSlots } from '../../utils/storeHelpers';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Store,
    Plus,
    Upload,
    Search,
    Edit2,
    Trash2,
    MapPin,
    ArrowLeft,
    Package,
    Save,
    X,
    Clock,
    Star,
    Power,
    GripVertical,
    ShoppingBag,
    Copy,
    Camera,
    Eye,
    EyeOff,
    CheckCircle,
    ChevronDown,
    ChevronUp,
    FolderTree,
    Layers,
    Zap,
    Calendar,
    Check,
    Truck
} from 'lucide-react';
import { compressImage } from '../../utils/imageCompression';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { renderBilingualTitle } from '../../utils/titleHelpers';
import { useStores, useCreateStore, useUpdateStore, useDeleteStore, useUpdateStoreOrder, storeKeys } from '../../hooks/queries/useStores';
import { useProducts, useCreateProduct, useUpdateProduct, useDeleteProduct, useUpdateProductOrder } from '../../hooks/queries/useProducts';
import { useCategories } from '../../hooks/queries/useCategories';
import { useOrders } from '../../hooks/queries/useOrders';
import useCloudinaryUpload from '../../hooks/useCloudinaryUpload';
import { useQueryClient } from '@tanstack/react-query';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, DragOverlay } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { SortableStoreCard, SortableProductRow, DragHandle } from './AdminDashboard_Sortables';
import { areCategoriesMatching, findCanonicalCategory, areSubcategoriesMatching, normCategoryKey } from '../../utils/categoryHelpers';
import { registerModalBackHandler } from '../../utils/useBackButton';

import { 
    isNativeAndroid, 
    checkOverlayPermission, 
    requestOverlayPermission,
    openOverlaySettings,
    showFloatingOverlay, 
    hideFloatingOverlay, 
    setOverlayAuthToken,
    setOverlayStoreSessionActive,
    setOverlayOrdersState
} from '../../utils/floatingOverlay';

const StoreManagement = ({ 
    onBackToOrders, 
    hideHeader = false, 
    storeId: propStoreId, 
    fixedStore: propFixedStore,
    view: controlledView,
    onViewChange
}) => {
    const { user } = useAuth();
    const { t, language } = useLanguage();
    const { refreshData } = useData();
    const navigate = useNavigate();
    const location = useLocation();

    // NEW HOOKS
    const { data: stores = [] } = useStores();
    const { data: products = [] } = useProducts();
    const { data: categories = [] } = useCategories();
    const { data: rawOrders = [] } = useOrders();

    // Fast-responsive local state map for instant UI toggle without waiting for network or refresh
    const [storeDeliveryOverrides, setStoreDeliveryOverrides] = useState({});

    // Floating overlay alert state like Delivery Boy
    const [isFloatingEnabled, setIsFloatingEnabled] = useState(() => {
        return localStorage.getItem('delivery_floating_overlay_enabled') !== 'false';
    });
    const [hasOverlayPermission, setHasOverlayPermission] = useState(true);

    useEffect(() => {
        const handleFloatingToggle = () => {
            setIsFloatingEnabled(localStorage.getItem('delivery_floating_overlay_enabled') !== 'false');
        };
        window.addEventListener('delivery:floating-toggle', handleFloatingToggle);
        return () => window.removeEventListener('delivery:floating-toggle', handleFloatingToggle);
    }, []);

    // Security verification for Store Manager updating address (password: ILYmartstore@2026)
    const [showSecurityModal, setShowSecurityModal] = useState(false);
    const [securityPassword, setSecurityPassword] = useState('');
    const [showPasswordText, setShowPasswordText] = useState(false);
    const [securityError, setSecurityError] = useState('');
    const [securityVerified, setSecurityVerified] = useState(false);

    const handleVerifySecurityPassword = (e) => {
        e?.preventDefault();
        const isStorePass = securityPassword === 'ILYmartstore@2026';
        const isAdminPass = securityPassword === 'Moh@2004';

        if (isStorePass || isAdminPass) {
            setSecurityVerified(true);
            setShowSecurityModal(false);
            setSecurityError('');
            setTimeout(() => {
                const formElem = document.querySelector('form#store-edit-form') || document.querySelector('form.space-y-6');
                if (formElem) {
                    const submitBtn = formElem.querySelector('button[type="submit"]');
                    if (submitBtn) submitBtn.click();
                }
            }, 100);
        } else {
            setSecurityError(t('Incorrect security password! Access denied.'));
        }
    };

    // Check overlay permission on mount and app focus for store admin
    useEffect(() => {
        let isMounted = true;
        const checkPermission = async () => {
            if (!isNativeAndroid()) return;
            const granted = await checkOverlayPermission();
            if (isMounted) setHasOverlayPermission(granted);
        };
        checkPermission();
        window.addEventListener('focus', checkPermission);
        document.addEventListener('visibilitychange', checkPermission);
        return () => { 
            isMounted = false; 
            window.removeEventListener('focus', checkPermission);
            document.removeEventListener('visibilitychange', checkPermission);
        };
    }, []);

    const { mutateAsync: addStore } = useCreateStore();
    const { mutateAsync: updateStore } = useUpdateStore();
    const { mutateAsync: deleteStore } = useDeleteStore();

    const { mutateAsync: addProduct } = useCreateProduct();
    const { mutateAsync: updateProduct } = useUpdateProduct();
    const { mutateAsync: deleteProduct } = useDeleteProduct();

    const { mutateAsync: reorderStores } = useUpdateStoreOrder();
    const { mutateAsync: reorderProducts } = useUpdateProductOrder();

    // DnD Sensors
    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        }),
        useSensor(TouchSensor, {
            activationConstraint: {
                delay: 250,
                tolerance: 5,
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );

    const { uploadImage, uploading: uploadingImage } = useCloudinaryUpload();
    const queryClient = useQueryClient();

    // Direct table image upload for store products
    const [uploadingProductId, setUploadingProductId] = useState(null);
    const directStoreImageInputRef = useRef(null);
    const targetStoreProductForImageRef = useRef(null);

    const handleDirectTableImageClick = (product, e) => {
        e.stopPropagation();
        targetStoreProductForImageRef.current = product;
        if (directStoreImageInputRef.current) {
            directStoreImageInputRef.current.value = '';
            directStoreImageInputRef.current.click();
        }
    };

    const handleDirectTableImageChange = async (e) => {
        const file = e.target.files?.[0];
        const targetProduct = targetStoreProductForImageRef.current;
        if (!file || !targetProduct) return;

        const productId = targetProduct._id || targetProduct.id;
        setUploadingProductId(productId);

        try {
            const compressed = await compressImage(file);
            const imageUrl = await uploadImage(compressed);
            if (!imageUrl) throw new Error('Upload returned empty URL');

            const existingImages = Array.isArray(targetProduct.images) ? targetProduct.images : [];
            const cleanExisting = existingImages.filter(img => 
                img && !img.includes(API_BASE_URL) && !img.includes('/api/products') && img !== targetProduct.image
            );
            const updatedImages = [imageUrl, ...cleanExisting];

            queryClient.setQueryData(['products'], (old) => {
                const list = Array.isArray(old) ? old : (old?.data || []);
                return list.map(p => (p._id || p.id) === productId ? { ...p, image: imageUrl, images: updatedImages } : p);
            });

            await updateProduct({
                id: productId,
                data: {
                    image: imageUrl,
                    images: updatedImages
                }
            });

            if (refreshData) {
                refreshData().catch(() => {});
            }
        } catch (err) {
            console.error('Direct table image upload failed:', err);
            alert(t('Failed to upload image. Please try again.'));
        } finally {
            setUploadingProductId(null);
            targetStoreProductForImageRef.current = null;
        }
    };

    // ── Multi-select state for Store Products ──────────────────────────
    const [selectedStoreProductIds, setSelectedStoreProductIds] = useState([]);
    const [isBulkDeletingStoreProducts, setIsBulkDeletingStoreProducts] = useState(false);

    const toggleSelectStoreProduct = (id) => {
        setSelectedStoreProductIds(prev =>
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const toggleSelectAllStoreProducts = (visibleIds) => {
        if (visibleIds.every(id => selectedStoreProductIds.includes(id))) {
            setSelectedStoreProductIds(prev => prev.filter(id => !visibleIds.includes(id)));
        } else {
            setSelectedStoreProductIds(prev => [...new Set([...prev, ...visibleIds])]);
        }
    };

    const handleBulkDeleteStoreProducts = async () => {
        if (selectedStoreProductIds.length === 0) return;
        if (!window.confirm(t(`Delete ${selectedStoreProductIds.length} selected product(s)? This cannot be undone.`))) return;
        setIsBulkDeletingStoreProducts(true);
        try {
            await apiService.bulkDeleteProducts(selectedStoreProductIds);
            setSelectedStoreProductIds([]);
            queryClient.invalidateQueries(['products']);
            alert(t('Selected products deleted successfully!'));
        } catch (err) {
            console.error('Bulk delete failed:', err);
            alert(t('Failed to delete selected products. Please try again.'));
        } finally {
            setIsBulkDeletingStoreProducts(false);
        }
    };
    // ────────────────────────────────────────────────────────────────────

    const userRoles = Array.isArray(user?.role) ? user.role : [user?.role || 'customer'];
    const isAdmin = userRoles.includes('admin') || user?.isAdmin === true;

    // Check if inside My Store mode or if a specific store is being viewed
    const isInsideMyStore = Boolean(propFixedStore) || Boolean(propStoreId) || hideHeader || (location.pathname && location.pathname.includes('/my-store'));

    // When viewing inside the Admin Panel (/admin), an Admin must ALWAYS see ALL stores!
    // isStoreAdmin is only true if:
    // 1) Explicitly inside /my-store page (isInsideMyStore is true), OR
    // 2) The user is strictly a store_admin and NOT a platform admin.
    const isStoreAdmin = isInsideMyStore || (!isAdmin && (userRoles.includes('store_admin') || Boolean(user?.storeId)));

    let savedMobile = '';
    try {
        const saved = JSON.parse(localStorage.getItem('user_saved_address') || 'null');
        savedMobile = (saved?.mobile || saved?.phone || '').toString().replace(/\D/g, '').slice(-10);
    } catch {}
    const activeMobile = (savedMobile || user?.mobile || user?.phone || '').toString().replace(/\D/g, '').slice(-10);

    const explicitStoreId = isInsideMyStore ? (propStoreId || localStorage.getItem('my_store_id')) : propStoreId;
    const myStoreId = String(propStoreId || explicitStoreId || user?.storeId?._id || user?.storeId || '');

    // Only resolve myStore when actually in isStoreAdmin mode; NEVER default to random stores[0]!
    const myStore = propFixedStore || (isStoreAdmin ? stores.find(s => {
        const sId = String(s._id || s.id || '');
        if (myStoreId && sId === myStoreId) return true;
        const sMobile = String(s.mobile || s.phone || '').replace(/\D/g, '').slice(-10);
        if (activeMobile && sMobile && sMobile === activeMobile) return true;
        return false;
    }) : null) || (isInsideMyStore && myStoreId ? stores.find(s => String(s._id || s.id || '') === myStoreId) : null);

    const { storeHasActive, storeHasPending } = useMemo(() => {
        if (!isStoreAdmin || !myStore) return { storeHasActive: false, storeHasPending: false };
        const list = Array.isArray(rawOrders) ? rawOrders : (rawOrders?.data || []);
        const sId = String(myStore._id || myStore.id || myStoreId || '');
        const sName = (myStore.name || '').trim().toLowerCase();

        let hasActive = false;
        let hasPending = false;

        list.forEach(o => {
            const s = String(o.status || '').toLowerCase().trim();
            if (['delivered', 'cancelled', 'rejected'].includes(s)) return;

            let belongs = false;
            const oStoreId = String(o.storeId?._id || o.storeId || '').trim();
            if (sId && oStoreId && oStoreId === sId) {
                belongs = true;
            } else if (Array.isArray(o.items)) {
                belongs = o.items.some(item => {
                    const itemStoreId = String(item.storeId?._id || item.storeId || item.store?._id || item.store?.id || '').trim();
                    if (sId && itemStoreId && itemStoreId === sId) return true;
                    const itemStoreName = (item.storeName || item.storeId?.name || '').trim().toLowerCase();
                    if (sName && itemStoreName && itemStoreName === sName) return true;
                    return false;
                });
            }

            if (belongs) {
                if (['accepted', 'out for delivery', 'shipped'].includes(s)) {
                    hasActive = true;
                } else if (['pending', 'processing', 'order placed', 'confirmed'].includes(s)) {
                    hasPending = true;
                }
            }
        });

        return { storeHasActive: hasActive, storeHasPending: hasPending };
    }, [rawOrders, isStoreAdmin, myStore, myStoreId]);

    const hasAnyStoreOrder = storeHasActive || storeHasPending;

    // Sync store session active with native floating overlay ONLY when strictly in My Store mode and not an admin in Admin Panel
    useEffect(() => {
        if (isAdmin && !isInsideMyStore) {
            // When Platform Admin is in Admin Panel, ensure overlay is NOT locked to any single store!
            setOverlayStoreSessionActive(false, '', '');
            localStorage.removeItem('my_store_id');
            return;
        }
        if (!isInsideMyStore || !myStore) return;
        const sId = String(myStore._id || myStore.id || myStoreId || '');
        const sName = myStore.name || '';
        const enabled = localStorage.getItem('delivery_floating_overlay_enabled') !== 'false';
        if (enabled) {
            setOverlayStoreSessionActive(true, sId, sName);
            const currentToken = localStorage.getItem('authToken');
            if (currentToken) setOverlayAuthToken(currentToken);
            setOverlayOrdersState({ hasActive: storeHasActive, hasPending: storeHasPending });
            checkOverlayPermission().then(granted => {
                setHasOverlayPermission(granted);
                if (granted && hasAnyStoreOrder) showFloatingOverlay();
            });
        }
    }, [isAdmin, isInsideMyStore, isStoreAdmin, myStore, myStoreId, storeHasActive, storeHasPending, hasAnyStoreOrder]);

    const [internalView, setInternalView] = useState('list');
    const view = controlledView !== undefined ? controlledView : internalView;
    const setView = (nextView) => {
        setInternalView(nextView);
        if (onViewChange) onViewChange(nextView);
    };

    useEffect(() => {
        if (view === 'addProductToStore') {
            return registerModalBackHandler(() => setView('storeProducts'));
        }
        if (view === 'storeProducts' || view === 'form') {
            return registerModalBackHandler(() => setView('list'));
        }
    }, [view]);

    const [selectedStore, setSelectedStore] = useState(myStore);
    const [editingStore, setEditingStore] = useState(myStore);

    const [editingProduct, setEditingProduct] = useState(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [storeProductSearch, setStoreProductSearch] = useState('');
    const [collapsedCategories, setCollapsedCategories] = useState({});

    const toggleCategoryCollapse = (catKey) => {
        setCollapsedCategories(prev => ({
            ...prev,
            [catKey]: !prev[catKey]
        }));
    };

    // Determine stores to display - strictly show their store only for Store Managers or inside My Store
    const displayedStores = (isStoreAdmin || isInsideMyStore)
        ? (myStore ? [myStore] : (propFixedStore ? [propFixedStore] : []))
        : stores.filter(s =>
            s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (s.address && s.address.toLowerCase().includes(searchQuery.toLowerCase()))
        );

    // DnD Handler
    const handleDragEnd = async (event) => {
        const { active, over } = event;

        if (active.id !== over.id) {
            if (view === 'list') {
                // Reorder Stores
                const oldIndex = displayedStores.findIndex((store) => (store.id || store._id) === active.id);
                const newIndex = displayedStores.findIndex((store) => (store.id || store._id) === over.id);

                if (oldIndex !== -1 && newIndex !== -1) {
                    const newOrder = arrayMove(displayedStores, oldIndex, newIndex);
                    const orderedIds = newOrder.map(s => s.id || s._id);
                    await reorderStores(orderedIds);
                }
            } else if (view === 'storeProducts') {
                // Reorder Products
                const storeProducts = products.filter(p => {
                    const pStoreId = p.storeId?._id || p.storeId;
                    const targetId = selectedStore._id || selectedStore.id;
                    return targetId === 'none' 
                        ? (!pStoreId || pStoreId === 'none') 
                        : (pStoreId == targetId || String(pStoreId) === String(targetId));
                });

                const oldIndex = storeProducts.findIndex((p) => (p.id || p._id) === active.id);
                const newIndex = storeProducts.findIndex((p) => (p.id || p._id) === over.id);

                if (oldIndex !== -1 && newIndex !== -1) {
                    const newOrder = arrayMove(storeProducts, oldIndex, newIndex);
                    const orderedIds = newOrder.map(p => p.id || p._id);
                    await reorderProducts(orderedIds);
                }
            }
        }
    };


    // Initial load for Store Admin
    useEffect(() => {
        if (isStoreAdmin && myStore && !editingStore) {
            // We can pre-set these for convenience, but we DON'T change the view to 'form'
            setEditingStore(myStore);
            setSelectedStore(myStore);

            const storeCategories = Array.isArray(myStore.type) ? myStore.type : (myStore.type ? [myStore.type] : []);
            const matchedOfficialCats = categories
                .filter(cat => storeCategories.some(c => areCategoriesMatching(c, cat)))
                .map(cat => cat.name);
            const resolvedCats = matchedOfficialCats.length > 0 ? matchedOfficialCats : storeCategories;

            setStoreForm({
                name: myStore.name,
                address: myStore.address || '',
                image: myStore.image,
                rating: myStore.rating,
                openingTime: myStore.openingTime || '09:00',
                closingTime: myStore.closingTime || '21:00',
                mobile: myStore.mobile || '',
                timingType: myStore.timingType || 'daily',
                deliveryType: myStore.deliveryType || (myStore.timing?.includes('[scheduled]') ? 'scheduled' : 'instant'),
                deliveryTimes: Array.isArray(myStore.deliveryTimes) && myStore.deliveryTimes.length > 0 ? myStore.deliveryTimes : defaultWorkingSlots,
                deliveryCharge: myStore.deliveryCharge !== undefined && myStore.deliveryCharge !== null ? myStore.deliveryCharge : 20,
                category: resolvedCats,
                location: myStore.location || ''
            });
        }
    }, [isStoreAdmin, myStore, stores, editingStore, categories]);

    // Add back button logic for Store Admin? Maybe not needed if we force view.
    const handleBackToList = () => {
        if (isStoreAdmin) return; // Store admin doesn't go back to list
        setView('list');
    };

    const defaultWorkingSlots = [
        '09:00', '10:00', '11:00', '12:00', '13:00', '14:00',
        '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'
    ];

    const allDeliverySlots = useMemo(() => {
        const slots = [];
        for (let i = 0; i < 24; i++) {
            for (let j = 0; j < 60; j += 30) {
                const hour = i.toString().padStart(2, '0');
                const minute = j.toString().padStart(2, '0');
                const timeString = `${hour}:${minute}`;
                const displayTime = formatDeliveryRange(timeString);
                slots.push({ id: timeString, label: displayTime, hour: i });
            }
        }
        return slots;
    }, []);

    const [storeForm, setStoreForm] = useState({
        name: '',
        address: '',
        image: '',
        rating: 4.5,
        openingTime: '09:00',
        closingTime: '21:00',
        mobile: '',
        timingType: 'daily',
        deliveryType: 'instant',
        deliveryTimes: defaultWorkingSlots,
        deliveryCharge: 20,
        category: [],
        location: ''
    });
    const [productForm, setProductForm] = useState({
        title: '',
        price: '',
        category: '',
        subcategory: [],
        description: '',
        image: '',
        sliderImages: [],
        stock: 0,
        unit: '',
        useTimeLimit: false,
        openingTime: '00:00',
        closingTime: '23:59'
    });
    const [mentionInput, setMentionInput] = useState('');

    const handleStoreImageUpload = async (e) => {
        const file = e.target.files[0];
        if (file) {
            try {
                const imageUrl = await uploadImage(file);
                setStoreForm({ ...storeForm, image: imageUrl });
            } catch (error) {
                console.error('Store image upload failed:', error);
                alert(t('Failed to upload image. Please try again.'));
            }
        }
    };

    const handleProductImageUpload = async (e, isSlider = false) => {
        const files = Array.from(e.target.files);
        if (files.length > 0) {
            try {
                if (isSlider) {
                    // Upload all slider images
                    const promises = files.map(file => uploadImage(file));
                    const urls = await Promise.all(promises);
                    setProductForm(prev => ({ ...prev, sliderImages: [...prev.sliderImages, ...urls] }));
                } else {
                    // Single image upload
                    const imageUrl = await uploadImage(files[0]);
                    setProductForm(prev => ({ ...prev, image: imageUrl }));
                }
            } catch (error) {
                console.error('Product image upload failed:', error);
                alert(t('Failed to upload image. Please try again.'));
            }
        }
    };

    const removeSliderImage = (index) => {
        setProductForm(prev => ({
            ...prev,
            sliderImages: prev.sliderImages.filter((_, i) => i !== index)
        }));
    };

    const handleEditStore = (store) => {
        setEditingStore(store);

        const storeCategories = Array.isArray(store.type) ? store.type : (store.type ? [store.type] : []);
        const matchedOfficialCats = categories
            .filter(cat => storeCategories.some(c => areCategoriesMatching(c, cat)))
            .map(cat => cat.name);
        const resolvedCats = matchedOfficialCats.length > 0 ? matchedOfficialCats : storeCategories;

        const operatingSlots = store.timingType === 'daily' ? getStoreOperatingSlots(store) : [];
        setStoreForm({
            name: store.name,
            address: store.address || '',
            image: store.image,
            rating: store.rating,
            openingTime: store.openingTime || '09:00',
            closingTime: store.closingTime || '21:00',
            mobile: store.mobile || '',
            timingType: store.timingType || 'daily',
            deliveryType: store.deliveryType || (store.timing?.includes('[scheduled]') ? 'scheduled' : 'instant'),
            deliveryTimes: Array.isArray(store.deliveryTimes) && store.deliveryTimes.length > 0 
                ? store.deliveryTimes 
                : (operatingSlots.length > 0 ? operatingSlots : defaultWorkingSlots),
            deliveryCharge: store.deliveryCharge !== undefined && store.deliveryCharge !== null ? store.deliveryCharge : 20,
            category: resolvedCats,
            location: store.location || ''
        });
        setView('form');
    };

    const handleDeleteStore = async (id) => {
        if (window.confirm(t('Are you sure you want to delete this store?'))) {
            try {
                await deleteStore(id);
                alert(t('Store deleted successfully!'));
            } catch (error) {
                console.error('Error deleting store:', error);
                alert(t('Failed to delete store. Please try again.'));
            }
        }
    };

    const handleStoreSubmit = async (e) => {
        e.preventDefault();

        // Security verification check when Store Manager updates store address (password: ILYmartstore@2026)
        const isAddressChanged = !editingStore || storeForm.address !== (editingStore.address || '');
        if ((isStoreAdmin || isInsideMyStore) && isAddressChanged && !securityVerified) {
            setShowSecurityModal(true);
            return;
        }

        // Generate timing string from time fields for backward compatibility
        const formatTime = (time24) => {
            const [hours, minutes] = time24.split(':');
            const hour = parseInt(hours);
            const period = hour >= 12 ? 'PM' : 'AM';
            const hour12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
            return `${hour12}:${minutes} ${period}`;
        };

        const timingString = `${formatTime(storeForm.openingTime)} - ${formatTime(storeForm.closingTime)}`;

        const currentTypes = Array.isArray(editingStore?.type) ? editingStore.type : (editingStore?.type ? [editingStore.type] : []);
        const resolvedTypes = storeForm.category.length > 0
            ? storeForm.category
            : (currentTypes.length > 0 ? currentTypes : ['General Store']);

        const storeData = {
            name: storeForm.name,
            type: resolvedTypes, // Use selected categories
            address: storeForm.address,
            mobile: storeForm.mobile,
            timing: timingString,
            openingTime: storeForm.openingTime,
            closingTime: storeForm.closingTime,
            timingType: storeForm.timingType,
            deliveryType: storeForm.deliveryType || 'instant',
            deliveryTimes: storeForm.deliveryType === 'scheduled' ? (storeForm.deliveryTimes || defaultWorkingSlots) : [],
            deliveryCharge: (storeForm.deliveryCharge !== '' && storeForm.deliveryCharge !== undefined && storeForm.deliveryCharge !== null) ? Math.max(0, Number(storeForm.deliveryCharge)) : 20,

            image: storeForm.image,
            rating: storeForm.rating || 4.5,
            location: storeForm.location || ''
        };

        try {
            if (editingStore) {
                // Clone data to avoid mutating state directly if we were using it elsewhere
                const updateData = { ...storeData };

                // Don't send proxy URL for image
                if (updateData.image && (updateData.image.includes(API_BASE_URL) || updateData.image.includes('/api/stores'))) {
                    delete updateData.image;
                }

                await updateStore({ id: editingStore._id || editingStore.id, data: updateData });
                alert(t('Store updated successfully!'));
            } else {
                await addStore(storeData);
                alert(t('Store added successfully!'));
            }
            setStoreForm({ name: '', address: '', mobile: '', image: '', rating: 4.5, openingTime: '09:00', closingTime: '21:00', timingType: 'daily', deliveryType: 'instant', deliveryTimes: defaultWorkingSlots, deliveryCharge: 20, category: [], location: '' });
            setEditingStore(null);
            setView('list');
            setSecurityVerified(false);
        } catch (error) {
            alert(t('Failed to save store. Please try again.'));
            console.error('Error saving store:', error);
        }
    };

    const handleManageProducts = (store) => {
        setSelectedStore(store);
        setView('storeProducts');
    };

    const proceedToManageProducts = (store) => {
        setSelectedStore(store);
        setView('storeProducts');
    };

    const handleAddProductToStore = () => {
        const storeTypes = Array.isArray(selectedStore?.type) ? selectedStore.type : (selectedStore?.type ? [selectedStore.type] : []);
        const defaultCat = (storeTypes.length > 0 && categories.length > 0)
            ? (findCanonicalCategory(storeTypes[0], categories)?.name || storeTypes[0])
            : (categories[0]?.name || '');

        setProductForm({
            title: '',
            price: '',
            category: defaultCat,
            subcategory: [],
            description: '',
            image: '',
            sliderImages: [],
            stock: 0,
            unit: '',
            useTimeLimit: false,
            openingTime: '00:00',
            closingTime: '23:59'
        });
        setEditingProduct(null);
        setView('addProductToStore');
    };

    const handleEditProduct = (product) => {
        setEditingProduct(product);
        const canonicalCat = findCanonicalCategory(product.category, categories)?.name || product.category || '';
        const rawSubs = Array.isArray(product.subcategory) ? product.subcategory : (product.subcategory ? [product.subcategory] : []);
        const cleanSubs = rawSubs.filter(s => s && typeof s === 'string' && s.trim() !== '');

        // Extract any existing mentions/sizes if unit is empty
        let initialUnit = product.unit || product.mention || '';
        if (!initialUnit && product.description) {
            try {
                const parsed = parseProductDescription(product.description);
                if (parsed.mentions && parsed.mentions.length > 0) {
                    initialUnit = parsed.mentions.join(', ');
                }
            } catch (e) {}
        }

        setProductForm({
            title: product.title,
            price: product.price,
            category: canonicalCat,
            subcategory: cleanSubs,
            description: product.description,
            image: product.image,
            sliderImages: product.images || [],
            stock: product.stock || 0,
            unit: initialUnit,
            useTimeLimit: product.useTimeLimit || false,
            openingTime: product.openingTime || '00:00',
            closingTime: product.closingTime || '23:59'
        });
        setView('addProductToStore');
    };

    const handleDeleteProduct = async (productId) => {
        if (window.confirm(t('Are you sure you want to delete this product?'))) {
            try {
                await deleteProduct(productId);
                alert(t('Product deleted successfully!'));
            } catch (error) {
                console.error('Error deleting product:', error);
                alert(t('Failed to delete product. Please try again.'));
            }
        }
    };

    const handleDuplicateProduct = async (product) => {
        if (!window.confirm(t('Duplicate this product?'))) return;
        try {
            // Exclude system fields
            const { _id, id, createdAt, updatedAt, __v, ...rest } = product;

            // Ensure duplicate has the same storeId
            const newProduct = {
                ...rest,
                title: `${rest.title} (Copy)`,
                storeId: selectedStore._id || selectedStore.id, // Explicitly set storeId
                images: rest.images || [],
                image: rest.image
            };

            await addProduct(newProduct);
            alert(t('Product duplicated successfully!'));
        } catch (error) {
            console.error('Error duplicating product:', error);
        alert(t('Failed to duplicate product.'));
        }
    };

    const handleToggleStatus = async (store) => {
        const newManualStatus = !store.isManuallyClosed;
        const isCurrentlyClosedBySchedule = !isStoreOpen({ ...store, isManuallyClosed: false });

        try {
            await updateStore({
                id: store.id || store._id,
                data: { 
                    isManuallyClosed: newManualStatus,
                    isActive: true
                }
            });

            // If we just manually opened it but it's still closed by time
            if (!newManualStatus && isCurrentlyClosedBySchedule) {
                alert(t('Manual status set to Open, but store remains closed due to daily schedule.'));
            }
        } catch (error) {
            console.error('Error toggling store status:', error);
            alert(t('Failed to update store status.'));
        }
    };

    const handleToggleActive = async (store) => {
        const currentActive = store.isActive !== false;
        const newActive = !currentActive;
        const sId = store.id || store._id;

        // Optimistically update products belonging to this store
        queryClient.setQueriesData({ queryKey: ['products'] }, (old) => {
            const updateList = (list) => {
                if (!Array.isArray(list)) return list;
                return list.map(p => {
                    const pStoreId = p.storeId?._id || p.storeId;
                    if (String(pStoreId) === String(sId)) {
                        return { ...p, isAvailable: newActive };
                    }
                    return p;
                });
            };
            if (Array.isArray(old)) return updateList(old);
            if (old && Array.isArray(old.data)) return { ...old, data: updateList(old.data) };
            return old;
        });

        try {
            await updateStore({
                id: sId,
                data: { isActive: newActive }
            });
            queryClient.invalidateQueries(['products']);
        } catch (error) {
            console.error('Error toggling store active status:', error);
            queryClient.invalidateQueries(['products']);
            alert(t('Failed to update store status.'));
        }
    };

    const handleToggleStoreDeliveryType = async (store) => {
        const sId = store.id || store._id;
        const currentlyScheduled = storeDeliveryOverrides[sId] !== undefined
            ? storeDeliveryOverrides[sId] === 'scheduled'
            : isStoreScheduled(store);
        const newDeliveryType = currentlyScheduled ? 'instant' : 'scheduled';
        const rawTiming = (store.timing || '9:00 AM - 9:00 PM').replace(/\s*\[scheduled\]/g, '').trim();
        const newTiming = newDeliveryType === 'scheduled' ? `${rawTiming} [scheduled]` : rawTiming;

        // 1. Instant synchronous local state update (0ms instant UI flip)
        setStoreDeliveryOverrides(prev => ({ ...prev, [sId]: newDeliveryType }));

        // 2. Also mutate the store object directly in-place so all references reflect it immediately
        store.deliveryType = newDeliveryType;
        store.timing = newTiming;

        // 3. Update React Query store lists cache immediately
        const updateStoreList = (old) => {
            if (!Array.isArray(old)) return old;
            return old.map(s => {
                if (String(s._id || s.id) === String(sId)) {
                    return { ...s, deliveryType: newDeliveryType, timing: newTiming };
                }
                return s;
            });
        };
        queryClient.setQueryData(storeKeys.lists(), updateStoreList);
        queryClient.setQueriesData({ queryKey: storeKeys.all }, (old) => {
            if (Array.isArray(old)) return updateStoreList(old);
            if (old && Array.isArray(old.data)) return { ...old, data: updateStoreList(old.data) };
            return old;
        });

        // 4. Update localStorage cache so refresh/reloads retain the new state
        try {
            const raw = localStorage.getItem('homly_cached_stores_v1');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    const updated = updateStoreList(parsed);
                    localStorage.setItem('homly_cached_stores_v1', JSON.stringify(updated));
                }
            }
        } catch (e) {}

        // 5. Persist to backend without disruptive refetch
        try {
            await apiService.updateStore(sId, {
                deliveryType: newDeliveryType,
                timing: newTiming
            });
        } catch (error) {
            console.error('Error toggling store delivery type:', error);
            setStoreDeliveryOverrides(prev => ({ ...prev, [sId]: currentlyScheduled ? 'scheduled' : 'instant' }));
            queryClient.invalidateQueries({ queryKey: storeKeys.all });
            alert(t('Failed to update delivery timing mode.'));
        }
    };

    const handleProductSubmit = async (e) => {
        e.preventDefault();

        if (!selectedStore && !isStoreAdmin) {
            alert(t('No store selected. Please select a store or choose "None".'));
            return;
        }

        const imagesArray = productForm.sliderImages.length > 0
            ? productForm.sliderImages
            : (productForm.image ? [productForm.image] : []);

        const cleanSubcategories = Array.from(new Set(
            (Array.isArray(productForm.subcategory) ? productForm.subcategory : [productForm.subcategory])
                .filter(s => s && typeof s === 'string' && s.trim() !== '')
        ));

        const canonicalCat = findCanonicalCategory(productForm.category, categories)?.name || productForm.category;

        // Synchronize mentions inside structured description if present
        let updatedDescription = productForm.description;
        const unitSizes = (productForm.unit || '')
            .split(/[,|]+/)
            .map(s => s.trim())
            .filter(Boolean);

        if (updatedDescription) {
            try {
                const parsedDesc = parseProductDescription(updatedDescription);
                updatedDescription = serializeProductDescription({
                    blocks: parsedDesc.blocks && parsedDesc.blocks.length > 0 ? parsedDesc.blocks : [{ type: 'normal', content: '' }],
                    mentions: unitSizes
                });
            } catch (e) {
                console.warn('Could not sync mentions to description:', e);
            }
        }

        const productData = {
            title: productForm.title,
            description: updatedDescription || productForm.description,
            category: canonicalCat,
            subcategory: cleanSubcategories,
            price: parseFloat(productForm.price),
            storeId: (selectedStore?.id === 'none' || !selectedStore) ? null : (selectedStore._id || selectedStore.id),
            image: productForm.image || imagesArray[0],
            images: imagesArray,
            unit: productForm.unit,
            mention: productForm.unit,
            useTimeLimit: productForm.useTimeLimit,
            openingTime: productForm.openingTime,
            closingTime: productForm.closingTime
        };

        try {
            if (editingProduct) {
                const updateData = { ...productData };

                // Don't send proxy URL for main image
                if (updateData.image && (updateData.image.includes(API_BASE_URL) || updateData.image.includes('/api/products'))) {
                    delete updateData.image;
                }

                // Filter out proxy URLs from slider images if they exist
                if (updateData.images && updateData.images.length > 0) {
                    updateData.images = updateData.images.filter(img =>
                        !img.includes(API_BASE_URL) && !img.includes('/api/products')
                    );
                }

                await updateProduct({ id: editingProduct._id || editingProduct.id, data: updateData });
                try {
                    if (refreshData) await refreshData();
                } catch (e) {}
                alert(t('Product updated successfully!'));
            } else {
                await addProduct(productData);
                try {
                    if (refreshData) await refreshData();
                } catch (e) {}
                alert(t('Product added to store successfully!'));
            }
            setView('storeProducts');
        } catch (error) {
            console.error('Error saving product:', error);
            const errorMessage = error.response?.data?.message || error.message || t('Failed to save product. Please try again.');
            alert(`${t('Error')}: ${errorMessage}`);
        }
    };

    // Products for currently selected store
    const storeProds = useMemo(() => {
        if (!selectedStore) return [];
        return products.filter(p => {
            const pStoreId = p.storeId?._id || p.storeId;
            const targetId = selectedStore._id || selectedStore.id;
            return targetId === 'none' 
                ? (!pStoreId || pStoreId === 'none') 
                : (pStoreId == targetId || String(pStoreId) === String(targetId));
        });
    }, [products, selectedStore]);

    // Products grouped by Category, then by Subcategory
    const groupedStoreProducts = useMemo(() => {
        const query = storeProductSearch.trim().toLowerCase();
        const filtered = storeProds.filter(p => {
            if (!query) return true;
            const titleMatch = (p.title || '').toLowerCase().includes(query);
            const catMatch = (p.category || '').toLowerCase().includes(query);
            const subMatch = Array.isArray(p.subcategory)
                ? p.subcategory.some(s => String(s).toLowerCase().includes(query))
                : String(p.subcategory || '').toLowerCase().includes(query);
            const descMatch = (p.description || '').toLowerCase().includes(query);
            const priceMatch = String(p.price || '').includes(query);
            return titleMatch || catMatch || subMatch || descMatch || priceMatch;
        });

        const catMap = new Map();

        filtered.forEach(prod => {
            const rawCat = (prod.category || '').trim();
            const canonicalCat = findCanonicalCategory(rawCat, categories);
            const catKey = canonicalCat?.name || rawCat || '__uncategorized__';
            const catDisplayName = canonicalCat?.name || rawCat || t('Uncategorized');

            if (!catMap.has(catKey)) {
                catMap.set(catKey, {
                    categoryKey: catKey,
                    categoryName: catDisplayName,
                    canonicalCat,
                    products: []
                });
            }
            catMap.get(catKey).products.push(prod);
        });

        // Sort categories: official categories order first, then alphabetical
        const sortedCategories = Array.from(catMap.values()).sort((a, b) => {
            const idxA = categories.findIndex(c => areCategoriesMatching(a.categoryKey, c));
            const idxB = categories.findIndex(c => areCategoriesMatching(b.categoryKey, c));
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return a.categoryName.localeCompare(b.categoryName);
        });

        return sortedCategories.map(catGroup => {
            const subMap = new Map();
            const officialSubs = catGroup.canonicalCat?.subcategories || [];

            catGroup.products.forEach(prod => {
                let primarySub = null;
                if (Array.isArray(prod.subcategory) && prod.subcategory.length > 0) {
                    primarySub = prod.subcategory.find(s => s && typeof s === 'string' && s.trim() !== '')?.trim() || null;
                } else if (typeof prod.subcategory === 'string' && prod.subcategory.trim() !== '') {
                    primarySub = prod.subcategory.trim();
                }

                let resolvedSubKey = '__general__';
                let resolvedSubName = t('General / Other');

                if (primarySub) {
                    const matchedOfficial = officialSubs.find(os => areSubcategoriesMatching(os, primarySub));
                    resolvedSubKey = matchedOfficial || primarySub;
                    resolvedSubName = matchedOfficial || primarySub;
                }

                if (!subMap.has(resolvedSubKey)) {
                    subMap.set(resolvedSubKey, {
                        subKey: resolvedSubKey,
                        subName: resolvedSubName,
                        isGeneral: resolvedSubKey === '__general__',
                        products: []
                    });
                }
                subMap.get(resolvedSubKey).products.push(prod);
            });

            // Sort subcategories: official subcategory order first, then '__general__' at the end
            const sortedSubs = Array.from(subMap.values()).sort((a, b) => {
                if (a.isGeneral) return 1;
                if (b.isGeneral) return -1;
                const idxA = officialSubs.findIndex(os => areSubcategoriesMatching(os, a.subKey));
                const idxB = officialSubs.findIndex(os => areSubcategoriesMatching(os, b.subKey));
                if (idxA !== -1 && idxB !== -1) return idxA - idxB;
                if (idxA !== -1) return -1;
                if (idxB !== -1) return 1;
                return a.subName.localeCompare(b.subName);
            });

            return {
                ...catGroup,
                subcategories: sortedSubs
            };
        });
    }, [storeProds, storeProductSearch, categories, t]);

    // Price update debounce timers to allow rapid stepping without network flooding
    const priceUpdateTimers = useRef({});

    const handlePriceChange = (product, delta) => {
        const productId = product._id || product.id;
        const currentPrice = Number(product.price) || 0;
        const nextPrice = Math.max(0, currentPrice + delta);
        if (nextPrice === currentPrice) return;

        // 1. Instant optimistic update in React Query cache
        queryClient.setQueryData(['products'], (old) => {
            const oldData = Array.isArray(old) ? old : (old?.data || []);
            return oldData.map(p =>
                (p._id || p.id) === productId
                    ? { ...p, price: nextPrice }
                    : p
            );
        });

        // 2. Debounce API call by 350ms to automatically persist to backend
        if (priceUpdateTimers.current[productId]) {
            clearTimeout(priceUpdateTimers.current[productId]);
        }

        priceUpdateTimers.current[productId] = setTimeout(async () => {
            try {
                await updateProduct({
                    id: productId,
                    data: { ...product, price: nextPrice }
                });
            } catch (error) {
                console.error('Failed to update product price:', error);
                queryClient.invalidateQueries(['products']);
            } finally {
                delete priceUpdateTimers.current[productId];
            }
        }, 350);
    };

    const handlePriceDirectChange = (product, newPriceVal) => {
        const productId = product._id || product.id;
        const nextPrice = Math.max(0, Number(newPriceVal) || 0);

        queryClient.setQueryData(['products'], (old) => {
            const oldData = Array.isArray(old) ? old : (old?.data || []);
            return oldData.map(p =>
                (p._id || p.id) === productId
                    ? { ...p, price: nextPrice }
                    : p
            );
        });

        if (priceUpdateTimers.current[productId]) {
            clearTimeout(priceUpdateTimers.current[productId]);
        }

        priceUpdateTimers.current[productId] = setTimeout(async () => {
            try {
                await updateProduct({
                    id: productId,
                    data: { ...product, price: nextPrice }
                });
            } catch (error) {
                console.error('Failed to update product price:', error);
                queryClient.invalidateQueries(['products']);
            } finally {
                delete priceUpdateTimers.current[productId];
            }
        }, 500);
    };

    const renderProductRow = (product) => {
        const isGold = product.isGold || false;
        const isAvailable = product.isAvailable !== false;
        const productId = product._id || product.id;

        return (
            <SortableProductRow key={productId} product={product}>
                <td className="p-4 w-10">
                    <input
                        type="checkbox"
                        checked={selectedStoreProductIds.includes(productId)}
                        onChange={() => toggleSelectStoreProduct(productId)}
                        className="w-4 h-4 rounded accent-red-600 cursor-pointer"
                        onClick={(e) => e.stopPropagation()}
                    />
                </td>
                <td className="p-4">
                    {!isStoreAdmin && (
                        <DragHandle className="text-gray-400 hover:text-gray-600">
                            <GripVertical size={20} />
                        </DragHandle>
                    )}
                </td>
                <td className="p-4">
                    <div 
                        onClick={(e) => handleDirectTableImageClick(product, e)}
                        title={t('Click to upload new photo')}
                        className="relative w-12 h-12 rounded-lg overflow-hidden bg-white border border-gray-200 dark:border-gray-700 cursor-pointer group shadow-xs hover:border-[#2E5A2E] dark:hover:border-[#CBF9B2] transition-all"
                    >
                        <img
                            src={product.image || `${API_BASE_URL}/products/${productId}/image`}
                            onError={(e) => { e.target.onerror = null; e.target.src = 'https://placehold.co/100x100?text=No+Image'; }}
                            alt={product.title}
                            className="w-12 h-12 object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white">
                            <Camera size={14} className="drop-shadow-xs" />
                            <span className="text-[7.5px] font-bold leading-none mt-0.5 uppercase tracking-tighter">Edit</span>
                        </div>
                        {uploadingProductId === productId && (
                            <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-20">
                                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                            </div>
                        )}
                        {product.unit && uploadingProductId !== productId && (
                            <span className="absolute bottom-0 right-0 bg-white/70 backdrop-blur-[2px] text-black text-[9px] font-medium px-1.5 py-0.5 rounded-tl-md shadow-sm z-10 leading-none flex items-center justify-center pointer-events-none">
                                {product.unit}
                            </span>
                        )}
                    </div>
                </td>
                <td className="p-4 font-medium text-gray-900 dark:text-white">
                    <div className="flex flex-col">
                        <div className="max-w-[160px] sm:max-w-xs">
                            {renderBilingualTitle(product.title, language, {
                                mainClassName: 'truncate',
                                subClassName: 'text-xs text-gray-500 dark:text-gray-400 truncate'
                            })}
                        </div>
                        {product.useTimeLimit && (
                            <div className={`mt-1 text-[10px] font-black uppercase tracking-wider ${isProductScheduled(product) ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                                <span className="flex items-center gap-1">
                                    <Clock size={10} />
                                    <span>{t('TIMED')}</span>
                                </span>
                                <span className="opacity-70 whitespace-nowrap block font-normal normal-case tracking-normal">{formatTime12h(product.openingTime)} - {formatTime12h(product.closingTime)}</span>
                            </div>
                        )}
                    </div>
                </td>
                <td className="p-4 font-medium text-gray-900 dark:text-white">
                    {(() => {
                        const fullCat = t(product.category);
                        const bracketIndex = fullCat?.indexOf('(');
                        let mainCat = fullCat;
                        let bracketText = '';

                        if (bracketIndex !== -1) {
                            mainCat = fullCat.substring(0, bracketIndex).trim();
                            bracketText = fullCat.substring(bracketIndex).trim();
                        }

                        return (
                            <div className="flex flex-col max-w-[150px]">
                                <span className="text-sm truncate" title={mainCat}>{mainCat}</span>
                                {bracketText && (
                                    <span className="text-xs text-gray-500 dark:text-gray-400 truncate" title={bracketText}>{bracketText}</span>
                                )}
                                {selectedStore?.id !== 'none' && product.subcategory && Array.isArray(product.subcategory) && product.subcategory.length > 0 && (
                                    <span className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5" title={product.subcategory.join(', ')}>
                                        {product.subcategory.join(', ')}
                                    </span>
                                )}
                                {selectedStore?.id !== 'none' && product.subcategory && typeof product.subcategory === 'string' && (
                                    <span className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5" title={product.subcategory}>
                                        {product.subcategory}
                                    </span>
                                )}
                            </div>
                        );
                    })()}
                </td>
                <td className="p-4 font-medium text-gray-900 dark:text-white whitespace-nowrap">
                    <div className="inline-flex items-center gap-1 bg-gray-50 dark:bg-gray-700/60 border border-gray-200 dark:border-gray-600 rounded-xl px-1.5 py-1 shadow-2xs">
                        {/* Left Triangle: Decrease */}
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                handlePriceChange(product, -1);
                            }}
                            className="w-5 h-5 flex items-center justify-center rounded-md text-gray-500 hover:text-white hover:bg-[#2E5A2E] active:scale-90 transition-all cursor-pointer select-none"
                            title={t('Decrease price')}
                        >
                            <svg viewBox="0 0 10 10" className="w-2.5 h-2.5 fill-current">
                                <polygon points="7,2 2,5 7,8" />
                            </svg>
                        </button>

                        {/* Price display with optional direct edit */}
                        <div className="flex items-center font-bold text-gray-900 dark:text-white text-sm px-0.5 min-w-[48px] justify-center">
                            <span className="text-xs text-gray-500 mr-0.5 select-none">₹</span>
                            <input
                                type="number"
                                min="0"
                                step="any"
                                value={product.price ?? ''}
                                onChange={(e) => {
                                    const val = parseFloat(e.target.value);
                                    handlePriceDirectChange(product, isNaN(val) ? 0 : val);
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="w-12 text-center font-bold bg-transparent outline-none border-b border-transparent hover:border-gray-300 focus:border-[#2E5A2E] text-gray-900 dark:text-white text-sm p-0 m-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                        </div>

                        {/* Right Triangle: Increase */}
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                handlePriceChange(product, +1);
                            }}
                            className="w-5 h-5 flex items-center justify-center rounded-md text-gray-500 hover:text-white hover:bg-[#2E5A2E] active:scale-90 transition-all cursor-pointer select-none"
                            title={t('Increase price')}
                        >
                            <svg viewBox="0 0 10 10" className="w-2.5 h-2.5 fill-current">
                                <polygon points="3,2 8,5 3,8" />
                            </svg>
                        </button>
                    </div>
                </td>
                <td className="p-4">
                    <button
                        onClick={async () => {
                            if (isStoreAdmin) return;
                            const currentGold = product.isGold || false;

                            // Optimistic update
                            queryClient.setQueryData(['products'], (old) => {
                                const oldData = Array.isArray(old) ? old : (old?.data || []);
                                return oldData.map(p =>
                                    (p._id || p.id) === productId
                                        ? { ...p, isGold: !currentGold }
                                        : p
                                );
                            });

                            try {
                                await updateProduct({
                                    id: productId,
                                    data: { ...product, isGold: !currentGold }
                                });
                            } catch (error) {
                                // Rollback
                                queryClient.setQueryData(['products'], (old) => {
                                    const oldData = Array.isArray(old) ? old : (old?.data || []);
                                    return oldData.map(p =>
                                        (p._id || p.id) === productId
                                            ? { ...p, isGold: currentGold }
                                            : p
                                    );
                                });
                                console.error('Failed to toggle gold status:', error);
                                alert(t('Failed to update status'));
                            }
                        }}
                        disabled={isStoreAdmin}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-yellow-500 ${product.isGold ? 'bg-yellow-400' : 'bg-gray-200 dark:bg-gray-600'} ${isStoreAdmin ? 'opacity-70 cursor-not-allowed' : ''}`}
                        title={isStoreAdmin ? (product.isGold ? t('Free Delivery Product') : t('Standard Product')) : (product.isGold ? t('Disable Free Delivery') : t('Enable Free Delivery'))}
                    >
                        <span
                            className={`${product.isGold ? 'translate-x-6' : 'translate-x-1'} inline-block h-4 w-4 transform rounded-full bg-white transition-transform duration-200 ease-in-out`}
                        />
                    </button>
                </td>
                <td className="p-4">
                    <button
                        onClick={async () => {
                            const currentStatus = product.isAvailable !== false;

                            // Optimistic update - instant UI response
                            queryClient.setQueryData(['products'], (old) => {
                                const oldData = Array.isArray(old) ? old : (old?.data || []);
                                return oldData.map(p =>
                                    (p._id || p.id) === productId
                                        ? { ...p, isAvailable: !currentStatus }
                                        : p
                                );
                            });

                            try {
                                await updateProduct({
                                    id: productId,
                                    data: { ...product, isAvailable: !currentStatus }
                                });
                            } catch (error) {
                                // Rollback on error
                                queryClient.setQueryData(['products'], (old) => {
                                    const oldData = Array.isArray(old) ? old : (old?.data || []);
                                    return oldData.map(p =>
                                        (p._id || p.id) === productId
                                            ? { ...p, isAvailable: currentStatus }
                                            : p
                                    );
                                });
                                console.error('Failed to toggle availability:', error);
                                alert(t('Failed to update status'));
                            }
                        }}
                        className={`p-2 rounded-xl transition-all active:scale-90 flex items-center gap-1.5 text-xs font-semibold ${
                            product.isAvailable === false
                                ? 'bg-red-50 dark:bg-red-900/20 text-red-500'
                                : 'bg-gray-100 dark:bg-gray-700 text-gray-500 hover:text-gray-700'
                        }`}
                        title={product.isAvailable === false ? t('Unhide Product') : t('Hide Product')}
                    >
                        {product.isAvailable === false ? <EyeOff size={18} /> : <Eye size={18} />}
                        <span>{product.isAvailable === false ? t('Hidden') : t('Hide')}</span>
                    </button>
                    {!isProductScheduled(product) && product.isAvailable !== false && (
                        <div className="mt-1 text-[9px] font-black uppercase text-amber-500 tracking-tighter text-center leading-none">
                            {t('Auto Off')}
                        </div>
                    )}
                </td>
                <td className="p-4">
                    <div className="flex gap-3 justify-end items-center">
                        <button
                            onClick={() => handleDuplicateProduct(product)}
                            className="p-2 text-[#2E5A2E] hover:bg-[#E8F5E9] dark:hover:bg-[#2E5A2E]/20 rounded-lg transition-colors"
                            title={t('Duplicate Product')}
                        >
                            <Copy size={20} />
                        </button>
                        <button
                            onClick={() => handleEditProduct(product)}
                            className="p-2 text-[#2E5A2E] hover:bg-[#E8F5E9] dark:hover:bg-[#2E5A2E]/20 rounded-lg transition-colors"
                            title={t('Edit Product')}
                        >
                            <Edit2 size={20} />
                        </button>
                        <button
                            onClick={() => handleDeleteProduct(productId)}
                            className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                            title={t('Delete Product')}
                        >
                            <Trash2 size={20} />
                        </button>
                    </div>
                </td>
            </SortableProductRow>
        );
    };

    return (
        <div className="max-w-6xl">
            {/* Header */}
            {/* Dynamic Header for all views */}
            {!hideHeader && (
            <div className="flex justify-between items-center mb-6 gap-3">
                <div className="flex items-center gap-2 min-w-0 flex-1 relative">
                    {(view !== 'list' || isStoreAdmin) && (
                        <button
                            onClick={() => {
                                if (view === 'addProductToStore') {
                                    setView('storeProducts');
                                } else if (view === 'form' || view === 'storeProducts') {
                                    setView('list');
                                } else if (onBackToOrders) {
                                    onBackToOrders();
                                } else {
                                    navigate(-1);
                                }
                            }}
                            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors text-gray-700 dark:text-gray-200 flex-shrink-0 z-10"
                            title={t('Back')}
                        >
                            <ArrowLeft size={24} />
                        </button>
                    )}
                    <h2 className={`text-xl md:text-2xl text-gray-900 dark:text-white truncate flex items-center gap-2 ${view === 'list' && isStoreAdmin ? 'font-bold text-center flex-1 text-2xl pr-8' : 'font-normal'}`}>
                        {view === 'list' ? (!isStoreAdmin ? t('Manage Stores') : t('My Store')) :
                            view === 'form' ? (editingStore ? t('Edit Store') : t('Add New Store')) :
                                view === 'storeProducts' ? `${selectedStore?.name || ''}` :
                                    view === 'addProductToStore' ? (editingProduct ? t('Edit Product') : `${t('Add Product')}`) :
                                        t('Manage Stores')}
                    </h2>
                </div>

                <div className="flex gap-2 flex-shrink-0">

                    {view === 'list' && !isStoreAdmin && (
                        <button
                            onClick={() => {
                                setEditingStore(null);
                                setStoreForm({ name: '', address: '', image: '', rating: 4.5, openingTime: '09:00', closingTime: '21:00', mobile: '', timingType: 'daily', deliveryType: 'instant', deliveryTimes: defaultWorkingSlots, deliveryCharge: 20, category: [], location: '' });
                                setView('form');
                            }}
                            className="flex items-center gap-2 px-4 py-2 bg-[#2E5A2E] text-white rounded-xl hover:bg-[#1a3d1a] transition-colors font-bold shadow-sm"
                        >
                            <Plus size={20} />
                            {t('Add New Store')}
                        </button>
                    )}

                    {view === 'storeProducts' && (
                        <button
                            onClick={handleAddProductToStore}
                            className="flex items-center gap-2 px-3 py-2 md:px-4 md:py-2 bg-[#2E5A2E] text-white rounded-xl hover:bg-[#1a3d1a] transition-colors text-sm md:text-base whitespace-nowrap font-bold shadow-sm"
                        >
                            <Plus size={18} className="md:w-5 md:h-5" />
                            {t('Add Product')}
                        </button>
                    )}

                </div>
            </div>
            )}

            {view === 'list' && (
                <>
                    {/* Search Bar - Hide for Store Admin */}
                    {!isStoreAdmin && (
                        <div className="mb-4">
                            <div className="relative">
                                <input
                                    type="text"
                                    placeholder={t('Search by store name or location...')}
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="w-full pl-10 pr-4 py-3 rounded-2xl border border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#7CA90E] outline-none"
                                />
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                            </div>
                        </div>
                    )}

                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                        <SortableContext items={displayedStores.map(s => s.id || s._id)} strategy={rectSortingStrategy}>
                            <div className={isStoreAdmin ? "max-w-md mx-auto w-full pb-12" : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"}>
                                {displayedStores.map(store => {
                                    const isTimeOpen = isStoreOpen({ ...store, isManuallyClosed: false });
                                    const isOpen = isStoreOpen(store);
                                    const isClosed = !isOpen;

                                    return (
                                        <SortableStoreCard key={store.id || store._id} store={store}>
                                            <div className={`group relative bg-white dark:bg-gray-800 rounded-3xl border border-gray-100 dark:border-gray-700 overflow-hidden shadow-sm flex flex-col ${isStoreAdmin ? 'w-full shadow-md' : 'h-full'} transition-all duration-300 ${isClosed ? '' : ''}`}>
                                                <div className={`relative ${isStoreAdmin ? 'h-48 sm:h-52' : 'h-44'} overflow-hidden ${isClosed ? 'opacity-60' : ''}`}>
                                                    {!isStoreAdmin && (
                                                        <DragHandle className="absolute top-3 left-3 z-30 p-2 bg-black/50 hover:bg-black/70 text-white rounded-xl backdrop-blur-md transition-all border border-white/10 shadow-lg">
                                                            <GripVertical size={18} />
                                                        </DragHandle>
                                                    )}

                                                    <img
                                                        src={store.image || `${API_BASE_URL}/stores/${store.id || store._id}/image`}
                                                        onError={(e) => { e.target.onerror = null; e.target.src = 'https://placehold.co/400x300?text=No+Image'; }}
                                                        alt={store.name}
                                                        className={`w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-110 ${isClosed ? '' : ''}`}
                                                    />

                                                    {/* Status Badge - Floating Glassmorphism */}
                                                    <div className="absolute top-3 right-3 z-20">
                                                        <div className={`backdrop-blur-md px-3 py-1 rounded-full border border-white/20 flex items-center gap-1.5 ${store.isManuallyClosed
                                                            ? 'bg-gray-500/80 text-white'
                                                            : !isOpen
                                                                ? 'bg-gray-600/80 text-white'
                                                                : 'bg-emerald-500/80 text-white'
                                                            }`}>
                                                            <div className={`w-1.5 h-1.5 rounded-full ${isOpen ? 'bg-white animate-pulse' : 'bg-white/50'}`} />
                                                            <span className="text-[9px] font-bold uppercase tracking-wider whitespace-nowrap">
                                                                {!isOpen && !store.isManuallyClosed ? t('Closed') : store.isManuallyClosed ? t('Closed') : t('Open')}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    {/* Large Closed/Hidden Overlay */}
                                                    {store.isActive === false ? (
                                                        <div className="absolute inset-0 z-20 bg-black/40 flex items-center justify-center backdrop-blur-[1px]">
                                                            <span className="bg-red-600 text-white px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest shadow-lg animate-in fade-in zoom-in-95 duration-500">
                                                                {t('Hidden')}
                                                            </span>
                                                        </div>
                                                    ) : isClosed ? (
                                                        <div className="absolute inset-0 z-20 bg-black/10 flex items-center justify-center backdrop-blur-[1px]">
                                                            <span className="bg-gray-800 text-white px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest shadow-lg animate-in fade-in zoom-in-95 duration-500">
                                                                {t('Closed')}
                                                            </span>
                                                        </div>
                                                    ) : null}
                                                </div>

                                                <div className={`p-4 sm:p-5 flex flex-col ${isStoreAdmin ? '' : 'flex-grow'}`}>
                                                    <div className="mb-3">
                                                        <h3 className="text-lg font-bold text-gray-900 dark:text-white leading-tight line-clamp-1 group-hover:text-[#2E5A2E] dark:group-hover:text-[#8bc910] transition-colors duration-300">
                                                            {store.name}
                                                        </h3>
                                                        <div className="flex flex-wrap gap-1 mt-1">
                                                            {(Array.isArray(store.type) ? store.type : (store.type ? [store.type] : []))
                                                                .filter(catName => {
                                                                    const cat = categories.find(c => areCategoriesMatching(c, catName));
                                                                    return !cat || (!cat.isHidden && !cat.isHomeHidden);
                                                                })
                                                                .slice(0, 1)
                                                                .map((cat, idx) => (
                                                                    <span key={idx} className="text-[10px] font-bold text-[#2E5A2E] dark:text-[#CBF9B2] uppercase tracking-widest opacity-60">
                                                                        {t(cat)}
                                                                    </span>
                                                                ))}
                                                        </div>
                                                    </div>

                                                    {/* Quick Info */}
                                                    <div className="space-y-1.5 mb-3">
                                                        <div className="flex items-start gap-2 text-gray-500 dark:text-gray-400">
                                                            <MapPin size={14} className="mt-0.5 flex-shrink-0 text-[#2E5A2E] dark:text-[#7CA90E]" />
                                                            <span className="text-[11px] leading-tight line-clamp-1">{store.address || t('No address')}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2 text-gray-500 dark:text-gray-400">
                                                            <Clock size={14} className="flex-shrink-0 text-orange-500" />
                                                            <span className="text-[11px]">{store.timingType === 'permanent' ? t('Always Open') : `${formatTime12h(store.openingTime)} - ${formatTime12h(store.closingTime)}`}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2 text-gray-500 dark:text-gray-400">
                                                            <Truck size={14} className="flex-shrink-0 text-[#2E5A2E] dark:text-[#7CA90E]" />
                                                            <span className="text-[11px] font-semibold">
                                                                {t('Delivery Charge')}:{' '}
                                                                {(store.deliveryCharge !== undefined && store.deliveryCharge !== null ? Number(store.deliveryCharge) : 20) === 0
                                                                    ? <span className="text-emerald-600 dark:text-emerald-400 font-bold">{t('FREE')}</span>
                                                                    : <span className="text-gray-800 dark:text-gray-200 font-bold">₹{store.deliveryCharge !== undefined && store.deliveryCharge !== null ? store.deliveryCharge : 20}</span>}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    {/* Delivery Mode Toggle: Instant Delivery vs Schedule Timing */}
                                                    {(() => {
                                                        const sId = store.id || store._id;
                                                        const isScheduled = storeDeliveryOverrides[sId] !== undefined
                                                            ? storeDeliveryOverrides[sId] === 'scheduled'
                                                            : isStoreScheduled(store);
                                                        return (
                                                            <div className="pb-3">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleToggleStoreDeliveryType(store);
                                                                    }}
                                                                    className={`w-full py-2 px-3 rounded-xl border flex items-center justify-between text-xs font-bold transition-all active:scale-[0.98] cursor-pointer ${
                                                                        isScheduled
                                                                            ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/25 text-amber-800 dark:text-amber-300 shadow-xs'
                                                                            : 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/25 text-emerald-800 dark:text-emerald-300 shadow-xs'
                                                                    }`}
                                                                    title={isScheduled ? t('Click to switch to Instant Delivery') : t('Click to switch to Schedule Timing')}
                                                                >
                                                                    <div className="flex items-center gap-1.5">
                                                                        {isScheduled ? (
                                                                            <Clock size={15} className="text-amber-600 dark:text-amber-400 flex-shrink-0" />
                                                                        ) : (
                                                                            <Zap size={15} className="text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                                                                        )}
                                                                        <span>{isScheduled ? t('Schedule Timing') : t('Instant Delivery')}</span>
                                                                    </div>
                                                                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                                                                        isScheduled
                                                                            ? 'bg-amber-200/70 dark:bg-amber-800/50 text-amber-900 dark:text-amber-200'
                                                                            : 'bg-emerald-200/70 dark:bg-emerald-800/50 text-emerald-900 dark:text-emerald-200'
                                                                    }`}>
                                                                        {isScheduled ? t('Scheduled') : t('Instant')}
                                                                    </span>
                                                                </button>
                                                            </div>
                                                        );
                                                    })()}

                                                    {/* Admin Actions */}
                                                    <div className={`grid grid-cols-2 gap-2 pt-3.5 border-t border-gray-100 dark:border-gray-700/50 ${isStoreAdmin ? '' : 'mt-auto'}`}>
                                                        <button
                                                            onClick={(e) => { e.stopPropagation(); proceedToManageProducts(store); }}
                                                            className="flex items-center justify-center gap-2 py-2 bg-[#2E5A2E] text-white rounded-xl hover:bg-[#1a3d1a] transition-all text-[10px] font-bold uppercase tracking-wider"
                                                        >
                                                            <Package size={16} />
                                                            {t('Products')}
                                                        </button>

                                                        <div className="flex justify-end items-center gap-1">
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); handleToggleStatus(store); }}
                                                                disabled={!isOpen && !store.isManuallyClosed}
                                                                title={!isOpen && !store.isManuallyClosed ? t('Already closed by schedule') : store.isManuallyClosed ? t('Open Store') : t('Close Store')}
                                                                className={`p-2 rounded-xl transition-all active:scale-90 ${store.isManuallyClosed 
                                                                    ? 'bg-gray-100 dark:bg-gray-700 text-gray-400' 
                                                                    : !isOpen ? 'bg-gray-50 dark:bg-gray-800 text-gray-300 cursor-not-allowed' : 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600'}`}
                                                            >
                                                                <Power size={18} />
                                                            </button>
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); handleToggleActive(store); }}
                                                                title={store.isActive === false ? t('Unhide Store') : t('Hide Store')}
                                                                className={`p-2 rounded-xl transition-all active:scale-90 ${store.isActive === false 
                                                                    ? 'bg-red-50 dark:bg-red-900/20 text-red-500' 
                                                                    : 'bg-gray-100 dark:bg-gray-700 text-gray-400 hover:text-gray-600'}`}
                                                            >
                                                                {store.isActive === false ? <EyeOff size={18} /> : <Eye size={18} />}
                                                            </button>
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); handleEditStore(store); }}
                                                                className="p-2 text-[#2E5A2E] hover:bg-green-50 dark:hover:bg-green-900/20 rounded-xl transition-colors"
                                                            >
                                                                <Edit2 size={18} />
                                                            </button>
                                                            {!isStoreAdmin && (
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); handleDeleteStore(store.id || store._id); }}
                                                                    className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors"
                                                                >
                                                                    <Trash2 size={18} />
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </SortableStoreCard>
                                    );
                                })}
                                {displayedStores.length === 0 && (
                                    <div className="col-span-full text-center py-10 text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-800 rounded-2xl border border-dashed border-gray-300 dark:border-gray-700">
                                        {t('No stores found matching your search.')}
                                    </div>
                                )}
                            </div>
                        </SortableContext>
                    </DndContext>
                </>
            )}

            {view === 'form' && (
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-6">
                    <form id="store-edit-form" onSubmit={handleStoreSubmit} className="space-y-6">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Store Name')}</label>
                                <input
                                    type="text"
                                    value={storeForm.name}
                                    onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
                                    className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                                    required
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Address')}</label>
                                <input
                                    type="text"
                                    value={storeForm.address}
                                    onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })}
                                    className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                                    placeholder="e.g., 123 Main St"
                                    required
                                />
                            </div>

                            <div className="col-span-full">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                    Store GPS Location <span className="text-xs text-gray-400 font-normal ml-1">(optional — helps delivery route)</span>
                                </label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={storeForm.location || ''}
                                        onChange={(e) => {
                                            let val = e.target.value;
                                            const trimmed = val.trim();
                                            // Auto-convert coordinates like "9.628212, 78.627137"
                                            const coordMatch = trimmed.match(/^([-]?\d+\.\d+)[\s,+]+\s*([-]?\d+\.\d+)$/);
                                            if (coordMatch) {
                                                val = `https://www.google.com/maps?q=${coordMatch[1]},${coordMatch[2]}`;
                                            }
                                            setStoreForm({ ...storeForm, location: val });
                                        }}
                                        className="flex-1 px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none text-sm"
                                        placeholder="Paste coordinates (e.g. 9.6282, 78.6271) or Google Maps link"
                                        onPaste={async (e) => {
                                            const pasted = e.clipboardData.getData('text') || '';
                                            if (pasted.includes('maps.app.goo.gl') || pasted.includes('goo.gl')) {
                                                e.preventDefault();
                                                setStoreForm(prev => ({ ...prev, location: 'Resolving link...' }));
                                                try {
                                                    const controller = new AbortController();
                                                    const timeoutId = setTimeout(() => controller.abort(), 10000);
                                                    const res = await fetch(`${API_BASE_URL}/stores/resolve-map-link?url=${encodeURIComponent(pasted.trim())}`, { signal: controller.signal });
                                                    clearTimeout(timeoutId);
                                                    const data = await res.json();
                                                    if (data?.resolvedUrl && !data.resolvedUrl.includes('goo.gl')) {
                                                        setStoreForm(prev => ({ ...prev, location: data.resolvedUrl }));
                                                    } else {
                                                        setStoreForm(prev => ({ ...prev, location: '' }));
                                                        alert('Could not resolve this link. Please use Detect button or paste coordinates (e.g. 9.6282, 78.6271)');
                                                    }
                                                } catch (err) {
                                                    setStoreForm(prev => ({ ...prev, location: '' }));
                                                    alert('Could not resolve this link. Please use Detect button or paste coordinates (e.g. 9.6282, 78.6271)');
                                                }
                                            }
                                        }}
                                        onBlur={async (e) => {
                                            const val = e.target.value.trim();
                                            if (val.includes('maps.app.goo.gl') || val.includes('goo.gl')) {
                                                try {
                                                    const controller = new AbortController();
                                                    const timeoutId = setTimeout(() => controller.abort(), 10000);
                                                    const res = await fetch(`${API_BASE_URL}/stores/resolve-map-link?url=${encodeURIComponent(val)}`, { signal: controller.signal });
                                                    clearTimeout(timeoutId);
                                                    const data = await res.json();
                                                    if (data?.resolvedUrl && !data.resolvedUrl.includes('goo.gl')) {
                                                        setStoreForm(prev => ({ ...prev, location: data.resolvedUrl }));
                                                    }
                                                } catch (err) {}
                                            }
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            try {
                                                const pos = await new Promise((res, rej) =>
                                                    navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 12000 })
                                                );
                                                const { latitude, longitude } = pos.coords;
                                                setStoreForm(prev => ({ ...prev, location: `https://www.google.com/maps?q=${latitude},${longitude}` }));
                                            } catch {
                                                alert('Could not detect GPS. Please paste coordinates (e.g. 9.6282, 78.6271) manually.');
                                            }
                                        }}
                                        className="px-3 py-2 rounded-xl bg-[#2E5A2E] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 hover:bg-[#1a3d1a] active:scale-95 transition-transform"
                                    >
                                        <MapPin size={15} />
                                        Detect
                                    </button>
                                </div>
                                {storeForm.location ? (
                                    <div className="flex items-center gap-2.5 mt-1.5 flex-wrap">
                                        <p className="text-xs text-green-600 dark:text-green-400 font-medium">
                                            ✓ Location attached
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => openExternalLink(storeForm.location)}
                                            className="text-xs text-[#2E5A2E] dark:text-[#CBF9B2] font-bold hover:underline cursor-pointer"
                                        >
                                            Test Link ↗
                                        </button>
                                        {storeForm.location.includes('maps.app.goo.gl') && (
                                            <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                                                (Tip: maps.app.goo.gl is blocked by Indian ISPs. We recommend clicking Detect or pasting coordinates)
                                            </span>
                                        )}
                                    </div>
                                ) : (
                                    <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
                                        Tip: You can paste coordinates directly (e.g. 9.628212, 78.627137) or click Detect.
                                    </p>
                                )}
                            </div>

                            <div className="col-span-full bg-gray-50 dark:bg-gray-750 p-4 rounded-2xl border border-gray-200/80 dark:border-gray-700">
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2.5 bg-[#E8F5E9] dark:bg-[#2E5A2E]/30 text-[#2E5A2E] dark:text-[#CBF9B2] rounded-xl">
                                            <Clock size={20} />
                                        </div>
                                        <div>
                                            <h4 className="text-sm font-bold text-gray-900 dark:text-white">{t('Store Timing')}</h4>
                                            <p className="text-[10px] text-gray-500 dark:text-gray-400 tracking-tight">{t('Schedule opening and closing hours for this store')}</p>
                                        </div>
                                    </div>
                                    <label className="relative inline-flex items-center cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={storeForm.timingType === 'daily'}
                                            onChange={(e) => setStoreForm({ ...storeForm, timingType: e.target.checked ? 'daily' : 'permanent' })}
                                            className="sr-only peer"
                                        />
                                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-[#2E5A2E]"></div>
                                    </label>
                                </div>

                                {storeForm.timingType === 'daily' && (
                                    <div className="grid grid-cols-2 gap-4 mt-3 animate-in fade-in slide-in-from-top-2 duration-300">
                                        <div>
                                            <label className="block text-xs font-black uppercase tracking-widest text-gray-500 dark:text-gray-400 mb-1.5 ml-1">{t('Opening')}</label>
                                            <input
                                                type="time"
                                                value={storeForm.openingTime}
                                                onChange={(e) => setStoreForm({ ...storeForm, openingTime: e.target.value })}
                                                className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none text-sm"
                                                required={storeForm.timingType === 'daily'}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-black uppercase tracking-widest text-gray-500 dark:text-gray-400 mb-1.5 ml-1">{t('Closing')}</label>
                                            <input
                                                type="time"
                                                value={storeForm.closingTime}
                                                onChange={(e) => setStoreForm({ ...storeForm, closingTime: e.target.value })}
                                                className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none text-sm"
                                                required={storeForm.timingType === 'daily'}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Delivery Schedule Timing for this Store */}
                            <div className="col-span-full bg-gray-50 dark:bg-gray-755 p-4 rounded-2xl border border-gray-200/80 dark:border-gray-700 space-y-3">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2.5 bg-emerald-100 dark:bg-emerald-950/40 text-[#2E5A2E] dark:text-[#CBF9B2] rounded-xl">
                                            <Calendar size={20} />
                                        </div>
                                        <div>
                                            <h4 className="text-sm font-bold text-gray-900 dark:text-white">{t('Customer Delivery Timing')}</h4>
                                            <p className="text-[10px] text-gray-500 dark:text-gray-400 tracking-tight">{t('Configure Instant Delivery or Scheduled Timing for this store')}</p>
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                    {/* Instant Mode */}
                                    <button
                                        type="button"
                                        onClick={() => setStoreForm(prev => ({ ...prev, deliveryType: 'instant' }))}
                                        className={`p-3.5 rounded-xl border-2 text-left transition-all flex items-center justify-between cursor-pointer ${
                                            storeForm.deliveryType !== 'scheduled'
                                                ? 'border-[#2E5A2E] bg-emerald-50/50 text-[#2E5A2E] dark:bg-emerald-950/20 dark:text-[#7CA90E]'
                                                : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:border-gray-300'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <Zap size={18} className={storeForm.deliveryType !== 'scheduled' ? 'text-[#2E5A2E] dark:text-[#7CA90E]' : 'text-gray-400'} />
                                            <div>
                                                <h5 className="font-bold text-xs sm:text-sm">{t('Instant Delivery')}</h5>
                                                <p className="text-[10px] text-gray-400">{t('No schedule picker at checkout')}</p>
                                            </div>
                                        </div>
                                        {storeForm.deliveryType !== 'scheduled' && <Check size={16} className="shrink-0 text-[#2E5A2E] dark:text-[#7CA90E]" />}
                                    </button>

                                    {/* Scheduled Mode */}
                                    <button
                                        type="button"
                                        onClick={() => setStoreForm(prev => ({ ...prev, deliveryType: 'scheduled' }))}
                                        className={`p-3.5 rounded-xl border-2 text-left transition-all flex items-center justify-between cursor-pointer ${
                                            storeForm.deliveryType === 'scheduled'
                                                ? 'border-[#2E5A2E] bg-emerald-50/50 text-[#2E5A2E] dark:bg-emerald-950/20 dark:text-[#7CA90E]'
                                                : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:border-gray-300'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <Calendar size={18} className={storeForm.deliveryType === 'scheduled' ? 'text-[#2E5A2E] dark:text-[#7CA90E]' : 'text-gray-400'} />
                                            <div>
                                                <h5 className="font-bold text-xs sm:text-sm">{t('Schedule Timing')}</h5>
                                                <p className="text-[10px] text-gray-400">{t('Customers choose delivery slot')}</p>
                                            </div>
                                        </div>
                                        {storeForm.deliveryType === 'scheduled' && <Check size={16} className="shrink-0 text-[#2E5A2E] dark:text-[#7CA90E]" />}
                                    </button>
                                </div>

                                {/* Delivery Time Slots Grid (only shown when Scheduled is chosen) */}
                                {storeForm.deliveryType === 'scheduled' && (
                                    <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700 space-y-3 animate-in fade-in slide-in-from-top-2 duration-300">
                                        <div className="flex items-center justify-between flex-wrap gap-2">
                                            <div>
                                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">{t('Delivery Time Slots')}</span>
                                                <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">{t('Select available delivery slots for this store')}</p>
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                {storeForm.timingType === 'daily' && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const opSlots = getStoreOperatingSlots({
                                                                openingTime: storeForm.openingTime,
                                                                closingTime: storeForm.closingTime
                                                            });
                                                            if (opSlots.length > 0) {
                                                                setStoreForm(prev => ({ ...prev, deliveryTimes: opSlots }));
                                                            }
                                                        }}
                                                        className="px-2.5 py-1 text-[11px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 rounded-lg transition-colors cursor-pointer"
                                                    >
                                                        {t('Store Hours')}
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const workingSlots = allDeliverySlots
                                                            .filter(s => s.hour >= 9 && s.hour < 21)
                                                            .map(s => s.id);
                                                        setStoreForm(prev => ({ ...prev, deliveryTimes: workingSlots }));
                                                    }}
                                                    className="px-2.5 py-1 text-[11px] font-bold text-[#2E5A2E] bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 rounded-lg transition-colors cursor-pointer"
                                                >
                                                    {t('9am - 9pm')}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setStoreForm(prev => ({ ...prev, deliveryTimes: allDeliverySlots.map(s => s.id) }))}
                                                    className="px-2.5 py-1 text-[11px] font-bold text-gray-600 hover:bg-gray-200 bg-gray-100 dark:bg-gray-700 dark:text-gray-200 rounded-lg transition-colors cursor-pointer"
                                                >
                                                    {t('All')}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setStoreForm(prev => ({ ...prev, deliveryTimes: [] }))}
                                                    className="px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-100 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300 rounded-lg transition-colors cursor-pointer"
                                                >
                                                    {t('Clear')}
                                                </button>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                                            {allDeliverySlots.map(slot => {
                                                const isSelected = (storeForm.deliveryTimes || []).includes(slot.id);
                                                return (
                                                    <button
                                                        key={slot.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setStoreForm(prev => {
                                                                const current = prev.deliveryTimes || [];
                                                                const updated = current.includes(slot.id)
                                                                    ? current.filter(id => id !== slot.id)
                                                                    : [...current, slot.id].sort();
                                                                return { ...prev, deliveryTimes: updated };
                                                            });
                                                        }}
                                                        className={`py-1.5 px-2.5 rounded-lg border text-xs font-semibold transition-all flex items-center justify-between cursor-pointer ${
                                                            isSelected
                                                                ? 'bg-[#2E5A2E] border-[#2E5A2E] text-white shadow-xs'
                                                                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:border-gray-300'
                                                        }`}
                                                    >
                                                        <span className="truncate">{slot.label}</span>
                                                        {isSelected && <Check size={13} className="text-[#CBF9B2] shrink-0 ml-1" />}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Mobile Number')}</label>
                                <input
                                    type="text"
                                    value={storeForm.mobile}
                                    onChange={(e) => {
                                        const val = e.target.value.replace(/\D/g, '');
                                        if (val.length <= 10) {
                                            setStoreForm({ ...storeForm, mobile: val });
                                        }
                                    }}
                                    maxLength={10}
                                    pattern="[0-9]*"
                                    inputMode="numeric"
                                    className="w-full px-4 py-3 rounded-xl border border-gray-100 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#7CA90E] outline-none"
                                    placeholder="e.g., 9876543210"
                                    required
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                    {t('Delivery Charge')} (₹)
                                </label>
                                <div className="space-y-2">
                                    <div className="relative">
                                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 font-bold text-sm">₹</span>
                                        <input
                                            type="number"
                                            min="0"
                                            step="1"
                                            value={storeForm.deliveryCharge === '' ? '' : storeForm.deliveryCharge}
                                            onChange={(e) => {
                                                const raw = e.target.value;
                                                setStoreForm({ ...storeForm, deliveryCharge: raw === '' ? '' : Math.max(0, Number(raw)) });
                                            }}
                                            className="w-full pl-8 pr-4 py-3 rounded-xl border border-gray-100 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none font-semibold"
                                            placeholder="20"
                                            required
                                        />
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {[0, 10, 15, 20, 30, 40, 50].map((amt) => (
                                            <button
                                                key={amt}
                                                type="button"
                                                onClick={() => setStoreForm({ ...storeForm, deliveryCharge: amt })}
                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border ${
                                                    Number(storeForm.deliveryCharge) === amt && storeForm.deliveryCharge !== ''
                                                        ? 'bg-[#2E5A2E] text-white border-[#2E5A2E]'
                                                        : 'bg-gray-50 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-100'
                                                }`}
                                            >
                                                {amt === 0 ? `${t('Free')} (₹0)` : `₹${amt}`}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div>
                                <div className="space-y-2">
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">{t('Categories')}</label>
                                    <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {categories && categories.length > 0 ? categories.map((cat) => (
                                            <label key={cat._id || cat.id} className="flex items-start gap-2.5 cursor-pointer p-2.5 hover:bg-gray-100 dark:hover:bg-gray-600/50 rounded-xl transition-colors min-w-0">
                                                <input
                                                    type="checkbox"
                                                    value={cat.name}
                                                    checked={storeForm.category.some(c => areCategoriesMatching(c, cat))}
                                                    onChange={(e) => {
                                                        const { checked } = e.target;
                                                        setStoreForm(prev => ({
                                                            ...prev,
                                                            category: checked
                                                                ? [...prev.category.filter(c => !areCategoriesMatching(c, cat)), cat.name]
                                                                : prev.category.filter(c => !areCategoriesMatching(c, cat))
                                                        }));
                                                    }}
                                                    className="w-4 h-4 mt-0.5 text-[#2E5A2E] rounded border-gray-300 focus:ring-[#2E5A2E] flex-shrink-0"
                                                />
                                                <span className="text-gray-900 dark:text-white text-xs sm:text-sm font-medium leading-snug break-words flex-1 min-w-0">{t(cat.name)}</span>
                                            </label>
                                        )) : <p className="text-gray-500 text-sm col-span-full">{t('No categories available')}</p>}
                                    </div>
                                    <p className="text-xs text-gray-500 dark:text-gray-400">
                                        {storeForm.category.length > 0
                                            ? `${t('Selected')}: ${storeForm.category.join(', ')}`
                                            : t('Please select at least one category')}
                                    </p>
                                </div>
                            </div>

                            <div className="md:col-span-2">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Store Image')}</label>
                                <div className="flex items-center gap-4">
                                    {(storeForm.image || editingStore) && (
                                        <img
                                            src={storeForm.image || `${API_BASE_URL}/stores/${editingStore?._id || editingStore?.id}/image`}
                                            onError={(e) => { e.target.style.display = 'none'; }}
                                            alt="Preview"
                                            className="w-16 h-16 rounded-lg object-cover bg-white"
                                        />
                                    )}
                                    <label className="flex-1 cursor-pointer">
                                        <div className="w-full px-4 py-2 rounded-xl border border-dashed border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors flex items-center justify-center gap-2">
                                            <Upload size={20} />
                                            <span>{uploadingImage ? t('Uploading...') : t('Upload Image')}</span>
                                        </div>
                                        <input type="file" accept="image/*" onChange={handleStoreImageUpload} className="hidden" required={!storeForm.image && !editingStore} />
                                    </label>
                                </div>
                            </div>
                        </div>
                        <div className="flex justify-end">
                            <button
                                type="submit"
                                disabled={uploadingImage}
                                className={`px-6 py-3 rounded-xl font-medium transition-colors flex items-center gap-2 ${uploadingImage
                                    ? 'bg-gray-400 cursor-not-allowed text-white'
                                    : 'bg-[#2E5A2E] text-white hover:bg-[#1a3d1a] shadow-sm'
                                    }`}
                            >
                                {uploadingImage ? (
                                    <>
                                        <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                                        <span>{t('Uploading...')}</span>
                                    </>
                                ) : (
                                    <>
                                        <Save size={20} />
                                        {editingStore ? t('Update Store') : t('Add Store')}
                                    </>
                                )}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {view === 'storeProducts' && selectedStore && (
                <div className="space-y-4">
                    {/* Compact Action Bar when header is hidden: Back to Store + Add Product */}
                    {hideHeader && (
                        <div className="flex items-center justify-between gap-3">
                            <button
                                type="button"
                                onClick={() => setView('list')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-xs hover:bg-gray-50 dark:hover:bg-gray-750 active:scale-95 transition-all cursor-pointer"
                            >
                                <ArrowLeft size={16} />
                                <span>{t('Back to Store')}</span>
                            </button>

                            <button
                                type="button"
                                onClick={handleAddProductToStore}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#2E5A2E] hover:bg-[#1a3d1a] active:scale-95 text-white rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs cursor-pointer"
                            >
                                <Plus size={16} />
                                <span>{t('Add Product')}</span>
                            </button>
                        </div>
                    )}

                    {/* Bulk Delete Toolbar */}
                    {selectedStoreProductIds.length > 0 && (
                        <div className="flex items-center gap-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-2xl px-4 py-2.5">
                            <span className="text-sm font-semibold text-red-700 dark:text-red-300 flex-1">
                                {selectedStoreProductIds.length} {t('product(s) selected')}
                            </span>
                            <button
                                onClick={() => setSelectedStoreProductIds([])}
                                className="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 px-2 py-1 rounded-lg"
                            >
                                {t('Clear')}
                            </button>
                            <button
                                onClick={handleBulkDeleteStoreProducts}
                                disabled={isBulkDeletingStoreProducts}
                                className="flex items-center gap-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 px-3 py-1.5 rounded-xl shadow-sm"
                            >
                                <Trash2 size={13} />
                                {isBulkDeletingStoreProducts ? t('Deleting...') : t('Delete Selected')}
                            </button>
                        </div>
                    )}

                    {/* Search & Organization Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-gray-800 p-3 sm:p-3.5 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm">
                        <div className="relative flex-1 min-w-[200px]">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                            <input
                                type="text"
                                value={storeProductSearch}
                                onChange={(e) => setStoreProductSearch(e.target.value)}
                                placeholder={t('Search products in this store...')}
                                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-gray-50 dark:bg-gray-700/50 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-[#2E5A2E] outline-none text-gray-900 dark:text-white"
                            />
                            {storeProductSearch && (
                                <button
                                    type="button"
                                    onClick={() => setStoreProductSearch('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 font-bold"
                                >
                                    ✕
                                </button>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            {groupedStoreProducts.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const anyCollapsed = groupedStoreProducts.some(cg => collapsedCategories[cg.categoryKey]);
                                        if (anyCollapsed) {
                                            setCollapsedCategories({});
                                        } else {
                                            const allCollapsed = {};
                                            groupedStoreProducts.forEach(cg => { allCollapsed[cg.categoryKey] = true; });
                                            setCollapsedCategories(allCollapsed);
                                        }
                                    }}
                                    className="text-xs font-semibold px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                                >
                                    {groupedStoreProducts.some(cg => collapsedCategories[cg.categoryKey]) ? t('Expand All') : t('Collapse All')}
                                </button>
                            )}

                            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 px-2.5 py-1.5 bg-gray-50 dark:bg-gray-700/40 rounded-xl border border-gray-100 dark:border-gray-700/60">
                                {t('Total Products')}: <span className="text-gray-900 dark:text-white font-bold">{storeProds.length}</span>
                            </span>
                        </div>
                    </div>

                    <input
                        type="file"
                        ref={directStoreImageInputRef}
                        className="hidden"
                        accept="image/*"
                        onChange={handleDirectTableImageChange}
                    />

                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                        {storeProds.length === 0 ? (
                            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-12 text-center">
                                <Package size={44} className="mx-auto text-gray-300 dark:text-gray-600 mb-3" />
                                <h4 className="font-bold text-gray-800 dark:text-gray-200 text-base mb-1">
                                    {t('No products found in this store')}
                                </h4>
                                <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 max-w-sm mx-auto">
                                    {t('Add products to start displaying items for this store.')}
                                </p>
                                <button
                                    type="button"
                                    onClick={handleAddProductToStore}
                                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#2E5A2E] hover:bg-[#1a3d1a] text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm cursor-pointer transition-all active:scale-95"
                                >
                                    <Plus size={16} />
                                    <span>{t('Add Product')}</span>
                                </button>
                            </div>
                        ) : groupedStoreProducts.length === 0 ? (
                            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-8 text-center">
                                <p className="text-sm font-medium text-gray-600 dark:text-gray-400 mb-3">
                                    {t('No products match your search:')} <span className="font-bold text-gray-900 dark:text-white">"{storeProductSearch}"</span>
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setStoreProductSearch('')}
                                    className="px-3.5 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800 cursor-pointer transition-all"
                                >
                                    {t('Clear Search')}
                                </button>
                            </div>
                        ) : (
                            <div className="space-y-6">
                                {groupedStoreProducts.map(catGroup => {
                                    const isCollapsed = Boolean(collapsedCategories[catGroup.categoryKey]);
                                    const catProductIds = catGroup.products.map(p => p._id || p.id);
                                    const catAllSelected = catProductIds.length > 0 && catProductIds.every(id => selectedStoreProductIds.includes(id));

                                    return (
                                        <div
                                            key={catGroup.categoryKey}
                                            className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-200/90 dark:border-gray-700 overflow-hidden"
                                        >
                                            {/* Category Header Card */}
                                            <div className="bg-gradient-to-r from-gray-50 via-emerald-50/15 to-gray-50 dark:from-gray-750 dark:via-gray-750 dark:to-gray-750 px-4 sm:px-5 py-3 border-b border-gray-200/80 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <span className="w-8 h-8 rounded-xl bg-[#2E5A2E]/10 dark:bg-[#CBF9B2]/10 text-[#2E5A2E] dark:text-[#CBF9B2] flex items-center justify-center font-bold text-base shadow-2xs shrink-0 select-none">
                                                        {catGroup.canonicalCat?.emoji || '🍽️'}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2">
                                                            <h3 className="font-bold text-gray-900 dark:text-white text-base truncate">
                                                                {catGroup.categoryName}
                                                            </h3>
                                                            <span className="text-[11px] font-bold text-[#2E5A2E] dark:text-[#CBF9B2] bg-emerald-100/70 dark:bg-emerald-900/40 px-2 py-0.5 rounded-full shrink-0">
                                                                {catGroup.products.length} {catGroup.products.length === 1 ? t('product') : t('products')}
                                                            </span>
                                                        </div>
                                                        {catGroup.subcategories.length > 1 && (
                                                            <span className="text-[11px] text-gray-500 dark:text-gray-400 font-medium">
                                                                {catGroup.subcategories.length} {t('subcategories')}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2">
                                                    <label className="flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-300 cursor-pointer select-none hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                                                        <input
                                                            type="checkbox"
                                                            checked={catAllSelected}
                                                            onChange={() => toggleSelectAllStoreProducts(catProductIds)}
                                                            className="w-3.5 h-3.5 rounded accent-red-600 cursor-pointer"
                                                        />
                                                        <span className="hidden sm:inline">
                                                            {catAllSelected ? t('Deselect Category') : t('Select Category')}
                                                        </span>
                                                        <span className="sm:hidden">{t('All')} ({catProductIds.length})</span>
                                                    </label>
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleCategoryCollapse(catGroup.categoryKey)}
                                                        className="p-1.5 text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer"
                                                        title={isCollapsed ? t('Expand Category') : t('Collapse Category')}
                                                    >
                                                        {isCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Subcategory split tables */}
                                            {!isCollapsed && (
                                                <div className="divide-y divide-gray-100 dark:divide-gray-700">
                                                    {catGroup.subcategories.map(subGroup => {
                                                        const isSingleGeneral = catGroup.subcategories.length === 1 && subGroup.isGeneral;
                                                        const subProductIds = subGroup.products.map(p => p._id || p.id);
                                                        const subAllSelected = subProductIds.length > 0 && subProductIds.every(id => selectedStoreProductIds.includes(id));

                                                        return (
                                                            <div key={subGroup.subKey} className="overflow-hidden">
                                                                {!isSingleGeneral && (
                                                                    <div className="bg-emerald-50/40 dark:bg-emerald-950/20 px-4 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 dark:border-gray-700/80">
                                                                        <div className="flex items-center gap-2 min-w-0">
                                                                            <FolderTree size={15} className="text-[#2E5A2E] dark:text-[#CBF9B2] shrink-0" />
                                                                            <span className="text-xs sm:text-sm font-bold text-gray-800 dark:text-gray-200 truncate">
                                                                                {subGroup.subName}
                                                                            </span>
                                                                            <span className="text-[10.5px] font-bold text-[#2E5A2E] dark:text-[#CBF9B2] bg-white dark:bg-gray-800 px-2 py-0.5 rounded-full border border-emerald-200/60 dark:border-emerald-800/60 shadow-2xs">
                                                                                {subGroup.products.length} {subGroup.products.length === 1 ? t('item') : t('items')}
                                                                            </span>
                                                                        </div>
                                                                        <label className="flex items-center gap-1.5 cursor-pointer select-none text-xs font-semibold text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white">
                                                                            <input
                                                                                type="checkbox"
                                                                                checked={subAllSelected}
                                                                                onChange={() => toggleSelectAllStoreProducts(subProductIds)}
                                                                                className="w-3.5 h-3.5 rounded accent-red-600 cursor-pointer"
                                                                            />
                                                                            <span>{t('Select Subcategory')} ({subProductIds.length})</span>
                                                                        </label>
                                                                    </div>
                                                                )}

                                                                <div className="overflow-x-auto">
                                                                    <table className="w-full text-left">
                                                                        <thead className="bg-gray-50 dark:bg-gray-700/50">
                                                                            <tr>
                                                                                <th className="p-4 w-10"></th>
                                                                                <th className="p-4 w-12"></th>
                                                                                <th className="p-4 text-sm font-medium text-gray-500 dark:text-gray-400">{t('Image')}</th>
                                                                                <th className="p-4 text-sm font-medium text-gray-500 dark:text-gray-400">{t('Title')}</th>
                                                                                <th className="p-4 text-sm font-medium text-gray-500 dark:text-gray-400">{t('Category')}</th>
                                                                                <th className="p-4 text-sm font-medium text-gray-500 dark:text-gray-400">{t('Price')}</th>
                                                                                <th className="p-4 text-sm font-medium text-gray-500 dark:text-gray-400">{t('Free Delivery')}</th>
                                                                                <th className="p-4 text-sm font-medium text-gray-500 dark:text-gray-400">{t('Hide')}</th>
                                                                                <th className="p-4 text-sm font-medium text-gray-500 dark:text-gray-400 text-right">{t('Actions')}</th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                                                                            <SortableContext
                                                                                items={subGroup.products.map(p => p._id || p.id)}
                                                                                strategy={verticalListSortingStrategy}
                                                                            >
                                                                                {subGroup.products.map(product => renderProductRow(product))}
                                                                            </SortableContext>
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </DndContext>
                </div>
            )}

            {view === 'addProductToStore' && (
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-6">
                    <form onSubmit={handleProductSubmit} className="space-y-6">
                        {/* Product Form Fields - Similar to ProductManagement but with slider images */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {!isStoreAdmin && (
                                <div className="md:col-span-2">
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Select Store')}</label>
                                    <select
                                        value={selectedStore?.id === 'none' ? 'none' : (selectedStore?._id || selectedStore?.id || '')}
                                        onChange={(e) => {
                                            if (e.target.value === 'none') {
                                                setSelectedStore({ id: 'none', name: t('General Products') });
                                            } else {
                                                const store = stores.find(s => (s._id || s.id) === e.target.value);
                                                setSelectedStore(store);
                                            }
                                        }}
                                        className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none"
                                        required
                                    >
                                        <option value="">{t('Select Store')}</option>
                                        <option value="none">{t('None (Move to General Products)')}</option>
                                        {stores.map((s) => (
                                            <option key={s._id || s.id} value={s._id || s.id}>
                                                {s.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Product Title')}</label>
                                <input
                                    type="text"
                                    value={productForm.title}
                                    onChange={(e) => setProductForm({ ...productForm, title: e.target.value })}
                                    className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none"
                                    placeholder={t('e.g., Wireless Headphones, Fresh Milk')}
                                    required
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Price ($)</label>
                                <input
                                    type="number"
                                    value={productForm.price}
                                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                                    className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none"
                                    placeholder="0.00"
                                    required
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Category')}</label>
                                <select
                                    value={productForm.category}
                                    onChange={(e) => {
                                        setProductForm({ ...productForm, category: e.target.value, subcategory: [] });
                                    }}
                                    className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none"
                                    required
                                >
                                    <option value="">{t('Select Category')}</option>
                                    {categories && categories.length > 0 && categories.map((cat) => (
                                        <option key={cat._id || cat.id} value={cat.name}>
                                            {t(cat.name)}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {(() => {
                                const selectedCat = findCanonicalCategory(productForm.category, categories);
                                const isPreviewCat = Boolean(selectedCat?.isPreview === true || selectedCat?.mode === 'preview');
                                return isPreviewCat ? (
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">{t('Mention / Sizes (e.g., S, M, L, XL)')}</label>
                                        </div>
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                value={mentionInput}
                                                onChange={(e) => setMentionInput(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        if (mentionInput.trim()) {
                                                            const currentList = productForm.unit ? productForm.unit.split(/[,/|]+/).map(s => s.trim()).filter(Boolean) : [];
                                                            if (!currentList.includes(mentionInput.trim())) {
                                                                const updated = [...currentList, mentionInput.trim()].join(', ');
                                                                setProductForm({ ...productForm, unit: updated });
                                                            }
                                                            setMentionInput('');
                                                        }
                                                    }
                                                }}
                                                className="flex-1 px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none"
                                                placeholder={t('e.g., S, M, L, XL...')}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (mentionInput.trim()) {
                                                        const currentList = productForm.unit ? productForm.unit.split(/[,/|]+/).map(s => s.trim()).filter(Boolean) : [];
                                                        if (!currentList.includes(mentionInput.trim())) {
                                                            const updated = [...currentList, mentionInput.trim()].join(', ');
                                                            setProductForm({ ...productForm, unit: updated });
                                                        }
                                                        setMentionInput('');
                                                    }
                                                }}
                                                className="px-3.5 py-2 bg-black text-white dark:bg-white dark:text-black rounded-xl text-xs font-bold transition-all active:scale-95 cursor-pointer"
                                            >
                                                {t('Add')}
                                            </button>
                                        </div>

                                        {Boolean(productForm.unit) && (
                                            <div className="flex flex-wrap gap-1.5 mt-2">
                                                {productForm.unit.split(/[,/|]+/).map(s => s.trim()).filter(Boolean).map((tag, idx) => (
                                                    <span
                                                        key={idx}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-gray-600 shadow-xs"
                                                    >
                                                        {tag}
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const currentList = productForm.unit.split(/[,/|]+/).map(s => s.trim()).filter(Boolean);
                                                                const updated = currentList.filter((_, i) => i !== idx).join(', ');
                                                                setProductForm({ ...productForm, unit: updated });
                                                            }}
                                                            className="text-gray-400 hover:text-red-500 cursor-pointer p-0.5 rounded transition-colors"
                                                            title={t('Remove')}
                                                        >
                                                            <X size={13} />
                                                        </button>
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Unit (e.g., kg, pcs)')}</label>
                                        <input
                                            type="text"
                                            value={productForm.unit}
                                            onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}
                                            className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none"
                                            placeholder={t('e.g., 1 kg, 500g, 1 pcs')}
                                        />
                                    </div>
                                );
                            })()}

                            {/* Subcategory multi-select */}
                            <div className="col-span-1 md:col-span-2">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                    {t('Subcategories')} ({t('Optional')})
                                </label>
                                <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 min-h-[100px] max-h-48 overflow-y-auto">
                                    {(() => {
                                        const selectedCategoryData = findCanonicalCategory(productForm.category, categories);
                                        if (selectedCategoryData?.subcategories && selectedCategoryData.subcategories.length > 0) {
                                            return (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                                    {selectedCategoryData.subcategories.map((sub, index) => {
                                                        const isChecked = (productForm.subcategory || []).some(s => areSubcategoriesMatching(s, sub));
                                                        const subImg = selectedCategoryData.subcategoryImages?.[sub] || (
                                                            Object.entries(selectedCategoryData.subcategoryImages || {}).find(([k]) => areSubcategoriesMatching(k, sub))?.[1]
                                                        );
                                                        return (
                                                            <label key={index} className="flex items-start gap-2.5 cursor-pointer p-2.5 hover:bg-white dark:hover:bg-gray-600/50 rounded-xl transition-colors border border-transparent hover:border-gray-200 dark:hover:border-gray-500 min-w-0">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isChecked}
                                                                    onChange={(e) => {
                                                                        const checked = e.target.checked;
                                                                        setProductForm(prev => {
                                                                            const currentSubs = Array.isArray(prev.subcategory) ? prev.subcategory : [];
                                                                            return {
                                                                                ...prev,
                                                                                subcategory: checked
                                                                                    ? [...currentSubs.filter(s => !areSubcategoriesMatching(s, sub)), sub]
                                                                                    : currentSubs.filter(s => !areSubcategoriesMatching(s, sub))
                                                                            };
                                                                        });
                                                                    }}
                                                                    className="w-4 h-4 mt-0.5 text-[#2E5A2E] rounded border-gray-300 focus:ring-[#2E5A2E] flex-shrink-0"
                                                                />
                                                                {subImg && (
                                                                    <img
                                                                        src={subImg}
                                                                        alt={sub}
                                                                        className="w-5 h-5 rounded-md object-cover flex-shrink-0 mt-0.5 border border-gray-200 dark:border-gray-600"
                                                                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                                                    />
                                                                )}
                                                                <span className="text-gray-700 dark:text-gray-300 text-xs sm:text-sm font-medium leading-snug break-words flex-1 min-w-0">{t(sub)}</span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            );
                                        }
                                        return <p className="text-gray-500 dark:text-gray-400 text-sm text-center py-4">{t('Select a category to see its subcategories')}</p>;
                                    })()}
                                </div>
                                <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                                    {t('Select one or more subcategories for this product')}
                                </p>
                            </div>



                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Main Image')}</label>
                                <div className="flex items-center gap-4">
                                    {(productForm.image || editingProduct) && (
                                        <img
                                            src={productForm.image || `${API_BASE_URL}/products/${editingProduct?._id || editingProduct?.id}/image`}
                                            onError={(e) => { e.target.style.display = 'none'; }}
                                            alt="Preview"
                                            className="w-16 h-16 rounded-lg object-cover bg-white"
                                        />
                                    )}
                                    <label className="flex-1 cursor-pointer">
                                        <div className="w-full px-4 py-2 rounded-xl border border-dashed border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors flex items-center justify-center gap-2">
                                            <Upload size={20} />
                                            <span>{uploadingImage ? t('Uploading...') : t('Upload Image')}</span>
                                        </div>
                                        <input type="file" accept="image/*" onChange={(e) => handleProductImageUpload(e, false)} className="hidden" required={!productForm.image && !editingProduct} />
                                    </label>
                                </div>
                            </div>
                            <div className="col-span-1 md:col-span-2">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Slider Images (Optional)')}</label>
                                <div className="space-y-4">
                                    <div className="flex flex-wrap gap-4">
                                        {productForm.sliderImages.map((img, idx) => (
                                            <div key={idx} className="relative w-20 h-20 group bg-white rounded-lg">
                                                <img src={img} alt={`Slider ${idx}`} className="w-full h-full rounded-lg object-cover" />
                                                <button
                                                    type="button"
                                                    onClick={() => removeSliderImage(idx)}
                                                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                                                >
                                                    <X size={12} />
                                                </button>
                                            </div>
                                        ))}
                                        <label className="cursor-pointer">
                                            <div className="w-20 h-20 rounded-xl border border-dashed border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors flex items-center justify-center">
                                                <Plus size={24} />
                                            </div>
                                            <input type="file" accept="image/*" multiple onChange={(e) => handleProductImageUpload(e, true)} className="hidden" />
                                        </label>
                                    </div>
                                </div>
                            </div>

                            {/* Product Timing Section */}
                            <div className="col-span-1 md:col-span-2">
                                <div className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-700/50 border border-gray-100 dark:border-gray-600">
                                    <div className="flex items-center justify-between mb-4">
                                        <div className="flex items-center gap-2">
                                            <div className="p-1.5 bg-gray-200 dark:bg-gray-600 rounded-lg text-gray-700 dark:text-gray-300">
                                                <Clock size={18} />
                                            </div>
                                            <div>
                                                <h4 className="text-sm font-bold text-gray-900 dark:text-white">{t('Product Timing')}</h4>
                                                <p className="text-[10px] text-gray-500 dark:text-gray-400 tracking-tight">{t('Schedule when this product appears in the store')}</p>
                                            </div>
                                        </div>
                                        <label className="relative inline-flex items-center cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={productForm.useTimeLimit}
                                                onChange={(e) => setProductForm({ ...productForm, useTimeLimit: e.target.checked })}
                                                className="sr-only peer"
                                            />
                                            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-[#2E5A2E]"></div>
                                        </label>
                                    </div>

                                    {productForm.useTimeLimit && (
                                        <div className="grid grid-cols-2 gap-4 animate-in fade-in slide-in-from-top-2 duration-300">
                                            <div>
                                                <label className="block text-xs font-black uppercase tracking-widest text-gray-500 dark:text-gray-400 mb-1.5 ml-1">{t('Opening')}</label>
                                                <input
                                                    type="time"
                                                    value={productForm.openingTime}
                                                    onChange={(e) => setProductForm({ ...productForm, openingTime: e.target.value })}
                                                    className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none text-sm"
                                                    required={productForm.useTimeLimit}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-xs font-black uppercase tracking-widest text-gray-500 dark:text-gray-400 mb-1.5 ml-1">{t('Closing')}</label>
                                                <input
                                                    type="time"
                                                    value={productForm.closingTime}
                                                    onChange={(e) => setProductForm({ ...productForm, closingTime: e.target.value })}
                                                    className="w-full px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none text-sm"
                                                    required={productForm.useTimeLimit}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                        {(() => {
                            const selectedCat = findCanonicalCategory(productForm.category, categories);
                            const isPreviewCat = Boolean(selectedCat?.isPreview === true || selectedCat?.mode === 'preview');
                            return isPreviewCat ? (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Product Description & Specifications')}</label>
                                    <RichDescriptionEditor
                                        value={productForm.description}
                                        onChange={(val) => setProductForm({ ...productForm, description: val })}
                                        placeholder={t('Product description...')}
                                    />
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{t('Description')}</label>
                                    <textarea
                                        value={typeof productForm.description === 'string' && productForm.description.startsWith('{') && productForm.description.includes('"blocks"') ? (() => {
                                            try {
                                                const parsed = JSON.parse(productForm.description);
                                                return (parsed.blocks || []).map(b => b.content || (b.points ? b.points.join('\n') : '')).filter(Boolean).join('\n\n');
                                            } catch (e) {
                                                return productForm.description;
                                            }
                                        })() : (productForm.description || '')}
                                        onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                                        rows={4}
                                        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-[#2E5A2E] outline-none"
                                        placeholder={t('Product description...')}
                                    />
                                </div>
                            );
                        })()}

                        <div className="flex justify-end">
                            <button
                                type="submit"
                                disabled={uploadingImage}
                                className={`px-6 py-3 rounded-xl font-medium transition-colors flex items-center gap-2 ${uploadingImage
                                    ? 'bg-gray-400 cursor-not-allowed text-white'
                                    : 'bg-[#2E5A2E] text-white hover:bg-[#1a3d1a]'
                                    }`}
                            >
                                {uploadingImage ? (
                                    <>
                                        <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                                        <span>{t('Uploading...')}</span>
                                    </>
                                ) : (
                                    <>
                                        <Plus size={20} />
                                        {editingProduct ? t('Update Product') : t('Add Product to Store')}
                                    </>
                                )}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Security Password Verification Modal for Store Address Update */}
            <AnimatePresence>
                {showSecurityModal && (
                    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
                        <motion.div
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.9 }}
                            className="bg-white dark:bg-gray-900 rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 dark:border-gray-800 text-center"
                        >
                            <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4 text-2xl shadow-inner">
                                🔒
                            </div>
                            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">
                                {t('Security Verification')}
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 leading-relaxed">
                                {t('Security verification required for Store Manager account to update address.')}
                            </p>

                            <form onSubmit={handleVerifySecurityPassword} className="space-y-4">
                                <div className="relative">
                                    <input
                                        type={showPasswordText ? 'text' : 'password'}
                                        value={securityPassword}
                                        onChange={(e) => {
                                            setSecurityPassword(e.target.value);
                                            setSecurityError('');
                                        }}
                                        placeholder={t('Enter Security Password')}
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 font-medium text-gray-900 dark:text-white"
                                        autoFocus
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPasswordText(!showPasswordText)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-xs font-semibold px-1"
                                    >
                                        {showPasswordText ? t('Hide') : t('Show')}
                                    </button>
                                </div>

                                {securityError && (
                                    <p className="text-xs font-bold text-red-500">
                                        {securityError}
                                    </p>
                                )}

                                <div className="flex gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowSecurityModal(false);
                                            setSecurityPassword('');
                                            setSecurityError('');
                                        }}
                                        className="flex-1 py-3 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 font-bold rounded-xl text-xs active:scale-95 transition-transform"
                                    >
                                        {t('Cancel')}
                                    </button>
                                    <button
                                        type="submit"
                                        className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs shadow-md shadow-amber-600/30 active:scale-95 transition-transform"
                                    >
                                        {t('Verify')}
                                    </button>
                                </div>
                            </form>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default StoreManagement;
