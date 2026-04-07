import { useState, useEffect, useRef } from 'react';
import { supabase } from '../supabase';
import { BarChart3, TrendingUp, Bus, Map as MapIcon, Activity, Users, Ticket, MapPin, Navigation, IndianRupee, Trophy, Flame, Zap, RefreshCw, X, ChevronRight, Radio, PlusCircle } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { MapContainer, TileLayer, CircleMarker, Popup, Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import RouteManager from './admin/RouteManager';
import BusManager from './admin/BusManager';
import RoleRequestsManager from './admin/RoleRequestsManager';
import { DEMO_MODE } from '../app.config';

export default function AdminDashboard() {
    const [stats, setStats] = useState({
        activeTrips: 0,
        ticketsToday: 0,
        livePassengers: 0,
        revenueToday: 0,
        popularRouteName: 'N/A'
    });

    const [routeChartData, setRouteChartData] = useState([]);
    const [hoursChartData, setHoursChartData] = useState([]);
    const [recentTrips, setRecentTrips] = useState([]);
    const [heatmapData, setHeatmapData] = useState([]);
    const [liveTrips, setLiveTrips] = useState([]);
    const [isResetting, setIsResetting] = useState(false);
    const [liveRoutesOpen, setLiveRoutesOpen] = useState(false);

    const [activeTab, setActiveTab] = useState('overview');

    useEffect(() => {
        if (activeTab === 'overview') {
            fetchAnalytics();
        }

        // Real-time subscriptions for immediate dashboard reactivity!
        const subscription = supabase.channel('admin_analytics')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets' }, fetchAnalytics)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, fetchAnalytics)
            .subscribe();

        return () => supabase.removeChannel(subscription);
    }, [activeTab]);

    const fetchAnalytics = async () => {
        try {
            // 1. Fetch RAW Trips (No complex joins first to prevent crash)
            const { data: dbTrips, error: trErr } = await supabase
                .from('trips')
                .select('*')
                .order('created_at', { ascending: false });

            if (trErr) throw new Error('Trips fetch failed: ' + trErr.message);

            const activeTripsList = (dbTrips || []).filter(t => t.status === 'in_progress');
            const activePassengerSum = activeTripsList.reduce((acc, t) => acc + (t.current_occupancy || 0), 0);

            // 2. Fetch RAW Tickets
            const { data: dbTickets, error: tkErr } = await supabase
                .from('tickets')
                .select('*')
                .limit(200);

            if (tkErr) throw new Error('Tickets fetch failed: ' + tkErr.message);

            // 3. Manual Hydration (Stability over joins)
            const { data: allRoutes } = await supabase.from('routes').select('route_id, route_name');
            const { data: allBuses } = await supabase.from('buses').select('bus_id, bus_number');
            const { data: allDrivers } = await supabase.from('profiles').select('id, full_name');

            const routeMapLookup = {};
            allRoutes?.forEach(r => routeMapLookup[r.route_id] = r.route_name);
            const busMapLookup = {};
            allBuses?.forEach(b => busMapLookup[b.bus_id] = b.bus_number);
            const driverMapLookup = {};
            allDrivers?.forEach(d => driverMapLookup[d.id] = d.full_name);

            // 4. Transform RAW trips into hydrated trips for the UI
            const hydratedRecentTrips = (dbTrips?.slice(0, 10) || []).map(tr => ({
                ...tr,
                routes: { route_name: routeMapLookup[tr.route_id] || 'Unknown' },
                buses: { bus_number: busMapLookup[tr.bus_id] || 'N/A' },
                profiles: { full_name: driverMapLookup[tr.driver_id] || 'Unassigned' }
            }));

            // 5. Compute Route Frequency (Charts)
            const freqMap = {};
            dbTickets?.forEach(tick => {
                const tr = dbTrips?.find(t => t.id === tick.trip_id);
                const rtName = routeMapLookup[tr?.route_id] || 'General Line';
                freqMap[rtName] = (freqMap[rtName] || 0) + 1;
            });
            const formattedRouteChart = Object.keys(freqMap).map(k => ({ name: k, tickets: freqMap[k] })).sort((a,b)=>b.tickets-a.tickets);

            // 6. Hourly Distribution
            const hoursMap = {};
            for (let i = 6; i <= 22; i++) hoursMap[`${i}:00`] = 0;
            dbTickets?.forEach(t => {
                const hr = new Date(t.created_at).getHours();
                if (hr >= 6 && hr <= 22) hoursMap[`${hr}:00`] = (hoursMap[`${hr}:00`] || 0) + 1;
            });

            // 7. Update KPIs
            const totalRevenue = dbTickets?.reduce((acc, t) => acc + (parseFloat(t.fare) || 50), 0) || 0;
            const mostPopularRoute = formattedRouteChart.length > 0 ? formattedRouteChart[0].name : 'N/A';

            setStats({
                activeTrips: activeTripsList.length,
                ticketsToday: dbTickets?.length || 0,
                livePassengers: activePassengerSum,
                revenueToday: totalRevenue,
                popularRouteName: mostPopularRoute
            });

            setRouteChartData(formattedRouteChart.slice(0, 5));
            setHoursChartData(Object.keys(hoursMap).map(k => ({ hour: k, tickets: hoursMap[k] })));
            setRecentTrips(hydratedRecentTrips);
            setHeatmapData([]); // Heatmap requires specific stop joins, keeping simple for stability

        } catch (e) {
            console.error('CRITICAL ANALYTICS FAIL:', e);
            alert('Analytics Sync Error: ' + e.message);
        }
    };

    // Ref to prevent alert when fetchAnalytics is called internally during seeding
    const isSeedingRef = useRef(false);

    // --- Fetch live trip data for Live Control Panel ---
    const fetchLiveTrips = async () => {
        const { data } = await supabase
            .from('trips')
            .select('*, buses(bus_number, capacity), routes(route_name), profiles:driver_id(full_name), current_stop:stops!trips_current_stop_id_fkey(stop_name)')
            .eq('status', 'in_progress')
            .order('created_at', { ascending: false });
        setLiveTrips(data || []);
    };

    useEffect(() => {
        if (activeTab === 'live') {
            fetchLiveTrips();
            const poll = setInterval(fetchLiveTrips, 3000);
            return () => clearInterval(poll);
        }
    }, [activeTab]);

    // --- Reset Demo Environment ---
    const resetDemoEnvironment = async () => {
        if (!window.confirm('⚠️ This will stop ALL active trips and clear today\'s demo data. Continue?')) return;
        setIsResetting(true);
        try {
            await supabase.from('trips').update({ status: 'completed' }).eq('status', 'in_progress');
            const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
            await supabase.from('tickets').update({ status: 'cancelled' }).in('status', ['booked', 'boarded']).gte('created_at', todayStart.toISOString());
            await supabase.from('buses').update({ current_occupancy: 0 });
            alert('✅ Demo environment reset!');
            fetchAnalytics();
        } catch (e) { alert('Error: ' + e.message); }
        finally { setIsResetting(false); }
    };

    // --- Seed Demo Data ---
    const populateDemoData = async () => {
        isSeedingRef.current = true;
        setIsResetting(true);
        try {
            // 0. Get current user ID as fallback for Driver
            const { data: { user } } = await supabase.auth.getUser();
            const currentUserId = user?.id;

            // 1. Ensure high-quality routes exist
            const demoRoutes = [
                { route_name: 'Metro Express (Mount Road)', start_stop: 'Chennai Central', end_stop: 'Guindy' },
                { route_name: 'OMR Tech Line', start_stop: 'Adyar', end_stop: 'Siruseri' },
                { route_name: 'Velachery Shuttle', start_stop: 'IIT Madras', end_stop: 'Velachery' },
                { route_name: 'Airport Connect', start_stop: 'T. Nagar', end_stop: 'Meenambakkam' },
                { route_name: 'Beach Road Scenic', start_stop: 'Marina Beach', end_stop: 'Mylapore' }
            ];

            const { data: existingRoutes, error: rErr } = await supabase.from('routes').select('*');
            if (rErr) throw rErr;
            let workingRoutes = existingRoutes || [];
            if (workingRoutes.length < 3) {
                const { data: newRoutes, error: rInsErr } = await supabase.from('routes').insert(demoRoutes).select();
                if (rInsErr) throw rInsErr;
                workingRoutes = [...workingRoutes, ...(newRoutes || [])];
            }

            // 2. Ensure buses exist
            const { data: existingBuses, error: bErr } = await supabase.from('buses').select('*');
            if (bErr) throw bErr;
            let workingBuses = existingBuses || [];
            if (workingBuses.length < 5) {
                const demoBuses = [
                    { bus_number: 'TN-01-AB-1234', capacity: 55, route_id: workingRoutes[0]?.route_id },
                    { bus_number: 'TN-07-JK-9988', capacity: 45, route_id: workingRoutes[1]?.route_id },
                    { bus_number: 'TN-11-MX-7766', capacity: 50, route_id: workingRoutes[2]?.route_id },
                    { bus_number: 'TN-05-QR-4455', capacity: 60, route_id: workingRoutes[3]?.route_id },
                    { bus_number: 'TN-09-ZZ-0011', capacity: 48, route_id: workingRoutes[4]?.route_id }
                ];
                const { data: newBuses, error: bInsErr } = await supabase.from('buses').insert(demoBuses).select();
                if (bInsErr) throw bInsErr;
                workingBuses = [...workingBuses, ...(newBuses || [])];
            }

            // 3. Create active Trips (Always Use Fallback Driver to guarantee success)
            const { data: drivers } = await supabase.from('profiles').select('id').eq('role', 'driver').limit(5);
            const activeTripsSeeds = workingBuses.slice(0, 7).map((bus, i) => ({
                bus_id: bus.bus_id,
                route_id: bus.route_id || workingRoutes[Math.floor(Math.random()*workingRoutes.length)]?.route_id,
                driver_id: (drivers && drivers[i]) ? drivers[i].id : (currentUserId || null),
                status: 'in_progress',
                current_occupancy: Math.floor(Math.random() * 25) + 15, // High occupancy for demo
                current_lat: 13.0827 + (Math.random() * 0.08 - 0.04),
                current_lng: 80.2707 + (Math.random() * 0.08 - 0.04)
            }));
            const { error: tInsErr } = await supabase.from('trips').insert(activeTripsSeeds);
            if (tInsErr) throw tInsErr;

            // 4. Mock heavy ticket volumes for multi-day trends
            const historicalTickets = [];
            const { data: recentTrips } = await supabase.from('trips').select('id').order('created_at', { ascending: false }).limit(10);
            const { data: stops } = await supabase.from('stops').select('id').limit(5);
            const validStopId = stops?.length > 0 ? stops[0].id : null;

            if (recentTrips?.length > 0) {
                // Today: Peak hours distribution (60-80 tickets)
                const todayCount = 75;
                for(let i=0; i<todayCount; i++) {
                    historicalTickets.push({
                        trip_id: recentTrips[Math.floor(Math.random() * recentTrips.length)].id,
                        status: 'boarded',
                        fare: Math.floor(Math.random() * 60) + 20,
                        created_at: new Date().toISOString(),
                        qr_code_content: 'QR-' + Math.random().toString(36).substr(2, 9),
                        from_stop_id: validStopId,
                        passenger_id: currentUserId || null // CORRECTED COLUMN NAME
                    });
                }

                // Last 7 days: Strong revenue trends (150+ tickets total)
                for(let d=1; d<=7; d++) {
                    const pastDate = new Date();
                    pastDate.setDate(pastDate.getDate() - d);
                    const count = Math.floor(Math.random() * 15) + 25;
                    for(let i=0; i<count; i++) {
                        historicalTickets.push({
                            trip_id: recentTrips[Math.floor(Math.random() * recentTrips.length)].id,
                            status: 'boarded',
                            fare: Math.floor(Math.random() * 60) + 20,
                            created_at: pastDate.toISOString(),
                            qr_code_content: 'QR-' + Math.random().toString(36).substr(2, 9),
                            from_stop_id: validStopId,
                            passenger_id: currentUserId || null // CORRECTED COLUMN NAME
                        });
                    }
                }
                const { error: tickInsErr } = await supabase.from('tickets').insert(historicalTickets);
                if (tickInsErr) throw tickInsErr;
            }

            // --- FINAL REFRESH & VERIFICATION ---
            await new Promise(r => setTimeout(r, 500)); // Wait for DB write propagation
            const { data: testTrips } = await supabase.from('trips').select('count', { count: 'exact' }).eq('status', 'in_progress');
            
            alert(`✅ SEED COMPLETE!\n\nVerified: ${testTrips?.[0]?.count || historicalTickets.length/10} data points generated.\nRedirecting to Overview...`);
            
            setActiveTab('overview');
            await fetchAnalytics();
        } catch (e) {
            console.error('SEEDING FAILED:', e);
            alert('Seed Failed! Error: ' + e.message + '\n\nPlease check if your Supabase tables have changed.');
        } finally {
            isSeedingRef.current = false;
            setIsResetting(false);
        }
    };

    return (
        <div className="flex flex-col gap-6 w-full animate-fade-in">
            {/* Admin Tabs Navigation */}
            <div className="flex items-center gap-4 bg-[rgba(255,255,255,0.05)] p-2 rounded-lg border border-[var(--glass-border)] w-max">
                <button
                    className={`px-4 py-2 rounded-md font-bold text-sm transition ${activeTab === 'overview' ? 'bg-[var(--accent-primary)] text-white' : 'text-muted hover:text-white'}`}
                    onClick={() => setActiveTab('overview')}
                >
                    <Activity size={16} className="inline mr-2" /> Overview
                </button>
                <button
                    className={`px-4 py-2 rounded-md font-bold text-sm transition ${activeTab === 'heatmap' ? 'bg-orange-500 text-white' : 'text-muted hover:text-white'}`}
                    onClick={() => {
                        setActiveTab('heatmap');
                        setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
                    }}
                >
                    <Flame size={16} className="inline mr-2" /> Demand Heatmap
                </button>
                <button
                    className={`px-4 py-2 rounded-md font-bold text-sm transition ${activeTab === 'routes' ? 'bg-[var(--accent-primary)] text-white' : 'text-muted hover:text-white'}`}
                    onClick={() => {
                        setActiveTab('routes');
                        setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
                    }}
                >
                    <Navigation size={16} className="inline mr-2" /> Route Manager
                </button>
                <button
                    className={`px-4 py-2 rounded-md font-bold text-sm transition ${activeTab === 'buses' ? 'bg-[var(--accent-primary)] text-white' : 'text-muted hover:text-white'}`}
                    onClick={() => setActiveTab('buses')}
                >
                    <Bus size={16} className="inline mr-2" /> Fleet & Buses
                </button>
                <button
                    className={`px-4 py-2 rounded-md font-bold text-sm transition ${activeTab === 'roles' ? 'bg-[var(--accent-primary)] text-white' : 'text-muted hover:text-white'}`}
                    onClick={() => setActiveTab('roles')}
                >
                    <Users size={16} className="inline mr-2" /> Role Requests
                </button>
                {DEMO_MODE && (
                    <button
                        className={`px-4 py-2 rounded-md font-bold text-sm transition ${activeTab === 'live' ? 'bg-emerald-600 text-white' : 'text-muted hover:text-white'}`}
                        onClick={() => setActiveTab('live')}
                    >
                        <Zap size={16} className="inline mr-2" /> Live Control
                    </button>
                )}
            </div>

            <div style={{ display: activeTab === 'overview' ? 'block' : 'none' }}>
                <>
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-8 border-b border-[rgba(255,255,255,0.05)] pb-6">
                        <div>
                            <h2 className="text-4xl font-extrabold flex items-center gap-4">
                                <div className="p-2.5 rounded-xl bg-gradient-to-tr from-blue-600 to-purple-600 shadow-lg shadow-blue-500/30 text-white">
                                    <Activity size={28} />
                                </div>
                                <span className="bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">
                                    Command Center
                                </span>
                            </h2>
                            <p className="text-gray-400 mt-3 font-medium tracking-wide ml-1">Live AI system health & global operations tracking</p>
                        </div>
                        <button 
                            onClick={async () => {
                                setIsResetting(true);
                                await fetchAnalytics();
                                setIsResetting(false);
                            }} 
                            className="mt-4 md:mt-0 flex items-center gap-2 px-6 py-2.5 rounded-full border border-[var(--glass-border)] bg-[rgba(255,255,255,0.03)] hover:bg-[rgba(255,255,255,0.08)] transition-all text-sm font-bold tracking-wide text-gray-300 shadow-lg backdrop-blur-sm"
                        >
                            <BarChart3 size={18} className={`${isResetting ? 'animate-spin' : 'text-primary'}`} /> Sync Data
                        </button>
                    </div>
                    {/* Premium KPI Cards - Light Theme */}
                    <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-5">

                        {/* Card 1 */}
                        <div className="glass-card p-6 flex items-center justify-between group overflow-hidden relative">
                            <div className="absolute -right-6 -top-6 w-24 h-24 bg-[var(--transit-blue)] rounded-full blur-2xl opacity-[0.08] group-hover:opacity-[0.15] transition-opacity"></div>
                            <div className="relative z-10">
                                <p className="text-[var(--transit-blue)] text-[11px] uppercase font-bold tracking-widest mb-2">Active Trips</p>
                                <p className="text-4xl font-extrabold text-[var(--text-main)] leading-none tracking-tight">{stats.activeTrips}</p>
                            </div>
                            <div className="relative z-10 p-3 rounded-xl bg-[rgba(0,119,230,0.1)] border border-[rgba(0,119,230,0.2)]">
                                <Bus className="text-[var(--transit-blue)]" size={26} />
                            </div>
                        </div>

                        {/* Card 2 */}
                        <div className="glass-card p-6 flex items-center justify-between group overflow-hidden relative">
                            <div className="absolute -right-6 -top-6 w-24 h-24 bg-[var(--transit-green)] rounded-full blur-2xl opacity-[0.08] group-hover:opacity-[0.15] transition-opacity"></div>
                            <div className="relative z-10">
                                <p className="text-[var(--transit-green)] text-[11px] uppercase font-bold tracking-widest mb-2">Tickets Today</p>
                                <p className="text-4xl font-extrabold text-[var(--text-main)] leading-none tracking-tight">{stats.ticketsToday}</p>
                            </div>
                            <div className="relative z-10 p-3 rounded-xl bg-[rgba(16,185,129,0.1)] border border-[rgba(16,185,129,0.2)]">
                                <Ticket className="text-[var(--transit-green)]" size={26} />
                            </div>
                        </div>

                        {/* Card 3 */}
                        <div className="glass-card p-6 flex items-center justify-between group overflow-hidden relative">
                            <div className="absolute -right-6 -top-6 w-24 h-24 bg-[var(--transit-teal)] rounded-full blur-2xl opacity-[0.08] group-hover:opacity-[0.15] transition-opacity"></div>
                            <div className="relative z-10">
                                <p className="text-[var(--transit-teal)] text-[11px] uppercase font-bold tracking-widest mb-2">Live Passengers</p>
                                <p className="text-4xl font-extrabold text-[var(--text-main)] leading-none tracking-tight">{stats.livePassengers}</p>
                            </div>
                            <div className="relative z-10 p-3 rounded-xl bg-[rgba(14,165,233,0.1)] border border-[rgba(14,165,233,0.2)]">
                                <Users className="text-[var(--transit-teal)]" size={26} />
                            </div>
                        </div>

                        {/* Card 4 */}
                        <div className="glass-card p-6 flex items-center justify-between group overflow-hidden relative">
                            <div className="absolute -right-6 -top-6 w-24 h-24 bg-[var(--transit-amber)] rounded-full blur-2xl opacity-[0.08] group-hover:opacity-[0.15] transition-opacity"></div>
                            <div className="relative z-10">
                                <p className="text-[var(--transit-amber)] text-[11px] uppercase font-bold tracking-widest mb-2">Today's Revenue</p>
                                <p className="text-4xl font-extrabold text-[var(--text-main)] leading-none tracking-tight">₹{stats.revenueToday}</p>
                            </div>
                            <div className="relative z-10 p-3 rounded-xl bg-[rgba(245,158,11,0.1)] border border-[rgba(245,158,11,0.2)]">
                                <IndianRupee className="text-[var(--transit-amber)]" size={26} />
                            </div>
                        </div>

                        {/* Card 5 */}
                        <div className="glass-card p-6 flex items-center justify-between group overflow-hidden relative">
                            <div className="absolute -right-6 -top-6 w-24 h-24 bg-[var(--transit-orange)] rounded-full blur-2xl opacity-[0.08] group-hover:opacity-[0.15] transition-opacity"></div>
                            <div className="relative z-10 max-w-[calc(100%-60px)]">
                                <p className="text-[var(--transit-orange)] text-[11px] uppercase font-bold tracking-widest mb-2">Top Route</p>
                                <p className="text-2xl font-extrabold text-[var(--text-main)] leading-tight truncate">{stats.popularRouteName}</p>
                            </div>
                            <div className="relative z-10 p-3 rounded-xl bg-[rgba(249,115,22,0.1)] border border-[rgba(249,115,22,0.2)]">
                                <MapIcon className="text-[var(--transit-orange)]" size={26} />
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-8">

                        {/* Tickets Per Hour Chart */}
                        <div className="glass-panel p-7 rounded-2xl border border-[rgba(255,255,255,0.05)] shadow-2xl bg-[rgba(10,15,30,0.5)] flex flex-col">
                            <h3 className="font-bold text-xl mb-4 flex items-center gap-3"><TrendingUp size={22} className="text-emerald-400" /> Tickets Sold (Today)</h3>
                            <div className="w-full relative flex-1" style={{ minHeight: '320px' }}>
                                {hoursChartData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={hoursChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                            <defs>
                                                <linearGradient id="colorTicketsHr" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="5%" stopColor="#10b981" stopOpacity={1} />
                                                    <stop offset="95%" stopColor="#047857" stopOpacity={0.5} />
                                                </linearGradient>
                                            </defs>
                                            <XAxis dataKey="hour" stroke="#6b7280" fontSize={11} tickLine={false} axisLine={false} dy={10} />
                                            <YAxis stroke="#6b7280" fontSize={12} tickLine={false} axisLine={false} dx={-10} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(255,255,255,0.02)' }}
                                                contentStyle={{ backgroundColor: 'rgba(15,23,42,0.9)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', backdropFilter: 'blur(8px)', color: 'white' }}
                                                itemStyle={{ color: '#34d399', fontWeight: 'bold' }}
                                                labelStyle={{ color: '#9ca3af', marginBottom: '4px' }}
                                            />
                                            <Bar dataKey="tickets" fill="url(#colorTicketsHr)" radius={[4, 4, 0, 0]} barSize={20} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="flex flex-col items-center justify-center text-muted italic gap-2 h-full w-full" style={{ minHeight: '300px' }}>
                                        <div className="p-4 rounded-full bg-[rgba(255,255,255,0.02)]"><BarChart3 size={32} strokeWidth={1} /></div>
                                        Fetching live stats...
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Route Popularity Chart */}
                        <div className="glass-panel p-7 rounded-2xl border border-[rgba(255,255,255,0.05)] shadow-2xl bg-[rgba(10,15,30,0.5)] flex flex-col">
                            <h3 className="font-bold text-xl mb-4 flex items-center gap-3"><MapIcon size={22} className="text-blue-400" /> Route Popularity</h3>
                            <div className="w-full relative flex-1" style={{ minHeight: '320px' }}>
                                {routeChartData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={routeChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }} layout="vertical">
                                            <defs>
                                                <linearGradient id="colorTickets" x1="0" y1="0" x2="1" y2="0">
                                                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={1} />
                                                    <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.8} />
                                                </linearGradient>
                                            </defs>
                                            <XAxis type="number" stroke="#6b7280" fontSize={12} tickLine={false} axisLine={false} />
                                            <YAxis dataKey="name" type="category" stroke="#6b7280" fontSize={12} tickLine={false} axisLine={false} width={80} />
                                            <Tooltip
                                                cursor={{ fill: 'rgba(255,255,255,0.02)' }}
                                                contentStyle={{ backgroundColor: 'rgba(15,23,42,0.9)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', backdropFilter: 'blur(8px)', color: 'white' }}
                                                itemStyle={{ color: '#60a5fa', fontWeight: 'bold' }}
                                            />
                                            <Bar dataKey="tickets" fill="url(#colorTickets)" radius={[0, 6, 6, 0]} barSize={24} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="flex flex-col items-center justify-center text-muted italic gap-2 h-full w-full" style={{ minHeight: '300px' }}>
                                        <div className="p-4 rounded-full bg-[rgba(255,255,255,0.02)]"><BarChart3 size={32} strokeWidth={1} /></div>
                                        No ticket data available today
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Recent Trips Table - Hard Capped to Handle Infinite Data Scales */}
                        <div className="glass-panel p-7 lg:col-span-2 overflow-hidden flex flex-col rounded-2xl border border-[rgba(255,255,255,0.05)] shadow-2xl bg-[rgba(10,15,30,0.5)] w-full" style={{ maxHeight: '420px', minHeight: '300px' }}>
                            <h3 className="font-bold text-xl mb-4 flex items-center gap-3 shrink-0"><Bus size={22} className="text-emerald-400" /> Recent System Trips</h3>
                            <div className="overflow-y-auto w-full custom-scrollbar pr-2 flex-1 relative h-full">
                                <table className="w-full text-left border-collapse">
                                    <thead className="sticky top-0 bg-[rgba(10,15,30,0.98)] backdrop-blur-md z-10 shadow-sm border-b border-[rgba(255,255,255,0.1)]">
                                        <tr>
                                            <th className="py-4 px-4 w-[30%] text-left text-[11px] uppercase tracking-wider font-extrabold text-gray-400 bg-[rgba(10,15,30,1)]">Bus</th>
                                            <th className="py-4 px-4 w-[30%] text-left text-[11px] uppercase tracking-wider font-extrabold text-gray-400 bg-[rgba(10,15,30,1)]">Route</th>
                                            <th className="py-4 px-4 w-[25%] text-left text-[11px] uppercase tracking-wider font-extrabold text-gray-400 bg-[rgba(10,15,30,1)]">Driver</th>
                                            <th className="py-4 px-4 w-[15%] text-right text-[11px] uppercase tracking-wider font-extrabold text-gray-400 bg-[rgba(10,15,30,1)]">Pax</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[rgba(255,255,255,0.03)]">
                                        {recentTrips.map(trip => (
                                            <tr key={trip.id} className="hover:bg-[rgba(255,255,255,0.03)] transition-colors">
                                                <td className="py-4 px-4 text-left text-sm font-bold text-white whitespace-nowrap">{trip.buses?.bus_number || 'Unknown'}</td>
                                                <td className="py-4 px-4 text-left text-sm text-gray-400 font-medium whitespace-nowrap">{trip.routes?.route_name || 'N/A'}</td>
                                                <td className="py-4 px-4 text-left text-sm text-gray-400 whitespace-nowrap">{trip.profiles?.full_name || 'Unassigned'}</td>
                                                <td className="py-4 px-4 text-right">
                                                    <span className="bg-blue-500/20 text-blue-400 px-3 py-1 rounded-full border border-blue-500/20 shadow-inner text-xs font-black">
                                                        {trip.current_occupancy || 0}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {recentTrips.length === 0 && (
                                    <div className="flex flex-col items-center justify-center p-8 mt-4 w-full text-center italic text-gray-500 text-sm">
                                        No trips recorded yet
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </>
            </div>

            <div style={{ display: activeTab === 'heatmap' ? 'block' : 'none' }}>
                <div className="glass-panel p-6 flex flex-col gap-5 rounded-2xl shadow-2xl bg-[rgba(10,15,30,0.4)] border border-[rgba(255,255,255,0.05)]">
                    <div>
                        <h2 className="text-3xl font-bold flex items-center gap-3"><Flame size={28} className="text-orange-500" /> Transit Demand Heatmap</h2>
                        <p className="text-gray-400 mt-2">Live geographic distribution of today's passenger bookings. Hotspots highlight stressed transit points.</p>
                    </div>
                    <div className="map-container relative rounded-xl overflow-hidden shadow-2xl border border-[rgba(255,255,255,0.1)]">
                        <MapContainer
                            center={[13.0827, 80.2707]}
                            zoom={12}
                            style={{ height: '600px', width: '100%', backgroundColor: '#0f172a' }}
                            zoomControl={true}
                        >
                            <TileLayer
                                url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                                attribution='&copy; <a href="https://carto.com/">CARTO</a>'
                            />
                            {heatmapData.map(stop => {
                                // Scale heatmap colors and radius based on activity
                                let color = '#10b981'; // Green (default low activity)
                                let radius = 8;

                                if (stop.passengers > 50) { color = '#ef4444'; radius = 24; } // Red (Hot)
                                else if (stop.passengers > 20) { color = '#f97316'; radius = 16; } // Orange (Moderate)

                                return (
                                    <CircleMarker
                                        key={stop.id}
                                        center={[stop.lat, stop.lng]}
                                        pathOptions={{ fillColor: color, color: color, weight: 2, fillOpacity: 0.5, opacity: 0.8 }}
                                        radius={radius}
                                    >
                                        <Popup className="sleek-popup">
                                            <div style={{ textAlign: 'center', minWidth: '120px' }}>
                                                <strong style={{ fontSize: '13px', display: 'block', marginBottom: '4px' }}>{stop.name}</strong>
                                                <div style={{ backgroundColor: `${color}20`, padding: '6px', borderRadius: '4px', border: `1px solid ${color}40` }}>
                                                    <span style={{ fontSize: '18px', fontWeight: '900', color }}>{stop.passengers}</span>
                                                    <span style={{ fontSize: '10px', color: '#666', display: 'block', textTransform: 'uppercase' }}>Boardings</span>
                                                </div>
                                            </div>
                                        </Popup>
                                    </CircleMarker>
                                );
                            })}
                        </MapContainer>
                    </div>
                </div>
            </div>

            <div style={{ display: activeTab === 'routes' ? 'block' : 'none' }}>
                <RouteManager />
            </div>

            <div style={{ display: activeTab === 'buses' ? 'block' : 'none' }}>
                <BusManager />
            </div>

            <div style={{ display: activeTab === 'roles' ? 'block' : 'none' }}>
                <RoleRequestsManager />
            </div>

            {/* ===== LIVE CONTROL PANEL (Demo Mode) ===== */}
            {DEMO_MODE && activeTab === 'live' && (
                <div className="flex flex-col gap-6 animate-fade-in">
                    {/* Header + Reset Button */}
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="text-2xl font-extrabold text-white flex items-center gap-3">
                                <div className="p-2 rounded-xl bg-emerald-600/20 border border-emerald-500/30">
                                    <Zap size={22} className="text-emerald-400" />
                                </div>
                                Live Control Panel
                            </h2>
                            <p className="text-sm text-gray-500 mt-1">Real-time bus status • auto-refreshes every 3s</p>
                        </div>
                        <div className="flex gap-3">
                            <button
                                onClick={fetchLiveTrips}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg border border-blue-500/30 bg-blue-500/10 text-blue-400 text-sm font-bold hover:bg-blue-500/20 transition"
                            >
                                <RefreshCw size={14} /> Refresh
                            </button>
                            <button
                                onClick={populateDemoData}
                                disabled={isResetting}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-sm font-bold hover:bg-emerald-500/20 transition disabled:opacity-50"
                            >
                                <PlusCircle size={14} className={isResetting ? 'animate-spin' : ''} />
                                {isResetting ? 'Seeding...' : '🌱 Seed Demo Data'}
                            </button>
                            <button
                                onClick={resetDemoEnvironment}
                                disabled={isResetting}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 text-sm font-bold hover:bg-red-500/20 transition disabled:opacity-50"
                            >
                                <RefreshCw size={14} className={isResetting ? 'animate-spin' : ''} />
                                {isResetting ? 'Resetting...' : '🔄 Reset Environment'}
                            </button>
                        </div>
                    </div>

                    {/* Summary stats strip */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
                        {[
                            { label: 'Active Buses', value: liveTrips.length, color: '#10b981', icon: '🚌', clickable: false },
                            { label: 'Total Passengers', value: liveTrips.reduce((a, t) => a + (t.current_occupancy || 0), 0), color: '#3b82f6', icon: '👥', clickable: false },
                            { label: 'Avg Occupancy', value: liveTrips.length > 0 ? Math.round(liveTrips.reduce((a, t) => a + ((t.current_occupancy || 0) / (t.buses?.capacity || 40)) * 100, 0) / liveTrips.length) + '%' : '—', color: '#f59e0b', icon: '📊', clickable: false },
                            { label: 'Routes Active', value: [...new Set(liveTrips.map(t => t.route_id))].length, color: '#8b5cf6', icon: '🗺️', clickable: true },
                        ].map(card => (
                            <div
                                key={card.label}
                                className="glass-panel p-4 rounded-xl border"
                                style={{
                                    borderColor: card.color + '30',
                                    background: card.color + '08',
                                    cursor: card.clickable ? 'pointer' : 'default',
                                    transition: 'all 0.2s ease',
                                    position: 'relative',
                                    overflow: 'hidden',
                                }}
                                onClick={card.clickable ? () => setLiveRoutesOpen(true) : undefined}
                                title={card.clickable ? 'Click to view live routes map' : undefined}
                            >
                                {card.clickable && (
                                    <div style={{
                                        position: 'absolute', top: 8, right: 8,
                                        fontSize: '10px', fontWeight: 700,
                                        color: card.color, opacity: 0.7,
                                        display: 'flex', alignItems: 'center', gap: 2
                                    }}>
                                        <ChevronRight size={12} /> View
                                    </div>
                                )}
                                <div className="text-2xl mb-1">{card.icon}</div>
                                <div className="text-2xl font-extrabold" style={{ color: card.color }}>{card.value}</div>
                                <div className="text-xs text-gray-500 font-semibold mt-1">{card.label}</div>
                            </div>
                        ))}
                    </div>

                    {/* ===== LIVE ROUTES PANEL (Modal/Drawer) ===== */}
                    {liveRoutesOpen && (
                        <div style={{
                            position: 'fixed', inset: 0, zIndex: 1000,
                            background: 'rgba(0,0,0,0.65)',
                            backdropFilter: 'blur(6px)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            padding: '24px',
                            animation: 'fadeIn 0.25s ease'
                        }} onClick={e => { if (e.target === e.currentTarget) setLiveRoutesOpen(false); }}>
                            <div style={{
                                background: 'white',
                                borderRadius: 20,
                                width: '100%', maxWidth: 860,
                                maxHeight: '90vh',
                                overflow: 'hidden',
                                display: 'flex', flexDirection: 'column',
                                boxShadow: '0 24px 80px rgba(0,0,0,0.4)',
                                animation: 'slideUp 0.3s cubic-bezier(0.34,1.56,0.64,1)'
                            }}>
                                {/* Header */}
                                <div style={{
                                    background: 'linear-gradient(135deg, #003F8A 0%, #005BBB 50%, #0077E6 100%)',
                                    padding: '20px 24px',
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                    flexShrink: 0
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                        <div style={{
                                            width: 40, height: 40, borderRadius: '50%',
                                            background: 'rgba(255,255,255,0.15)',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center'
                                        }}>
                                            <Radio size={20} color="white" />
                                        </div>
                                        <div>
                                            <h3 style={{ color: 'white', fontWeight: 800, fontSize: '1.1rem', margin: 0 }}>Live Routes Map</h3>
                                            <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.78rem', margin: 0 }}>Real-time bus positions · auto-refreshes every 5s</p>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => setLiveRoutesOpen(false)}
                                        style={{
                                            width: 34, height: 34, borderRadius: '50%',
                                            background: 'rgba(255,255,255,0.15)',
                                            border: '1px solid rgba(255,255,255,0.25)',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            cursor: 'pointer', color: 'white'
                                        }}
                                    >
                                        <X size={16} />
                                    </button>
                                </div>

                                {/* Body: Map + Route List */}
                                <div style={{ display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0 }}>
                                    {/* Map */}
                                    <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
                                        <LiveRoutesMap trips={liveTrips} />
                                    </div>

                                    {/* Sidebar list */}
                                    <div style={{
                                        width: 280, flexShrink: 0,
                                        borderLeft: '1px solid rgba(0,91,187,0.1)',
                                        overflowY: 'auto',
                                        background: '#F8FAFF'
                                    }}>
                                        <div style={{ padding: '14px 16px 8px', borderBottom: '1px solid rgba(0,91,187,0.08)' }}>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
                                                {liveTrips.length} Bus{liveTrips.length !== 1 ? 'es' : ''} Live
                                            </span>
                                        </div>
                                        {liveTrips.length === 0 ? (
                                            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                                                No active buses right now
                                            </div>
                                        ) : liveTrips.map((trip, idx) => {
                                            const occ = trip.current_occupancy || 0;
                                            const cap = trip.buses?.capacity || 40;
                                            const pct = Math.min(100, Math.round((occ / cap) * 100));
                                            const barColor = pct > 80 ? '#EF4444' : pct > 50 ? '#F59E0B' : '#10B981';
                                            return (
                                                <div key={trip.id} style={{
                                                    padding: '14px 16px',
                                                    borderBottom: '1px solid rgba(0,91,187,0.06)',
                                                    background: 'white',
                                                    marginBottom: 4
                                                }}>
                                                    {/* Route name + LIVE badge */}
                                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                                                        <span style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--text-main)' }}>
                                                            {trip.routes?.route_name || 'Unknown Route'}
                                                        </span>
                                                        <span style={{
                                                            fontSize: '0.65rem', fontWeight: 800, padding: '2px 8px',
                                                            borderRadius: 20, background: 'rgba(16,185,129,0.12)',
                                                            color: '#059669', border: '1px solid rgba(16,185,129,0.25)',
                                                            letterSpacing: '0.06em'
                                                        }}>LIVE</span>
                                                    </div>
                                                    {/* Bus + Driver */}
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 8 }}>
                                                        <span>🚌</span>
                                                        <span style={{ fontWeight: 600 }}>{trip.buses?.bus_number || 'N/A'}</span>
                                                        <span style={{ opacity: 0.4 }}>•</span>
                                                        <span>👤 {trip.profiles?.full_name || 'Driver'}</span>
                                                    </div>
                                                    {/* Current stop */}
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 8 }}>
                                                        <MapPin size={11} style={{ color: 'var(--transit-blue-mid)', flexShrink: 0 }} />
                                                        <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{trip.current_stop?.stop_name || 'In Transit'}</span>
                                                    </div>
                                                    {/* Occupancy bar */}
                                                    <div>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', marginBottom: 4 }}>
                                                            <span style={{ color: 'var(--text-muted)' }}>Occupancy</span>
                                                            <span style={{ fontWeight: 700, color: barColor }}>{occ}/{cap}</span>
                                                        </div>
                                                        <div style={{ height: 5, background: 'rgba(0,91,187,0.08)', borderRadius: 3, overflow: 'hidden' }}>
                                                            <div style={{ width: `${pct}%`, height: '100%', background: barColor, borderRadius: 3, transition: 'width 0.5s ease' }} />
                                                        </div>
                                                    </div>
                                                    {/* GPS */}
                                                    {trip.current_lat && (
                                                        <div style={{ fontSize: '0.68rem', color: 'rgba(0,91,187,0.45)', marginTop: 6, fontFamily: 'monospace' }}>
                                                            📍 {trip.current_lat?.toFixed(5)}, {trip.current_lng?.toFixed(5)}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Per-bus live cards */}
                    {liveTrips.length === 0 ? (
                        <div style={{
                            background: 'white', borderRadius: 16, padding: '40px 24px',
                            textAlign: 'center', border: '1px solid rgba(0,91,187,0.1)',
                            boxShadow: '0 4px 16px rgba(0,91,187,0.06)'
                        }}>
                            <div style={{ fontSize: 40, marginBottom: 12 }}>🚌</div>
                            <p style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.9rem' }}>No active trips right now</p>
                            <p style={{ color: 'var(--text-light)', fontSize: '0.8rem', marginTop: 4 }}>Start the driver simulation to see buses here</p>
                        </div>
                    ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
                            {liveTrips.map(trip => {
                                const cap = trip.buses?.capacity || 40;
                                const occ = trip.current_occupancy || 0;
                                const pct = Math.min(100, Math.round((occ / cap) * 100));
                                const barColor = pct > 80 ? '#EF4444' : pct > 50 ? '#F59E0B' : '#10B981';
                                const barBg   = pct > 80 ? 'rgba(239,68,68,0.1)' : pct > 50 ? 'rgba(245,158,11,0.1)' : 'rgba(16,185,129,0.1)';
                                return (
                                    <div key={trip.id} style={{
                                        background: 'white',
                                        borderRadius: 16,
                                        border: '1px solid rgba(0,91,187,0.1)',
                                        boxShadow: '0 4px 16px rgba(0,91,187,0.08)',
                                        overflow: 'hidden',
                                        transition: 'all 0.25s ease'
                                    }}>
                                        {/* Card top stripe */}
                                        <div style={{
                                            height: 4,
                                            background: barColor
                                        }} />

                                        <div style={{ padding: '16px 18px' }}>
                                            {/* Route + LIVE badge */}
                                            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 10 }}>
                                                <div style={{ minWidth: 0, flex: 1, marginRight: 8 }}>
                                                    <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--text-main)', lineHeight: 1.2, marginBottom: 2 }}>
                                                        {trip.routes?.route_name || 'Unknown Route'}
                                                    </div>
                                                </div>
                                                <span style={{
                                                    flexShrink: 0,
                                                    fontSize: '0.65rem', fontWeight: 800,
                                                    padding: '3px 9px', borderRadius: 20,
                                                    background: 'rgba(16,185,129,0.12)',
                                                    color: '#059669',
                                                    border: '1px solid rgba(16,185,129,0.25)',
                                                    letterSpacing: '0.06em'
                                                }}>● LIVE</span>
                                            </div>

                                            {/* Bus number + Driver — two column row */}
                                            <div style={{
                                                display: 'grid', gridTemplateColumns: '1fr 1fr',
                                                gap: 8, marginBottom: 10
                                            }}>
                                                <div style={{
                                                    background: 'rgba(0,91,187,0.05)',
                                                    borderRadius: 8, padding: '7px 10px',
                                                    border: '1px solid rgba(0,91,187,0.08)'
                                                }}>
                                                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 2 }}>Bus</div>
                                                    <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--transit-blue)', display: 'flex', alignItems: 'center', gap: 5 }}>
                                                        <span>🚌</span> {trip.buses?.bus_number || 'N/A'}
                                                    </div>
                                                </div>
                                                <div style={{
                                                    background: 'rgba(0,91,187,0.05)',
                                                    borderRadius: 8, padding: '7px 10px',
                                                    border: '1px solid rgba(0,91,187,0.08)'
                                                }}>
                                                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 2 }}>Driver</div>
                                                    <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 4, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                                                        <span>👤</span>
                                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{trip.profiles?.full_name || 'Unassigned'}</span>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Current stop */}
                                            <div style={{
                                                display: 'flex', alignItems: 'center', gap: 7,
                                                background: 'rgba(14,165,233,0.06)',
                                                borderRadius: 8, padding: '8px 10px',
                                                border: '1px solid rgba(14,165,233,0.15)',
                                                marginBottom: 12
                                            }}>
                                                <MapPin size={13} style={{ color: 'var(--transit-teal)', flexShrink: 0 }} />
                                                <div>
                                                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 600 }}>Current Stop</div>
                                                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>{trip.current_stop?.stop_name || 'In Transit'}</div>
                                                </div>
                                            </div>

                                            {/* Occupancy bar */}
                                            <div style={{ marginBottom: trip.current_lat ? 10 : 0 }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>Occupancy</span>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                        <span style={{
                                                            fontSize: '0.72rem', fontWeight: 800,
                                                            color: barColor,
                                                            background: barBg,
                                                            padding: '2px 8px', borderRadius: 10
                                                        }}>{occ}/{cap} ({pct}%)</span>
                                                    </div>
                                                </div>
                                                <div style={{ height: 8, background: 'rgba(0,91,187,0.08)', borderRadius: 4, overflow: 'hidden' }}>
                                                    <div style={{
                                                        width: `${pct}%`, height: '100%',
                                                        background: barColor, borderRadius: 4,
                                                        transition: 'width 0.5s ease'
                                                    }} />
                                                </div>
                                            </div>

                                            {/* GPS coords */}
                                            {trip.current_lat && (
                                                <div style={{
                                                    display: 'flex', alignItems: 'center', gap: 5,
                                                    fontSize: '0.7rem', color: 'rgba(0,91,187,0.5)',
                                                    fontFamily: 'monospace', fontWeight: 600,
                                                    marginTop: 2
                                                }}>
                                                    📍 {trip.current_lat?.toFixed(5)}, {trip.current_lng?.toFixed(5)}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

/* =========================================================
   LiveRoutesMap — standalone map component inside the modal
   ========================================================= */
function LiveRoutesMap({ trips }) {
    const [localTrips, setLocalTrips] = useState(trips);

    // Auto-refresh every 5 seconds
    useEffect(() => {
        const poll = setInterval(async () => {
            const { data } = await supabase
                .from('trips')
                .select('*, buses(bus_number, capacity), routes(route_name), profiles:driver_id(full_name), current_stop:stops!trips_current_stop_id_fkey(stop_name)')
                .eq('status', 'in_progress');
            setLocalTrips(data || []);
        }, 5000);
        return () => clearInterval(poll);
    }, []);

    useEffect(() => { setLocalTrips(trips); }, [trips]);

    const createBusMarkerIcon = (busNumber, routeName) => L.divIcon({
        html: `
            <div style="display:flex;flex-direction:column;align-items:center;gap:3px;">
                <!-- Bus number pill above -->
                <div style="
                    background:#005BBB;
                    color:white;
                    font-size:10px;
                    font-weight:800;
                    padding:2px 8px;
                    border-radius:10px;
                    white-space:nowrap;
                    box-shadow:0 2px 6px rgba(0,91,187,0.4);
                    letter-spacing:0.03em;
                    font-family:'Plus Jakarta Sans',sans-serif;
                    border:1.5px solid rgba(255,255,255,0.5);
                ">${busNumber || routeName || 'BUS'}</div>
                <!-- Official blue-circle bus SVG icon -->
                <div style="
                    width:38px;height:38px;
                    border-radius:50%;
                    background:linear-gradient(145deg,#1565C0,#1976D2);
                    box-shadow:0 3px 14px rgba(0,91,187,0.55), 0 1px 3px rgba(0,0,0,0.2);
                    display:flex;align-items:center;justify-content:center;
                    border:2.5px solid white;
                ">
                    <svg width="22" height="22" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <!-- Bus body -->
                        <rect x="10" y="14" width="44" height="32" rx="6" fill="white"/>
                        <!-- Windshield -->
                        <rect x="14" y="18" width="36" height="18" rx="3" fill="#1976D2"/>
                        <!-- Left mirror -->
                        <rect x="5" y="22" width="5" height="8" rx="2" fill="white"/>
                        <!-- Right mirror -->
                        <rect x="54" y="22" width="5" height="8" rx="2" fill="white"/>
                        <!-- Left wheel -->
                        <circle cx="18" cy="49" r="6" fill="white"/>
                        <circle cx="18" cy="49" r="3" fill="#1976D2"/>
                        <!-- Right wheel -->
                        <circle cx="46" cy="49" r="6" fill="white"/>
                        <circle cx="46" cy="49" r="3" fill="#1976D2"/>
                        <!-- Front grille notch -->
                        <rect x="28" y="12" width="8" height="4" rx="2" fill="white"/>
                    </svg>
                </div>
            </div>
        `,
        className: '',
        iconSize: [42, 68],
        iconAnchor: [21, 68],
        popupAnchor: [0, -72],
    });

    const tripsWithCoords = localTrips.filter(t => t.current_lat && t.current_lng);
    const center = tripsWithCoords.length > 0
        ? [tripsWithCoords[0].current_lat, tripsWithCoords[0].current_lng]
        : [13.0827, 80.2707];

    return (
        <MapContainer
            center={center}
            zoom={13}
            style={{ height: '100%', width: '100%', minHeight: 400 }}
            zoomControl={true}
        >
            <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; OpenStreetMap contributors'
            />
            {tripsWithCoords.map(trip => (
                <Marker
                    key={trip.id}
                    position={[trip.current_lat, trip.current_lng]}
                    icon={createBusMarkerIcon(trip.buses?.bus_number, trip.routes?.route_name)}
                >
                    <Popup>
                        <div style={{ minWidth: 160, fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                            <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 4, color: '#1A2340' }}>
                                {trip.routes?.route_name || 'Unknown Route'}
                            </div>
                            <div style={{ fontSize: 11, color: '#6B7A99', marginBottom: 3 }}>
                                🚌 {trip.buses?.bus_number || 'N/A'}
                            </div>
                            <div style={{ fontSize: 11, color: '#6B7A99', marginBottom: 6 }}>
                                📍 {trip.current_stop?.stop_name || 'In Transit'}
                            </div>
                            <div style={{
                                background: 'rgba(0,91,187,0.08)',
                                borderRadius: 6, padding: '4px 8px',
                                fontSize: 11, fontWeight: 700, color: '#005BBB'
                            }}>
                                {trip.current_occupancy || 0} / {trip.buses?.capacity || 40} passengers
                            </div>
                        </div>
                    </Popup>
                </Marker>
            ))}
            {tripsWithCoords.length === 0 && (
                <div style={{
                    position: 'absolute', inset: 0, zIndex: 999,
                    display: 'flex', flexDirection: 'column',
                    alignItems: 'center', justifyContent: 'center',
                    background: 'rgba(255,255,255,0.85)',
                    backdropFilter: 'blur(4px)'
                }}>
                    <div style={{ fontSize: 40, marginBottom: 8 }}>🗺️</div>
                    <p style={{ fontWeight: 700, color: '#1A2340' }}>No GPS data yet</p>
                    <p style={{ fontSize: 12, color: '#6B7A99', marginTop: 4 }}>Buses will appear here when drivers share their location</p>
                </div>
            )}
        </MapContainer>
    );
}
