import { useState, useEffect, useRef } from 'react';
import { supabase } from '../supabase';
import { toast } from 'react-toastify';
import { Scan, Users, CheckCircle, Ticket, XCircle, ShieldCheck, MapPin } from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';

export default function ConductorDashboard({ user }) {
    const [activeTrip, setActiveTrip] = useState(null);
    const [trips, setTrips] = useState([]);
    const [scanning, setScanning] = useState(false);
    const [recentScans, setRecentScans] = useState([]);
    const [onboardPassengers, setOnboardPassengers] = useState([]);
    const [isValidating, setIsValidating] = useState(false);
    const [scanResultOverlay, setScanResultOverlay] = useState(null);
    const html5QrCodeRef = useRef(null);
    const scanCooldownRef = useRef(false);
    const lastProcessedStopRef = useRef(null);

    // Automation: Automatically checkout passengers when they reach their destination stop
    useEffect(() => {
        if (activeTrip?.current_stop_id && onboardPassengers.length > 0 && activeTrip.current_stop_id !== lastProcessedStopRef.current) {
            const arrivingPassengers = onboardPassengers.filter(p => p.to_stop_id === activeTrip.current_stop_id);
            if (arrivingPassengers.length > 0) {
                lastProcessedStopRef.current = activeTrip.current_stop_id;
                handleAutoExit(arrivingPassengers);
            }
        }
    }, [activeTrip?.current_stop_id, onboardPassengers]);

    const handleAutoExit = async (arrivingPassengers) => {
        const passengerIds = arrivingPassengers.map(p => p.id);
        const count = arrivingPassengers.length;
        
        const { error } = await supabase
            .from('tickets')
            .update({ status: 'completed', exited_at: new Date().toISOString() })
            .in('id', passengerIds);

        if (error) return console.error('Auto-exit failed', error);

        const newOccupancy = Math.max(0, (activeTrip.current_occupancy || 0) - count);
        const newExited = (activeTrip.passengers_exited || 0) + count;
        
        await supabase.from('trips').update({ 
            current_occupancy: newOccupancy, 
            passengers_exited: newExited 
        }).eq('id', activeTrip.id);

        setActiveTrip(prev => ({ ...prev, current_occupancy: newOccupancy, passengers_exited: newExited }));
        toast.success(`SmartCheck: Automatically checked out ${count} passenger(s) at ${activeTrip.current_stop?.stop_name || 'destination'}.`);
        fetchOnboardPassengers();
    };

    useEffect(() => {
        if (activeTrip) {
            fetchOnboardPassengers();
            const ticketsSub = supabase
                .channel(`onboard_${activeTrip.id}`)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets', filter: `trip_id=eq.${activeTrip.id}` }, fetchOnboardPassengers)
                .subscribe();
            return () => { supabase.removeChannel(ticketsSub); };
        }
    }, [activeTrip?.id]);

    const fetchOnboardPassengers = async () => {
        if (!activeTrip) return;
        const { data } = await supabase
            .from('tickets')
            .select('*, from_stop:stops!tickets_from_stop_id_fkey(stop_name), to_stop:stops!tickets_to_stop_id_fkey(stop_name), profiles(full_name)')
            .eq('trip_id', activeTrip.id)
            .eq('status', 'validated');
        setOnboardPassengers(data || []);
    };

    useEffect(() => {
        fetchTrips();

        const tripsSubscription = supabase
            .channel('conductor_trips')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, fetchTrips)
            .subscribe();

        return () => {
            supabase.removeChannel(tripsSubscription);
            stopScanning();
        };
    }, []);

    const fetchTrips = async () => {
        const { data } = await supabase
            .from('trips')
            .select('*, routes(route_name), buses(bus_number, capacity), current_stop:stops!trips_current_stop_id_fkey(stop_name)')
            .eq('conductor_id', user.id)
            .eq('status', 'in_progress');

        if (data && data.length > 0) setActiveTrip(data[0]);
        else {
            const allActive = await supabase
                .from('trips')
                .select('*, routes(route_name), buses(bus_number, capacity), current_stop:stops!trips_current_stop_id_fkey(stop_name)')
                .eq('status', 'in_progress');
            setTrips(allActive.data || []);
        }
    };

    const startScanning = async () => {
        if (!activeTrip) return toast.error('No active trip selected.');

        setScanning(true);

        try {
            if (!html5QrCodeRef.current) {
                html5QrCodeRef.current = new Html5Qrcode("qr-reader");
            }

            await html5QrCodeRef.current.start(
                { facingMode: "environment" },
                {
                    fps: 10,
                    qrbox: { width: 250, height: 250 }
                },
                (decodedText) => {
                    if (scanCooldownRef.current) return;
                    handleScan(decodedText);
                },
                (errorMessage) => {
                    // Ignore continuous scan errors (normal behavior when no QR is in frame)
                }
            );
        } catch (e) {
            console.error(e);
            toast.error('Failed to access camera. Please allow camera permissions.');
            setScanning(false);
        }
    };

    const stopScanning = async () => {
        if (html5QrCodeRef.current && html5QrCodeRef.current.isScanning) {
            try {
                await html5QrCodeRef.current.stop();
            } catch (err) {
                console.error("Failed to stop scanner", err);
            }
        }
        setScanning(false);
        setIsValidating(false);
        setScanResultOverlay(null);
        scanCooldownRef.current = false;
    };

    const handleScan = async (qrContent) => {
        if (scanCooldownRef.current) return;
        scanCooldownRef.current = true;
        setIsValidating(true);
        toast.info('Verifying Ticket...');

        // 1. Check ticket in database
        const { data: ticket, error } = await supabase
            .from('tickets')
            .select('*, from_stop:stops!tickets_from_stop_id_fkey(stop_name), to_stop:stops!tickets_to_stop_id_fkey(stop_name), profiles(full_name)')
            .eq('qr_code_content', qrContent)
            .single();

        if (error || !ticket) {
            setScanResultOverlay({ success: false, message: 'Invalid or Fake QR Code' });
            logScanResult(qrContent, false, 'Invalid QR / Not found');
            resetScanCooldown(3000);
            return;
        }

        // 2. Prevent reuse
        if (ticket.status === 'validated') {
            setScanResultOverlay({ success: false, message: 'Already Validated!', details: ticket });
            logScanResult(ticket.id, false, 'Already validated');
            resetScanCooldown(3000);
            return;
        }

        if (ticket.status === 'completed') {
            setScanResultOverlay({ success: false, message: 'Ticket Expired (Journey Completed)', details: ticket });
            logScanResult(ticket.id, false, 'Journey completed');
            resetScanCooldown(3000);
            return;
        }

        if (ticket.status !== 'booked') {
            setScanResultOverlay({ success: false, message: 'Invalid Ticket Status: ' + ticket.status, details: ticket });
            logScanResult(ticket.id, false, 'Invalid status');
            resetScanCooldown(3000);
            return;
        }

        // 3. Ensure they are getting on the right bus
        if (ticket.trip_id !== activeTrip.id) {
            setScanResultOverlay({ success: false, message: 'Wrong Trip! This ticket is for a different bus/route.', details: ticket });
            logScanResult(ticket.id, false, 'Wrong trip / bus');
            resetScanCooldown(4000);
            return;
        }

        // 4. Update ticket status
        const { error: updateErr } = await supabase
            .from('tickets')
            .update({ status: 'validated', validated_at: new Date().toISOString() })
            .eq('id', ticket.id);

        if (updateErr) {
            setScanResultOverlay({ success: false, message: 'Database Error: ' + updateErr.message });
            resetScanCooldown(3000);
            return;
        }

        // 5. Update live occupancy
        const newOccupancy = (activeTrip.current_occupancy || 0) + 1;
        const newBoarded = (activeTrip.passengers_boarded || 0) + 1;
        await supabase.from('trips').update({ current_occupancy: newOccupancy, passengers_boarded: newBoarded }).eq('id', activeTrip.id);

        setActiveTrip({ ...activeTrip, current_occupancy: newOccupancy, passengers_boarded: newBoarded });
        setScanResultOverlay({ success: true, message: `Welcome Onboard!`, details: ticket });
        logScanResult(ticket, true, 'Valid & Validated');
        fetchOnboardPassengers();
        resetScanCooldown(3000);
    };

    const resetScanCooldown = (ms) => {
        setIsValidating(false);
        setTimeout(() => {
            setScanResultOverlay(null);
            scanCooldownRef.current = false;
        }, ms);
    };

    const handleExited = async (ticket) => {
        const { error } = await supabase
            .from('tickets')
            .update({ status: 'completed', exited_at: new Date().toISOString() })
            .eq('id', ticket.id);

        if (error) {
            toast.error('Failed to mark exit: ' + error.message);
            return;
        }

        const newOccupancy = Math.max(0, (activeTrip.current_occupancy || 0) - 1);
        const newExited = (activeTrip.passengers_exited || 0) + 1;
        await supabase.from('trips').update({ current_occupancy: newOccupancy, passengers_exited: newExited }).eq('id', activeTrip.id);

        setActiveTrip({ ...activeTrip, current_occupancy: newOccupancy, passengers_exited: newExited });
        toast.success(`${ticket.profiles?.full_name || 'Passenger'} marked as exited.`);
        fetchOnboardPassengers();
    };

    const logScanResult = (details, success, message) => {
        setRecentScans(prev => [{ details, success, message, time: new Date() }, ...prev].slice(0, 5));
    };

    return (
        <div className="flex flex-col gap-6 max-w-4xl mx-auto animate-fade-in pb-12">
            <div className="glass-panel p-6 flex flex-col md:flex-row gap-6 justify-between md:items-center">
                <div className="flex items-center gap-4">
                    <div className="p-4 rounded-full" style={{ background: 'var(--gradient-card)' }}>
                        <ShieldCheck size={28} className="text-secondary" />
                    </div>
                    <div>
                        <h2 className="text-2xl font-bold">Conductor Console</h2>
                        <p className="text-muted text-sm">Verify tickets and manage live occupancy</p>
                    </div>
                </div>
            </div>

            <div className="glass-panel p-6">
                {!activeTrip ? (
                    <div className="flex flex-col gap-4">
                        <h3 className="text-lg font-bold">Select Active Trip</h3>
                        <p className="text-sm text-muted mb-2">You don't have an automatically assigned trip. Please manually select the trip you are conducting.</p>
                        <select className="input-field" onChange={(e) => setActiveTrip(trips.find(t => t.id === e.target.value))}>
                            <option value="">-- Choose Trip to Conduct --</option>
                            {trips.map(t => <option key={t.id} value={t.id}>{t.routes?.route_name} ({t.buses?.bus_number})</option>)}
                        </select>
                    </div>
                ) : (
                    <div className="flex flex-col gap-4 text-center md:text-left">
                        <div className="flex flex-col md:flex-row justify-between items-center gap-4">
                            <div>
                                <h3 className="font-bold text-muted text-sm uppercase tracking-wider mb-1">Active Operation</h3>
                                <p className="text-xl font-bold bg-[var(--gradient-card)] p-3 rounded-lg border border-[var(--glass-border)] text-secondary inline-block shadow-sm">
                                    {activeTrip.routes?.route_name} (Bus: {activeTrip.buses?.bus_number})
                                </p>
                            </div>
                            <div className="flex flex-col items-center md:items-end w-full md:w-auto mt-4 md:mt-0 gap-2">
                                <h3 className="font-bold text-muted text-sm uppercase tracking-wider mb-1">Live Occupancy</h3>
                                <div className="flex items-center gap-2 bg-black bg-opacity-30 p-2 rounded-lg border border-[rgba(255,255,255,0.05)] shadow-sm">
                                    <Users size={20} className="text-primary" />
                                    <span className="font-bold text-2xl text-white">
                                        {activeTrip.current_occupancy} <span className="text-sm text-muted">/ {activeTrip.buses?.capacity}</span>
                                    </span>
                                </div>
                                <div className="flex w-full gap-2 text-xs font-bold mt-2">
                                    <div className="flex-1 bg-[rgba(16,185,129,0.1)] text-[var(--accent-success)] border border-[rgba(16,185,129,0.2)] p-2 rounded text-center">
                                        Boarded: {activeTrip.passengers_boarded || 0}
                                    </div>
                                    <div className="flex-1 bg-[rgba(239,68,68,0.1)] text-[var(--accent-danger)] border border-[rgba(239,68,68,0.2)] p-2 rounded text-center">
                                        Exited: {activeTrip.passengers_exited || 0}
                                    </div>
                                </div>
                                {activeTrip.current_stop && (
                                    <div className="mt-2 text-sm text-[var(--accent-primary)] bg-[rgba(14,165,233,0.1)] p-2 rounded w-full text-center border border-[rgba(14,165,233,0.2)] shadow-sm">
                                        📍 Current Stop: {activeTrip.current_stop?.stop_name}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {activeTrip && (
                <div className="grid-2">
                    <div className="glass-panel p-6 flex flex-col items-center gap-4">
                        <div className="w-full flex justify-between items-center mb-2">
                            <h3 className="font-bold text-lg flex items-center gap-2"><Scan /> QR Scanner</h3>
                        </div>

                        <div className="w-full bg-black rounded-lg overflow-hidden border-2 border-[var(--glass-border)] relative flex items-center justify-center flex-col shadow-inner" style={{ minHeight: '320px' }}>
                            <div id="qr-reader" style={{ width: '100%', border: 'none' }}></div>

                            {scanResultOverlay && (
                                <div className={`absolute inset-0 z-50 flex flex-col items-center justify-center p-6 text-center animate-scale-in ${scanResultOverlay.success ? 'bg-green-600 bg-opacity-90' : 'bg-red-600 bg-opacity-90'}`}>
                                    {scanResultOverlay.success ? <CheckCircle size={80} className="text-white mb-4" /> : <XCircle size={80} className="text-white mb-4" />}
                                    <h3 className="text-2xl font-black text-white mb-2 uppercase tracking-tighter">{scanResultOverlay.success ? 'Access Granted' : 'Verification Failed'}</h3>
                                    <p className="text-white font-bold text-lg mb-1">{scanResultOverlay.message}</p>
                                    {scanResultOverlay.details?.profiles?.full_name && (
                                        <p className="bg-black bg-opacity-30 px-3 py-1 rounded text-white font-bold uppercase text-sm mt-2">
                                            {scanResultOverlay.details.profiles.full_name}
                                        </p>
                                    )}
                                </div>
                            )}

                            {isValidating && !scanResultOverlay && (
                                <div className="absolute inset-0 z-40 bg-black bg-opacity-60 flex flex-col items-center justify-center">
                                    <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                                    <p className="text-white font-bold mt-4">Verifying...</p>
                                </div>
                            )}

                            {!scanning && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black bg-opacity-80 z-10 p-6 text-center">
                                    <Scan size={48} className="text-muted opacity-50 mb-4" />
                                    <p className="text-white font-bold mb-2">Scanner Offline</p>
                                    <p className="text-sm text-muted mb-4">Click below to activate the camera and scan passenger tickets.</p>
                                    <button className="btn btn-success py-3 px-6 shadow-[0_0_15px_rgba(16,185,129,0.5)] font-bold flex items-center gap-2 text-lg hover:scale-105 transition-all" onClick={startScanning}>
                                        <Scan size={20} /> Activate Scanner
                                    </button>
                                </div>
                            )}
                        </div>

                        {scanning && (
                            <button className="btn btn-danger w-full py-3 mt-2 font-bold flex justify-center items-center gap-2" onClick={stopScanning}>
                                Cancel Scanning
                            </button>
                        )}
                    </div>

                    <div className="glass-panel p-6 flex flex-col h-[400px] md:h-auto">
                        <h3 className="font-bold text-lg flex items-center gap-2 border-b border-[var(--glass-border)] pb-4 mb-4">
                            <Ticket size={18} /> Verification Log
                        </h3>

                        <div className="flex flex-col gap-3 overflow-y-auto flex-1 custom-scrollbar pr-2">
                            {recentScans.length === 0 ? (
                                <div className="h-full flex flex-col items-center justify-center text-muted opacity-50 space-y-2">
                                    <CheckCircle size={32} />
                                    <p className="text-sm italic">No tickets verified yet.</p>
                                </div>
                            ) : recentScans.map((scan, i) => (
                                <div key={i} className={`p-4 rounded-lg flex items-start gap-3 border shadow-sm transition-all ${scan.success ? 'bg-[rgba(16,185,129,0.1)] border-[rgba(16,185,129,0.3)]' : 'bg-[rgba(239,68,68,0.1)] border-[rgba(239,68,68,0.3)]'}`}>
                                    <div className={`mt-0.5 rounded-full p-1 ${scan.success ? 'bg-[rgba(16,185,129,0.2)]' : 'bg-[rgba(239,68,68,0.2)]'}`}>
                                        {scan.success ? <CheckCircle size={18} className="text-[var(--accent-success)]" /> : <XCircle size={18} className="text-[var(--accent-danger)]" />}
                                    </div>
                                    <div className="flex-1">
                                        {scan.success ? (
                                            <>
                                                <div className="flex justify-between items-start">
                                                    <p className="font-bold text-white text-md">{scan.details?.profiles?.full_name || 'Verified Ticket'}</p>
                                                    <p className="text-[10px] uppercase font-bold text-muted bg-black bg-opacity-30 px-2 py-0.5 rounded shadow-inner">{scan.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                                </div>
                                                <div className="flex items-center gap-2 mt-1 text-sm text-gray-400 font-medium">
                                                    <span className="truncate max-w-[120px]">{scan.details?.from_stop?.stop_name}</span>
                                                    <span>→</span>
                                                    <span className="truncate max-w-[120px]">{scan.details?.to_stop?.stop_name}</span>
                                                </div>
                                                <div className="mt-2 text-xs font-bold text-[var(--accent-success)] bg-[rgba(16,185,129,0.15)] inline-block px-2 py-0.5 rounded shadow-sm border border-[rgba(16,185,129,0.2)]">
                                                    {scan.message}
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                <div className="flex justify-between items-start">
                                                    <p className="font-bold text-[var(--accent-danger)] text-md">Verification Failed</p>
                                                    <p className="text-[10px] uppercase font-bold text-muted shadow-inner px-2 py-0.5 bg-black bg-opacity-30 rounded">{scan.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                                </div>
                                                <p className="text-sm text-[var(--accent-danger)] mt-1 opacity-90">{scan.message}</p>
                                            </>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {activeTrip && (
                <div className="glass-panel p-6 mt-2">
                    <div className="flex justify-between items-center border-b border-[var(--glass-border)] pb-4 mb-4">
                        <h3 className="font-bold text-lg flex items-center gap-2">
                            <Users size={18} className="text-secondary" /> Onboard Manifest
                        </h3>
                        <span className="bg-secondary bg-opacity-20 text-secondary text-xs font-bold px-3 py-1 rounded-full border border-secondary border-opacity-30">
                            {onboardPassengers.length} Active Passengers
                        </span>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {onboardPassengers.length === 0 ? (
                            <div className="col-span-full py-12 text-center text-muted opacity-40 border-2 border-dashed border-[var(--glass-border)] rounded-xl">
                                <Users size={48} className="mx-auto mb-2" />
                                <p className="italic">No passengers currently onboard this trip.</p>
                            </div>
                        ) : onboardPassengers.map(p => {
                            const isAtDestination = activeTrip.current_stop_id === p.to_stop_id;
                            return (
                                <div key={p.id} className={`p-4 rounded-xl border flex flex-col gap-3 transition-all ${isAtDestination ? 'bg-[rgba(59,130,246,0.15)] border-[var(--accent-primary)] ring-2 ring-[rgba(59,130,246,0.3)]' : 'glass-panel bg-opacity-20'}`}>
                                    <div className="flex justify-between items-start">
                                        <div className="font-bold text-white text-md tracking-tight truncate max-w-[70%]">{p.profiles?.full_name || 'Passenger'}</div>
                                        <div className="text-[10px] bg-black bg-opacity-40 px-2 py-0.5 rounded font-mono text-muted">#{p.id.substring(0,6)}</div>
                                    </div>
                                    
                                    <div className="flex flex-col gap-1">
                                        <div className="flex items-center gap-2 text-xs text-muted">
                                            <span className="w-12 text-right">From:</span>
                                            <span className="truncate text-white font-medium">{p.from_stop?.stop_name}</span>
                                        </div>
                                        <div className="flex items-center gap-2 text-xs text-muted">
                                            <span className="w-12 text-right">To:</span>
                                            <span className={`truncate font-bold ${isAtDestination ? 'text-[var(--accent-primary)] underline' : 'text-white'}`}>
                                                {p.to_stop?.stop_name}
                                            </span>
                                        </div>
                                    </div>

                                    {isAtDestination && (
                                        <div className="flex items-center gap-1 text-[10px] font-black text-[var(--accent-primary)] uppercase bg-[rgba(59,130,246,0.1)] py-1.5 px-2 rounded self-start border border-[rgba(59,130,246,0.2)]">
                                            <div className="w-2 h-2 bg-[var(--accent-primary)] rounded-full animate-pulse"></div>
                                            Auto-Exiting at {activeTrip.current_stop?.stop_name || 'Destination'}
                                        </div>
                                    )}
                                    
                                    <button 
                                        className={`btn btn-sm font-bold w-full mt-1 ${isAtDestination ? 'opacity-50 cursor-not-allowed bg-gray-200 text-gray-500' : 'btn-outline'}`} 
                                        onClick={() => !isAtDestination && handleExited(p)}
                                        disabled={isAtDestination}
                                    >
                                        {isAtDestination ? 'Processing Exit...' : 'Mark as Exited'}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}
