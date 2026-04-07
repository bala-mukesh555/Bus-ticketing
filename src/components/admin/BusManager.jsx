import { useState, useEffect } from 'react';
import { supabase } from '../../supabase';
import { Bus, PlusCircle, Trash2, UserPlus, Save, AlertCircle } from 'lucide-react';
import { toast } from 'react-toastify';

export default function BusManager() {
    const [buses, setBuses] = useState([]);
    const [routes, setRoutes] = useState([]);
    const [staff, setStaff] = useState({ drivers: [], conductors: [] });
    const [isCreatingBus, setIsCreatingBus] = useState(false);
    const [newBusForm, setNewBusForm] = useState({ number: '', capacity: 50, route: '' });
    const [dbError, setDbError] = useState(false);

    useEffect(() => {
        fetchInitialData();
    }, []);

    const fetchInitialData = async () => {
        try {
            // First check if table exists
            const { error: busCheck } = await supabase.from('buses').select('bus_id').limit(1);
            if (busCheck && busCheck.code === '42P01') {
                setDbError(true);
                return;
            }

            // Fetch Buses View
            const { data: bData } = await supabase.from('bus_assignments_view').select('*').order('bus_number');
            if (bData) setBuses(bData);

            // Fetch Routes
            const { data: rData } = await supabase.from('routes').select('route_id, route_name').order('route_name');
            if (rData) setRoutes(rData);

            // Fetch available staff (not assigned, or currently assigned to these buses)
            // Wait, to keep it simple, just fetch all drivers and conductors
            const { data: sData } = await supabase.from('profiles').select('id, full_name, role').in('role', ['driver', 'conductor']);

            if (sData) {
                setStaff({
                    drivers: sData.filter(s => s.role === 'driver'),
                    conductors: sData.filter(s => s.role === 'conductor')
                });
            }
        } catch (e) {
            console.error('Error fetching bus data:', e);
        }
    };

    const handleCreateBus = async (e) => {
        e.preventDefault();
        if (!newBusForm.number) return toast.error('Bus number is required');

        const { error } = await supabase.from('buses').insert([{
            bus_number: newBusForm.number,
            capacity: newBusForm.capacity,
            route_id: newBusForm.route || null
        }]);

        if (error) {
            toast.error(error.message);
        } else {
            toast.success('Bus created successfully!');
            setIsCreatingBus(false);
            setNewBusForm({ number: '', capacity: 50, route: '' });
            fetchInitialData();
        }
    };

    const handleAssignStaff = async (busId, profileId, roleName) => {
        try {
            // If another profile was assigned to this bus as this role, clear it first
            const existingAssigned = staff[roleName + 's'].find(s =>
                // We don't have assigned_bus_id in staff state yet, let's just forcefully clear the old guy if needed
                // It's easier: just update the specific user's assigned_bus_id
                false
            );

            // Actually, we just need to set the new person's assigned_bus_id = busId
            // And maybe clear from whoever else had it? Supabase schema doesn't strictly prevent multiple drivers per bus
            // unless we enforce it. Our view just picks the FIRST driver.

            // 1. Clear assigned_bus_id for anyone currently assigned to THIS bus with THIS role
            await supabase.from('profiles')
                .update({ assigned_bus_id: null })
                .eq('assigned_bus_id', busId)
                .eq('role', roleName);

            if (profileId) {
                // 2. Assign the new user to this bus
                const { error } = await supabase.from('profiles')
                    .update({ assigned_bus_id: busId })
                    .eq('id', profileId);

                if (error) throw error;
            }

            toast.success(`Assigned ${roleName} successfully!`);
            fetchInitialData();
        } catch (err) {
            toast.error('Failed to assign staff');
        }
    };

    const handleAssignRoute = async (busId, newRouteId) => {
        const { error } = await supabase.from('buses')
            .update({ route_id: newRouteId || null })
            .eq('bus_id', busId);

        if (error) toast.error('Failed to assign route');
        else {
            toast.success('Route assigned successfully');
            fetchInitialData();
        }
    };

    const handleDeleteBus = async (busId) => {
        if (!window.confirm('Are you sure you want to delete this bus?')) return;

        // Note: ON DELETE SET NULL on profiles.assigned_bus_id should handle foreign keys automatically
        const { error } = await supabase.from('buses').delete().eq('bus_id', busId);
        if (error) toast.error('Failed to delete bus');
        else {
            toast.success('Bus deleted');
            fetchInitialData();
        }
    };

    if (dbError) {
        return (
            <div className="flex flex-col items-center justify-center p-12 glass-panel text-center">
                <AlertCircle className="text-yellow-400 mb-4" size={48} />
                <h3 className="text-xl font-bold text-white mb-2">Database Setup Required</h3>
                <p className="text-muted max-w-lg mb-6">
                    The Bus Management Module tables don't exist yet. Please run the SQL file
                    <code className="mx-2 bg-black bg-opacity-50 px-2 py-1 rounded text-primary">db_setup_module_3_buses.sql</code>
                    in your Supabase SQL Editor.
                </p>
                <button onClick={() => { setDbError(false); fetchInitialData(); }} className="btn btn-primary">
                    I've run the SQL, check again
                </button>
            </div>
        );
    }

    return (
        <div className="glass-panel p-6 animate-fade-in">
            <div className="flex justify-between items-center mb-6 border-b border-[var(--glass-border)] pb-4">
                <div>
                    <h3 className="font-bold text-2xl flex items-center gap-3">
                        <Bus className="text-[var(--accent-primary)]" /> Fleet & Assignments
                    </h3>
                    <p className="text-muted text-sm mt-1">Manage physical buses and assign them active routes, drivers, and conductors.</p>
                </div>
                <button
                    className="btn btn-primary"
                    onClick={() => setIsCreatingBus(!isCreatingBus)}
                >
                    <PlusCircle size={18} /> Add New Bus
                </button>
            </div>

            {isCreatingBus && (
                <form onSubmit={handleCreateBus} className="glass-card bg-black bg-opacity-30 p-5 mb-6 flex flex-col gap-4 border-[var(--accent-primary)]">
                    <h4 className="font-bold text-white uppercase text-xs tracking-wider">Register Vehicle</h4>
                    <div className="flex gap-3">
                        <div className="flex-1">
                            <label className="text-xs text-muted mb-1 block">Registration Number (e.g. TN-01-AB-1234)</label>
                            <input className="input-field w-full" value={newBusForm.number} onChange={e => setNewBusForm({ ...newBusForm, number: e.target.value })} />
                        </div>
                        <div className="w-32">
                            <label className="text-xs text-muted mb-1 block">Capacity</label>
                            <input type="number" className="input-field w-full" value={newBusForm.capacity} onChange={e => setNewBusForm({ ...newBusForm, capacity: parseInt(e.target.value) })} />
                        </div>
                        <div className="flex-1">
                            <label className="text-xs text-muted mb-1 block">Default Network Route</label>
                            <select className="input-field w-full" value={newBusForm.route} onChange={e => setNewBusForm({ ...newBusForm, route: e.target.value })}>
                                <option value="">-- No Route (Idle) --</option>
                                {routes.map(r => <option key={r.route_id} value={r.route_id}>{r.route_name}</option>)}
                            </select>
                        </div>
                    </div>
                    <div>
                        <button type="submit" className="btn btn-success"><Save size={16} /> Save Vehicle Details</button>
                    </div>
                </form>
            )}

            <div className="flex flex-col gap-4">
                {buses.length === 0 ? (
                    <div className="text-center py-8 text-muted italic bg-black bg-opacity-20 rounded-lg">
                        No vehicles registered yet. Click "Add New Bus" to start filling your fleet.
                    </div>
                ) : (
                    buses.map(bus => (
                        <div key={bus.bus_id} className="glass-card p-4 border border-[var(--glass-border)] bg-[rgba(255,255,255,0.02)]">
                            <div className="flex justify-between items-start mb-4 border-b border-[rgba(255,255,255,0.05)] pb-3">
                                <div className="flex items-center gap-4">
                                    <div className="bg-[var(--accent-primary)] bg-opacity-20 text-[var(--accent-primary)] border border-[var(--accent-primary)] rounded-lg p-3">
                                        <Bus size={24} />
                                    </div>
                                    <div>
                                        <h4 className="text-xl font-black tracking-wide text-white">{bus.bus_number}</h4>
                                        <div className="flex items-center gap-3 text-xs text-muted mt-1">
                                            <span className="bg-black bg-opacity-50 px-2 py-1 rounded">Capacity: {bus.capacity}</span>
                                            <span className={`px-2 py-1 rounded font-bold ${bus.bus_status === 'active' ? 'text-green-400 bg-green-400 bg-opacity-10' : 'text-yellow-400 bg-yellow-400 bg-opacity-10'}`}>
                                                ● {bus.bus_status.toUpperCase()}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <button className="text-[var(--accent-danger)] hover:bg-[rgba(239,68,68,0.1)] p-2 rounded transition" onClick={() => handleDeleteBus(bus.bus_id)} title="Decommission Bus">
                                    <Trash2 size={18} />
                                </button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                                {/* Route Assignment */}
                                <div>
                                    <label className="text-xs text-muted mb-1 block uppercase font-bold">Route Assignment</label>
                                    <select
                                        className="input-field w-full"
                                        value={bus.route_id || ''}
                                        onChange={(e) => handleAssignRoute(bus.bus_id, e.target.value)}
                                    >
                                        <option value="">-- Unassigned (Garage) --</option>
                                        {routes.map(r => <option key={r.route_id} value={r.route_id}>{r.route_name}</option>)}
                                    </select>
                                </div>

                                {/* Driver Assignment */}
                                <div>
                                    <label className="text-xs text-[var(--accent-secondary)] mb-1 block uppercase font-bold">Assigned Driver</label>
                                    <select
                                        className="input-field w-full"
                                        value={bus.driver_id || ''}
                                        onChange={(e) => handleAssignStaff(bus.bus_id, e.target.value, 'driver')}
                                    >
                                        <option value="">-- No Driver Assigned --</option>
                                        {staff.drivers.map(d => <option key={d.id} value={d.id}>{d.full_name || 'Driver ' + d.id.slice(0, 4)}</option>)}
                                    </select>
                                </div>

                                {/* Conductor Assignment */}
                                <div>
                                    <label className="text-xs text-orange-400 mb-1 block uppercase font-bold">Assigned Conductor</label>
                                    <select
                                        className="input-field w-full"
                                        value={bus.conductor_id || ''}
                                        onChange={(e) => handleAssignStaff(bus.bus_id, e.target.value, 'conductor')}
                                    >
                                        <option value="">-- No Conductor Assigned --</option>
                                        {staff.conductors.map(c => <option key={c.id} value={c.id}>{c.full_name || 'Conductor ' + c.id.slice(0, 4)}</option>)}
                                    </select>
                                </div>
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
