import { useState, useEffect } from 'react';
import { supabase } from '../../supabase';
import { ShieldCheck, CheckCircle, XCircle, Clock } from 'lucide-react';
import { toast } from 'react-toastify';

export default function RoleRequestsManager() {
    const [requests, setRequests] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetchRequests();

        const sub = supabase.channel('role_requests_admin')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'role_requests' }, () => fetchRequests())
            .subscribe();

        return () => supabase.removeChannel(sub);
    }, []);

    const fetchRequests = async () => {
        setLoading(true);
        // Fetch pending requests first, with user details
        const { data, error } = await supabase
            .from('role_requests')
            .select(`
                *,
                profiles:user_id(full_name, email)
            `)
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Error fetching role requests:', error);
            toast.error('Failed to load role requests');
        } else {
            setRequests(data || []);
        }
        setLoading(false);
    };

    const handleAction = async (requestId, userId, requestedRole, action) => {
        try {
            // Update request status
            const { error: reqError } = await supabase
                .from('role_requests')
                .update({
                    status: action,
                    reviewed_by: (await supabase.auth.getUser()).data.user.id
                })
                .eq('request_id', requestId);

            if (reqError) throw reqError;

            // If approved, update user's profile role
            if (action === 'approved') {
                const { error: profileError } = await supabase
                    .from('profiles')
                    .update({ role: requestedRole })
                    .eq('id', userId);

                if (profileError) throw profileError;
            }

            toast.success(`Request ${action} successfully`);
            fetchRequests();
        } catch (e) {
            console.error(e);
            toast.error(`Failed to complete action: ${e.message}`);
        }
    };

    if (loading && requests.length === 0) {
        return <div className="p-8 text-center text-muted">Loading requests...</div>;
    }

    const pendingRequests = requests.filter(r => r.status === 'pending');
    const pastRequests = requests.filter(r => r.status !== 'pending').slice(0, 10);

    return (
        <div className="glass-panel p-6 animate-fade-in">
            <div className="flex justify-between items-center mb-6 border-b border-[var(--glass-border)] pb-4">
                <div>
                    <h3 className="font-bold text-2xl flex items-center gap-3">
                        <ShieldCheck className="text-[var(--accent-primary)]" /> Role Access Requests
                    </h3>
                    <p className="text-muted text-sm mt-1">Review and approve applications for Driver and Conductor roles.</p>
                </div>
            </div>

            <div className="flex flex-col gap-6">
                <div>
                    <h4 className="font-bold mb-4 flex items-center gap-2">
                        <span className="bg-yellow-500 text-black px-2 py-0.5 rounded text-xs">{pendingRequests.length}</span>
                        Pending Approvals
                    </h4>

                    {pendingRequests.length === 0 ? (
                        <div className="text-center py-8 text-muted italic bg-black bg-opacity-20 rounded-lg border border-dashed border-[var(--glass-border)]">
                            No pending role requests currently.
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {pendingRequests.map(req => (
                                <div key={req.request_id} className="glass-card p-5 border-l-4 border-l-yellow-400">
                                    <div className="flex justify-between items-start mb-4">
                                        <div>
                                            <h5 className="font-bold text-lg">{req.profiles?.full_name || 'Unknown User'}</h5>
                                            <p className="text-sm text-muted">{req.profiles?.email}</p>
                                        </div>
                                        <div className="bg-[var(--accent-primary)] bg-opacity-20 text-[var(--accent-primary)] px-3 py-1 rounded text-xs font-bold uppercase tracking-wider">
                                            {req.requested_role}
                                        </div>
                                    </div>

                                    <div className="text-xs text-muted mb-4 flex items-center gap-1">
                                        <Clock size={12} /> Applied: {new Date(req.created_at).toLocaleString()}
                                    </div>

                                    <div className="flex gap-2">
                                        <button
                                            className="btn btn-success flex-1 justify-center py-2"
                                            onClick={() => handleAction(req.request_id, req.user_id, req.requested_role, 'approved')}
                                        >
                                            <CheckCircle size={16} className="mr-1" /> Approve
                                        </button>
                                        <button
                                            className="btn border border-[var(--accent-danger)] text-[var(--accent-danger)] hover:bg-[var(--accent-danger)] hover:text-white flex-1 justify-center py-2 transition"
                                            onClick={() => handleAction(req.request_id, req.user_id, req.requested_role, 'rejected')}
                                        >
                                            <XCircle size={16} className="mr-1" /> Reject
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="mt-6">
                    <h4 className="font-bold mb-4 text-muted">Recent Activity</h4>
                    <div className="bg-black bg-opacity-30 rounded-lg p-1">
                        {pastRequests.length === 0 ? (
                            <p className="text-muted text-sm p-4 text-center">No recent request activity.</p>
                        ) : (
                            pastRequests.map(req => (
                                <div key={req.request_id} className="flex justify-between items-center py-3 px-4 border-b border-[var(--glass-border)] last:border-0 hover:bg-[rgba(255,255,255,0.02)]">
                                    <div className="flex items-center gap-3">
                                        {req.status === 'approved' ? (
                                            <CheckCircle size={18} className="text-[var(--accent-success)]" />
                                        ) : (
                                            <XCircle size={18} className="text-[var(--accent-danger)]" />
                                        )}
                                        <div>
                                            <p className="font-medium text-sm">{req.profiles?.full_name}</p>
                                            <p className="text-xs text-muted font-mono">{req.requested_role.toUpperCase()}</p>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <span className={`text-xs px-2 py-1 rounded ${req.status === 'approved' ? 'bg-green-400 bg-opacity-10 text-green-400' : 'bg-red-400 bg-opacity-10 text-red-400'}`}>
                                            {req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                                        </span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
