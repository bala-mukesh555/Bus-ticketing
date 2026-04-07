import { useState } from 'react';
import { supabase } from '../supabase';
import { toast } from 'react-toastify';
import { User, Save, BusFront } from 'lucide-react';

export default function ProfileSetup({ user, onComplete }) {
    const [fullName, setFullName] = useState('');
    const [loading, setLoading] = useState(false);

    const handleSave = async (e) => {
        e.preventDefault();
        if (!fullName.trim()) return toast.error('Name is required');

        setLoading(true);
        const { error } = await supabase
            .from('profiles')
            .update({ full_name: fullName.trim() })
            .eq('id', user.id);

        setLoading(false);
        if (error) {
            toast.error(error.message);
        } else {
            toast.success('Welcome aboard!');
            onComplete(fullName.trim());
        }
    };

    return (
        <div style={{
            minHeight: '80vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px'
        }}>
            <div style={{
                background: 'white',
                borderRadius: '24px',
                padding: '48px 40px',
                maxWidth: '460px',
                width: '100%',
                boxShadow: 'var(--shadow-xl)',
                border: 'var(--border-light)',
                position: 'relative',
                overflow: 'hidden',
                textAlign: 'center',
                animation: 'fadeIn 0.45s ease-out forwards'
            }}>
                {/* Top accent stripe */}
                <div style={{
                    position: 'absolute', top: 0, left: 0, right: 0, height: 6,
                    background: 'var(--gradient-brand)',
                    borderRadius: '24px 24px 0 0'
                }} />

                {/* Decorative bus icon — background */}
                <div style={{
                    position: 'absolute', bottom: -20, right: -20,
                    fontSize: 120, opacity: 0.04, lineHeight: 1,
                    pointerEvents: 'none', userSelect: 'none'
                }}>🚌</div>

                {/* Icon */}
                <div style={{
                    width: 72, height: 72,
                    borderRadius: '50%',
                    background: 'var(--gradient-brand)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    margin: '0 auto 20px',
                    boxShadow: '0 8px 24px rgba(0,91,187,0.35)'
                }}>
                    <BusFront size={34} color="white" />
                </div>

                <h2 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-main)', marginBottom: 8 }}>
                    Welcome Aboard! 🎫
                </h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: 32 }}>
                    Before boarding, please provide your full name so administrators can identify you on the transit network.
                </p>

                <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 16, textAlign: 'left' }}>
                    <div className="input-group">
                        <label className="input-label">Full Name</label>
                        <div className="relative">
                            <input
                                type="text"
                                className="input-field pl-10 py-3"
                                placeholder="e.g. John Doe"
                                value={fullName}
                                onChange={(e) => setFullName(e.target.value)}
                                required
                            />
                            <User
                                className="absolute left-3 top-[14px]"
                                size={18}
                                style={{ color: 'var(--text-muted)' }}
                            />
                        </div>
                    </div>

                    <button
                        disabled={loading}
                        type="submit"
                        className="btn btn-primary w-full py-3 justify-center"
                        style={{ fontSize: '1rem', borderRadius: '12px' }}
                    >
                        {loading ? 'Saving...' : (
                            <>
                                <Save size={18} />
                                Save & Board
                            </>
                        )}
                    </button>
                </form>

                {/* Transit features strip */}
                <div style={{
                    marginTop: 28,
                    paddingTop: 20,
                    borderTop: '1px solid rgba(0,91,187,0.08)',
                    display: 'flex',
                    justifyContent: 'center',
                    gap: 20,
                    flexWrap: 'wrap'
                }}>
                    {['🚌 Live Tracking', '🎫 QR Tickets', '📍 Routes'].map((feat) => (
                        <span key={feat} style={{
                            fontSize: '0.72rem',
                            color: 'var(--text-light)',
                            fontWeight: 600
                        }}>
                            {feat}
                        </span>
                    ))}
                </div>
            </div>
        </div>
    );
}
