'use client';
import { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { supabase } from '../lib/supabase';

const ProjectContext = createContext({
  activeProjectId: null,
  activeProject: null,
  userRole: null,
  projects: [],
  selectProject: () => {},
});

export function ProjectProvider({ children }) {
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [projects, setProjects] = useState([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let active = true;

    const savedProject = localStorage.getItem('activeProjectId');
    const savedRole = localStorage.getItem('userRole');
    const cachedProjects = localStorage.getItem('cachedProjects');

    if (savedProject) setActiveProjectId(savedProject);
    if (savedRole) setUserRole(savedRole);
    if (cachedProjects) {
      try {
        const parsedProjects = JSON.parse(cachedProjects);
        if (Array.isArray(parsedProjects)) {
          setProjects(parsedProjects);
        }
      } catch (e) {}
    }

    setIsLoaded(true);

    const fetchUserProjects = async () => {
      if (typeof window === 'undefined' || !navigator.onLine) return;
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || !active) return;

        let res = await supabase
          .from('project_members')
          .select(
            'role, projects(id, name, company_name, contractor_name, logo_url, location, contract_number, budget_hard_stop, ring_fenced_cashflow)'
          )
          .eq('user_id', user.id);

        if (res.error) {
          res = await supabase
            .from('project_members')
            .select('role, projects(id, name, company_name, logo_url)')
            .eq('user_id', user.id);
        }

        const data = res.data;
        if (!active || !data) return;

        const projectMap = new Map();
        data
          .filter((i) => i.projects && i.projects.id)
          .forEach((i) => {
            if (!projectMap.has(i.projects.id)) {
              projectMap.set(i.projects.id, {
                id: i.projects.id,
                name: i.projects.name,
                company_name: i.projects.company_name || i.projects.contractor_name || '',
                logo_url: i.projects.logo_url || '',
                location: i.projects.location || '',
                contract_number: i.projects.contract_number || '',
                budget_hard_stop: i.projects.budget_hard_stop,
                ring_fenced_cashflow: i.projects.ring_fenced_cashflow,
                role: i.role,
              });
            }
          });

        const formatted = Array.from(projectMap.values());
        setProjects(formatted);
        localStorage.setItem('cachedProjects', JSON.stringify(formatted));

        const currentSaved = localStorage.getItem('activeProjectId');
        const matched = formatted.find((p) => p.id === currentSaved);
        if (!matched && formatted.length > 0) {
          const firstProj = formatted[0];
          setActiveProjectId(firstProj.id);
          setUserRole(firstProj.role);
          localStorage.setItem('activeProjectId', firstProj.id);
          localStorage.setItem('userRole', firstProj.role);
        } else if (matched && matched.role !== localStorage.getItem('userRole')) {
          setUserRole(matched.role);
          localStorage.setItem('userRole', matched.role);
        }
      } catch (err) {
        console.error('Gagal memuat daftar proyek pengguna:', err);
      }
    };

    fetchUserProjects();

    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        fetchUserProjects();
      } else if (event === 'SIGNED_OUT') {
        setProjects([]);
        setActiveProjectId(null);
        setUserRole(null);
        localStorage.removeItem('cachedProjects');
        localStorage.removeItem('activeProjectId');
        localStorage.removeItem('userRole');
      }
    });

    return () => {
      active = false;
      authSub?.subscription?.unsubscribe();
    };
  }, []);

  const selectProject = (id, role) => {
    setActiveProjectId(id);
    setUserRole(role);
    localStorage.setItem('activeProjectId', id);
    localStorage.setItem('userRole', role);
  };

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );

  return (
    <ProjectContext.Provider value={{ activeProjectId, activeProject, userRole, projects, selectProject }}>
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject() {
  return useContext(ProjectContext);
}
