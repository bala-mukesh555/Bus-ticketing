import { useState, useEffect } from 'react';
import { X, ChevronRight, ChevronLeft, Zap, Bus, Map as MapIcon, Ticket, Users, BarChart3, HelpCircle } from 'lucide-react';
import { DEMO_CONFIG } from '../app.config';

export default function DemoWalkthrough() {
    const [isOpen, setIsOpen] = useState(false);
    const [step, setStep] = useState(0);
    const steps = DEMO_CONFIG.WALKTHROUGH_STEPS || [];

    // Auto-open on first load if it's a demo
    useEffect(() => {
        const hasSeen = localStorage.getItem('demo_walkthrough_seen');
        if (!hasSeen) {
            setIsOpen(true);
            localStorage.setItem('demo_walkthrough_seen', 'true');
        }
    }, []);

    if (!isOpen) {
        return (
            <button 
                onClick={() => setIsOpen(true)}
                className="fixed bottom-6 right-6 p-4 rounded-full bg-[var(--transit-blue)] text-white shadow-xl hover:scale-110 transition-all z-[9999] border-2 border-white/20"
                title="Open Demo Walkthrough"
            >
                <HelpCircle size={24} />
            </button>
        );
    }

    const currentStep = steps[step];

    return (
        <div className="fixed bottom-6 right-6 w-80 bg-[#0D1B2E] text-white rounded-2xl shadow-2xl border border-white/10 z-[9999] overflow-hidden animate-fade-in">
            {/* Header */}
            <div className="p-4 border-b border-white/5 flex items-center justify-between bg-gradient-to-r from-[#0D1B2E] to-[#152744]">
                <div className="flex items-center gap-2">
                    <Zap size={16} className="text-emerald-400 fill-emerald-400" />
                    <span className="text-xs font-bold uppercase tracking-widest opacity-80">Demo Walkthrough</span>
                </div>
                <button onClick={() => setIsOpen(false)} className="p-1 hover:bg-white/10 rounded-md transition">
                    <X size={16} />
                </button>
            </div>

            {/* Content */}
            <div className="p-6">
                <div className="text-[11px] font-bold text-emerald-400/80 mb-1 uppercase tracking-tighter">
                    Step {step + 1} of {steps.length}
                </div>
                
                <h3 className="text-xl font-extrabold mb-3 flex items-center gap-2">
                    <span className="text-2xl">{currentStep?.icon}</span>
                    {currentStep?.label}
                </h3>
                
                <p className="text-sm text-gray-300 leading-relaxed font-medium mb-6 min-h-[40px]">
                    {currentStep?.detail}
                </p>

                {/* Progress Bar */}
                <div className="flex gap-1.5 mb-6">
                    {steps.map((_, i) => (
                        <div 
                            key={i} 
                            className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${i === step ? 'bg-emerald-400 w-4' : i < step ? 'bg-emerald-600/50' : 'bg-white/10'}`}
                        />
                    ))}
                </div>

                {/* Footer Actions */}
                <div className="flex items-center justify-between gap-3">
                    <button 
                        disabled={step === 0}
                        onClick={() => setStep(s => s - 1)}
                        className="flex-1 py-2.5 rounded-xl border border-white/10 text-xs font-bold hover:bg-white/5 transition disabled:opacity-30 flex items-center justify-center gap-1"
                    >
                        <ChevronLeft size={14} /> Prev
                    </button>
                    <button 
                        onClick={() => {
                            if (step === steps.length - 1) setIsOpen(false);
                            else setStep(s => s + 1);
                        }}
                        className="flex-[2] py-2.5 rounded-xl bg-[var(--transit-blue-mid)] text-white text-xs font-bold shadow-lg shadow-blue-500/20 hover:bg-[var(--transit-blue)] transition flex items-center justify-center gap-1"
                    >
                        {step === steps.length - 1 ? 'Finish' : 'Next'} <ChevronRight size={14} />
                    </button>
                </div>
            </div>
        </div>
    );
}
