import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || (typeof window !== 'undefined' ? `${window.location.origin}/supabase` : 'http://localhost:5173/supabase');
const supabaseKey = import.meta.env.VITE_SUPABASE_KEY;

if (!supabaseKey) {
  console.warn('Warning: VITE_SUPABASE_KEY not set. Please configure your .env.local file.');
}

export const supabase = createClient(supabaseUrl, supabaseKey);
