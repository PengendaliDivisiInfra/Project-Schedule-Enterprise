'use client';
import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import Header from './Header';
import BottomNav from './BottomNav';
import CommandPalette from './CommandPalette';
import TopLoader from './TopLoader';
import { supabase } from '../lib/supabase';
import { useProject } from '../context/ProjectContext';

export default function ClientLayout({ children }) {
  const pathname = usePathname();
  const isStandalonePage =
    pathname === '/login' ||
    pathname === '/offline' ||
    pathname?.startsWith('/auth');

  const { activeProjectId } = useProject();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Tutup drawer mobile otomatis saat berpindah halaman
  useEffect(() => {
    setIsMobileSidebarOpen(false);
  }, [pathname]);

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsMobileSidebarOpen((open) => !open);
    } else {
      setIsSidebarCollapsed((collapsed) => !collapsed);
    }
  };
  const [currentUser, setCurrentUser] = useState(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState([]);

  useEffect(() => {
    if (isStandalonePage) return;
    let active = true;

    const fetchAuthenticatedProfile = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || !active) return;

        const { data: profile } = await supabase
          .from('profiles')
          .select('id, full_name, email, role, global_role')
          .eq('id', user.id)
          .maybeSingle();

        if (!active) return;
        const fallbackName =
          profile?.full_name ||
          user.user_metadata?.full_name ||
          (user.email ? user.email.split('@')[0] : 'Pengguna');

        setCurrentUser({
          id: user.id,
          email: profile?.email || user.email || '',
          full_name: fallbackName,
          role: profile?.role || 'User',
          global_role: profile?.global_role || profile?.role || 'User',
        });
      } catch {
        // Mode offline: biarkan state aman tanpa crash
      }
    };

    fetchAuthenticatedProfile();

    const { data: authSub } = supabase.auth.onAuthStateChange(() => {
      fetchAuthenticatedProfile();
    });

    const down = (e) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setIsSearchOpen((open) => !open);
      }
    };
    document.addEventListener('keydown', down);

    return () => {
      active = false;
      document.removeEventListener('keydown', down);
      authSub?.subscription?.unsubscribe();
    };
  }, [isStandalonePage]);

  useEffect(() => {
    if (isStandalonePage || !currentUser?.id) return;

    const channel = supabase.channel('room:app', {
      config: { presence: { key: currentUser.id } },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const users = Object.values(state).flat();
        setOnlineUsers(users);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            id: currentUser.id,
            full_name: currentUser.full_name,
            role: currentUser.global_role || currentUser.role,
          });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isStandalonePage, currentUser?.id, currentUser?.full_name, currentUser?.global_role, currentUser?.role]);

  if (isStandalonePage) {
    return (
      <div className="min-h-screen w-full font-sans">
        <TopLoader />
        {children}
      </div>
    );
  }

  return (
    <div className="flex h-screen executive-canvas overflow-hidden font-sans">
      <TopLoader />

      {isMobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/65 backdrop-blur-sm md:hidden print:hidden animate-in fade-in duration-200"
          onClick={() => setIsMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar
        activeProjectId={activeProjectId}
        isCollapsed={isSidebarCollapsed}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        toggleSidebar={handleToggleSidebar}
        currentUser={currentUser}
      />

      <div
        className={`flex flex-col flex-1 min-w-0 transition-all duration-300 ease-in-out ml-0 print:ml-0 ${
          isSidebarCollapsed ? 'md:ml-20' : 'md:ml-64'
        }`}
      >
        <Header
          toggleSidebar={handleToggleSidebar}
          currentUser={currentUser}
          openSearch={() => setIsSearchOpen(true)}
          onlineUsers={onlineUsers}
        />
        <main className="flex-1 overflow-auto executive-canvas px-3 py-3 sm:p-4 md:p-6 pb-28 md:pb-6 print:p-0 print:bg-white">
          {children}
        </main>
      </div>

      <BottomNav />

      <CommandPalette
        isOpen={isSearchOpen}
        setIsOpen={setIsSearchOpen}
        currentUser={currentUser}
        activeProjectId={activeProjectId}
      />
    </div>
  );
}