/**
 * ============================================================
 *  SmartTransit — DEMO MODE CONFIGURATION
 *  Toggle DEMO_MODE to true before a live presentation.
 * ============================================================
 */

export const DEMO_MODE = true;

export const DEMO_CONFIG = {
    // Simulation settings
    SEGMENT_TRAVEL_MS: 30000,       // 30s per stop-to-stop segment
    STOP_PAUSE_MS: 3000,            // 3s dwell at each stop
    DB_UPDATE_INTERVAL_MS: 1000,    // Push location to Supabase every 1s

    // Fallback behaviour
    GPS_FALLBACK_TO_SIM: true,      // Auto-switch to sim if GPS denied
    REALTIME_POLL_MS: 3000,         // Poll interval if Supabase realtime fails

    // Notification simulation
    SIMULATE_FCM: true,             // Show toast notifications in place of real FCM

    // Demo walkthrough steps
    WALKTHROUGH_STEPS: [
        { id: 1, icon: '🚌', label: 'Start Driver Simulation', detail: 'Login as driver → Enable Simulation Mode → Start Trip' },
        { id: 2, icon: '🗺️', label: 'Open Passenger Map', detail: 'Login as passenger → Live Map → Watch bus move' },
        { id: 3, icon: '🎫', label: 'Book Ticket', detail: 'Passenger → Book Ticket → Select from/to stop → Confirm' },
        { id: 4, icon: '📱', label: 'Conductor Scans Ticket', detail: 'Login as conductor → Scan QR or manual validate' },
        { id: 5, icon: '🔄', label: 'Watch Auto Drop-off', detail: 'Bus reaches destination → passenger auto-exited' },
        { id: 6, icon: '📊', label: 'View Analytics Dashboard', detail: 'Admin → Overview → Charts update in real time' },
    ]
};
