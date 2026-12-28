import { createClient } from '@supabase/supabase-js';

// This app talks to YOUR Supabase project. Other than this you own everything
// else: the code lives in your repo and runs on your host. Fill in the
// publishable (anon) key and URL — the secret key never goes into the app.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseKey);

export async function currentUser() {
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}