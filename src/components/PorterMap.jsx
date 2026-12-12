import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowLeft, MapPin, Navigation, Loader2 } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const DEFAULT_CENTER = [9.6282, 78.6271]; // Ilayangudi

const createPinIcon = (type) => {
    const isPickup = type === 'pickup';
    const bgColor = isPickup ? '#16A34A' : '#DC2626';
    const label = isPickup ? 'P' : 'D';
    return L.divIcon({
        className: 'custom-porter-pin',
        html: `
            <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
                <div style="width:34px;height:34px;border-radius:9999px 9999px 9999px 4px;transform:rotate(-45deg);background:${bgColor};border:3px solid #ffffff;box-shadow:0 4px 12px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;">
                    <span style="transform:rotate(45deg);color:#ffffff;font-weight:800;font-size:13px;font-family:sans-serif;">${label}</span>
                </div>
                <div style="width:8px;height:3px;border-radius:9999px;background:rgba(0,0,0,0.28);margin-top:2px;"></div>
            </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0]
    });
};

export const calculateHaversineKm = (a, b) => {
    if (!a || !b || a.lat == null || b.lat == null) return null;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lng - a.lng);
    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);
    const x =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.sin(dLon / 2) * Math.sin(dLon / 2) * Math.cos(lat1) * Math.cos(lat2);
    const c = 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    return Number((R * c).toFixed(2));
};

const PorterMap = ({
    serviceTitle,
    activePinMode,
    onChangePinMode,
    pickupCoords,
    dropCoords,
    onPinPlaced,
    onDetectGps,
    isDetectingGps,
    onBack
}) => {
    const { t } = useLanguage();
    const containerRef = useRef(null);
    const mapRef = useRef(null);
    const pickupMarkerRef = useRef(null);
    const dropMarkerRef = useRef(null);
    const routeLineRef = useRef(null);
    const activePinModeRef = useRef(activePinMode);
    const onPinPlacedRef = useRef(onPinPlaced);
    const [tileFallbackUsed, setTileFallbackUsed] = useState(false);

    useEffect(() => {
        activePinModeRef.current = activePinMode;
    }, [activePinMode]);

    useEffect(() => {
        onPinPlacedRef.current = onPinPlaced;
    }, [onPinPlaced]);

    useEffect(() => {
        if (!containerRef.current || mapRef.current) return;

        const map = L.map(containerRef.current, {
            center: DEFAULT_CENTER,
            zoom: 15,
            zoomControl: false,
            attributionControl: false
        });

        const googleLayer = L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
            subdomains: ['0', '1', '2', '3'],
            maxZoom: 20
        });

        let tileErrorCount = 0;
        googleLayer.on('tileerror', () => {
            tileErrorCount += 1;
            if (tileErrorCount >= 4 && !tileFallbackUsed) {
                setTileFallbackUsed(true);
                if (map.hasLayer(googleLayer)) {
                    map.removeLayer(googleLayer);
                }
                L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
                    maxZoom: 19
                }).addTo(map);
            }
        });

        googleLayer.addTo(map);

        map.on('click', (e) => {
            if (e?.latlng && typeof onPinPlacedRef.current === 'function') {
                onPinPlacedRef.current(activePinModeRef.current, e.latlng.lat, e.latlng.lng);
            }
        });

        mapRef.current = map;

        const timer = setTimeout(() => {
            map.invalidateSize();
        }, 180);

        return () => {
            clearTimeout(timer);
            map.remove();
            mapRef.current = null;
            pickupMarkerRef.current = null;
            dropMarkerRef.current = null;
            routeLineRef.current = null;
        };
    }, []);

    // Sync pickup marker, drop marker, route line, and map viewport
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        // Pickup marker
        if (pickupCoords && pickupCoords.lat != null && pickupCoords.lng != null) {
            const latLng = [pickupCoords.lat, pickupCoords.lng];
            if (!pickupMarkerRef.current) {
                const marker = L.marker(latLng, {
                    icon: createPinIcon('pickup'),
                    draggable: true
                }).addTo(map);
                marker.on('dragend', () => {
                    const pos = marker.getLatLng();
                    onPinPlacedRef.current?.('pickup', pos.lat, pos.lng);
                });
                pickupMarkerRef.current = marker;
            } else {
                pickupMarkerRef.current.setLatLng(latLng);
            }
        } else if (pickupMarkerRef.current) {
            map.removeLayer(pickupMarkerRef.current);
            pickupMarkerRef.current = null;
        }

        // Drop marker
        if (dropCoords && dropCoords.lat != null && dropCoords.lng != null) {
            const latLng = [dropCoords.lat, dropCoords.lng];
            if (!dropMarkerRef.current) {
                const marker = L.marker(latLng, {
                    icon: createPinIcon('drop'),
                    draggable: true
                }).addTo(map);
                marker.on('dragend', () => {
                    const pos = marker.getLatLng();
                    onPinPlacedRef.current?.('drop', pos.lat, pos.lng);
                });
                dropMarkerRef.current = marker;
            } else {
                dropMarkerRef.current.setLatLng(latLng);
            }
        } else if (dropMarkerRef.current) {
            map.removeLayer(dropMarkerRef.current);
            dropMarkerRef.current = null;
        }

        // Route line
        if (routeLineRef.current) {
            map.removeLayer(routeLineRef.current);
            routeLineRef.current = null;
        }

        if (pickupCoords?.lat != null && dropCoords?.lat != null) {
            const pLatLng = [pickupCoords.lat, pickupCoords.lng];
            const dLatLng = [dropCoords.lat, dropCoords.lng];
            routeLineRef.current = L.polyline([pLatLng, dLatLng], {
                color: '#2E5A2E',
                weight: 4,
                opacity: 0.85,
                dashArray: '8, 8'
            }).addTo(map);

            const bounds = L.latLngBounds([pLatLng, dLatLng]);
            map.fitBounds(bounds, { padding: [55, 55], maxZoom: 16, animate: true });
        } else if (pickupCoords?.lat != null && activePinMode === 'pickup') {
            map.panTo([pickupCoords.lat, pickupCoords.lng], { animate: true });
        } else if (dropCoords?.lat != null && activePinMode === 'drop') {
            map.panTo([dropCoords.lat, dropCoords.lng], { animate: true });
        }
    }, [pickupCoords, dropCoords]);

    const distanceKm = calculateHaversineKm(pickupCoords, dropCoords);

    return (
        <div className="relative w-full h-[45dvh] min-h-[260px] shrink-0 bg-emerald-50 dark:bg-gray-800 overflow-hidden select-none">
            <div ref={containerRef} className="w-full h-full z-0" />

            {/* Top Floating Header Overlay */}
            <div className="absolute top-3 left-3 right-3 z-[400] flex items-center justify-between gap-2 pointer-events-none">
                <div className="flex items-center gap-2 pointer-events-auto">
                    <button
                        type="button"
                        onClick={onBack}
                        className="w-9 h-9 rounded-full bg-white/95 dark:bg-gray-900/95 text-gray-900 dark:text-white shadow-md border border-gray-200/80 dark:border-gray-700 flex items-center justify-center active:scale-95 transition-transform"
                        aria-label={t('Back')}
                    >
                        <ArrowLeft size={18} />
                    </button>
                    <div className="px-3 py-1.5 rounded-full bg-white/95 dark:bg-gray-900/95 shadow-md border border-gray-200/80 dark:border-gray-700 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-[#2E5A2E]" />
                        <span className="text-xs font-bold text-gray-900 dark:text-white">{t(serviceTitle)}</span>
                        {distanceKm !== null && (
                            <span className="text-[11px] font-extrabold text-[#2E5A2E] dark:text-[#CBF9B2] bg-[#CBF9B2]/60 dark:bg-[#2E5A2E]/40 px-2 py-0.5 rounded-full">
                                ~{distanceKm} km
                            </span>
                        )}
                    </div>
                </div>

                <button
                    type="button"
                    onClick={onDetectGps}
                    disabled={isDetectingGps}
                    className="pointer-events-auto px-3 py-1.5 rounded-full bg-white/95 dark:bg-gray-900/95 text-[#2E5A2E] dark:text-[#CBF9B2] shadow-md border border-gray-200/80 dark:border-gray-700 flex items-center gap-1.5 text-xs font-bold active:scale-95 transition-transform disabled:opacity-60"
                >
                    {isDetectingGps ? <Loader2 size={14} className="animate-spin" /> : <Navigation size={14} />}
                    <span>{t('GPS')}</span>
                </button>
            </div>

            {/* Bottom Floating Pin Selector Bar on Map */}
            <div className="absolute bottom-7 left-3 right-3 z-[400] flex items-center justify-center gap-2 pointer-events-none">
                <button
                    type="button"
                    onClick={() => onChangePinMode('pickup')}
                    className={`pointer-events-auto flex-1 max-w-[185px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold shadow-lg border transition-all active:scale-95 ${
                        activePinMode === 'pickup'
                            ? 'bg-emerald-600 text-white border-emerald-700 ring-2 ring-white/90'
                            : 'bg-white/95 dark:bg-gray-900/95 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                    }`}
                >
                    <MapPin size={14} className={activePinMode === 'pickup' ? 'text-white' : 'text-emerald-600'} />
                    <span className="truncate">
                        {pickupCoords ? `${t('Pickup Pinned')} ✓` : t('Pin Pickup')}
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => onChangePinMode('drop')}
                    className={`pointer-events-auto flex-1 max-w-[185px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold shadow-lg border transition-all active:scale-95 ${
                        activePinMode === 'drop'
                            ? 'bg-red-600 text-white border-red-700 ring-2 ring-white/90'
                            : 'bg-white/95 dark:bg-gray-900/95 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700'
                    }`}
                >
                    <MapPin size={14} className={activePinMode === 'drop' ? 'text-white' : 'text-red-600'} />
                    <span className="truncate">
                        {dropCoords ? `${t('Drop Pinned')} ✓` : t('Pin Drop')}
                    </span>
                </button>
            </div>
        </div>
    );
};

export default PorterMap;
