import {
  normalizeWbsCode,
  compareWbsCodes,
  sortTasksByWbs,
  resolveWbsHierarchy,
  rewritePredecessorsForWbsRename,
  suggestNextWbsCode,
} from '@/lib/utils/wbs-sort';

describe('WBS Code Edit, Hierarchical Auto-Reorder & Predecessor Cascade', () => {
  test('1. compareWbsCodes & sortTasksByWbs mengurutkan segmen angka hierarkis dengan presisi (1.2 < 1.6 < 1.10 < 2 < 2.1 < 99.1)', () => {
    const unordered = [
      { id: 'a', wbs_code: '99.1' },
      { id: 'b', wbs_code: '2.1' },
      { id: 'c', wbs_code: '1.10' },
      { id: 'd', wbs_code: '1.2' },
      { id: 'e', wbs_code: '2' },
      { id: 'f', wbs_code: '1.6' },
      { id: 'g', wbs_code: '2.0' },
      { id: 'h', wbs_code: '1' },
    ];

    const sorted = sortTasksByWbs(unordered).map((t) => t.wbs_code);
    expect(sorted).toEqual(['1', '1.2', '1.6', '1.10', '2', '2.0', '2.1', '99.1']);
    expect(compareWbsCodes('1.2', '1.10')).toBeLessThan(0);
    expect(normalizeWbsCode(' 2..5 ')).toBe('2.5');
  });

  test('2. Mengubah WBS 99.1 -> 2.5 otomatis menautkan ke Induk WBS 2 (indent_level=1) & memindahkan posisi tepat setelah 2.4', () => {
    const tasks = [
      { id: 'p2', wbs_code: '2', name: 'Pekerjaan Borpile', summary: 'Yes' },
      { id: 't24', wbs_code: '2.4', name: 'Pengecoran Mutu Fc.40', summary: 'No' },
      { id: 'p3', wbs_code: '3', name: 'Pekerjaan DPT', summary: 'Yes' },
      { id: 'new1', wbs_code: '99.1', name: 'Pengadaan Pipa Baja DN 800 mm', summary: 'No' },
    ];

    const hier = resolveWbsHierarchy('2.5', tasks, 'new1');
    expect(hier.normalizedCode).toBe('2.5');
    expect(hier.indentLevel).toBe(1);
    expect(hier.parentId).toBe('p2');
    expect(hier.parentTask.name).toBe('Pekerjaan Borpile');

    const moved = sortTasksByWbs(
      tasks.map((t) =>
        t.id === 'new1'
          ? { ...t, wbs_code: hier.normalizedCode, indent_level: hier.indentLevel, parent_id: hier.parentId }
          : t
      )
    );
    expect(moved.map((t) => t.wbs_code)).toEqual(['2', '2.4', '2.5', '3']);
  });

  test('3. rewritePredecessorsForWbsRename memperbarui referensi predecessor secara eksak (2.1 -> 2.0 tanpa mengganggu 2.10)', () => {
    const tasks = [
      { id: 't1', wbs_code: '2.0', predecessors: '' },
      { id: 't2', wbs_code: '2.2', predecessors: '2.1SS, 1.2FS+1' },
      { id: 't3', wbs_code: '2.11', predecessors: '2.10FS' },
    ];

    const { updatedTasks, affectedTasks } = rewritePredecessorsForWbsRename(tasks, '2.1', '2.0');
    expect(affectedTasks).toEqual([{ id: 't2', predecessors: '2.0SS, 1.2FS+1' }]);
    expect(updatedTasks.find((t) => t.id === 't2').predecessors).toBe('2.0SS, 1.2FS+1');
    expect(updatedTasks.find((t) => t.id === 't3').predecessors).toBe('2.10FS');
  });

  test('4. suggestNextWbsCode menyarankan nomor berikutnya di grup terakhir (bukan 99.x)', () => {
    const tasks = [
      { wbs_code: '4' },
      { wbs_code: '4.1' },
      { wbs_code: '5' },
      { wbs_code: '5.1' },
      { wbs_code: '5.2' },
    ];
    expect(suggestNextWbsCode(tasks)).toBe('5.3');
    expect(suggestNextWbsCode(tasks, '4')).toBe('4.2');
  });
});
