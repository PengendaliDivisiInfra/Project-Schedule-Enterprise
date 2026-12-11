import { useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useProjectStore } from '../store/useProjectStore';

export function useRealtimeWBS(projectId) {
  const { updateTaskInStore, removeTaskFromStore, addTaskToStore } = useProjectStore();

  useEffect(() => {
    if (!projectId) return;
    if (typeof window !== 'undefined' && !navigator.onLine) return;

    const channel = supabase
      .channel(`wbs-changes-${projectId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wbs_tasks', filter: `project_id=eq.${projectId}` },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new?.id) {
            addTaskToStore(payload.new);
          } else if (payload.eventType === 'UPDATE' && payload.new?.id) {
            updateTaskInStore(payload.new);
          } else if (payload.eventType === 'DELETE' && payload.old?.id) {
            removeTaskFromStore(payload.old.id);
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [projectId, updateTaskInStore, removeTaskFromStore, addTaskToStore]);
}