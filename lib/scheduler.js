// lib/scheduler.js

function parseLocalNoon(val) {
  if (!val) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return new Date(val.getFullYear(), val.getMonth(), val.getDate(), 12, 0, 0, 0);
  }
  const str = String(val).trim();
  if (!str) return null;
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const dt = new Date(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3]),
      12,
      0,
      0,
      0
    );
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0, 0);
}

function buildExceptionSet(exceptions) {
  const set = new Set();
  if (!Array.isArray(exceptions)) return set;
  exceptions.forEach((e) => {
    const raw = typeof e === 'string' ? e : e?.exception_date;
    if (raw) set.add(String(raw).slice(0, 10));
  });
  return set;
}

export function toDateStr(d) {
  const date = parseLocalNoon(d);
  if (!date) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isWorkingDay(date, workingDays, exceptionSet) {
  const dStr = toDateStr(date);
  if (dStr && exceptionSet.has(dStr)) return false;
  return workingDays.includes(date.getDay());
}

export function snapToWorkingDay(dateStr, workingDays = [1, 2, 3, 4, 5], exceptions = [], direction = 1) {
  if (!dateStr) return null;
  const wd = Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5];
  const exSet = buildExceptionSet(exceptions);

  const d = parseLocalNoon(dateStr);
  if (!d) return null;

  let safetyCounter = 0;
  const step = direction >= 0 ? 1 : -1;
  while (!isWorkingDay(d, wd, exSet) && safetyCounter < 3650) {
    d.setDate(d.getDate() + step);
    safetyCounter++;
  }
  return toDateStr(d);
}

export function addWorkingDays(startStr, daysToAdd, workingDays = [1, 2, 3, 4, 5], exceptions = []) {
  if (!startStr) return null;
  const wd = Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5];
  const exSet = buildExceptionSet(exceptions);

  const currentDate = parseLocalNoon(startStr);
  if (!currentDate) return null;
  if (!daysToAdd || daysToAdd === 0) return toDateStr(currentDate);

  let added = 0;
  const direction = daysToAdd > 0 ? 1 : -1;
  const target = Math.abs(Math.trunc(daysToAdd));
  let safetyCounter = 0;

  while (added < target && safetyCounter < 3650) {
    currentDate.setDate(currentDate.getDate() + direction);
    if (isWorkingDay(currentDate, wd, exSet)) added++;
    safetyCounter++;
  }
  return toDateStr(currentDate);
}

export function countWorkingDays(startStr, endStr, workingDays = [1, 2, 3, 4, 5], exceptions = []) {
  if (!startStr || !endStr) return 1;
  const wd = Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5];
  const exSet = buildExceptionSet(exceptions);

  const cur = parseLocalNoon(startStr);
  const end = parseLocalNoon(endStr);
  if (!cur || !end) return 1;
  if (cur > end) return 1;

  let count = 0;
  let safetyCounter = 0;
  while (cur <= end && safetyCounter < 3650) {
    if (isWorkingDay(cur, wd, exSet)) count++;
    cur.setDate(cur.getDate() + 1);
    safetyCounter++;
  }
  return Math.max(1, count);
}

/**
 * Menghitung selisih hari kerja bertanda (LS - ES) untuk Slack / Total Float CPM
 * dengan menghormati akhir pekan & hari libur proyek (bukan hari kalender murni).
 */
export function calculateWorkingSlack(earlyStartStr, lateStartStr, workingDays = [1, 2, 3, 4, 5], exceptions = []) {
  const es = parseLocalNoon(earlyStartStr);
  const ls = parseLocalNoon(lateStartStr);
  if (!es || !ls) return 0;

  const esIso = toDateStr(es);
  const lsIso = toDateStr(ls);
  if (esIso === lsIso) return 0;

  const wd = Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5];
  const exSet = buildExceptionSet(exceptions);

  const forward = ls > es;
  const cur = new Date((forward ? es : ls).getTime());
  const target = forward ? ls : es;

  let workDiff = 0;
  let safetyCounter = 0;
  while (cur < target && safetyCounter < 3650) {
    cur.setDate(cur.getDate() + 1);
    if (isWorkingDay(cur, wd, exSet)) workDiff++;
    safetyCounter++;
  }
  return forward ? workDiff : -workDiff;
}

function parsePredToken(token) {
  const match = String(token || '').trim().match(/^([0-9.]+)(FS|SS|FF|SF)?([+-]\d+)?d?$/i);
  if (!match) return null;
  return {
    wbs: match[1],
    type: (match[2] || 'FS').toUpperCase(),
    lag: parseInt(match[3] || '0', 10) || 0,
  };
}

function getEffectiveDuration(task) {
  if (task?.is_milestone) return 0;
  const num = Number(task?.duration);
  if (Number.isFinite(num) && num === 0) return 0;
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 1;
}

export function updateProjectScheduleSecure(originalTasks, workingDays = [1, 2, 3, 4, 5], exceptions = []) {
  try {
    const wd = Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5];
    const ex = Array.isArray(exceptions) ? exceptions : [];
    const tasks = JSON.parse(JSON.stringify(originalTasks));
    const taskMap = new Map(tasks.map((t) => [String(t.wbs_code || ''), t]));

    tasks.sort((a, b) =>
      String(a?.wbs_code || '').localeCompare(String(b?.wbs_code || ''), undefined, { numeric: true })
    );

    const parsedPredMap = new Map();
    tasks.forEach((task) => {
      if (task.summary === 'Yes' || !task.predecessors || !String(task.predecessors).trim()) {
        parsedPredMap.set(String(task.wbs_code || ''), []);
        return;
      }
      const list = String(task.predecessors)
        .split(',')
        .map(parsePredToken)
        .filter(Boolean);
      parsedPredMap.set(String(task.wbs_code || ''), list);
    });

    // Urutan Topologi (Kahn's Algorithm) untuk leaf tasks agar Forward & Backward Pass
    // selalu akurat meskipun kode WBS predecessor lebih besar dari successor (mis. 1.10 -> 1.2)
    const leafTasks = tasks.filter((t) => t.summary !== 'Yes');
    const inDegree = new Map();
    const adjList = new Map();
    leafTasks.forEach((t) => {
      const code = String(t.wbs_code || '');
      inDegree.set(code, 0);
      adjList.set(code, []);
    });

    leafTasks.forEach((t) => {
      const succCode = String(t.wbs_code || '');
      const preds = parsedPredMap.get(succCode) || [];
      const uniquePredCodes = new Set();
      preds.forEach((rel) => {
        if (rel.wbs && rel.wbs !== succCode && inDegree.has(rel.wbs) && !uniquePredCodes.has(rel.wbs)) {
          uniquePredCodes.add(rel.wbs);
          adjList.get(rel.wbs).push(succCode);
          inDegree.set(succCode, (inDegree.get(succCode) || 0) + 1);
        }
      });
    });

    const queue = [];
    leafTasks.forEach((t) => {
      const code = String(t.wbs_code || '');
      if ((inDegree.get(code) || 0) === 0) queue.push(code);
    });

    const topoCodes = [];
    while (queue.length > 0) {
      const curr = queue.shift();
      topoCodes.push(curr);
      const nextList = adjList.get(curr) || [];
      nextList.forEach((nxt) => {
        const deg = (inDegree.get(nxt) || 0) - 1;
        inDegree.set(nxt, deg);
        if (deg === 0) queue.push(nxt);
      });
    }

    // Fallback aman bila terdapat circular dependency: sertakan sisa node sesuai urutan WBS
    const visitedSet = new Set(topoCodes);
    leafTasks.forEach((t) => {
      const code = String(t.wbs_code || '');
      if (!visitedSet.has(code)) topoCodes.push(code);
    });

    const topoLeafTasks = topoCodes
      .map((code) => taskMap.get(code))
      .filter((t) => Boolean(t && t.summary !== 'Yes'));

    // FASE 1: FORWARD PASS (Urutan Topologi + Milestone 0d + Constraint SNET/MSO/FNET/MFO)
    topoLeafTasks.forEach((task) => {
      if (task.summary === 'Yes') return;
      const taskDur = getEffectiveDuration(task);
      const spanOffset = taskDur === 0 ? 0 : taskDur - 1;

      if (task.task_mode === 'Manually Scheduled') {
        const msStart = task.start_date ? toDateStr(task.start_date) : null;
        const msEnd = taskDur === 0
          ? msStart
          : task.end_date
          ? toDateStr(task.end_date)
          : msStart
          ? addWorkingDays(msStart, spanOffset, wd, ex)
          : null;
        task.duration = taskDur;
        task.start_date = msStart;
        task.end_date = msEnd;
        task.early_start = msStart;
        task.early_finish = msEnd;
        return;
      }

      let earliestStart = null;
      const preds = parsedPredMap.get(String(task.wbs_code || '')) || [];
      preds.forEach((rel) => {
        const predTask = taskMap.get(rel.wbs);
        if (!predTask || !predTask.early_finish || !predTask.early_start) return;

        let candidateStart = null;
        if (rel.type === 'FS') {
          candidateStart = addWorkingDays(predTask.early_finish, rel.lag + 1, wd, ex);
        } else if (rel.type === 'SS') {
          candidateStart = addWorkingDays(predTask.early_start, rel.lag, wd, ex);
        } else if (rel.type === 'FF') {
          const candidateFinish = addWorkingDays(predTask.early_finish, rel.lag, wd, ex);
          candidateStart = spanOffset === 0
            ? candidateFinish
            : addWorkingDays(candidateFinish, -spanOffset, wd, ex);
        } else if (rel.type === 'SF') {
          const candidateFinish = addWorkingDays(predTask.early_start, rel.lag, wd, ex);
          candidateStart = spanOffset === 0
            ? candidateFinish
            : addWorkingDays(candidateFinish, -spanOffset, wd, ex);
        }

        if (candidateStart && (!earliestStart || candidateStart > earliestStart)) {
          earliestStart = candidateStart;
        }
      });

      if (!earliestStart && task.start_date) {
        earliestStart = snapToWorkingDay(task.start_date, wd, ex, 1);
      }

      const cType = String(task.constraint_type || 'ASAP').toUpperCase();
      const cDateStr = task.constraint_date ? toDateStr(task.constraint_date) : null;
      if (cDateStr) {
        if (cType === 'SNET') {
          const snappedC = snapToWorkingDay(cDateStr, wd, ex, 1);
          if (!earliestStart || (snappedC && snappedC > earliestStart)) {
            earliestStart = snappedC;
          }
        } else if (cType === 'MSO') {
          earliestStart = snapToWorkingDay(cDateStr, wd, ex, 1);
        } else if (cType === 'FNET') {
          const snappedFinish = snapToWorkingDay(cDateStr, wd, ex, 1);
          const minStartForFinish = spanOffset === 0
            ? snappedFinish
            : addWorkingDays(snappedFinish, -spanOffset, wd, ex);
          if (!earliestStart || (minStartForFinish && minStartForFinish > earliestStart)) {
            earliestStart = minStartForFinish;
          }
        } else if (cType === 'MFO') {
          const snappedFinish = snapToWorkingDay(cDateStr, wd, ex, -1);
          earliestStart = spanOffset === 0
            ? snappedFinish
            : addWorkingDays(snappedFinish, -spanOffset, wd, ex);
        }
      }

      if (earliestStart) {
        task.duration = taskDur;
        task.early_start = snapToWorkingDay(earliestStart, wd, ex, 1);
        task.early_finish = spanOffset === 0
          ? task.early_start
          : addWorkingDays(task.early_start, spanOffset, wd, ex);
        task.start_date = task.early_start;
        task.end_date = task.early_finish;
      }
    });

    // FASE 2: BACKWARD PASS (Exact Predecessor Match + Constraint FNLT/SNLT + Working-Day Slack/Total Float)
    let projectFinish = null;
    tasks.forEach((t) => {
      if (t.summary !== 'Yes' && t.early_finish) {
        if (!projectFinish || t.early_finish > projectFinish) {
          projectFinish = t.early_finish;
        }
      }
    });

    const reversedTopoLeafTasks = [...topoLeafTasks].reverse();
    reversedTopoLeafTasks.forEach((task) => {
      if (task.summary === 'Yes') return;
      const taskCode = String(task.wbs_code || '');
      const taskDur = getEffectiveDuration(task);
      const spanOffset = taskDur === 0 ? 0 : taskDur - 1;

      let latestFinish = null;
      const successorLinks = [];
      tasks.forEach((succ) => {
        if (succ.summary === 'Yes') return;
        const succPreds = parsedPredMap.get(String(succ.wbs_code || '')) || [];
        succPreds.forEach((rel) => {
          if (rel.wbs === taskCode) {
            successorLinks.push({ succ, rel });
          }
        });
      });

      if (successorLinks.length === 0) {
        latestFinish = projectFinish || task.early_finish;
      } else {
        successorLinks.forEach(({ succ, rel }) => {
          let candidateLF = null;
          if (rel.type === 'FS' && succ.late_start) {
            candidateLF = addWorkingDays(succ.late_start, -rel.lag - 1, wd, ex);
          } else if (rel.type === 'SS' && succ.late_start) {
            const reqLS = addWorkingDays(succ.late_start, -rel.lag, wd, ex);
            candidateLF = spanOffset === 0 ? reqLS : addWorkingDays(reqLS, spanOffset, wd, ex);
          } else if (rel.type === 'FF' && succ.late_finish) {
            candidateLF = addWorkingDays(succ.late_finish, -rel.lag, wd, ex);
          } else if (rel.type === 'SF' && succ.late_finish) {
            const reqLS = addWorkingDays(succ.late_finish, -rel.lag, wd, ex);
            candidateLF = spanOffset === 0 ? reqLS : addWorkingDays(reqLS, spanOffset, wd, ex);
          }

          if (candidateLF && (!latestFinish || candidateLF < latestFinish)) {
            latestFinish = candidateLF;
          }
        });
      }

      const cType = String(task.constraint_type || 'ASAP').toUpperCase();
      const cDateStr = task.constraint_date ? toDateStr(task.constraint_date) : null;
      if (cDateStr) {
        if (cType === 'FNLT' || cType === 'MFO') {
          const snappedMaxFinish = snapToWorkingDay(cDateStr, wd, ex, -1);
          if (snappedMaxFinish && (!latestFinish || snappedMaxFinish < latestFinish)) {
            latestFinish = snappedMaxFinish;
          }
        } else if (cType === 'SNLT' || cType === 'MSO') {
          const snappedMaxStart = snapToWorkingDay(cDateStr, wd, ex, -1);
          const maxFinishFromStart = spanOffset === 0
            ? snappedMaxStart
            : addWorkingDays(snappedMaxStart, spanOffset, wd, ex);
          if (maxFinishFromStart && (!latestFinish || maxFinishFromStart < latestFinish)) {
            latestFinish = maxFinishFromStart;
          }
        }
      }

      task.late_finish = latestFinish || task.early_finish;
      task.late_start = task.late_finish
        ? spanOffset === 0
          ? task.late_finish
          : addWorkingDays(task.late_finish, -spanOffset, wd, ex)
        : task.early_start;

      if (task.early_start && task.late_start) {
        const workingSlack = calculateWorkingSlack(task.early_start, task.late_start, wd, ex);
        task.slack = workingSlack;
        task.total_float = workingSlack;
        task.is_critical = workingSlack <= 0;
      } else {
        task.slack = 0;
        task.total_float = 0;
        task.is_critical = false;
      }
    });

    // FASE 3: ROLLUP BARIS INDUK (SUMMARY WBS)
    const reversedRollup = [...tasks].reverse();
    reversedRollup.forEach((task) => {
      if (task.summary !== 'Yes') return;
      const prefix = `${String(task.wbs_code || '')}.`;
      const children = tasks.filter(
        (t) => t.summary !== 'Yes' && String(t.wbs_code || '').startsWith(prefix)
      );
      if (children.length > 0) {
        const validStarts = children.map((c) => toDateStr(c.start_date)).filter(Boolean);
        const validEnds = children.map((c) => toDateStr(c.end_date)).filter(Boolean);
        if (validStarts.length > 0 && validEnds.length > 0) {
          task.start_date = validStarts.reduce((min, d) => (d < min ? d : min));
          task.end_date = validEnds.reduce((max, d) => (d > max ? d : max));
          task.early_start = task.start_date;
          task.early_finish = task.end_date;
          task.duration = countWorkingDays(task.start_date, task.end_date, wd, ex);
        }
      }
    });

    return { success: true, tasks };
  } catch (error) {
    console.error('CPM Engine Error:', error);
    return { success: false, errorMessage: error.message, tasks: originalTasks };
  }
}
