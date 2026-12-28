import { Link, NavLink, useNavigate, Outlet } from 'react-router-dom';
import { Rocket, Moon, Sun, LogOut, Menu } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';

export function Logo() {
  const { config } = useAuth();
  return (
    <Link to="/" className="flex items-center gap-2 font-semibold">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
        <Rocket className="h-5 w-5" />
      </span>
      <span className="text-lg">{config?.appName ?? 'Ship It'}</span>
    </Link>
  );
}

export function Layout() {
  const { user, loading, logout, config } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const nav = (cls: string) => (
    <>
      <NavLink to="/pricing" className={({ isActive }) => `${cls} ${isActive ? 'font-semibold' : ''}`}>
        Pricing
      </NavLink>
      {user && (
        <>
          <NavLink to="/connections" className={({ isActive }) => `${cls} ${isActive ? 'font-semibold' : ''}`}>
            Connections
          </NavLink>
          <NavLink to="/projects" className={({ isActive }) => `${cls} ${isActive ? 'font-semibold' : ''}`}>
            Projects
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => `${cls} ${isActive ? 'font-semibold' : ''}`}>
            Settings
          </NavLink>
        </>
      )}
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Logo />
          <nav className="hidden items-center gap-6 text-sm text-slate-600 dark:text-slate-300 md:flex">
            {nav('hover:text-slate-900 dark:hover:text-white')}
          </nav>
          <div className="flex items-center gap-2">
            <button
              onClick={toggle}
              aria-label="Toggle theme"
              className="btn-secondary !p-2"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            {!loading &&
              (user ? (
                <button
                  onClick={async () => {
                    await logout();
                    navigate('/');
                  }}
                  className="btn-secondary"
                  title={`Signed in as ${user.email || user.name}`}
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              ) : (
                <Link to="/signin" className="btn-primary">
                  Sign in
                </Link>
              ))}
            <button className="btn-secondary !p-2 md:hidden" onClick={() => setOpen((o) => !o)} aria-label="Menu">
              <Menu className="h-4 w-4" />
            </button>
          </div>
        </div>
        {open && (
          <nav className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3 text-sm md:hidden dark:border-slate-800">
            {nav('')}
          </nav>
        )}
      </header>
      <main className="flex-1"><Outlet /></main>
      <footer className="border-t border-slate-200 py-6 text-center text-xs text-slate-400 dark:border-slate-800">
        {config?.appName ?? 'Ship It'} — your apps run on your own infrastructure.
      </footer>
    </div>
  );
}
