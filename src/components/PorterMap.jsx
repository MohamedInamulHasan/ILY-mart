import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowLeft } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const DEFAULT_CENTER = [9.6282, 78.6271]; // Ilayangudi

const createPinIcon = (type, labelText) => {
    const isPickup = type === 'pickup';
    const bgColor = isPickup ? '#16A34A' : '#DC2626';
    return L.divIcon({
        className: 'custom-porter-pin',
        html: `
            <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);cursor:pointer;">
                <div style="background:#ffffff;color:#111827;font-weight:700;font-size:11px;font-family:sans-serif;padding:2px 8px;border-radius:9999px;border:1px solid rgba(0,0,0,0.12);box-shadow:0 2px 6px rgba(0,0,0,0.2);margin-bottom:4px;white-space:nowrap;">
                    ${labelText}
                </div>
                <div style="width:26px;height:26px;border-radius:9999px 9999px 9999px 4px;transform:rotate(-45deg);background:${bgColor};border:2.5px solid #ffffff;box-shadow:0 4px 10px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;">
                    <span style="width:7px;height:7px;border-radius:9999px;background:#ffffff;display:block;"></span>
                </div>
                <div style="width:7px;height:3px;border-radius:9999px;background:rgba(0,0,0,0.25);margin-top:2px;"></div>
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
    pickupCoords,
    dropCoords,
    onMapClick,
    onRemovePin,
    onPinDrag,
    onDistanceChange,
    onBack,
    heightPct = 44
}) => {
    const { t } = useLanguage();
    const containerRef = useRef(null);
    const mapRef = useRef(null);
    const pickupMarkerRef = useRef(null);
    const dropMarkerRef = useRef(null);
    const routeCasingRef = useRef(null);
    const routeLineRef = useRef(null);
    const onMapClickRef = useRef(onMapClick);
    const onRemovePinRef = useRef(onRemovePin);
    const onPinDragRef = useRef(onPinDrag);
    const onDistanceChangeRef = useRef(onDistanceChange);
    const [tileFallbackUsed, setTileFallbackUsed] = useState(false);
    const [roadKm, setRoadKm] = useState(null);
    const [isRouting, setIsRouting] = useState(false);

    useEffect(() => {
        onMapClickRef.current = onMapClick;
    }, [onMapClick]);

    useEffect(() => {
        onRemovePinRef.current = onRemovePin;
    }, [onRemovePin]);

    useEffect(() => {
        onPinDragRef.current = onPinDrag;
    }, [onPinDrag]);

    useEffect(() => {
        onDistanceChangeRef.current = onDistanceChange;
    }, [onDistanceChange]);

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
            if (e?.latlng && typeof onMapClickRef.current === 'function') {
                onMapClickRef.current(e.latlng.lat, e.latlng.lng);
            }
        });

        mapRef.current = map;

        const timer = setTimeout(() => {
            map.invalidateSize();
        }, 180);

        let resizeObserver = null;
        if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
            resizeObserver = new ResizeObserver(() => {
                map.invalidateSize({ animate: false });
            });
            resizeObserver.observe(containerRef.current);
        }

        return () => {
            clearTimeout(timer);
            if (resizeObserver) resizeObserver.disconnect();
            map.remove();
            mapRef.current = null;
            pickupMarkerRef.current = null;
            dropMarkerRef.current = null;
            routeCasingRef.current = null;
            routeLineRef.current = null;
        };
    }, []);

    // Clear route layers helper
    const clearRouteLayers = (map) => {
        if (routeCasingRef.current) {
            map.removeLayer(routeCasingRef.current);
            routeCasingRef.current = null;
        }
        if (routeLineRef.current) {
            map.removeLayer(routeLineRef.current);
            routeLineRef.current = null;
        }
    };

    // Sync pickup/drop markers & fetch actual road route via OSRM
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        if (pickupCoords && pickupCoords.lat != null && pickupCoords.lng != null) {
            const latLng = [pickupCoords.lat, pickupCoords.lng];
            if (!pickupMarkerRef.current) {
                const marker = L.marker(latLng, {
                    icon: createPinIcon('pickup', t('Pickup')),
                    draggable: true
                }).addTo(map);
                marker.on('click', (ev) => {
                    L.DomEvent.stopPropagation(ev);
                    onRemovePinRef.current?.('pickup');
                });
                marker.on('dragend', () => {
                    const pos = marker.getLatLng();
                    onPinDragRef.current?.('pickup', pos.lat, pos.lng);
                });
                pickupMarkerRef.current = marker;
            } else {
                pickupMarkerRef.current.setLatLng(latLng);
            }
        } else if (pickupMarkerRef.current) {
            map.removeLayer(pickupMarkerRef.current);
            pickupMarkerRef.current = null;
        }

        if (dropCoords && dropCoords.lat != null && dropCoords.lng != null) {
            const latLng = [dropCoords.lat, dropCoords.lng];
            if (!dropMarkerRef.current) {
                const marker = L.marker(latLng, {
                    icon: createPinIcon('drop', t('Drop')),
                    draggable: true
                }).addTo(map);
                marker.on('click', (ev) => {
                    L.DomEvent.stopPropagation(ev);
                    onRemovePinRef.current?.('drop');
                });
                marker.on('dragend', () => {
                    const pos = marker.getLatLng();
                    onPinDragRef.current?.('drop', pos.lat, pos.lng);
                });
                dropMarkerRef.current = marker;
            } else {
                dropMarkerRef.current.setLatLng(latLng);
            }
        } else if (dropMarkerRef.current) {
            map.removeLayer(dropMarkerRef.current);
            dropMarkerRef.current = null;
        }

        clearRouteLayers(map);

        if (pickupCoords?.lat == null || dropCoords?.lat == null) {
            setRoadKm(null);
            setIsRouting(false);
            onDistanceChangeRef.current?.(null);
            return;
        }

        const controller = new AbortController();
        setIsRouting(true);

        const fetchRoadRoute = async () => {
            try {
                const url = `https://router.project-osrm.org/route/v1/driving/${pickupCoords.lng},${pickupCoords.lat};${dropCoords.lng},${dropCoords.lat}?overview=full&geometries=geojson`;
                const res = await fetch(url, { signal: controller.signal });
                const data = await res.json();

                if (controller.signal.aborted || !mapRef.current) return;

                const route = data?.routes?.[0];
                const coords = route?.geometry?.coordinates;

                if (route && Array.isArray(coords) && coords.length > 0) {
                    const latLngPoints = coords.map(([lng, lat]) => [lat, lng]);
                    const exactKm = Number((Number(route.distance) / 1000).toFixed(2));

                    clearRouteLayers(mapRef.current);
                    routeCasingRef.current = L.polyline(latLngPoints, {
                        color: '#ffffff',
                        weight: 7,
                        opacity: 0.95,
                        lineCap: 'round',
                        lineJoin: 'round'
                    }).addTo(mapRef.current);

                    routeLineRef.current = L.polyline(latLngPoints, {
                        color: '#2563EB',
                        weight: 4.5,
                        opacity: 0.95,
                        lineCap: 'round',
                        lineJoin: 'round'
                    }).addTo(mapRef.current);

                    setRoadKm(exactKm);
                    onDistanceChangeRef.current?.(exactKm);
                    mapRef.current.fitBounds(routeLineRef.current.getBounds(), {
                        padding: [50, 50],
                        maxZoom: 17,
                        animate: true
                    });
                    return;
                }
            } catch (err) {
                if (err?.name === 'AbortError') return;
            } finally {
                if (!controller.signal.aborted) {
                    setIsRouting(false);
                }
            }

            // Fallback distance only if road router failed (no straight line drawn)
            if (!controller.signal.aborted && mapRef.current) {
                const fallbackKm = calculateHaversineKm(pickupCoords, dropCoords);
                setRoadKm(fallbackKm);
                onDistanceChangeRef.current?.(fallbackKm);
                const bounds = L.latLngBounds([
                    [pickupCoords.lat, pickupCoords.lng],
                    [dropCoords.lat, dropCoords.lng]
                ]);
                mapRef.current.fitBounds(bounds, { padding: [50, 50], maxZoom: 16, animate: true });
            }
        };

        fetchRoadRoute();

        return () => {
            controller.abort();
        };
    }, [pickupCoords, dropCoords, t]);

    return (
        <div
            style={{ height: `${heightPct}%` }}
            className="relative w-full min-h-[120px] shrink-0 bg-gray-100 dark:bg-gray-800 overflow-hidden select-none"
        >
            <div ref={containerRef} className="w-full h-full z-0" />

            {/* Top Floating Header Overlay - Back Button + KM Distance Pill Only */}
            <div className="absolute top-3 left-3 right-3 z-[400] flex items-center gap-2 pointer-events-none">
                <button
                    type="button"
                    onClick={onBack}
                    className="pointer-events-auto w-9 h-9 rounded-full bg-white/95 dark:bg-gray-900/95 text-gray-900 dark:text-white shadow-md border border-gray-200/80 dark:border-gray-700 flex items-center justify-center active:scale-95 transition-transform"
                    aria-label={t('Back')}
                >
                    <ArrowLeft size={18} />
                </button>
                {(isRouting || roadKm !== null) && (
                    <div className="px-3.5 py-1.5 rounded-full bg-white/95 dark:bg-gray-900/95 shadow-md border border-gray-200/80 dark:border-gray-700">
                        <span className="text-xs font-extrabold text-gray-900 dark:text-white">
                            {isRouting && roadKm === null ? t('Calculating...') : `${roadKm} km`}
                        </span>
                    </div>
                )}
            </div>
        </div>
    );
};

export default PorterMap;
