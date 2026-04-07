import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { ToastContainer } from 'react-toastify';
import Auth from './components/Auth';
import PassengerDashboard from './components/PassengerDashboard';
import DriverDashboard from './components/DriverDashboard';
import ConductorDashboard from './components/ConductorDashboard';
import AdminDashboard from './components/AdminDashboard';
import TopNav from './components/TopNav';
import ProfileSetup from './components/ProfileSetup';
import DemoWalkthrough from './components/DemoWalkthrough';
import { DEMO_MODE } from './app.config';
import './index.css';

function App() {
  const [session, setSession] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) fetchUserProfile(session.user.id);
      else setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) {
        fetchUserProfile(session.user.id);
      } else {
        setUserProfile(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const fetchUserProfile = async (userId) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('role, full_name')
        .eq('id', userId)
        .maybeSingle(); // maybeSingle doesn't throw on empty

      if (error) {
        console.error('Error fetching user profile:', error);
        setLoading(false);
        return;
      }

      if (!data) {
        console.log('No profile found for user:', userId, '. Creating default passenger profile...');
        // Create initial profile if missing
        const { data: newProfile, error: createError } = await supabase
          .from('profiles')
          .insert([{ id: userId, role: 'passenger' }])
          .select()
          .single();
        
        if (createError) {
          console.error('FAILED TO CREATE PROFILE:', createError);
          // If insert fails due to RLS or other reason, we still need to stop loading
        } else {
          setUserProfile(newProfile);
        }
      } else {
        setUserProfile(data);
      }
    } catch (error) {
      console.error('Catch block in fetchUserProfile:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="loader-container">
        <div style={{ fontSize: 48, marginBottom: 8 }}>🚌</div>
        <div className="bus-loader">
          <div className="bus-loader-road" />
        </div>
        <p style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Loading Transit System...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <Auth />
        <ToastContainer theme="light" position="bottom-center" />
      </>
    );
  }

  const renderDashboard = () => {
    if (userProfile && !userProfile.full_name && userProfile.role !== 'admin') {
      return (
        <ProfileSetup
          user={session.user}
          onComplete={(name) => setUserProfile({ ...userProfile, full_name: name })}
        />
      );
    }

    switch (userProfile?.role) {
      case 'passenger': return <PassengerDashboard user={session.user} />;
      case 'driver': return <DriverDashboard user={session.user} />;
      case 'conductor': return <ConductorDashboard user={session.user} />;
      case 'admin': return <AdminDashboard user={session.user} />;
      default: return (
        <div className="loader-container">
          <p>Please wait, setting up your transit profile...</p>
        </div>
      );
    }
  };

  return (
    <div className="app-container">
      <TopNav user={session.user} role={userProfile?.role} />
      <main className="main-content animate-fade-in">
        {renderDashboard()}
      </main>
      <ToastContainer theme="light" position="bottom-center" />
      {/* Floating demo guide — only visible in DEMO_MODE */}
      {DEMO_MODE && <DemoWalkthrough />}
    </div>
  );
}

export default App;
