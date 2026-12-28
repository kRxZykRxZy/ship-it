import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { supabase, currentUser } from './supabaseClient';

function App() {
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    currentUser().then(setUser);
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  if (!user) return <Login />;
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <h1>You are signed in</h1>
      <p>Email: {user.email}</p>
      <p>Push {`{ your feature }`} here — this is your app. Change anything.</p>
      <button onClick={() => supabase.auth.signOut()}>Sign out</button>
    </main>
  );
}

function Login() {
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  async function send() {
    setSending(true);
    await supabase.auth.signInWithOtp({ email });
    setSending(false);
    setSent(true);
  }

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24, maxWidth: 400 }}>
      <h1>Sign in</h1>
      {sent && <p>Check your email for a magic link.</p>}
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        style={{ padding: 8, marginRight: 8 }}
      />
      <button disabled={sending} onClick={send}>
        {sending ? 'Sending…' : 'Email me a link'}
      </button>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);