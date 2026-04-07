import { useState, useEffect } from 'react';
import { supabase } from '../../supabase';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { toast } from 'react-toastify';
import { MapPin, PlusCircle, Trash2, ListOrdered, Navigation, XCircle, GripVertical, Search, Loader } from 'lucide-react';
import {
    DndContext,
    closestCenter,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

const stopIcon = new L.Icon({
    iconUrl: 'https://cdn-icons-png.flaticon.com/512/684/684908.png',
    iconSize: [24, 24],
    iconAnchor: [12, 24]
});

const redMarkerIcon = new L.Icon({
    iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    shadowSize: [41, 41]
});

// Force map to recalculate size when it becomes visible (fixes display:none init bug)
function MapResizer() {
    const map = useMap();
    useEffect(() => {
        const timer = setTimeout(() => {
            map.invalidateSize();
        }, 200);
        return () => clearTimeout(timer);
    }, [map]);
    return null;
}

// Component to handle map clicks and grab coordinates
function LocationPicker({ onLocationSelect }) {
    useMapEvents({
        click(e) {
            onLocationSelect(e.latlng.lat, e.latlng.lng);
        }
    });
    return null;
}

// Draggable stop row item
function SortableStopItem({ rs, index, onRemove }) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: rs.id });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
        zIndex: isDragging ? 999 : 'auto',
    };

    return (
        <div
            ref={setNodeRef}
            style={style}
            className="flex justify-between items-center bg-[var(--bg-card)] p-3 rounded-md border border-l-4 border-l-[var(--accent-success)] border-[rgba(255,255,255,0.05)] shadow-sm"
        >
            {/* Drag handle */}
            <div
                {...attributes}
                {...listeners}
                style={{
                    cursor: isDragging ? 'grabbing' : 'grab',
                    padding: '4px 6px',
                    marginRight: '4px',
                    color: 'rgba(148,163,184,0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    touchAction: 'none',
                }}
                title="Drag to reorder"
            >
                <GripVertical size={16} />
            </div>

            <div className="flex items-center gap-3 flex-1">
                <div style={{
                    fontWeight: 'bold',
                    background: 'rgba(59,130,246,0.2)',
                    color: '#60a5fa',
                    border: '1px solid rgba(59,130,246,0.3)',
                    width: '24px', height: '24px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    borderRadius: '50%', fontSize: '11px'
                }}>
                    {index + 1}
                </div>
                <div>
                    <div className="font-bold text-sm">{rs.stops.stop_name}</div>
                    <div className="text-xs text-muted">{rs.stops.latitude.toFixed(4)}, {rs.stops.longitude.toFixed(4)}</div>
                </div>
            </div>

            <button
                onClick={() => onRemove(rs.id)}
                className="text-[var(--accent-danger)] hover:bg-[rgba(239,68,68,0.1)] p-2 rounded"
                title="Remove stop"
            >
                <Trash2 size={16} />
            </button>
        </div>
    );
}

export default function RouteManager() {
    const [routes, setRoutes] = useState([]);
    const [stops, setStops] = useState([]);
    const [activeRoute, setActiveRoute] = useState(null);
    const [routeStops, setRouteStops] = useState([]);

    const [isCreatingRoute, setIsCreatingRoute] = useState(false);
    const [newRouteForm, setNewRouteForm] = useState({ name: '', start: '', end: '' });

    const [isCreatingStop, setIsCreatingStop] = useState(false);
    const [newStopForm, setNewStopForm] = useState({ name: '', lat: '', lng: '' });

    // Geocoding search state
    const [geoQuery, setGeoQuery] = useState('');
    const [geoResults, setGeoResults] = useState([]);
    const [isGeocoding, setIsGeocoding] = useState(false);
    const [geoDebounce, setGeoDebounce] = useState(null);

    // DnD sensors — supports mouse, touch, and keyboard
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );

    // Load Initial routes and stops
    useEffect(() => {
        fetchRoutes();
        fetchStops();
    }, []);

    useEffect(() => {
        if (activeRoute) fetchRouteStops(activeRoute.route_id);
    }, [activeRoute]);

    const fetchRoutes = async () => {
        const { data, error } = await supabase.from('routes').select('*').order('created_at');
        if (!error) setRoutes(data);
    };

    const fetchStops = async () => {
        const { data, error } = await supabase.from('stops').select('*').order('created_at');
        if (!error) setStops(data);
    };

    const fetchRouteStops = async (routeId) => {
        const { data, error } = await supabase
            .from('route_stops')
            .select('*, stops(*)')
            .eq('route_id', routeId)
            .order('stop_order');
        if (!error) setRouteStops(data || []);
    };

    const handleCreateRoute = async (e) => {
        e.preventDefault();
        const { data, error } = await supabase.from('routes').insert([{
            route_name: newRouteForm.name,
            start_point: newRouteForm.start,
            end_point: newRouteForm.end
        }]).select();

        if (error) toast.error('Error creating route');
        else {
            toast.success('Route Created');
            setRoutes([...routes, ...data]);
            setIsCreatingRoute(false);
            setNewRouteForm({ name: '', start: '', end: '' });
        }
    };

    const handleDeleteRoute = async (routeId, e) => {
        e.stopPropagation();
        if (!window.confirm('Are you sure you want to completely delete this route? This removes all active buses assigned to it.')) return;

        const { error } = await supabase.from('routes').delete().eq('route_id', routeId);

        if (error) {
            toast.error(error.message);
        } else {
            toast.success("Route destroyed");
            if (activeRoute?.route_id === routeId) {
                setActiveRoute(null);
                setRouteStops([]);
            }
            fetchRoutes();
        }
    };

    const handleCreateStop = async (e) => {
        e.preventDefault();
        const { data, error } = await supabase.from('stops').insert([{
            stop_name: newStopForm.name,
            latitude: parseFloat(newStopForm.lat),
            longitude: parseFloat(newStopForm.lng)
        }]).select();

        if (error) toast.error('Error adding stop');
        else {
            toast.success('Stop Saved to Register');
            setStops([...stops, ...data]);
            setIsCreatingStop(false);
            // Don't reset form immediately so red marker fades smoothly or stays till cancelled
            setNewStopForm({ name: '', lat: '', lng: '' });
        }
    };

    const handleAssignStopToRoute = async (stopId) => {
        if (!activeRoute) return;

        // Auto increment step
        const nextOrder = routeStops.length > 0 ? Math.max(...routeStops.map(rs => rs.stop_order)) + 1 : 1;

        const { error } = await supabase.from('route_stops').insert([{
            route_id: activeRoute.route_id,
            stop_id: stopId,
            stop_order: nextOrder
        }]);

        if (error) toast.error(error.message);
        else {
            toast.success('Stop added to Route Sequence');
            fetchRouteStops(activeRoute.route_id);
        }
    };

    const handleRemoveStopFromRoute = async (rsId) => {
        const { error } = await supabase.from('route_stops').delete().eq('id', rsId);
        if (!error) fetchRouteStops(activeRoute.route_id);
    };

    const handleDeleteGlobalStop = async (stopId) => {
        if (!window.confirm('Are you sure you want to permanently delete this global stop? It will be erased from the map and all joined routes forever.')) return;

        const { error } = await supabase.from('stops').delete().eq('stop_id', stopId);

        if (error) {
            if (error.code === '23503') {
                toast.error('Cannot delete: This stop is actively used on some routes. Remove it from routes first.');
            } else {
                toast.error(error.message);
            }
        } else {
            toast.success('Global stop erased from map');
            fetchStops();
            if (activeRoute) fetchRouteStops(activeRoute.route_id);
        }
    };

    // Geocode a place name using Nominatim (OpenStreetMap)
    const handleGeoSearch = (query) => {
        setGeoQuery(query);
        if (geoDebounce) clearTimeout(geoDebounce);
        if (!query || query.length < 3) { setGeoResults([]); return; }
        const timer = setTimeout(async () => {
            setIsGeocoding(true);
            try {
                const res = await fetch(
                    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=6&addressdetails=1`,
                    { headers: { 'Accept-Language': 'en' } }
                );
                const data = await res.json();
                setGeoResults(data);
            } catch { toast.error('Geocoding failed. Check network.'); }
            setIsGeocoding(false);
        }, 500);
        setGeoDebounce(timer);
    };

    // Save geocoded place as a new global stop, then add to route
    const handleAddGeoStop = async (place) => {
        const lat = parseFloat(place.lat);
        const lng = parseFloat(place.lon);
        const name = place.display_name.split(',').slice(0, 2).join(', ');
        setGeoQuery('');
        setGeoResults([]);

        // 1. Create the global stop
        const { data, error } = await supabase.from('stops').insert([{ stop_name: name, latitude: lat, longitude: lng }]).select();
        if (error) { toast.error('Failed to save stop: ' + error.message); return; }

        // 2. Refresh global stop list
        await fetchStops();

        // 3. If a route is active, also add to route sequence
        if (activeRoute && data && data[0]) {
            await handleAssignStopToRoute(data[0].stop_id);
        } else {
            toast.success('Stop saved to Global Registry!');
        }
    };

    // Drag-and-drop reorder handler
    const handleDragEnd = async (event) => {
        const { active, over } = event;
        if (!over || active.id === over.id) return;

        const oldIndex = routeStops.findIndex(rs => rs.id === active.id);
        const newIndex = routeStops.findIndex(rs => rs.id === over.id);
        const reordered = arrayMove(routeStops, oldIndex, newIndex);

        // Instant optimistic UI update
        setRouteStops(reordered);

        // Persist new order to Supabase in parallel
        try {
            await Promise.all(
                reordered.map((rs, idx) =>
                    supabase.from('route_stops').update({ stop_order: idx + 1 }).eq('id', rs.id)
                )
            );
            toast.success('✅ Stop order saved!', { autoClose: 1500 });
        } catch {
            toast.error('Failed to save order. Reverting...');
            fetchRouteStops(activeRoute.route_id);
        }
    };

    const mapCenter = activeRoute && routeStops.length > 0
        ? [routeStops[0].stops.latitude, routeStops[0].stops.longitude]
        : [13.0827, 80.2707];

    const polylinePositions = routeStops.map(rs => [rs.stops.latitude, rs.stops.longitude]);

    return (
        <div className="flex flex-col gap-6 w-full animate-fade-in">

            <div className="flex justify-between items-end mb-4">
                <div>
                    <h2 className="text-3xl font-bold flex items-center gap-3"><Navigation className="text-primary" /> Route Management Engine</h2>
                    <p className="text-muted mt-2">Manage geographical lines, sequences, and bus networks.</p>
                </div>
            </div>

            <div className="grid-2" style={{ alignItems: 'start' }}>
                {/* ROUTES PANEL */}
                <div className="glass-panel p-6" style={{ height: '560px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <div className="flex justify-between items-center mb-4">
                        <h3 className="font-bold text-xl">Routes</h3>
                        <button className="btn btn-primary" onClick={() => setIsCreatingRoute(!isCreatingRoute)}>
                            <PlusCircle size={18} /> New Route
                        </button>
                    </div>

                    {isCreatingRoute && (
                        <form onSubmit={handleCreateRoute} className="glass-card p-4 mb-4 flex flex-col gap-3">
                            <input className="input-field" placeholder="Route Name (e.g. 21G Rapid)" value={newRouteForm.name} onChange={e => setNewRouteForm({ ...newRouteForm, name: e.target.value })} required />
                            <div className="flex gap-2">
                                <input className="input-field" placeholder="Start Location" value={newRouteForm.start} onChange={e => setNewRouteForm({ ...newRouteForm, start: e.target.value })} required />
                                <input className="input-field" placeholder="End Location" value={newRouteForm.end} onChange={e => setNewRouteForm({ ...newRouteForm, end: e.target.value })} required />
                            </div>
                            <button className="btn btn-success mt-2">Save Network Line</button>
                        </form>
                    )}

                    <div className="flex flex-col gap-2" style={{ flex: 1, overflowY: 'auto', paddingRight: '2px' }}>
                        {routes.map(route => (
                            <div
                                key={route.route_id}
                                onClick={() => setActiveRoute(route)}
                                className={`p-3 rounded-lg cursor-pointer transition flex flex-col gap-1 border ${activeRoute?.route_id === route.route_id ? 'border-[var(--accent-primary)] bg-[rgba(59,130,246,0.1)]' : 'border-[var(--glass-border)] bg-[rgba(255,255,255,0.05)] hover:bg-[rgba(255,255,255,0.1)]'}`}
                            >
                                <div className="flex justify-between items-start">
                                    <div className="font-bold">{route.route_name}</div>
                                    <button
                                        onClick={(e) => handleDeleteRoute(route.route_id, e)}
                                        className="text-[var(--accent-danger)] hover:bg-[rgba(239,68,68,0.2)] p-1 rounded transition"
                                        title="Delete Route Entirely"
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                </div>
                                <div className="text-xs text-muted">Tracking: {route.start_point} → {route.end_point}</div>
                            </div>
                        ))}
                        {routes.length === 0 && <p className="text-muted italic text-sm">No routes created yet.</p>}
                    </div>
                </div>

                {/* ACTIVE ROUTE SEQUENCER & STOPS */}
                <div className="glass-panel p-6" style={{ height: '560px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    {!activeRoute ? (
                        <div className="flex flex-col items-center justify-center h-full text-muted opacity-50">
                            <Navigation size={48} className="mb-4" />
                            <p>Select a route from the active panel to view or edit the stop sequence.</p>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
                            <h3 className="font-bold text-xl mb-2 flex items-center gap-2 text-primary">
                                <ListOrdered /> {activeRoute.route_name} Sequence
                            </h3>

                            <p className="text-sm text-muted mb-4">Click "Add" on any global stop to append it to this route's sequence.</p>

                            {/* Stop Registry (Available Stops) — fixed, does not scroll */}
                            <div style={{ flexShrink: 0, marginBottom: '12px' }}>
                                <h4 className="text-sm uppercase font-bold text-muted mb-2 flex justify-between">
                                    <span>Global Stop Registry</span>
                                    {isCreatingStop ? (
                                        <span className="text-red-400 cursor-pointer underline" onClick={() => { setIsCreatingStop(false); setNewStopForm({ name: '', lat: '', lng: '' }); }}>Cancel Creation</span>
                                    ) : (
                                        <span className="text-primary cursor-pointer underline" onClick={() => setIsCreatingStop(true)}>Create New Stop</span>
                                    )}
                                </h4>

                                {isCreatingStop && (
                                    <form onSubmit={handleCreateStop} className="glass-card bg-black bg-opacity-30 p-4 mb-4 flex flex-col gap-3 border-[var(--accent-primary)]">
                                        <div className="flex bg-[rgba(59,130,246,0.1)] p-3 rounded-md items-start gap-2 border border-[rgba(59,130,246,0.2)]">
                                            <MapPin className="text-[var(--accent-primary)] shrink-0" size={18} />
                                            <p className="text-xs text-white">
                                                Click anywhere on the map below to pinpoint the location. A red marker will show your selection.
                                            </p>
                                        </div>
                                        <input className="input-field" placeholder="Stop Logical Name" value={newStopForm.name} onChange={e => setNewStopForm({ ...newStopForm, name: e.target.value })} required />
                                        <div className="flex gap-2">
                                            <input className="input-field flex-1" placeholder="Lat (Dec)" type="number" step="any" value={newStopForm.lat} onChange={e => setNewStopForm({ ...newStopForm, lat: e.target.value })} required />
                                            <input className="input-field flex-1" placeholder="Lng (Dec)" type="number" step="any" value={newStopForm.lng} onChange={e => setNewStopForm({ ...newStopForm, lng: e.target.value })} required />
                                        </div>
                                        <button className="btn btn-success mt-2 py-2">Save Stop</button>
                                    </form>
                                )}

                                <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', padding: '16px' }}>
                                    <p style={{ fontSize: '13px', fontWeight: '700', color: 'white', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <Search size={14} /> Search any real-world place to add as a stop:
                                    </p>
                                    <div style={{ position: 'relative' }}>
                                        <input
                                            type="text"
                                            className="input-field"
                                            placeholder="e.g. Koyambedu Bus Stand, Chennai..."
                                            value={geoQuery}
                                            onChange={e => handleGeoSearch(e.target.value)}
                                            style={{ paddingRight: '40px' }}
                                            autoComplete="off"
                                        />
                                        {isGeocoding && (
                                            <div style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', color: '#60a5fa' }}>
                                                <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />
                                            </div>
                                        )}
                                    </div>

                                    {geoResults.length > 0 && (
                                        <div style={{ marginTop: '8px', background: '#0f172a', borderRadius: '10px', border: '1px solid rgba(59,130,246,0.3)', overflow: 'hidden', maxHeight: '240px', overflowY: 'auto' }}>
                                            {geoResults.map((place, idx) => (
                                                <div
                                                    key={idx}
                                                    onClick={() => handleAddGeoStop(place)}
                                                    style={{ padding: '10px 14px', cursor: 'pointer', borderBottom: '1px solid rgba(255,255,255,0.05)', transition: 'background 0.15s' }}
                                                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(59,130,246,0.15)'}
                                                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                                >
                                                    <div style={{ fontSize: '13px', fontWeight: '600', color: '#f1f5f9' }}>{place.display_name.split(',').slice(0, 2).join(', ')}</div>
                                                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{place.display_name.split(',').slice(2, 4).join(', ')} · {parseFloat(place.lat).toFixed(4)}, {parseFloat(place.lon).toFixed(4)}</div>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {geoQuery.length >= 3 && !isGeocoding && geoResults.length === 0 && (
                                        <p style={{ marginTop: '8px', fontSize: '12px', color: '#64748b', textAlign: 'center' }}>No places found. Try a different search term.</p>
                                    )}

                                    <p style={{ marginTop: '10px', fontSize: '11px', color: 'rgba(148,163,184,0.5)' }}>💡 Or use <span style={{ color: '#60a5fa', cursor: 'pointer' }} onClick={() => setIsCreatingStop(true)}>Create New Stop</span> to click on the map manually.</p>
                                </div>
                            </div>


                            {/* Active Sequence View — Drag & Drop, fills remaining space */}
                            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                                {/* Section header */}
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                                    <span style={{ fontSize: '12px', fontWeight: '700', color: 'rgba(148,163,184,0.7)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                        Stop Sequence
                                    </span>
                                    {routeStops.length > 1 && (
                                        <span style={{ fontSize: '11px', color: 'rgba(96,165,250,0.7)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <GripVertical size={12} /> Drag to reorder
                                        </span>
                                    )}
                                </div>

                                <div style={{ flex: 1, overflowY: 'auto', background: 'rgba(0,0,0,0.2)', padding: '10px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '6px', minHeight: 0 }}>
                                    {routeStops.length === 0 ? (
                                        <p className="text-muted italic text-center py-4">No stops added yet. Use the search above to add stops.</p>
                                    ) : (
                                        <DndContext
                                            sensors={sensors}
                                            collisionDetection={closestCenter}
                                            onDragEnd={handleDragEnd}
                                        >
                                            <SortableContext
                                                items={routeStops.map(rs => rs.id)}
                                                strategy={verticalListSortingStrategy}
                                            >
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                    {routeStops.map((rs, index) => (
                                                        <SortableStopItem
                                                            key={rs.id}
                                                            rs={rs}
                                                            index={index}
                                                            onRemove={handleRemoveStopFromRoute}
                                                        />
                                                    ))}
                                                </div>
                                            </SortableContext>
                                        </DndContext>
                                    )}
                                </div>
                            </div>

                        </div>
                    )}
                </div>
            </div>

            {/* GLOBAL NETWORK MAP */}
            <div style={{
                borderRadius: '16px',
                overflow: 'hidden',
                border: '1px solid rgba(255,255,255,0.08)',
                boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
                background: '#0d1117'
            }}>
                {/* Clean dark header bar */}
                <div style={{
                    padding: '14px 20px',
                    background: '#111827',
                    borderBottom: '1px solid rgba(255,255,255,0.07)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#22c55e', boxShadow: '0 0 8px #22c55e' }} />
                        <span style={{ fontWeight: '700', fontSize: '15px', color: '#f1f5f9' }}>Route Network Map</span>
                        {activeRoute && (
                            <span style={{ background: 'rgba(59,130,246,0.15)', border: '1px solid rgba(59,130,246,0.3)', color: '#60a5fa', borderRadius: '6px', padding: '2px 10px', fontSize: '11px', fontWeight: '600' }}>
                                {activeRoute.route_name}
                            </span>
                        )}
                    </div>
                    <div style={{ display: 'flex', gap: '16px', color: 'rgba(148,163,184,0.5)', fontSize: '12px' }}>
                        <span>🔵 {stops.length} stops</span>
                        <span>🛣️ {routes.length} routes</span>
                    </div>
                </div>

                {/* Map — full bleed */}
                <div style={{ height: '500px' }}>
                    <MapContainer center={mapCenter} zoom={12} style={{ height: '100%', width: '100%' }}>
                        <MapResizer />

                        {/* CartoDB Voyager — clean modern colourful tiles */}
                        <TileLayer
                            url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
                            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
                            subdomains="abcd"
                            maxZoom={19}
                        />

                        {/* Click listener to pull coords */}
                        <LocationPicker onLocationSelect={(lat, lng) => {
                            if (isCreatingStop) setNewStopForm(prev => ({ ...prev, lat, lng }));
                        }} />

                        {/* Temporary Red Marker for New Stop Creation */}
                        {isCreatingStop && newStopForm.lat && newStopForm.lng && (
                            <Marker position={[newStopForm.lat, newStopForm.lng]} icon={redMarkerIcon} draggable={true} eventHandlers={{
                                dragend: (e) => {
                                    const raw = e.target.getLatLng();
                                    setNewStopForm(prev => ({ ...prev, lat: raw.lat, lng: raw.lng }));
                                }
                            }}>
                                <Popup>
                                    <div style={{ textAlign: 'center', minWidth: '120px', padding: '4px' }}>
                                        <div style={{ fontWeight: 'bold', color: '#dc2626', marginBottom: '4px' }}>📍 New Stop</div>
                                        <div style={{ fontSize: '11px', color: '#4b5563' }}>Lat: {parseFloat(newStopForm.lat).toFixed(5)}<br />Lng: {parseFloat(newStopForm.lng).toFixed(5)}</div>
                                        <div style={{ fontSize: '10px', color: '#9ca3af', marginTop: '4px', fontStyle: 'italic' }}>Drag to adjust</div>
                                    </div>
                                </Popup>
                            </Marker>
                        )}

                        {/* Global stop markers — small clean blue dots */}
                        {stops.map(stop => (
                            <Marker
                                key={stop.stop_id}
                                position={[stop.latitude, stop.longitude]}
                                icon={L.divIcon({
                                    className: '',
                                    html: `<div style="width:11px;height:11px;background:#3b82f6;border-radius:50%;border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>`,
                                    iconSize: [11, 11],
                                    iconAnchor: [5, 5]
                                })}
                            >
                                <Popup>
                                    <div style={{ fontWeight: '600', fontSize: '13px', marginBottom: '2px' }}>{stop.stop_name}</div>
                                    <div style={{ fontSize: '11px', color: '#6b7280', marginBottom: '10px' }}>{stop.latitude.toFixed(4)}, {stop.longitude.toFixed(4)}</div>
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleDeleteGlobalStop(stop.stop_id);
                                        }}
                                        className="btn bg-[rgba(239,68,68,0.1)] hover:bg-[var(--accent-danger)] text-[var(--accent-danger)] hover:text-white border border-[var(--accent-danger)] py-1 px-3 w-full text-xs font-bold transition-all flex justify-center items-center gap-2"
                                    >
                                        <Trash2 size={12} /> Erase Global Node
                                    </button>
                                </Popup>
                            </Marker>
                        ))}

                        {/* Route line — bold blue with subtle glow */}
                        {activeRoute && polylinePositions.length > 1 && (
                            <>
                                <Polyline positions={polylinePositions} color="#1d4ed8" weight={10} opacity={0.2} />
                                <Polyline positions={polylinePositions} color="#3b82f6" weight={4} opacity={1} />
                                <Polyline positions={polylinePositions} color="#bfdbfe" weight={1.5} opacity={0.7} dashArray="8 5" />
                            </>
                        )}

                        {/* Numbered route stop badges */}
                        {activeRoute && routeStops.map((rs, idx) => (
                            <Marker
                                key={`seq-${rs.id}`}
                                position={[rs.stops.latitude, rs.stops.longitude]}
                                icon={L.divIcon({
                                    className: '',
                                    html: `<div style="width:26px;height:26px;background:#2563eb;border-radius:50%;border:2.5px solid white;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:white;box-shadow:0 3px 10px rgba(37,99,235,0.5);font-family:inherit;">${idx + 1}</div>`,
                                    iconSize: [26, 26],
                                    iconAnchor: [13, 13]
                                })}
                            >
                                <Popup>
                                    <div style={{ padding: '2px 4px' }}>
                                        <span style={{ background: '#eff6ff', color: '#1d4ed8', fontSize: '10px', fontWeight: '700', padding: '1px 8px', borderRadius: '8px', marginRight: '6px' }}>#{idx + 1}</span>
                                        <strong style={{ fontSize: '13px' }}>{rs.stops.stop_name}</strong>
                                    </div>
                                </Popup>
                            </Marker>
                        ))}
                    </MapContainer>
                </div>
            </div>

        </div>
    );
}
