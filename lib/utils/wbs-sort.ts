// lib/utils/wbs-sort.ts

export function normalizeWbsCode(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/\.+/g, '.')
    .replace(/^\.|\.$/g, '');
}

/**
 * Pembanding kode WBS hierarkis per segmen angka (bebas bug locale `.` desimal).
 * Contoh urutan valid: 1 < 1.1 < 1.2 < 1.6 < 1.10 < 2 < 2.0 < 2.1 < 2.5 < 10 < 99.1
 */
export function compareWbsCodes(aRaw: unknown, bRaw: unknown): number {
  const aStr = normalizeWbsCode(aRaw);
  const bStr = normalizeWbsCode(bRaw);
  if (aStr === bStr) return 0;
  if (!aStr) return 1;
  if (!bStr) return -1;

  const aParts = aStr.split('.');
  const bParts = bStr.split('.');
  const maxLen = Math.max(aParts.length, bParts.length);

  for (let i = 0; i < maxLen; i++) {
    const ap = aParts[i];
    const bp = bParts[i];
    if (ap === undefined) return -1;
    if (bp === undefined) return 1;

    const aIsNum = /^\d+$/.test(ap);
    const bIsNum = /^\d+$/.test(bp);

    if (aIsNum && bIsNum) {
      const diff = Number(ap) - Number(bp);
      if (diff !== 0) return diff;
    } else {
      const cmp = ap.localeCompare(bp, undefined, { numeric: true, sensitivity: 'base' });
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

export function sortTasksByWbs<T extends { wbs_code?: string | null }>(list: T[]): T[] {
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => compareWbsCodes(a?.wbs_code, b?.wbs_code));
}

export interface WbsHierarchyResolution {
  normalizedCode: string;
  indentLevel: number;
  parentCode: string | null;
  parentTask: any | null;
  parentId: string | null;
}

/**
 * Menentukan indent_level dan parent_id otomatis berdasarkan kode WBS.
 * Misal: '2.5' -> indentLevel=1, parentCode='2'; '2.5.1' -> indentLevel=2, parentCode='2.5'.
 */
export function resolveWbsHierarchy(
  wbsCode: string,
  allTasks: any[] = [],
  excludeTaskId?: string | null
): WbsHierarchyResolution {
  const normalizedCode = normalizeWbsCode(wbsCode);
  if (!normalizedCode) {
    return {
      normalizedCode: '',
      indentLevel: 0,
      parentCode: null,
      parentTask: null,
      parentId: null,
    };
  }

  const segments = normalizedCode.split('.');
  const indentLevel = Math.max(0, segments.length - 1);
  const parentCode = segments.length > 1 ? segments.slice(0, -1).join('.') : null;

  const parentTask = parentCode
    ? (Array.isArray(allTasks) ? allTasks : []).find(
        (t) =>
          t &&
          (!excludeTaskId || t.id !== excludeTaskId) &&
          normalizeWbsCode(t.wbs_code) === parentCode
      ) || null
    : null;

  return {
    normalizedCode,
    indentLevel,
    parentCode,
    parentTask,
    parentId: parentTask?.id || null,
  };
}

/**
 * Menulis ulang referensi predecessor pada task lain ketika kode WBS sebuah task diubah.
 * Pencocokan token eksak sehingga mengubah '2.1' -> '2.0' tidak mengganggu '2.10' atau '12.1'.
 */
export function rewritePredecessorsForWbsRename<T extends { id?: string; predecessors?: string | null }>(
  tasks: T[],
  oldCodeRaw: string,
  newCodeRaw: string
): { updatedTasks: T[]; affectedTasks: Array<{ id: string; predecessors: string }> } {
  const oldCode = normalizeWbsCode(oldCodeRaw);
  const newCode = normalizeWbsCode(newCodeRaw);
  if (!Array.isArray(tasks) || !oldCode || !newCode || oldCode === newCode) {
    return { updatedTasks: Array.isArray(tasks) ? tasks : [], affectedTasks: [] };
  }

  const affectedTasks: Array<{ id: string; predecessors: string }> = [];

  const updatedTasks = tasks.map((task) => {
    if (!task?.predecessors || !String(task.predecessors).trim()) return task;

    let changed = false;
    const nextTokens = String(task.predecessors)
      .split(',')
      .map((tok) => {
        const trimmed = tok.trim();
        const m = trimmed.match(/^([0-9.]+)(FS|SS|FF|SF)?([+-]\d+)?d?$/i);
        if (!m) return trimmed;
        if (normalizeWbsCode(m[1]) === oldCode) {
          changed = true;
          const relType = (m[2] || '').toUpperCase();
          const lagPart = m[3] || '';
          return `${newCode}${relType}${lagPart}`;
        }
        return trimmed;
      })
      .filter(Boolean);

    if (!changed) return task;
    const nextPredStr = nextTokens.join(', ');
    if (task.id) {
      affectedTasks.push({ id: String(task.id), predecessors: nextPredStr });
    }
    return { ...task, predecessors: nextPredStr };
  });

  return { updatedTasks, affectedTasks };
}

/**
 * Menghasilkan saran kode WBS berikutnya yang belum terpakai.
 */
export function suggestNextWbsCode(allTasks: any[] = [], parentCode?: string | null): string {
  const safe = Array.isArray(allTasks) ? allTasks : [];
  const used = new Set(safe.map((t) => normalizeWbsCode(t?.wbs_code)).filter(Boolean));
  const cleanParent = normalizeWbsCode(parentCode);

  if (cleanParent) {
    const prefix = `${cleanParent}.`;
    let maxChild = 0;
    safe.forEach((t) => {
      const code = normalizeWbsCode(t?.wbs_code);
      if (code.startsWith(prefix)) {
        const rest = code.slice(prefix.length);
        if (/^\d+$/.test(rest)) {
          maxChild = Math.max(maxChild, Number(rest));
        }
      }
    });
    let candidate = maxChild + 1;
    while (used.has(`${cleanParent}.${candidate}`)) candidate++;
    return `${cleanParent}.${candidate}`;
  }

  // Cari grup induk terakhir (bukan 99) lalu sarankan anak berikutnya
  let maxRoot = 0;
  safe.forEach((t) => {
    const code = normalizeWbsCode(t?.wbs_code);
    const first = code.split('.')[0];
    if (/^\d+$/.test(first) && Number(first) < 90) {
      maxRoot = Math.max(maxRoot, Number(first));
    }
  });
  const baseRoot = maxRoot > 0 ? String(maxRoot) : '1';
  return suggestNextWbsCode(safe, baseRoot);
}
