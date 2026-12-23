import React, { useState, useEffect } from 'react';
import { SiteMeasurementSession } from './types/rmc';
import { INITIAL_MEASUREMENT_SESSION } from './data/mockData';
import { Sidebar, normalizeSiteKey } from './components/construction/Sidebar';
import { Login } from './components/pages/Login';
import { SiteSelectionPage } from './components/pages/SiteSelectionPage';
import { SessionUser } from './utils/accessControl';
import { cloudStorage } from './services/cloudStorage';
import { supabase } from './lib/supabase';

export default function App() {
  // 1. User authentication state
  const [user, setUser] = useState<SessionUser | null>(() => {
    try {
      const savedUser = sessionStorage.getItem('concrete360_user') || localStorage.getItem('concrete360_user');
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  // 2. Active site selection (Strictly null on fresh login until chosen)
  const [selectedSite, setSelectedSite] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('concrete360_selected_site') || null;
    } catch {
      return null;
    }
  });

  const [measurementSession, setMeasurementSession] = useState<SiteMeasurementSession>(() => {
    try {
      const saved = localStorage.getItem('concrete360_measurement');
      return saved ? JSON.parse(saved) : INITIAL_MEASUREMENT_SESSION;
    } catch {
      return INITIAL_MEASUREMENT_SESSION;
    }
  });

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('concrete360_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const themeClass = theme === 'light' ? 'theme-light' : 'theme-dark';

  useEffect(() => {
    void cloudStorage.init();

    if (supabase) {
      void supabase.auth.getSession().then(({ data }) => {
        if (data.session?.user && !user) {
          const email = data.session.user.email || '';
          const metaUsername = data.session.user.user_metadata?.username;
          const metaRole = data.session.user.user_metadata?.role || 'SUPER_ADMIN';

          const sessionUser: SessionUser = {
            username: metaUsername || email.split('@')[0] || 'admin',
            role: metaRole,
            name: metaUsername || email,
            pageAccess: null
          };
          setUser(sessionUser);
          sessionStorage.setItem('concrete360_user', JSON.stringify(sessionUser));
        }
      });
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('concrete360_theme', theme);
      document.documentElement.dataset.theme = theme;
      document.querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', theme === 'light' ? '#F5F7FA' : '#0B0F19');
    } catch {}
  }, [theme]);

  // Persist session user
  useEffect(() => {
    try {
      if (user) {
        sessionStorage.setItem('concrete360_user', JSON.stringify(user));
      } else {
        sessionStorage.removeItem('concrete360_user');
      }
    } catch {}
  }, [user]);

  // Persist selected site & synchronize active site metadata across all modules
  useEffect(() => {
    try {
      if (selectedSite) {
        const cleanKey = normalizeSiteKey(selectedSite);
        sessionStorage.setItem('concrete360_selected_site', cleanKey);
        localStorage.setItem('concrete360_selected_site', cleanKey);

        // Ensure `concrete360_active_site` is populated from registered ongoing sites
        const ongoingRaw = localStorage.getItem('concrete360_ongoing_sites') || localStorage.getItem('concrete360_sites');
        const phoneRegRaw = localStorage.getItem('concrete360_site_phone_registry');
        const phoneMap = phoneRegRaw ? JSON.parse(phoneRegRaw) : {};

        if (ongoingRaw) {
          const list = JSON.parse(ongoingRaw);
          if (Array.isArray(list)) {
            const matched = list.find((s: any) => normalizeSiteKey(s.name || s.siteName || s.id) === cleanKey);
            if (matched) {
              const resolvedPhone = matched.phone || matched.phoneNumber || phoneMap[cleanKey] || '';
              localStorage.setItem('concrete360_active_site', JSON.stringify({
                ...matched,
                name: cleanKey,
                phone: resolvedPhone,
                phoneNumber: resolvedPhone
              }));
            }
          }
        }
      } else {
        sessionStorage.removeItem('concrete360_selected_site');
        localStorage.removeItem('concrete360_active_site');
        localStorage.removeItem('concrete360_selected_site');
      }
    } catch {}
  }, [selectedSite]);

  // Listen to site switch events from OngoingSiteTransfer or header
  useEffect(() => {
    const handleSiteSwitch = (e: any) => {
      if (typeof e?.detail === 'string' && e.detail.trim().length > 0) {
        setSelectedSite(normalizeSiteKey(e.detail));
      } else if (e?.detail === null || e?.detail === '') {
        setSelectedSite(null);
        sessionStorage.removeItem('concrete360_selected_site');
        localStorage.removeItem('concrete360_active_site');
        localStorage.removeItem('concrete360_selected_site');
      }
    };

    window.addEventListener('concrete360_site_switched', handleSiteSwitch);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSiteSwitch);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('concrete360_measurement', JSON.stringify(measurementSession));
      window.dispatchEvent(new CustomEvent('concrete360_measurement_updated', { detail: measurementSession }));
    } catch {}
  }, [measurementSession]);

  const handleSwitchSite = () => {
    sessionStorage.removeItem('concrete360_selected_site');
    localStorage.removeItem('concrete360_active_site');
    localStorage.removeItem('concrete360_selected_site');
    setSelectedSite(null);
  };

  const handleLogout = () => {
    sessionStorage.removeItem('concrete360_user');
    sessionStorage.removeItem('concrete360_selected_site');
    sessionStorage.removeItem('concrete360_active_tab');
    localStorage.removeItem('concrete360_active_site');
    localStorage.removeItem('concrete360_selected_site');
    localStorage.removeItem('concrete360_active_tab');
    if (supabase) {
      void supabase.auth.signOut();
    }
    setUser(null);
    setSelectedSite(null);
  };

  // 0. Public shareable cube testing video player route (no login required)
  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const pathname = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
  const rawPublicVideo =
    searchParams?.get('cubeVideo') ||
    (pathname.includes('cube-video') ? searchParams?.get('src') : null) ||
    '';
  const publicVideoSrc = /^https?:\/\//i.test(rawPublicVideo.trim()) ? rawPublicVideo.trim() : '';

  if (publicVideoSrc) {
    const vTitle = (searchParams?.get('title') || 'Concrete Cube Testing Video').trim();
    const vSite = (searchParams?.get('site') || '').trim();
    const vGrade = (searchParams?.get('grade') || '').trim();
    const vDate = (searchParams?.get('date') || '').trim();
    return (
      <div className="min-h-screen bg-[#070d1a] text-slate-100 flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-4xl bg-[#0b1322] border border-[#1e2d46] rounded-3xl overflow-hidden shadow-2xl">
          <div className="px-6 py-4 bg-[#08101f] border-b border-[#1e2d46] flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                Concrete 360 • QC Lab Video
              </span>
              <h1 className="text-lg font-black text-white mt-1">{vTitle}</h1>
              {(vSite || vGrade || vDate) && (
                <p className="text-xs text-slate-400">
                  {[vSite && `Site: ${vSite}`, vGrade && `Grade: ${vGrade}`, vDate && `Date: ${vDate}`]
                    .filter(Boolean)
                    .join(' • ')}
                </p>
              )}
            </div>
            <a
              href={publicVideoSrc}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition"
            >
              Open / Download Video
            </a>
          </div>
          <div className="p-4 bg-black">
            <video
              src={publicVideoSrc}
              controls
              playsInline
              preload="metadata"
              className="w-full max-h-[72vh] rounded-2xl bg-black"
            />
          </div>
          <div className="px-6 py-3 border-t border-[#1e2d46] text-[11px] text-slate-400 break-all">
            Source URL:{' '}
            <a
              href={publicVideoSrc}
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-300 underline"
            >
              {publicVideoSrc}
            </a>
          </div>
        </div>
      </div>
    );
  }

  // 1. Not logged in -> Show Login
  if (!user) {
    return (
      <div className={`app-theme ${themeClass}`}>
        <Login
          onLoginSuccess={(loggedInUser) => {
            try {
              sessionStorage.setItem('concrete360_user', JSON.stringify(loggedInUser));
              sessionStorage.removeItem('concrete360_selected_site');
              localStorage.removeItem('concrete360_active_site');
              localStorage.removeItem('concrete360_selected_site');
            } catch {}
            setUser(loggedInUser);
            setSelectedSite(null);
          }}
          theme={theme}
          onToggleTheme={() => setTheme((current) => (current === 'light' ? 'dark' : 'light'))}
        />
      </div>
    );
  }

  // 2. Logged in, site not chosen -> Show Site Selection
  if (!selectedSite) {
    return (
      <div className={`app-theme ${themeClass}`}>
        <SiteSelectionPage
          projectType="ALL"
          onSelectSite={(siteName) => {
            const cleanKey = normalizeSiteKey(siteName);
            sessionStorage.setItem('concrete360_selected_site', cleanKey);
            localStorage.setItem('concrete360_selected_site', cleanKey);
            setSelectedSite(cleanKey);
          }}
          theme={theme}
          onToggleTheme={() => setTheme((current) => (current === 'light' ? 'dark' : 'light'))}
        />
      </div>
    );
  }

  // 3. User logged in & site explicitly selected -> Open Workspace
  return (
    <div className={`app-theme ${themeClass} relative min-h-screen font-sans`}>
      <Sidebar
        measurementSession={measurementSession}
        onUpdateMeasurementSession={setMeasurementSession}
        user={user}
        onLogout={handleLogout}
        onSwitchSite={handleSwitchSite}
        theme={theme}
        onToggleTheme={() => setTheme((current) => (current === 'light' ? 'dark' : 'light'))}
      />
    </div>
  );
}
