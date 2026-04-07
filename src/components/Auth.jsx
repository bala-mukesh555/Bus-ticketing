import { useState } from 'react';
import { supabase } from '../supabase';
import { toast } from 'react-toastify';
import { BusFront, Mail, Key, Lock } from 'lucide-react';

export default function Auth() {
    const [loading, setLoading] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [otp, setOtp] = useState('');
    const [mode, setMode] = useState('login'); // 'login', 'signup', 'otp-send', 'otp-verify'

    const handlePasswordSign = async (e) => {
        e.preventDefault();
        console.log('Password Auth Attempt:', mode, email);
        setLoading(true);

        try {
            if (mode === 'signup') {
                const { error } = await supabase.auth.signUp({
                    email,
                    password,
                    options: {
                        data: { role: 'passenger' }
                    }
                });
                if (error) {
                    console.error('Signup Error:', error);
                    toast.error(error.message);
                } else {
                    toast.success('Account created! Please check your email if confirmation is required.');
                }
            } else {
                const { error } = await supabase.auth.signInWithPassword({
                    email,
                    password,
                });
                if (error) {
                    console.error('Login Error:', error);
                    toast.error(error.message);
                } else {
                    toast.success('Logged in successfully!');
                }
            }
        } catch (err) {
            console.error('Auth Exception:', err);
            toast.error('An unexpected error occurred during authentication.');
        } finally {
            setLoading(false);
        }
    };

    const handleSendOtp = async (e) => {
        e.preventDefault();
        console.log('Sending OTP to:', email);
        setLoading(true);
        const { error } = await supabase.auth.signInWithOtp({
            email,
            options: {
                data: { role: 'passenger' },
                emailRedirectTo: window.location.origin
            }
        });

        if (error) {
            console.error('OTP Send Error:', error);
            toast.error(error.message);
        } else {
            setMode('otp-verify');
            toast.success('OTP sent to your email!');
        }
        setLoading(false);
    };

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        setLoading(true);
        const { error } = await supabase.auth.verifyOtp({
            email,
            token: otp,
            type: 'email'
        });

        if (error) toast.error(error.message);
        else toast.success('Verified successfully!');
        setLoading(false);
    };

    return (
        <div className="auth-page-wrapper">
            <div className="auth-card animate-fade-in">

                {/* Logo */}
                <div className="auth-logo-ring">
                    <BusFront size={34} color="white" />
                </div>

                <h1 className="auth-title">SmartTransit</h1>
                <p className="auth-subtitle">Real-time bus tracking &amp; ticketing platform</p>

                {/* Tab Switcher */}
                {mode !== 'otp-verify' && (
                    <div className="auth-tabs">
                        <button
                            type="button"
                            className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
                            onClick={() => setMode('login')}
                        >
                            Login
                        </button>
                        <button
                            type="button"
                            className={`auth-tab ${mode === 'signup' ? 'active' : ''}`}
                            onClick={() => setMode('signup')}
                        >
                            Sign Up
                        </button>
                        <button
                            type="button"
                            className={`auth-tab ${mode === 'otp-send' ? 'active' : ''}`}
                            onClick={() => setMode('otp-send')}
                        >
                            OTP
                        </button>
                    </div>
                )}

                {/* Password Login / Signup Form */}
                {(mode === 'login' || mode === 'signup') && (
                    <div className="flex flex-col gap-4 animate-fade-in">
                        <div className="input-group" style={{ marginBottom: 0 }}>
                            <label className="input-label">Email Address</label>
                            <div className="relative">
                                <input
                                    type="email"
                                    className="input-field pl-10"
                                    placeholder="name@example.com"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    required
                                />
                                <Mail
                                    className="absolute text-muted left-3 top-4"
                                    size={18}
                                    style={{ color: 'var(--text-muted)' }}
                                />
                            </div>
                        </div>

                        <div className="input-group" style={{ marginBottom: 0 }}>
                            <label className="input-label">Password</label>
                            <div className="relative">
                                <input
                                    type="password"
                                    className="input-field pl-10"
                                    placeholder="••••••••"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                />
                                <Lock
                                    className="absolute text-muted left-3 top-4"
                                    size={18}
                                    style={{ color: 'var(--text-muted)' }}
                                />
                            </div>
                        </div>

                        <button 
                            type="button"
                            onClick={(e) => {
                                console.log('INTERCEPTED CLICK on Secure Login');
                                handlePasswordSign(e);
                            }}
                            disabled={loading} 
                            className="btn btn-primary w-full mt-4 py-3"
                        >
                            {loading ? 'Processing...' : (mode === 'signup' ? '🎫 Create Account' : '🔐 Secure Login')}
                        </button>

                        {mode === 'login' && (
                            <p className="text-center text-sm" style={{ color: 'var(--text-muted)', marginTop: '4px' }}>
                                New here?{' '}
                                <button type="button" onClick={() => setMode('signup')}
                                    style={{ color: 'var(--transit-blue-mid)', fontWeight: 700, background: 'none', border: 'none', cursor: 'pointer' }}>
                                    Create an account
                                </button>
                            </p>
                        )}
                    </div>
                )}

                {/* Send OTP Form */}
                {mode === 'otp-send' && (
                    <form onSubmit={handleSendOtp} className="flex flex-col gap-4 animate-fade-in">
                        <div className="input-group" style={{ marginBottom: 0 }}>
                            <label className="input-label">Email Address</label>
                            <div className="relative">
                                <input
                                    type="email"
                                    className="input-field pl-10"
                                    placeholder="name@example.com"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    required
                                />
                                <Mail
                                    className="absolute text-muted left-3 top-4"
                                    size={18}
                                    style={{ color: 'var(--text-muted)' }}
                                />
                            </div>
                        </div>

                        <button type="submit" disabled={loading} className="btn btn-primary w-full mt-4 py-3">
                            {loading ? 'Sending OTP...' : '✉️ Send Magic Link / OTP'}
                        </button>
                    </form>
                )}

                {/* Verify OTP Form */}
                {mode === 'otp-verify' && (
                    <form onSubmit={handleVerifyOtp} className="flex flex-col gap-4 animate-fade-in">
                        <div style={{ textAlign: 'center', marginBottom: '8px' }}>
                            <div style={{
                                width: 56, height: 56,
                                borderRadius: '50%',
                                background: 'rgba(0,119,230,0.1)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                margin: '0 auto 12px'
                            }}>
                                <Key size={24} style={{ color: 'var(--transit-blue-mid)' }} />
                            </div>
                            <h3 style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: 4 }}>Check Your Email</h3>
                            <p className="text-xs text-muted">We sent a 6-digit PIN to <strong>{email}</strong></p>
                        </div>

                        <div className="input-group" style={{ marginBottom: 0 }}>
                            <label className="input-label">Enter 6-Digit OTP Code</label>
                            <div className="relative">
                                <input
                                    type="text"
                                    className="input-field pl-10 tracking-[0.5em] font-bold"
                                    placeholder="123456"
                                    maxLength={6}
                                    value={otp}
                                    onChange={(e) => setOtp(e.target.value)}
                                    required
                                    style={{ textAlign: 'center', fontSize: '1.4rem', letterSpacing: '0.5em' }}
                                />
                                <Key
                                    className="absolute left-3 top-4"
                                    size={18}
                                    style={{ color: 'var(--text-muted)' }}
                                />
                            </div>
                        </div>

                        <button type="submit" disabled={loading} className="btn btn-success w-full mt-4 py-3">
                            {loading ? 'Verifying...' : '✅ Verify OTP & Login'}
                        </button>
                        <button type="button" onClick={() => setMode('otp-send')} className="btn btn-outline w-full">
                            ← Back to Email
                        </button>
                    </form>
                )}

                {/* Footer */}
                <div style={{
                    marginTop: 28,
                    paddingTop: 20,
                    borderTop: '1px solid rgba(0,91,187,0.08)',
                    display: 'flex',
                    justifyContent: 'center',
                    gap: 24
                }}>
                    {['🚌 Real-time Tracking', '🎫 QR Tickets', '📍 Live Routes'].map((feat) => (
                        <span key={feat} style={{
                            fontSize: '0.7rem',
                            color: 'var(--text-light)',
                            fontWeight: 600,
                            letterSpacing: '0.01em'
                        }}>
                            {feat}
                        </span>
                    ))}
                </div>
            </div>
        </div>
    );
}
