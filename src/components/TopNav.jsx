import { LogOut, BusFront } from 'lucide-react';
import { supabase } from '../supabase';
import { DEMO_MODE } from '../app.config';

const ROLE_META = {
    passenger: { emoji: '🧑', label: 'Passenger', color: '#0284C7', bg: 'rgba(14,165,233,0.25)' },
    driver:    { emoji: '🚌', label: 'Driver',    color: '#059669', bg: 'rgba(16,185,129,0.25)' },
    conductor: { emoji: '🎫', label: 'Conductor', color: '#EA580C', bg: 'rgba(249,115,22,0.25)' },
    admin:     { emoji: '🛡️', label: 'Admin',     color: '#a78bfa', bg: 'rgba(139,92,246,0.25)' },
};

export default function TopNav({ user, role }) {
    const handleLogout = async () => {
        try {
            await supabase.auth.signOut();
        } catch {
            // ignore
        } finally {
            // Always nuke all sb-* keys so session is definitely gone
            Object.keys(localStorage).forEach((k) => {
                if (k.startsWith('sb-')) localStorage.removeItem(k);
            });
            window.location.href = window.location.origin;
        }
    };

    const meta = ROLE_META[role] ?? { emoji: '👤', label: role ?? 'Loading…', color: 'rgba(255,255,255,0.8)', bg: 'rgba(255,255,255,0.12)' };
    const username = user?.email?.split('@')[0] ?? '';

    return (
        <header className="top-nav">
            <div className="top-nav-inner">
                {/* ── Brand ───────────────────────────────── */}
                <div className="brand">
                    <BusFront size={28} />
                    <span>SmartTransit</span>
                </div>

                {/* ── Interaction Panel ───────────────────── */}
                <div className="nav-interaction-panel">
                    {/* Username (Desktop subtle) */}
                    {username && (
                        <span className="nav-username-desktop">{username}</span>
                    )}

                    {/* Role badge */}
                    <div className="role-badge-glass" style={{ background: meta.bg, borderColor: 'rgba(255,255,255,0.3)' }}>
                        <span className="emoji-pulse">{meta.emoji}</span>
                        <span className="role-text-desktop">{meta.label}</span>
                    </div>

                    {/* Logout button */}
                    <button
                        id="logout-btn"
                        title="Logout"
                        onClick={handleLogout}
                        className="logout-btn-premium"
                    >
                        <LogOut size={18} />
                        <span>Logout</span>
                    </button>
                </div>
            </div>
        </header>
    );
}
