import { useState, useEffect, useRef } from 'react';
import { supabase } from '../supabase';
import { toast } from 'react-toastify';
import { BusFront, Play, Square, Navigation, Users, AlertCircle, FastForward } from 'lucide-react';
import { DEMO_MODE, DEMO_CONFIG } from '../app.config';

export default function DriverDashboard({ user }) {
    const [assignedBus, setAssignedBus] = useState(null);
    const [activeTrip, setActiveTrip] = useState(null);
    const [isBroadcasting, setIsBroadcasting] = useState(false);
    const [isLoading, setIsLoading] = useState(true);

    // Simulation Mode — always true in DEMO_MODE
    const [isSimulationMode, setIsSimulationMode] = useState(DEMO_MODE ? true : true);
    const simIntervalRef = useRef(null);

    const watchIdRef = useRef(null);
    const routeStopsRef = useRef([]);
    const visitedStopsRef = useRef(new Set());

    useEffect(() => {
        fetchDriverAssignmentAndTrip();

        // Listen for new trips for this driver
        const tripSub = supabase.channel('driver_active_trip')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'trips', filter: `driver_id=eq.${user.id}` }, (payload) => {
                fetchDriverAssignmentAndTrip();
            })
            .subscribe();

        return () => {
            supabase.removeChannel(tripSub);
            stopBroadcasting();
        };
    }, []);

    const fetchDriverAssignmentAndTrip = async () => {
        try {
            // 1. Check if driver has an existing IN PROGRESS trip
            const { data: ongoingTrips } = await supabase
                .from('trips')
                .select('*, routes(route_name), buses(bus_number, capacity), current_stop:stops!trips_current_stop_id_fkey(stop_name)')
                .eq('driver_id', user.id)
                .eq('status', 'in_progress')
                .order('created_at', { ascending: false })
                .limit(1);

            if (ongoingTrips && ongoingTrips.length > 0) {
                setActiveTrip(ongoingTrips[0]);
                fetchRouteStops(ongoingTrips[0].route_id);
                setIsLoading(false);
                return;
            } else {
                setActiveTrip(null);
            }

            // 2. Fetch driver's assigned bus and route from the view
            const { data: assignmentData } = await supabase
                .from('bus_assignments_view')
                .select('*')
                .eq('driver_id', user.id)
                .maybeSingle();

            setAssignedBus(assignmentData);
        } catch (e) {
            console.error('Error fetching driver data:', e);
        } finally {
            setIsLoading(false);
        }
    };

    const fetchRouteStops = async (routeId) => {
        const { data } = await supabase.from('route_stops').select('*, stops(*)').eq('route_id', routeId);
        if (data) routeStopsRef.current = data;
    };

    const distance = (lat1, lon1, lat2, lon2) => {
        const R = 6371000;
        const φ1 = lat1 * Math.PI / 180;
        const φ2 = lat2 * Math.PI / 180;
        const Δφ = (lat2 - lat1) * Math.PI / 180;
        const Δλ = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c; // returns meters
    };

    const handleDropOff = async (stopId, tripId) => {
        // Find tickets intended for this destination that are currently "boarded"
        const { data: ticketsToDrop } = await supabase.from('tickets')
            .select('id')
            .eq('to_stop_id', stopId)
            .eq('status', 'boarded')
            .eq('trip_id', tripId);

        if (ticketsToDrop && ticketsToDrop.length > 0) {
            const dropCount = ticketsToDrop.length;
            toast.info(`🔄 Auto-Exit: ${dropCount} passenger(s) arrived at their destination.`);

            // Mark those tickets as complete!
            await supabase.from('tickets')
                .update({ status: 'completed' })
                .in('id', ticketsToDrop.map(t => t.id));

            // Update the live capacity on the database
            const { data: currentTrip } = await supabase.from('trips').select('current_occupancy, passengers_exited').eq('id', tripId).single();
            if (currentTrip) {
                const newOcc = Math.max(0, currentTrip.current_occupancy - dropCount);
                const newExited = (currentTrip.passengers_exited || 0) + dropCount;
                await supabase.from('trips').update({ current_occupancy: newOcc, passengers_exited: newExited }).eq('id', tripId);
                setActiveTrip(prev => prev ? { ...prev, current_occupancy: newOcc, passengers_exited: newExited } : prev);
            }
        }
    };

    const startTrip = async (dir = 'forward') => {
        if (!assignedBus || !assignedBus.route_id) return toast.error('No route assigned to this bus.');

        visitedStopsRef.current.clear(); // Reset stops

        // Insert new trip
        const { data, error } = await supabase
            .from('trips')
            .insert([{
                bus_id: assignedBus.bus_id,
                route_id: assignedBus.route_id,
                driver_id: user.id,
                status: 'in_progress',
                current_occupancy: 0,
                passengers_boarded: 0,
                passengers_exited: 0,
                current_stop_id: null,
                direction: dir
            }])
            .select('*, routes(route_name), buses(bus_number, capacity)')
            .single();

        if (error) {
            toast.error(error.message);
        } else {
            toast.success('Trip started! Drive safely.');
            setActiveTrip(data);

            await fetchRouteStops(data.route_id);

            // In DEMO_MODE, always use simulation (no GPS device dependency)
            if (DEMO_MODE || isSimulationMode) {
                startSimulationMapSync(data.id, dir);
            } else {
                startBroadcasting(data.id);
            }
        }
    };

    const endTrip = async () => {
        if (!activeTrip) return;

        const { error } = await supabase
            .from('trips')
            .update({ status: 'completed' })
            .eq('id', activeTrip.id);

        if (error) {
            toast.error('Failed to end trip.');
        } else {
            toast.success('Trip completed!');
            stopBroadcasting();

            // Check if they want to instantly flip around and do the return leg
            if (activeTrip.direction === 'forward') {
                const doReturn = window.confirm("Ride Completed! Would you like to instantly start the Return Trip (Round-Way)?");
                if (doReturn) {
                    setActiveTrip(null);
                    return startTrip('backward');
                }
            }

            setActiveTrip(null);
            fetchDriverAssignmentAndTrip(); // Refresh to go back to "Start" screen
        }
    };

    const checkPassengerDestinationAlerts = async (tripId, allStops, currentIndex) => {
        if (!allStops || currentIndex + 1 >= allStops.length) return;

        const nextStop = allStops[currentIndex + 1];

        // Alert 1: People waiting to BOARD at NEXT stop
        const { data: boarding } = await supabase.from('tickets')
            .select('id')
            .eq('trip_id', tripId)
            .eq('from_stop_id', nextStop.stop_id)
            .eq('status', 'booked');

        if (boarding && boarding.length > 0) {
            toast.info(`🔔 [FCM PUSH API] 🚍 Notified ${boarding.length} passenger(s): Bus 21G arriving at ${nextStop.stops.stop_name} in 30 seconds`, { autoClose: 10000, theme: "dark" });
        }

        // Alert 2: People Drop-off at NEXT stop (Already boarded)
        const { data: exiting } = await supabase.from('tickets')
            .select('id')
            .eq('trip_id', tripId)
            .eq('to_stop_id', nextStop.stop_id)
            .eq('status', 'boarded');

        if (exiting && exiting.length > 0) {
            toast.warning(`🔔 [FCM PUSH API] ⚠ Notified ${exiting.length} passenger(s): Your destination ${nextStop.stops.stop_name} is arriving next`, { autoClose: 10000, theme: "dark" });
        }
    };

    // Fetch road-following waypoints from OSRM (free, no API key required)
    const getRoadWaypoints = async (fromLat, fromLng, toLat, toLng) => {
        try {
            const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
            const res = await fetch(url);
            if (!res.ok) throw new Error('OSRM unavailable');
            const data = await res.json();
            if (data.code !== 'Ok' || !data.routes?.[0]) throw new Error('No route found');
            // GeoJSON coords are [lng, lat] — flip to [lat, lng]
            return data.routes[0].geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
        } catch (e) {
            console.warn('OSRM road routing failed, falling back to straight line:', e.message);
            // Fallback: simple straight line with intermediate points
            const steps = 20;
            return Array.from({ length: steps + 1 }, (_, i) => ({
                lat: fromLat + (toLat - fromLat) * (i / steps),
                lng: fromLng + (toLng - fromLng) * (i / steps),
            }));
        }
    };

    const startSimulationMapSync = async (tripId, direction = 'forward') => {
        setIsBroadcasting(true);
        visitedStopsRef.current.clear();

        // Use a local ref (not React state) to track running status inside closures
        // React state updates are async - closures capture stale values!
        const isRunning = { value: true };
        simIntervalRef.current = isRunning;

        const dir = direction;
        const allStops = [...routeStopsRef.current].sort((a, b) =>
            dir === 'forward' ? a.stop_order - b.stop_order : b.stop_order - a.stop_order
        );

        if (allStops.length === 0) {
            setIsBroadcasting(false);
            return toast.error("No stops found for this route.");
        }

        let currentIndex = 0;

        const moveToNextStop = async () => {
            if (!isRunning.value) return;

            // If we've reached the last stop, end
            if (currentIndex >= allStops.length - 1) {
                toast.info("🏁 Simulation complete — final terminal reached.", { autoClose: false });
                setIsBroadcasting(false);
                isRunning.value = false;
                return;
            }

            const fromStop = allStops[currentIndex].stops;
            const toStopDef = allStops[currentIndex + 1];
            const toStop = toStopDef.stops;

            if (!fromStop?.latitude || !toStop?.latitude) {
                currentIndex++;
                moveToNextStop();
                return;
            }

            // 🛣️ Fetch real road waypoints from OSRM
            const waypoints = await getRoadWaypoints(
                fromStop.latitude, fromStop.longitude,
                toStop.latitude, toStop.longitude
            );

            if (!isRunning.value) return; // Check again after async fetch

            const totalWaypoints = waypoints.length;
            const msPerWaypoint = 30000 / totalWaypoints; // Spread 30s evenly across road waypoints
            let waypointIndex = 0;

            const stepInterval = setInterval(async () => {
                if (!isRunning.value) {
                    clearInterval(stepInterval);
                    return;
                }

                if (waypointIndex >= totalWaypoints) {
                    clearInterval(stepInterval);
                    return;
                }

                const { lat, lng } = waypoints[waypointIndex];
                waypointIndex++;

                // Push current road position to DB
                await supabase.from('trips').update({
                    current_lat: lat,
                    current_lng: lng,
                    last_updated_at: new Date().toISOString()
                }).eq('id', tripId);

                // Last waypoint = arrived at destination stop
                if (waypointIndex >= totalWaypoints) {
                    clearInterval(stepInterval);
                    currentIndex++;

                    visitedStopsRef.current.add(toStopDef.stop_id);
                    toast.success(`📍 [SIM] Bus arrived at: ${toStop.stop_name}`);

                    // Snap exactly to stop coords and update DB
                    await supabase.from('trips').update({
                        current_stop_id: toStopDef.stop_id,
                        current_lat: toStop.latitude,
                        current_lng: toStop.longitude
                    }).eq('id', tripId);

                    setActiveTrip(prev => prev ? { ...prev, current_stop: { stop_name: toStop.stop_name } } : prev);

                    await handleDropOff(toStopDef.stop_id, tripId);
                    await checkPassengerDestinationAlerts(tripId, allStops, currentIndex);

                    // 3-second pause at stop, then continue
                    if (isRunning.value) {
                        setTimeout(moveToNextStop, 3000);
                    }
                }
            }, msPerWaypoint);
        };

        // Lock onto first stop (origin) immediately
        const originStop = allStops[0];
        if (originStop?.stops) {
            await supabase.from('trips').update({
                current_lat: originStop.stops.latitude,
                current_lng: originStop.stops.longitude,
                current_stop_id: originStop.stop_id
            }).eq('id', tripId);
            setActiveTrip(prev => prev ? { ...prev, current_stop: { stop_name: originStop.stops.stop_name } } : prev);
            visitedStopsRef.current.add(originStop.stop_id);
            checkPassengerDestinationAlerts(tripId, allStops, 0);
        }

        toast.info("🚍 Simulation started! Bus following real roads...");
        // 2-second pause at origin, then begin moving
        setTimeout(moveToNextStop, 2000);
    };

    const startBroadcasting = (tripId) => {
        if (!navigator.geolocation) {
            return toast.error('Geolocation is not supported by your browser');
        }

        setIsBroadcasting(true);
        watchIdRef.current = navigator.geolocation.watchPosition(
            async (pos) => {
                const { latitude, longitude } = pos.coords;
                await supabase.from('trips').update({
                    current_lat: latitude,
                    current_lng: longitude,
                    last_updated_at: new Date().toISOString()
                }).eq('id', tripId);

                // Check distance to upcoming stops (Haversine formula within 30m)
                const stops = routeStopsRef.current;
                for (const rs of stops) {
                    if (!visitedStopsRef.current.has(rs.stop_id)) {
                        if (!rs.stops || !rs.stops.latitude || !rs.stops.longitude) continue;

                        const dist = distance(latitude, longitude, rs.stops.latitude, rs.stops.longitude);
                        if (dist < 30) {
                            visitedStopsRef.current.add(rs.stop_id);
                            toast.success(`📍 Bus Arrived at: ${rs.stops.stop_name}`);

                            // Update the live DB
                            await supabase.from('trips').update({ current_stop_id: rs.stop_id }).eq('id', tripId);
                            setActiveTrip(prev => prev ? { ...prev, current_stop: { stop_name: rs.stops.stop_name } } : prev);

                            // Perform auto-drop-off
                            await handleDropOff(rs.stop_id, tripId);
                        }
                    }
                }
            },
            (err) => {
                console.error(err);
                if (err.code === 1) {
                    // Permission denied — fall back to simulation automatically
                    toast.warning('📍 GPS permission denied. Switching to Simulation Mode automatically.');
                    stopBroadcasting();
                    setIsSimulationMode(true);
                    startSimulationMapSync(tripId, 'forward');
                } else {
                    toast.warning('GPS signal lost');
                }
            },
            { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 }
        );
    };

    const stopBroadcasting = () => {
        // Stop real GPS mode
        if (watchIdRef.current) {
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
        }
        // Stop simulation mode — simIntervalRef holds the `isRunning` object
        if (simIntervalRef.current) {
            if (typeof simIntervalRef.current === 'object' && 'value' in simIntervalRef.current) {
                // It's the simulation isRunning ref — kill it
                simIntervalRef.current.value = false;
            } else {
                // It's a native interval ID (legacy)
                clearInterval(simIntervalRef.current);
            }
            simIntervalRef.current = null;
        }
        setIsBroadcasting(false);
    };

    const triggerNextStopSim = async () => {
        if (!activeTrip) return;

        // Ensure real GPS stops fighting the simulation
        if (isBroadcasting) stopBroadcasting();

        const dir = activeTrip.direction || 'forward';

        // If backward, sort descending so the driver goes backwards through the route sequence
        const stops = [...routeStopsRef.current].sort((a, b) =>
            dir === 'forward' ? a.stop_order - b.stop_order : b.stop_order - a.stop_order
        );

        const nextStop = stops.find(rs => !visitedStopsRef.current.has(rs.stop_id));
        if (nextStop) {
            const { latitude, longitude } = nextStop.stops;
            // Mock DB GPS payload
            await supabase.from('trips').update({
                current_lat: latitude,
                current_lng: longitude,
                last_updated_at: new Date().toISOString()
            }).eq('id', activeTrip.id);

            visitedStopsRef.current.add(nextStop.stop_id);
            toast.success(`📍 [SIMULATION] Arrived at: ${nextStop.stops.stop_name}`);
            await supabase.from('trips').update({ current_stop_id: nextStop.stop_id }).eq('id', activeTrip.id);
            setActiveTrip(prev => prev ? { ...prev, current_stop: { stop_name: nextStop.stops.stop_name } } : prev);

            await handleDropOff(nextStop.stop_id, activeTrip.id);
        } else {
            toast.info("No more stops left on this route.");
        }
    };

    if (isLoading) return <div className="text-center p-12 text-muted">Loading your assignments...</div>;

    return (
        <div className="flex flex-col gap-6 animate-fade-in max-w-3xl mx-auto pb-12">
            <div className="glass-panel p-6 flex items-center gap-4">
                <div className="p-4 rounded-full" style={{ background: 'var(--gradient-card)' }}>
                    <BusFront size={28} className="text-secondary" />
                </div>
                <div>
                    <h2 className="text-2xl font-bold">Driver Console</h2>
                    <p className="text-muted text-sm">Manage your active trip and broadcast GPS</p>
                </div>
            </div>

            {activeTrip ? (
                <div className="glass-card p-6 border-l-4 border-l-[var(--accent-success)] relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 flex items-center gap-2">
                        {isBroadcasting && <div className="live-indicator success"></div>}
                        <span className="text-xs text-muted uppercase font-bold tracking-wider">
                            {isBroadcasting ? 'Broadcasting LIVE' : 'Offline'}
                        </span>
                    </div>

                    <h3 className="text-xl font-bold mb-2 flex items-center gap-2">
                        {activeTrip.routes?.route_name || 'Active Route'}
                        {activeTrip.direction === 'backward' && <span className="text-xs bg-purple-500 text-white px-2 py-1 rounded">Return Trip</span>}
                    </h3>

                    {activeTrip.current_stop && (
                        <p className="mb-4 text-sm font-bold text-[var(--accent-primary)] bg-[rgba(14,165,233,0.1)] inline-block p-2 rounded">
                            📍 Current Location: {activeTrip.current_stop.stop_name}
                        </p>
                    )}

                    <div className="grid-2 mb-6">
                        <div className="glass-panel p-4 flex items-center gap-4 border-none bg-black bg-opacity-30">
                            <BusFront className="text-muted" />
                            <div>
                                <p className="text-xs text-muted uppercase">Bus No</p>
                                <p className="font-bold">{activeTrip.buses?.bus_number}</p>
                            </div>
                        </div>
                        <div className="glass-panel p-4 flex items-center gap-4 border-none bg-black bg-opacity-30">
                            <Users className="text-muted" />
                            <div>
                                <p className="text-xs text-muted uppercase">Occupancy</p>
                                <p className="font-bold">{activeTrip.current_occupancy} / {activeTrip.buses?.capacity}</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-4">
                        {!isBroadcasting ? (
                            <button className={`btn flex-1 text-white border-none ${isSimulationMode ? 'bg-purple-600' : 'btn-primary'}`} style={{ color: 'white' }} onClick={() => isSimulationMode ? startSimulationMapSync(activeTrip.id, activeTrip.direction) : startBroadcasting(activeTrip.id)}>
                                <Play size={18} /> {isSimulationMode ? 'Resume Auto-Drive' : 'Resume GPS Setup'}
                            </button>
                        ) : (
                            <button className="btn btn-outline border-[var(--accent-danger)] text-[var(--accent-danger)] flex-1" onClick={stopBroadcasting}>
                                <Square size={18} /> Pause Drive
                            </button>
                        )}

                        <button className="btn btn-danger bg-[var(--accent-danger)] flex-1 text-white border-none" onClick={endTrip}>
                            <Square size={18} /> End Trip
                        </button>
                    </div>

                    <div className="mt-4 pt-4 border-t border-[var(--glass-border)] invisible">
                        {/* Hidden existing debug button */}
                    </div>
                </div>
            ) : (
                <div className="glass-panel p-6 text-center">
                    {assignedBus ? (
                        <div className="flex flex-col items-center py-6">
                            <AlertCircle className="text-[var(--accent-primary)] mb-4" size={48} />
                            <h3 className="text-xl font-bold mb-2">Ready to Start Shift?</h3>
                            <p className="text-muted max-w-sm mx-auto flex flex-col gap-2 mb-8">
                                <span>You are currently assigned to bus <strong>{assignedBus.bus_number}</strong>.</span>
                                <span>Your designated route is <strong>{assignedBus.route_name || 'Unknown Route'}</strong>.</span>
                            </p>

                            {!assignedBus.route_id ? (
                                <div className="p-4 bg-yellow-400 bg-opacity-10 text-yellow-400 rounded-lg">
                                    Your vehicle doesn't have an assigned route yet! Please contact dispatch/admin.
                                </div>
                            ) : (
                                <div className="w-full">
                                    <div className="flex flex-col sm:flex-row gap-4 mb-8 justify-center items-center w-full">
                                        <label className={`flex flex-1 items-center justify-center gap-2 px-6 py-4 rounded-xl border-2 transition-all cursor-pointer ${!isSimulationMode ? 'bg-blue-500 bg-opacity-20 border-blue-500' : 'border-[rgba(255,255,255,0.1)] hover:border-blue-500/50'}`}>
                                            <input type="radio" checked={!isSimulationMode} onChange={() => setIsSimulationMode(false)} className="hidden" />
                                            <Navigation size={20} className={!isSimulationMode ? "text-blue-400" : "text-muted"} />
                                            <span className={!isSimulationMode ? "text-white font-bold" : "text-muted"}>Real GPS</span>
                                        </label>
                                        <label className={`flex flex-1 items-center justify-center gap-2 px-6 py-4 rounded-xl border-2 transition-all cursor-pointer ${isSimulationMode ? 'bg-purple-500 bg-opacity-20 border-purple-500' : 'border-[rgba(255,255,255,0.1)] hover:border-purple-500/50'}`}>
                                            <input type="radio" checked={isSimulationMode} onChange={() => setIsSimulationMode(true)} className="hidden" />
                                            <FastForward size={20} className={isSimulationMode ? "text-purple-400" : "text-muted"} />
                                            <span className={isSimulationMode ? "text-white font-bold" : "text-muted"}>Simulation Mode</span>
                                        </label>
                                    </div>
                                    <button className="btn btn-success py-4 px-8 text-lg w-full max-w-sm mx-auto" onClick={() => startTrip('forward')}>
                                        <Play size={20} className="mr-2" /> Start Trip Now
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="py-12 flex flex-col items-center">
                            <BusFront className="text-muted mb-4 opacity-50" size={64} />
                            <h3 className="text-xl font-bold text-muted mb-2">No Vehicle Assigned</h3>
                            <p className="text-muted italic max-w-sm">
                                You are not currently assigned to any bus. Please contact an Administrator to assign you to a vehicle.
                            </p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
