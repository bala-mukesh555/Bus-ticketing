import { useState, useEffect, useRef, useMemo } from 'react';
import Select from 'react-select';
import { supabase } from '../supabase';
import { toast } from 'react-toastify';
import { MapContainer, TileLayer, Marker, Popup, CircleMarker, Circle, Polyline } from 'react-leaflet';
import L from 'leaflet';
import { Ticket, MapPin, Navigation, Clock, CreditCard, ShieldCheck, BusFront, Users } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { DEMO_CONFIG } from '../app.config';

// Haversine formula for distance (m)
const haversine = (lat1, lon1, lat2, lon2) => {
    const R = 6371000;
    const f1 = lat1 * Math.PI / 180;
    const f2 = lat2 * Math.PI / 180;
    const df = (lat2 - lat1) * Math.PI / 180;
    const dl = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(df / 2) * Math.sin(df / 2) + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const createSleekBusIcon = (routeName, etaMins = null, availableSeats = 0, occupancyRate = 0) => {
    let seatColor = '#10b981';
    if (occupancyRate > 0.8) seatColor = '#ef4444';
    else if (occupancyRate >= 0.4) seatColor = '#f59e0b';

    const busSVG = `
        <svg width="24" height="24" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="10" y="14" width="44" height="32" rx="6" fill="white"/>
            <rect x="14" y="18" width="36" height="18" rx="3" fill="#1976D2"/>
            <rect x="5" y="22" width="5" height="8" rx="2" fill="white"/>
            <rect x="54" y="22" width="5" height="8" rx="2" fill="white"/>
            <circle cx="18" cy="49" r="6" fill="white"/>
            <circle cx="18" cy="49" r="3" fill="#1976D2"/>
            <circle cx="46" cy="49" r="6" fill="white"/>
            <circle cx="46" cy="49" r="3" fill="#1976D2"/>
            <rect x="28" y="12" width="8" height="4" rx="2" fill="white"/>
        </svg>`;

    return L.divIcon({
        className: 'sleek-bus-pill',
        html: `
            <div style="display:flex;flex-direction:column;align-items:center;gap:3px;">
                <!-- Route name pill -->
                <div style="
                    background:#1565C0;
                    color:white;
                    font-size:10px;
                    font-weight:800;
                    padding:2px 8px;
                    border-radius:10px;
                    white-space:nowrap;
                    box-shadow:0 2px 6px rgba(0,91,187,0.4);
                    letter-spacing:0.04em;
                    border:1.5px solid rgba(255,255,255,0.4);
                    font-family:system-ui,sans-serif;
                ">${routeName || 'BUS'}</div>
                <!-- Blue circle bus icon -->
                <div style="
                    width:42px;height:42px;
                    border-radius:50%;
                    background:linear-gradient(145deg,#1565C0,#1976D2);
                    box-shadow:0 3px 14px rgba(0,91,187,0.55),0 1px 3px rgba(0,0,0,0.2);
                    display:flex;align-items:center;justify-content:center;
                    border:2.5px solid white;
                ">${busSVG}</div>
                ${etaMins !== null ? `
                <div style="
                    background:rgba(15,23,42,0.88);
                    border-radius:7px;
                    padding:3px 8px;
                    display:flex;flex-direction:column;align-items:center;
                    box-shadow:0 4px 12px rgba(0,0,0,0.3);
                    border:1px solid rgba(255,255,255,0.08);
                    margin-top:1px;
                ">
                    <span style="font-size:11px;font-weight:900;color:#60a5fa;letter-spacing:0.5px;">ETA: ${etaMins} min</span>
                    <span style="font-size:9px;font-weight:bold;color:${seatColor};margin-top:1px;">${availableSeats} seats free</span>
                </div>` : ''}
            </div>
        `,
        iconSize: null,
        iconAnchor: [21, 88],
        popupAnchor: [0, -92],
    });
};

const AnimatedMarker = ({ position, icon, children }) => {
    const markerRef = useRef(null);
    const prevPosRef = useRef(position);

    useEffect(() => {
        if (!markerRef.current) return;
        const marker = markerRef.current;
        const startPos = prevPosRef.current;
        const endPos = position;

        if (startPos[0] === endPos[0] && startPos[1] === endPos[1]) return;

        let startTime = null;
        let animationFrameId;
        const duration = 3000; // 3 seconds smooth sliding window

        const animate = (timestamp) => {
            if (!startTime) startTime = timestamp;
            const progress = Math.min((timestamp - startTime) / duration, 1);

            const currentLat = startPos[0] + (endPos[0] - startPos[0]) * progress;
            const currentLng = startPos[1] + (endPos[1] - startPos[1]) * progress;

            marker.setLatLng([currentLat, currentLng]);

            if (progress < 1) {
                animationFrameId = requestAnimationFrame(animate);
            } else {
                prevPosRef.current = endPos;
            }
        };

        animationFrameId = requestAnimationFrame(animate);

        return () => {
            if (animationFrameId) cancelAnimationFrame(animationFrameId);
        };
    }, [position]);

    return (
        <Marker ref={markerRef} position={prevPosRef.current} icon={icon}>
            {children}
        </Marker>
    );
};

export default function PassengerDashboard({ user }) {
    const [activeTab, setActiveTab] = useState('map'); // map, book, my-tickets
    const [trips, setTrips] = useState([]);
    const [routes, setRoutes] = useState([]);
    const [stops, setStops] = useState([]);
    const [myTickets, setMyTickets] = useState([]);

    // Booking state
    const [fromStop, setFromStop] = useState('');
    const [toStop, setToStop] = useState('');
    const [globalStops, setGlobalStops] = useState([]);
    const [availableTrips, setAvailableTrips] = useState([]);
    const [selectedTrip, setSelectedTrip] = useState('');
    const [isBooking, setIsBooking] = useState(false);

    // Role Request State
    const [myRoleRequest, setMyRoleRequest] = useState(null);
    const [userLoc, setUserLoc] = useState(null);
    // Road-following polyline paths per trip (fetched from OSRM)
    const [roadPolylines, setRoadPolylines] = useState({});
    // Which trip the passenger has selected to see the route (null = none)
    const [selectedTripId, setSelectedTripId] = useState(null);

    useEffect(() => {
        fetchInitialData();
        fetchMyTickets();
        fetchMyRoleRequest();

        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (pos) => setUserLoc([pos.coords.latitude, pos.coords.longitude]),
                (err) => console.log('Location access denied', err)
            );
        }

        // Subscribe to Supabase realtime for live trip updates
        let realtimeOk = false;
        const tripsSubscription = supabase
            .channel('public:trips')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, () => {
                realtimeOk = true;
                fetchInitialData();
            })
            .subscribe((status) => {
                if (status !== 'SUBSCRIBED') {
                    console.warn('Realtime not subscribed, status:', status);
                }
            });

        // Fallback: if realtime fails, poll every REALTIME_POLL_MS
        const pollFallback = setInterval(() => {
            if (!realtimeOk) fetchInitialData();
        }, DEMO_CONFIG.REALTIME_POLL_MS);

        return () => {
            supabase.removeChannel(tripsSubscription);
            clearInterval(pollFallback);
        };
    }, []);

    const fetchInitialData = async () => {
        try {
            const [tripsData, routesData, routeStopsData, globalStopsData] = await Promise.all([
                supabase.from('trips').select('*, buses(*), routes(*)').eq('status', 'in_progress'),
                supabase.from('routes').select('*'),
                supabase.from('route_stops').select('*, stops(*)').order('stop_order'),
                supabase.from('stops').select('*').order('stop_name')
            ]);
            const tripsArr = tripsData.data || [];
            const stopsArr = routeStopsData.data || [];
            setTrips(tripsArr);
            setRoutes(routesData.data || []);
            setStops(stopsArr);
            setGlobalStops(globalStopsData.data || []);

            // Build road-accurate polylines (OSRM) for each active trip
            fetchRoadPolylines(tripsArr, stopsArr);
        } catch (e) {
            console.error(e);
        }
    };

    // Fetch road-accurate path from OSRM for every active trip's route
    const fetchRoadPolylines = async (tripsArr, stopsArr) => {
        const polylineMap = {};
        for (const trip of tripsArr) {
            const tripStops = stopsArr
                .filter(s => s.route_id === trip.route_id)
                .sort((a, b) => a.stop_order - b.stop_order);

            if (tripStops.length < 2) continue;

            const allPoints = [];
            for (let i = 0; i < tripStops.length - 1; i++) {
                const from = tripStops[i].stops;
                const to = tripStops[i + 1].stops;
                if (!from?.latitude || !to?.latitude) continue;

                try {
                    const url = `https://router.project-osrm.org/route/v1/driving/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson`;
                    const res = await fetch(url);
                    if (!res.ok) throw new Error();
                    const data = await res.json();
                    if (data.code === 'Ok' && data.routes?.[0]) {
                        // GeoJSON is [lng, lat] — flip to [lat, lng] for Leaflet
                        const pts = data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
                        allPoints.push(...pts);
                    } else {
                        allPoints.push([from.latitude, from.longitude], [to.latitude, to.longitude]);
                    }
                } catch {
                    // Fallback to straight line for this segment
                    allPoints.push([from.latitude, from.longitude], [to.latitude, to.longitude]);
                }
            }
            if (allPoints.length > 0) {
                polylineMap[trip.id] = allPoints;
            }
        }
        setRoadPolylines(polylineMap);
    };

    useEffect(() => {
        if (fromStop && toStop && fromStop !== toStop) {
            const routeMap = {};
            stops.forEach(rs => {
                if (!routeMap[rs.route_id]) routeMap[rs.route_id] = [];
                routeMap[rs.route_id].push(rs);
            });

            const valid = trips.filter(t => {
                const rsList = routeMap[t.route_id];
                if (!rsList) return false;

                const sorted = [...rsList].sort((a, b) => a.stop_order - b.stop_order);
                const fromIdx = sorted.findIndex(rs => rs.stop_id === fromStop);
                const toIdx = sorted.findIndex(rs => rs.stop_id === toStop);

                if (fromIdx === -1 || toIdx === -1) return false;

                if (t.direction === 'backward') {
                    // For a backward/return trip, the origin must be AFTER the destination in the forward sequence
                    return fromIdx > toIdx;
                } else {
                    // For a standard forward trip, the origin must be BEFORE the destination in the sequence
                    return fromIdx < toIdx;
                }
            });

            setAvailableTrips(valid);

            if (valid.length === 1) setSelectedTrip(valid[0].id);
            else if (!valid.find(t => t.id === selectedTrip)) setSelectedTrip('');

        } else {
            setAvailableTrips([]);
            setSelectedTrip('');
        }
    }, [fromStop, toStop, stops, trips]);

    const fetchMyTickets = async () => {
        const { data } = await supabase
            .from('tickets')
            .select('*, trips(routes(route_name)), from_stop:stops!tickets_from_stop_id_fkey(stop_name), to_stop:stops!tickets_to_stop_id_fkey(stop_name)')
            .eq('passenger_id', user.id)
            .order('created_at', { ascending: false });
        if (data) setMyTickets(data);
    };

    const fetchMyRoleRequest = async () => {
        const { data } = await supabase
            .from('role_requests')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .single();
        if (data) setMyRoleRequest(data);
    };

    const handleApplyRole = async (requestedRole) => {
        if (myRoleRequest && myRoleRequest.status === 'pending') {
            return toast.warning('You already have a pending request.');
        }

        const { error } = await supabase.from('role_requests').insert([{
            user_id: user.id,
            requested_role: requestedRole
        }]);

        if (error) {
            toast.error(error.message);
        } else {
            toast.success('Application submitted successfully!');
            fetchMyRoleRequest();
        }
    };

    const handleBookTicket = async (e) => {
        e.preventDefault();
        if (!selectedTrip || !fromStop || !toStop) return toast.error('Please fill all fields');
        setIsBooking(true);

        const qrContent = `TKT-${user.id.substring(0, 6)}-${Date.now()}`;

        const { error } = await supabase.from('tickets').insert([{
            trip_id: selectedTrip,
            passenger_id: user.id,
            from_stop_id: fromStop,
            to_stop_id: toStop,
            qr_code_content: qrContent
        }]);

        if (error) {
            toast.error(error.message);
        } else {
            toast.success('Ticket Booked Successfully!');
            setActiveTab('my-tickets');
            fetchMyTickets();
        }
        setIsBooking(false);
    };


    const stopOptions = useMemo(() => globalStops.map(s => ({ value: s.stop_id, label: s.stop_name })), [globalStops]);

    const customSelectStyles = {
        control: (base, state) => ({
            ...base,
            background: 'white',
            borderColor: state.isFocused ? 'var(--transit-blue-mid)' : 'rgba(0, 91, 187, 0.12)',
            borderRadius: 'var(--border-radius-sm)',
            padding: '4px',
            color: 'var(--text-main)',
            minHeight: '52px',
            boxShadow: state.isFocused ? 'var(--shadow-glow)' : 'var(--shadow-sm)',
            '&:hover': {
                borderColor: 'var(--transit-blue-mid)',
            }
        }),
        option: (base, state) => ({
            ...base,
            background: state.isSelected ? 'var(--transit-blue-mid)' : state.isFocused ? 'rgba(0, 119, 230, 0.08)' : 'white',
            color: state.isSelected ? 'white' : 'var(--text-main)',
            cursor: 'pointer',
            fontSize: '14px',
            fontWeight: '500',
        }),
        singleValue: (base) => ({
            ...base,
            color: 'var(--text-main)',
            fontWeight: '600',
            fontSize: '14px'
        }),
        placeholder: (base) => ({
            ...base,
            color: 'var(--text-light)',
            fontSize: '14px'
        })
    };

    return (
        <div className="flex flex-col gap-6">
            {/* Tab Navigation */}
            <div className="flex gap-4 mb-4 bg-[var(--bg-card)] p-2 rounded-[var(--border-radius-md)] border-[var(--glass-border)] w-fit mx-auto md:mx-0">
                <button className={`btn ${activeTab === 'map' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setActiveTab('map')}>
                    <Navigation size={18} /> Live Map
                </button>
                <button className={`btn ${activeTab === 'book' ? 'btn-success' : 'btn-outline'}`} onClick={() => setActiveTab('book')}>
                    <CreditCard size={18} /> Book Ticket
                </button>
                <button className={`btn ${activeTab === 'my-tickets' ? 'btn-primary' : 'btn-outline'} `} onClick={() => setActiveTab('my-tickets')} style={{ background: activeTab === 'my-tickets' ? 'var(--gradient-card)' : '' }}>
                    <Ticket size={18} /> My Tickets
                </button>
                <button className={`btn ${activeTab === 'crew' ? 'btn-primary' : 'btn-outline'} `} onClick={() => setActiveTab('crew')} style={{ borderStyle: 'dashed' }}>
                    <ShieldCheck size={18} /> Join Crew
                </button>
            </div>

            {activeTab === 'map' && (
                <div className="glass-panel p-4 flex flex-col gap-4">
                    <h2 className="text-xl flex items-center gap-2"><MapPin className="text-primary" /> Live Bus Tracking</h2>
                    <div className="map-container relative rounded-xl overflow-hidden shadow-2xl border border-[var(--glass-border)]">
                        <MapContainer
                            key={userLoc ? userLoc.join(',') : 'default'}
                            center={userLoc ? userLoc : [13.0827, 80.2707]}
                            zoom={13}
                            style={{ height: '400px', width: '100%', backgroundColor: '#e5e7eb' }}
                            zoomControl={false}
                        >
                            {/* Uses the sleek, clean map aesthetic from the reference image */}
                            <TileLayer url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png" />

                            {/* Stop circle markers — show all stops of active trips by default */}
                            {trips.map(trip => {
                                const tripStops = stops.filter(s => s.route_id === trip.route_id).sort((a, b) => a.stop_order - b.stop_order);
                                return tripStops.map((rs, idx) => {
                                    if (!rs.stops?.latitude || !rs.stops?.longitude) return null;
                                    const isFirst = idx === 0;
                                    const isLast = idx === tripStops.length - 1;
                                    const dotColor = isFirst ? '#10b981' : isLast ? '#ef4444' : '#3b82f6';
                                    return (
                                        <CircleMarker
                                            key={`stop-${trip.id}-${rs.stop_id}`}
                                            center={[rs.stops.latitude, rs.stops.longitude]}
                                            radius={isFirst || isLast ? 7 : 5}
                                            pathOptions={{ fillColor: dotColor, color: '#ffffff', weight: 2, fillOpacity: 1 }}
                                        >
                                            <Popup className="sleek-popup">
                                                <div style={{ fontWeight: 'bold', fontSize: '13px' }}>{rs.stops.stop_name}</div>
                                                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                                                    {isFirst ? '🟢 Origin' : isLast ? '🔴 Terminal' : `Stop ${idx + 1}`}
                                                </div>
                                            </Popup>
                                        </CircleMarker>
                                    );
                                });
                            })}

                            {/* Route polyline — ONLY shown when passenger clicks a specific bus */}
                            {selectedTripId && (() => {
                                const trip = trips.find(t => t.id === selectedTripId);
                                if (!trip) return null;
                                const roadPath = roadPolylines[selectedTripId];
                                const isBackward = trip.direction === 'backward';
                                if (!roadPath || roadPath.length < 2) {
                                    // Fallback straight line while OSRM loads
                                    const tripStops = stops.filter(s => s.route_id === trip.route_id).sort((a, b) => a.stop_order - b.stop_order);
                                    const sl = tripStops.map(rs => [rs.stops?.latitude, rs.stops?.longitude]).filter(l => l[0] && l[1]);
                                    return sl.length > 1 ? <Polyline key="selected-poly" positions={sl} pathOptions={{ color: '#3b82f6', weight: 4, opacity: 0.5, dashArray: '8, 5' }} /> : null;
                                }
                                return (
                                    <Polyline
                                        key="selected-poly"
                                        positions={roadPath}
                                        pathOptions={{
                                            color: isBackward ? '#a855f7' : '#3b82f6',
                                            weight: 5,
                                            opacity: 0.8,
                                            lineCap: 'round',
                                            lineJoin: 'round'
                                        }}
                                    />
                                );
                            })()}

                            {/* Display user's current spatial position with modern radius ring */}
                            {userLoc && (
                                <>
                                    <CircleMarker center={userLoc} radius={8} pathOptions={{ fillColor: '#475569', color: '#ffffff', weight: 2, fillOpacity: 1 }} />
                                    <Circle center={userLoc} radius={800} pathOptions={{ fillColor: '#94a3b8', color: '#64748b', weight: 1, fillOpacity: 0.15 }} />
                                </>
                            )}

                            {trips.map(trip => {
                                let etaMins = null;
                                let availableSeats = 0;
                                let occupancyRate = 0;
                                let progressPercent = 0;
                                let firstStopName = 'Origin';
                                let lastStopName = 'Destination';

                                if (trip.current_lat && trip.current_lng) {
                                    // Feature 2: Seat Availability
                                    const cap = trip.buses?.capacity || 40;
                                    const occ = trip.current_occupancy || 0;
                                    availableSeats = Math.max(0, cap - occ);
                                    occupancyRate = occ / cap;

                                    // Feature 1: Predictive Bus Arrival (ETA)
                                    // Use a fallback speed of 8 m/s (~30 km/h) to ensure ETA populates realistically even on first load
                                    let speed = 8;

                                    if (userLoc) {
                                        const dist = haversine(trip.current_lat, trip.current_lng, userLoc[0], userLoc[1]);
                                        // ETA = distance_to_stop / bus_speed (convert to mins)
                                        etaMins = Math.ceil((dist / speed) / 60);
                                    }

                                    // Feature 3: Live Route Progress Visualization
                                    const tripStops = stops.filter(s => s.route_id === trip.route_id).sort((a, b) => a.stop_order - b.stop_order);
                                    if (tripStops.length > 0) {
                                        let nearestIdx = 0;
                                        let minDist = Infinity;
                                        tripStops.forEach((rs, idx) => {
                                            if (rs.stops && rs.stops.latitude && rs.stops.longitude) {
                                                const d = haversine(trip.current_lat, trip.current_lng, rs.stops.latitude, rs.stops.longitude);
                                                if (d < minDist) {
                                                    minDist = d;
                                                    nearestIdx = idx;
                                                }
                                            }
                                        });

                                        let startIdx = 0;
                                        let endIdx = tripStops.length - 1;

                                        if (trip.direction === 'backward') {
                                            startIdx = tripStops.length - 1;
                                            endIdx = 0;
                                            const currentProg = (tripStops.length - 1 - nearestIdx) / Math.max(1, tripStops.length - 1);
                                            progressPercent = Math.min(100, Math.max(0, currentProg * 100)).toFixed(0);
                                        } else {
                                            const currentProg = nearestIdx / Math.max(1, tripStops.length - 1);
                                            progressPercent = Math.min(100, Math.max(0, currentProg * 100)).toFixed(0);
                                        }

                                        firstStopName = tripStops[startIdx]?.stops?.stop_name || 'Origin';
                                        lastStopName = tripStops[endIdx]?.stops?.stop_name || 'Destination';
                                    }
                                }

                                return trip.current_lat && trip.current_lng && (
                                    <AnimatedMarker
                                        key={trip.id}
                                        position={[trip.current_lat, trip.current_lng]}
                                        icon={createSleekBusIcon(trip.routes?.route_name, etaMins, availableSeats, occupancyRate)}
                                        eventHandlers={{
                                            click: () => setSelectedTripId(prev => prev === trip.id ? null : trip.id)
                                        }}
                                    >
                                        <Popup className="sleek-popup" minWidth={240}>
                                            <div style={{ color: '#333', fontFamily: 'system-ui, sans-serif' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                    <strong style={{ fontSize: '15px' }}>Route {trip.routes?.route_name}</strong>
                                                    <span style={{ fontSize: '11px', backgroundColor: '#e2e8f0', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>{trip.buses?.bus_number}</span>
                                                </div>
                                                {/* Show/Hide Route button */}
                                                <button
                                                    onClick={() => setSelectedTripId(prev => prev === trip.id ? null : trip.id)}
                                                    style={{ marginTop: '8px', width: '100%', padding: '5px 10px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold', background: selectedTripId === trip.id ? '#ef4444' : '#3b82f6', color: '#fff' }}
                                                >
                                                    {selectedTripId === trip.id ? '✕ Hide Route' : '🛣️ Show Route'}
                                                </button>

                                                {/* Route Progress Tracking Visualizer */}
                                                <div style={{ marginTop: '12px', marginBottom: '12px', padding: '10px 8px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 'bold', marginBottom: '8px' }}>
                                                        <span style={{ color: '#3b82f6' }}>Route Progress</span>
                                                        <span>{progressPercent}% Complete</span>
                                                    </div>

                                                    <div style={{ position: 'relative', width: '100%', height: '6px', backgroundColor: '#cbd5e1', borderRadius: '3px' }}>
                                                        <div style={{ position: 'absolute', top: 0, left: 0, width: `${progressPercent}%`, backgroundColor: '#3b82f6', height: '100%', borderRadius: '3px', transition: 'width 0.5s ease-in-out' }}></div>
                                                        <div style={{ position: 'absolute', top: '-3px', left: `calc(${progressPercent}% - 6px)`, width: '12px', height: '12px', backgroundColor: '#fff', border: '3px solid #3b82f6', borderRadius: '50%', boxShadow: '0 2px 4px rgba(0,0,0,0.2)' }}></div>
                                                    </div>

                                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontWeight: 'bold', color: '#64748b', marginTop: '8px', textTransform: 'uppercase' }}>
                                                        <span style={{ maxWidth: '85px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{firstStopName}</span>
                                                        <span style={{ maxWidth: '85px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>{lastStopName}</span>
                                                    </div>
                                                </div>

                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                                                    <span><strong>Pax:</strong> {trip.current_occupancy} / {trip.buses?.capacity}</span>
                                                    <strong style={{ color: availableSeats > 10 ? '#10b981' : '#f59e0b' }}>{availableSeats} Seats Avail</strong>
                                                </div>
                                            </div>
                                        </Popup>
                                    </AnimatedMarker>
                                );
                            })}
                        </MapContainer>
                    </div>
                    <p className="text-muted text-sm flex items-center gap-2"><div className="live-indicator"></div> Showing real-time active trips</p>
                </div>
            )}

            {activeTab === 'book' && (
                <div className="glass-panel p-6 max-w-[600px] w-full mx-auto animate-fade-in">
                    <h2 className="text-xl mb-6 font-bold text-center">Plan Your Journey</h2>
                    <form onSubmit={handleBookTicket} className="flex flex-col gap-6">
                        <div className="flex flex-col gap-4 items-center">
                            <div className="input-group mb-0 w-full max-w-[400px]">
                                <label className="input-label text-sm uppercase text-muted tracking-wider text-center">Boarding Location</label>
                                <Select
                                    className="w-full text-left"
                                    placeholder="-- Search Starting Stop --"
                                    options={stopOptions}
                                    value={stopOptions.find(opt => opt.value === fromStop)}
                                    onChange={(opt) => setFromStop(opt ? opt.value : '')}
                                    isClearable
                                    styles={customSelectStyles}
                                />
                            </div>
                            <div className="input-group mb-0 w-full max-w-[400px]">
                                <label className="input-label text-sm uppercase text-muted tracking-wider text-center">Destination</label>
                                <Select
                                    className="w-full text-left"
                                    placeholder="-- Search Ending Stop --"
                                    options={stopOptions}
                                    value={stopOptions.find(opt => opt.value === toStop)}
                                    onChange={(opt) => setToStop(opt ? opt.value : '')}
                                    isClearable
                                    styles={customSelectStyles}
                                />
                            </div>
                        </div>

                        {fromStop && toStop && fromStop === toStop && (
                            <div className="text-yellow-400 bg-yellow-400 bg-opacity-10 p-3 rounded-lg text-sm text-center border border-yellow-400 border-opacity-30">
                                Boarding and destination stops cannot be the same.
                            </div>
                        )}

                        {fromStop && toStop && fromStop !== toStop && (
                            <div className="bg-black bg-opacity-20 border border-[var(--glass-border)] rounded-lg p-4 transition-all">
                                <label className="input-label mb-3 border-b border-[var(--glass-border)] pb-2 flex justify-between items-center text-sm">
                                    <span className="text-white">AVAILABLE BUSES ON THIS ROUTE</span>
                                    {availableTrips.length > 0 && <span className="bg-[var(--accent-success)] text-white text-[10px] font-bold uppercase px-2 py-0.5 rounded-full">{availableTrips.length} Active</span>}
                                </label>

                                {availableTrips.length === 0 ? (
                                    <div className="py-6 text-center">
                                        <BusFront size={24} className="mx-auto text-muted opacity-50 mb-2" />
                                        <p className="text-muted italic text-sm">No active buses currently traveling this specific direction.</p>
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-2">
                                        {availableTrips.map(t => (
                                            <div
                                                key={t.id}
                                                onClick={() => setSelectedTrip(t.id)}
                                                className={`cursor-pointer border p-3 rounded-lg transition-all flex justify-between items-center ${selectedTrip === t.id ? 'border-[var(--accent-success)] bg-[rgba(16,185,129,0.1)]' : 'border-[var(--glass-border)] bg-[rgba(255,255,255,0.05)] hover:bg-[rgba(255,255,255,0.1)]'}`}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <div className={`p-2 rounded text-[var(--accent-primary)] ${selectedTrip === t.id ? 'bg-[var(--accent-success)] text-white' : 'bg-[var(--accent-primary)] bg-opacity-20'}`}>
                                                        <BusFront size={20} />
                                                    </div>
                                                    <div>
                                                        <div className="font-bold text-white text-md">{t.routes?.route_name}</div>
                                                        <div className="text-xs text-muted">Vehicle {t.buses?.bus_number}</div>
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div className={`text-sm font-bold ${selectedTrip === t.id ? 'text-[var(--accent-success)]' : 'text-white'}`}>{t.buses?.capacity - (t.current_occupancy || 0)} Seats Free</div>
                                                    <div className="text-xs text-muted">of {t.buses?.capacity} Capacity</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        <button type="submit" disabled={isBooking || !selectedTrip} className="btn btn-success mt-2 justify-center py-4 text-lg w-full font-bold shadow-lg">
                            <CreditCard size={20} className="mr-2 inline" /> Generate Ticket
                        </button>
                    </form>
                </div>
            )}

            {activeTab === 'my-tickets' && (
                <div className="grid-3 animate-fade-in">
                    {myTickets.length === 0 ? (
                        <div className="glass-panel p-6 text-center w-full col-span-3">No tickets found.</div>
                    ) : myTickets.map(ticket => {
                        const isVerified = ticket.status === 'validated' || ticket.status === 'boarded' || ticket.status === 'completed';
                        const bookedAt = new Date(ticket.created_at);
                        const validatedAt = ticket.validated_at ? new Date(ticket.validated_at) : null;

                        const fmtDate = (d) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                        const fmtTime = (d) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });

                        return (
                            <div key={ticket.id} className="glass-card flex flex-col items-center overflow-hidden" style={{ padding: 0 }}>

                                {/* Ticket Header Band */}
                                <div className="w-full flex items-center justify-between px-5 py-3" style={{ background: 'linear-gradient(135deg, rgba(59,130,246,0.25), rgba(99,102,241,0.15))', borderBottom: '1px dashed rgba(255,255,255,0.1)' }}>
                                    <div>
                                        <div className="font-extrabold text-lg text-white tracking-wide">{ticket.trips?.routes?.route_name || 'Unknown Route'}</div>
                                        <div className="text-[10px] text-gray-400 font-mono mt-0.5">TKT-{ticket.id.substring(0, 8).toUpperCase()}</div>
                                    </div>
                                    {/* Verified / Not Verified Badge */}
                                    {isVerified ? (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.4)', borderRadius: '20px', padding: '4px 10px' }}>
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                                            <span style={{ fontSize: '11px', fontWeight: 800, color: '#10b981', letterSpacing: '0.5px' }}>VERIFIED</span>
                                        </div>
                                    ) : (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', background: 'rgba(234,179,8,0.12)', border: '1px solid rgba(234,179,8,0.35)', borderRadius: '20px', padding: '4px 10px' }}>
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#eab308" strokeWidth="2.5"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                                            <span style={{ fontSize: '11px', fontWeight: 800, color: '#eab308', letterSpacing: '0.5px' }}>NOT VERIFIED</span>
                                        </div>
                                    )}
                                </div>

                                {/* Journey stops row */}
                                <div className="flex justify-between items-center w-full px-5 py-3" style={{ borderBottom: '1px dashed rgba(255,255,255,0.07)' }}>
                                    <div className="text-left">
                                        <div className="text-[10px] text-gray-500 uppercase tracking-wider font-bold mb-0.5">From</div>
                                        <div className="text-sm font-bold text-white">{ticket.from_stop?.stop_name || '—'}</div>
                                    </div>
                                    <div className="flex flex-col items-center px-3">
                                        <div style={{ width: '60px', height: '2px', background: 'linear-gradient(90deg, #3b82f6, #6366f1)', borderRadius: '2px', position: 'relative' }}>
                                            <div style={{ position: 'absolute', right: '-4px', top: '-4px', width: '10px', height: '10px', borderTop: '2px solid #6366f1', borderRight: '2px solid #6366f1', transform: 'rotate(45deg)' }}></div>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <div className="text-[10px] text-gray-500 uppercase tracking-wider font-bold mb-0.5">To</div>
                                        <div className="text-sm font-bold text-white">{ticket.to_stop?.stop_name || '—'}</div>
                                    </div>
                                </div>

                                {/* QR Code */}
                                <div className="py-4 px-5 flex flex-col items-center" style={{ background: 'rgba(255,255,255,0.03)' }}>
                                    <div className="qr-wrapper">
                                        <QRCodeSVG value={ticket.qr_code_content} size={150} level={"H"} />
                                    </div>
                                    <div className="text-[10px] text-gray-500 mt-2 font-mono">Scan to verify boarding</div>
                                </div>

                                {/* Timestamp Footer */}
                                <div className="w-full px-5 pb-4 pt-2 flex flex-col gap-2" style={{ borderTop: '1px dashed rgba(255,255,255,0.07)' }}>
                                    {/* Booked At */}
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] text-gray-500 flex items-center gap-1.5">
                                            <Clock size={11} />
                                            Booked
                                        </span>
                                        <span className="text-[11px] font-semibold text-gray-300">
                                            {fmtDate(bookedAt)}, {fmtTime(bookedAt)}
                                        </span>
                                    </div>

                                    {/* Verified At */}
                                    {isVerified && validatedAt ? (
                                        <div className="flex items-center justify-between rounded-lg px-3 py-2" style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)' }}>
                                            <span className="text-[11px] text-emerald-400 flex items-center gap-1.5 font-bold">
                                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                                                Verified by Conductor
                                            </span>
                                            <span className="text-[11px] font-bold text-emerald-300">
                                                {fmtDate(validatedAt)}, {fmtTime(validatedAt)}
                                            </span>
                                        </div>
                                    ) : (
                                        <div className="flex items-center gap-1.5 rounded-lg px-3 py-2" style={{ background: 'rgba(234,179,8,0.07)', border: '1px solid rgba(234,179,8,0.18)' }}>
                                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#eab308" strokeWidth="2.5"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                                            <span className="text-[11px] text-yellow-400 font-semibold">Awaiting conductor verification</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {activeTab === 'crew' && (
                <div className="glass-panel p-8 max-w-[600px] w-full mx-auto animate-fade-in text-center">
                    <div className="p-4 rounded-full mx-auto inline-block mb-4 shadow-lg" style={{ background: 'var(--gradient-primary)' }}>
                        <ShieldCheck size={32} color="white" />
                    </div>
                    <h2 className="text-2xl font-bold mb-2">Transit Crew Portal</h2>
                    <p className="text-muted text-sm mb-8">Want to become a driver or conductor? Apply below.</p>

                    {myRoleRequest && myRoleRequest.status === 'pending' ? (
                        <div className="bg-yellow-500 bg-opacity-10 border border-yellow-500 text-yellow-400 p-6 rounded-lg my-4">
                            <Clock className="mx-auto mb-2" size={32} />
                            <h3 className="text-lg font-bold">Your Application is Under Review</h3>
                            <p className="text-sm mt-2">You have applied for the role: <strong>{myRoleRequest.requested_role.toUpperCase()}</strong>.</p>
                            <p className="text-sm">An administrator will review this shortly.</p>
                        </div>
                    ) : myRoleRequest && myRoleRequest.status === 'rejected' ? (
                        <div className="bg-red-500 bg-opacity-10 border border-red-500 text-red-400 p-4 rounded-lg my-4">
                            <h3 className="font-bold">Application Denied</h3>
                            <p className="text-sm">Your previous request for {myRoleRequest.requested_role} was declined. You may apply again.</p>
                        </div>
                    ) : null}

                    {(!myRoleRequest || myRoleRequest.status === 'rejected') && (
                        <div className="grid-2 mt-4">
                            <button
                                className="glass-card flex flex-col items-center justify-center p-6 w-full cursor-pointer relative overflow-hidden"
                                onClick={() => handleApplyRole('driver')}
                                style={{ border: 'none', color: 'inherit' }}
                            >
                                <div className="absolute inset-0 bg-gradient-to-br from-[var(--accent-primary)] to-transparent opacity-5"></div>
                                <div className="p-4 rounded-full mb-4" style={{ background: 'rgba(59, 130, 246, 0.2)', boxShadow: '0 0 20px rgba(59, 130, 246, 0.5)' }}>
                                    <BusFront size={40} className="text-[var(--accent-primary)] drop-shadow-lg" />
                                </div>
                                <h3 className="font-bold text-xl text-white tracking-wide">Apply for Driver</h3>
                                <p className="text-sm text-muted mt-3 px-2">Get behind the wheel. Manage physical buses and navigate city routes.</p>
                            </button>

                            <button
                                className="glass-card flex flex-col items-center justify-center p-6 w-full cursor-pointer relative overflow-hidden"
                                onClick={() => handleApplyRole('conductor')}
                                style={{ border: 'none', color: 'inherit' }}
                            >
                                <div className="absolute inset-0 bg-gradient-to-br from-[#f97316] to-transparent opacity-5"></div>
                                <div className="p-4 rounded-full mb-4" style={{ background: 'rgba(249, 115, 22, 0.2)', boxShadow: '0 0 20px rgba(249, 115, 22, 0.5)' }}>
                                    <Users size={40} style={{ color: '#fb923c' }} className="drop-shadow-lg" />
                                </div>
                                <h3 className="font-bold text-xl text-white tracking-wide">Apply for Conductor</h3>
                                <p className="text-sm text-muted mt-3 px-2">Take the floor. Scan tickets and manage onboard passengers.</p>
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
