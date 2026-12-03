/**
 * ml-engine.js
 * Pure logic module for Smart Study Assistant:
 * - Feature standardization (0-100 scale)
 * - Hybrid multi-criteria priority scoring
 * - Bound-safe online preference-based weight adaptation
 * - RFC 5545 (.ics / TimeEdit) calendar parsing & busy-day load analysis
 */
(function (root) {
  'use strict';

  const FACTORS = Object.freeze(['deadline', 'type', 'credit', 'gap']);

  const DEFAULT_WEIGHTS = Object.freeze({
    deadline: 0.45,
    type: 0.20,
    credit: 0.15,
    gap: 0.20,
  });

  const WEIGHT_BOUNDS = Object.freeze({
    deadline: Object.freeze({ min: 0.35, max: 0.55 }),
    type: Object.freeze({ min: 0.10, max: 0.30 }),
    credit: Object.freeze({ min: 0.10, max: 0.30 }),
    gap: Object.freeze({ min: 0.10, max: 0.30 }),
  });

  const FACTOR_META = Object.freeze({
    deadline: Object.freeze({ key: 'deadline', code: 'D', label: 'Deadline Urgency', short: 'Deadline' }),
    type: Object.freeze({ key: 'type', code: 'T', label: 'Task Type', short: 'Type' }),
    credit: Object.freeze({ key: 'credit', code: 'C', label: 'Course Credits', short: 'Credits' }),
    gap: Object.freeze({ key: 'gap', code: 'K', label: 'Knowledge Gap', short: 'Gap' }),
  });

  const UNDERSTANDING_LABELS = Object.freeze({
    1: 'Very Weak',
    2: 'Weak',
    3: 'Average',
    4: 'Good',
    5: 'Excellent',
  });

  const TASK_TYPE_SCORES = Object.freeze({
    Exam: 100,
    'Course Project': 80,
    'Weekly Assignment': 60,
  });

  const ADAPTATION_STEP = 0.02;
  const MS_PER_DAY = 86400000;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round1(value) {
    return Math.round((value + Number.EPSILON) * 10) / 10;
  }

  function round3(value) {
    return Math.round((value + Number.EPSILON) * 1000) / 1000;
  }

  function toLocalDateStr(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseLocalDate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }

  function addDaysToDateStr(dateStr, days) {
    const base = parseLocalDate(dateStr) || new Date();
    const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, 0, 0, 0, 0);
    return toLocalDateStr(copy);
  }

  function getDeadlineEndOfDay(deadlineStr) {
    const base = parseLocalDate(deadlineStr);
    if (!base) return null;
    return new Date(base.getFullYear(), base.getMonth(), base.getDate(), 23, 59, 59, 999);
  }

  function computeDaysLeft(deadlineStr, now = new Date()) {
    return computeCalendarDaysDiff(deadlineStr, now);
  }

  function computeCalendarDaysDiff(deadlineStr, now = new Date()) {
    const target = parseLocalDate(deadlineStr);
    if (!target) return 999;
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const diff = Math.round((target.getTime() - todayMidnight.getTime()) / MS_PER_DAY);
    return diff === 0 ? 0 : diff;
  }

  function getDeadlineScore(daysLeft) {
    if (daysLeft <= 1) return 100;
    if (daysLeft <= 3) return 90;
    if (daysLeft <= 7) return 70;
    if (daysLeft <= 14) return 50;
    return 20;
  }

  function standardizeFeatures(task, course, now = new Date()) {
    const daysLeft = computeDaysLeft(task.deadline, now);
    const calendarDays = computeCalendarDaysDiff(task.deadline, now);
    const credits = clamp(Number(course && course.credits != null ? course.credits : 3), 1, 5);
    const understanding = clamp(Number(course && course.understanding != null ? course.understanding : 3), 1, 5);

    const scores = {
      deadline: getDeadlineScore(daysLeft),
      type: Object.prototype.hasOwnProperty.call(TASK_TYPE_SCORES, task.type)
        ? TASK_TYPE_SCORES[task.type]
        : 60,
      credit: credits * 20,
      gap: (5 - understanding) * 25,
    };

    return {
      daysLeft,
      calendarDays,
      scores,
    };
  }

  function computeWeightedBreakdown(scores, weights) {
    const contributions = {};
    let total = 0;
    for (const f of FACTORS) {
      const part = scores[f] * weights[f];
      contributions[f] = part;
      total += part;
    }
    return { contributions, total };
  }

  function areWeightsAdapted(weights) {
    return FACTORS.some((f) => Math.abs(round3(weights[f]) - DEFAULT_WEIGHTS[f]) >= 0.001);
  }

  function scoreTask(task, course, weights = DEFAULT_WEIGHTS, now = new Date()) {
    const { daysLeft, calendarDays, scores } = standardizeFeatures(task, course, now);
    const active = computeWeightedBreakdown(scores, weights);
    const baseline = computeWeightedBreakdown(scores, DEFAULT_WEIGHTS);

    const priorityScore = round1(active.total);
    const baselineScore = round1(baseline.total);
    const delta = Number((priorityScore - baselineScore).toFixed(1));

    return {
      task,
      course,
      daysLeft,
      calendarDays,
      scores,
      contributions: active.contributions,
      rawScore: active.total,
      priorityScore,
      baselineRawScore: baseline.total,
      baselineScore,
      delta,
      weightsAdapted: areWeightsAdapted(weights),
    };
  }

  function rankTasks(tasks, coursesById, weights = DEFAULT_WEIGHTS, now = new Date()) {
    const activeTasks = tasks.filter((t) => !t.completed);
    const scored = activeTasks.map((task) => {
      const course = coursesById[task.courseId] || null;
      return scoreTask(task, course, weights, now);
    });

    scored.sort((a, b) => {
      if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
      if (b.rawScore !== a.rawScore) return b.rawScore - a.rawScore;
      if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
      return String(a.task.createdAt || '').localeCompare(String(b.task.createdAt || ''));
    });

    return scored;
  }

  function createOverrideRecord(recommendedItem, selectedItem, now = new Date()) {
    const deltas = {};
    for (const f of FACTORS) {
      deltas[f] = Math.max(0, selectedItem.scores[f] - recommendedItem.scores[f]);
    }

    return {
      id: `ovr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now.toISOString(),
      recommendedTitle: recommendedItem.task.title,
      selectedTitle: selectedItem.task.title,
      recommendedScores: { ...recommendedItem.scores },
      selectedScores: { ...selectedItem.scores },
      deltas,
    };
  }

  function adaptWeightsFromOverrides(currentWeights, pendingOverrides, cycleNumber, now = new Date()) {
    const cumulativeGains = { deadline: 0, type: 0, credit: 0, gap: 0 };
    for (const rec of pendingOverrides) {
      for (const f of FACTORS) {
        cumulativeGains[f] += Number((rec.deltas && rec.deltas[f]) || 0);
      }
    }

    let winner = null;
    let maxGain = 0;
    for (const f of FACTORS) {
      if (cumulativeGains[f] > maxGain) {
        maxGain = cumulativeGains[f];
        winner = f;
      }
    }

    const oldWeights = {};
    for (const f of FACTORS) {
      oldWeights[f] = round3(currentWeights[f]);
    }

    if (!winner || maxGain <= 0) {
      return {
        adapted: false,
        reason: 'zero_gain',
        winner: null,
        oldWeights,
        newWeights: { ...oldWeights },
        cumulativeGains,
        snapshot: null,
      };
    }

    const actualAdd = Math.min(ADAPTATION_STEP, WEIGHT_BOUNDS[winner].max - oldWeights[winner]);
    if (actualAdd <= 1e-9) {
      const snapshot = {
        cycleNumber,
        timestamp: now.toISOString(),
        adaptedFactor: winner,
        bounded: true,
        oldWeights: { ...oldWeights },
        newWeights: { ...oldWeights },
        cumulativeGains,
      };
      return {
        adapted: false,
        reason: 'bounded',
        winner,
        oldWeights,
        newWeights: { ...oldWeights },
        cumulativeGains,
        snapshot,
      };
    }

    const working = { ...oldWeights };
    working[winner] += actualAdd;

    let remainingToSubtract = actualAdd;
    let donors = FACTORS.filter((f) => f !== winner && working[f] > WEIGHT_BOUNDS[f].min + 1e-9);

    while (remainingToSubtract > 1e-9 && donors.length > 0) {
      const share = remainingToSubtract / donors.length;
      let deducted = 0;
      const nextDonors = [];

      for (const f of donors) {
        const available = working[f] - WEIGHT_BOUNDS[f].min;
        const take = Math.min(share, available);
        working[f] -= take;
        deducted += take;
        if (working[f] > WEIGHT_BOUNDS[f].min + 1e-9) {
          nextDonors.push(f);
        } else {
          working[f] = WEIGHT_BOUNDS[f].min;
        }
      }

      remainingToSubtract -= deducted;
      donors = nextDonors;
    }

    const newWeights = {};
    for (const f of FACTORS) {
      newWeights[f] = round3(working[f]);
    }

    // Absorb any +-0.001 rounding drift on the highest-weight non-winner donor first (within bounds),
    // falling back to winner only if no donor can absorb it, so sum === 1.000 strictly
    let sumMilles = FACTORS.reduce((acc, f) => acc + Math.round(newWeights[f] * 1000), 0);
    let driftMilles = 1000 - sumMilles;

    if (driftMilles !== 0) {
      const step = driftMilles > 0 ? 1 : -1;
      const donorsByWeightDesc = FACTORS
        .filter((f) => f !== winner)
        .sort((a, b) => Math.round(newWeights[b] * 1000) - Math.round(newWeights[a] * 1000));

      for (const f of donorsByWeightDesc) {
        while (driftMilles !== 0) {
          const val = Math.round(newWeights[f] * 1000);
          const fMin = Math.round(WEIGHT_BOUNDS[f].min * 1000);
          const fMax = Math.round(WEIGHT_BOUNDS[f].max * 1000);
          if (val + step >= fMin && val + step <= fMax) {
            newWeights[f] = (val + step) / 1000;
            driftMilles -= step;
          } else {
            break;
          }
        }
      }

      if (driftMilles !== 0) {
        const wMin = Math.round(WEIGHT_BOUNDS[winner].min * 1000);
        const wMax = Math.round(WEIGHT_BOUNDS[winner].max * 1000);
        const wVal = Math.round(newWeights[winner] * 1000);
        const canAbsorb = clamp(driftMilles, wMin - wVal, wMax - wVal);
        newWeights[winner] = (wVal + canAbsorb) / 1000;
        driftMilles -= canAbsorb;
      }
    }

    const snapshot = {
      cycleNumber,
      timestamp: now.toISOString(),
      adaptedFactor: winner,
      bounded: false,
      oldWeights,
      newWeights,
      cumulativeGains,
    };

    return {
      adapted: true,
      reason: 'adapted',
      winner,
      actualDelta: round3(newWeights[winner] - oldWeights[winner]),
      oldWeights,
      newWeights,
      cumulativeGains,
      snapshot,
    };
  }

  function unescapeIcsText(text) {
    if (!text) return '';
    return text
      .replace(/\\n/gi, ' ')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\\\\/g, '\\')
      .trim();
  }

  function parseIcsDateTime(rawValue) {
    if (!rawValue) return null;
    const val = rawValue.trim();

    // All-day date: YYYYMMDD
    const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(val);
    if (dateOnly) {
      const y = Number(dateOnly[1]);
      const m = Number(dateOnly[2]);
      const d = Number(dateOnly[3]);
      return {
        date: new Date(y, m - 1, d, 0, 0, 0, 0),
        allDay: true,
      };
    }

    // Date-time: YYYYMMDDTHHMMSS(Z)?
    const dateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(val);
    if (dateTime) {
      const y = Number(dateTime[1]);
      const m = Number(dateTime[2]);
      const d = Number(dateTime[3]);
      const hh = Number(dateTime[4]);
      const mm = Number(dateTime[5]);
      const ss = Number(dateTime[6]);
      const isUtc = Boolean(dateTime[7]);

      const parsed = isUtc
        ? new Date(Date.UTC(y, m - 1, d, hh, mm, ss))
        : new Date(y, m - 1, d, hh, mm, ss);

      return {
        date: parsed,
        allDay: false,
      };
    }

    return null;
  }

  function formatTimeHHMM(date) {
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }

  function parseICS(icsText) {
    if (!icsText || typeof icsText !== 'string') return [];

    // RFC 5545 line unfolding
    const unfolded = icsText.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
    const lines = unfolded.split(/\r?\n/);

    const events = [];
    let current = null;
    let inAlarm = false;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line) continue;

      const upper = line.trim().toUpperCase();
      if (upper === 'BEGIN:VEVENT') {
        current = {};
        inAlarm = false;
        continue;
      }
      if (upper === 'END:VEVENT') {
        if (current && current.dtstart) {
          const startParsed = parseIcsDateTime(current.dtstart);
          if (startParsed) {
            const startDate = startParsed.date;
            const endParsed = current.dtend ? parseIcsDateTime(current.dtend) : null;
            let endDate = endParsed ? endParsed.date : new Date(startDate.getTime() + 60 * 60000);
            const allDay = startParsed.allDay;

            let durationMinutes = 0;
            if (!allDay) {
              durationMinutes = Math.max(0, Math.round((endDate.getTime() - startDate.getTime()) / 60000));
            }

            const dateStr = toLocalDateStr(startDate);
            const uniqueId = current.uid
              ? `${current.uid}_${dateStr}_${startDate.getTime()}`
              : `ics_${events.length}_${dateStr}_${startDate.getTime()}`;

            const rawSummary = (current.summary || 'Scheduled Class').trim();
            const commaIdx = rawSummary.indexOf(',');
            let summary = rawSummary;
            let summaryDetails = '';
            if (commaIdx !== -1) {
              const head = rawSummary.slice(0, commaIdx).trim();
              const tail = rawSummary.slice(commaIdx + 1).trim();
              if (head) {
                summary = head;
                summaryDetails = tail;
              }
            }

            const location = (current.location || '').trim();
            let details = summaryDetails;
            if (location) {
              if (!details) {
                details = location;
              } else if (!details.toLowerCase().includes(location.toLowerCase())) {
                details = `${details} · ${location}`;
              }
            }

            events.push({
              id: uniqueId,
              summary,
              details,
              location,
              start: allDay ? `${dateStr}T00:00` : `${dateStr}T${formatTimeHHMM(startDate)}`,
              end: allDay ? `${dateStr}T23:59` : `${toLocalDateStr(endDate)}T${formatTimeHHMM(endDate)}`,
              startTime: allDay ? 'All day' : formatTimeHHMM(startDate),
              endTime: allDay ? '' : formatTimeHHMM(endDate),
              durationMinutes,
              allDay,
              date: dateStr,
            });
          }
        }
        current = null;
        inAlarm = false;
        continue;
      }

      if (!current) continue;
      if (upper === 'BEGIN:VALARM') {
        inAlarm = true;
        continue;
      }
      if (upper === 'END:VALARM') {
        inAlarm = false;
        continue;
      }
      if (inAlarm) continue;

      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;

      const propPart = line.slice(0, colonIdx);
      const valuePart = line.slice(colonIdx + 1);
      const propName = propPart.split(';')[0].trim().toUpperCase();

      if (propName === 'SUMMARY') {
        current.summary = unescapeIcsText(valuePart);
      } else if (propName === 'LOCATION') {
        current.location = unescapeIcsText(valuePart);
      } else if (propName === 'UID') {
        current.uid = valuePart.trim();
      } else if (propName === 'DTSTART') {
        current.dtstart = valuePart.trim();
      } else if (propName === 'DTEND') {
        current.dtend = valuePart.trim();
      }
    }

    events.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.start.localeCompare(b.start);
    });

    return events;
  }

  function parseHHMMToMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const match = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
    if (!match) return null;
    const hh = Number(match[1]);
    const mm = Number(match[2]);
    if (hh < 0 || hh > 24 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function extractTimePartFromIso(isoLike) {
    if (!isoLike || typeof isoLike !== 'string') return null;
    const tIdx = isoLike.indexOf('T');
    if (tIdx === -1) return null;
    return {
      date: isoLike.slice(0, tIdx),
      time: isoLike.slice(tIdx + 1, tIdx + 6),
    };
  }

  function getEventMinuteInterval(ev, dateStr) {
    if (!ev || ev.allDay) return null;

    let startMin = null;
    let endMin = null;

    const startParts = extractTimePartFromIso(ev.start);
    const endParts = extractTimePartFromIso(ev.end);

    if (startParts) {
      startMin = parseHHMMToMinutes(startParts.time);
    } else if (ev.startTime && ev.startTime !== 'All day') {
      startMin = parseHHMMToMinutes(ev.startTime);
    }

    if (startMin === null) return null;

    if (endParts && (!dateStr || endParts.date === dateStr)) {
      endMin = parseHHMMToMinutes(endParts.time);
    } else if (!endParts && ev.endTime) {
      endMin = parseHHMMToMinutes(ev.endTime);
    }

    if (endMin === null || endMin <= startMin) {
      const dur = Number(ev.durationMinutes) || 0;
      if (dur > 0) {
        endMin = Math.min(1440, startMin + dur);
      }
    }

    if (endMin !== null && endMin > startMin) {
      return [clamp(startMin, 0, 1440), clamp(endMin, 0, 1440)];
    }

    return null;
  }

  function analyzeDayLoad(dateStr, tasksForDay, eventsForDay) {
    const taskCount = tasksForDay.length;
    const eventCount = eventsForDay.length;

    const intervals = [];
    let fallbackMinutes = 0;

    for (const ev of eventsForDay) {
      const interval = getEventMinuteInterval(ev, dateStr);
      if (interval) {
        intervals.push(interval);
      } else if (!ev.allDay && ev.startTime !== 'All day') {
        fallbackMinutes += Math.max(0, Number(ev.durationMinutes) || 0);
      }
    }

    let mergedMinutes = 0;
    if (intervals.length > 0) {
      intervals.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
      let [curStart, curEnd] = intervals[0];
      for (let i = 1; i < intervals.length; i += 1) {
        const [nextStart, nextEnd] = intervals[i];
        if (nextStart <= curEnd) {
          curEnd = Math.max(curEnd, nextEnd);
        } else {
          mergedMinutes += curEnd - curStart;
          curStart = nextStart;
          curEnd = nextEnd;
        }
      }
      mergedMinutes += curEnd - curStart;
    }

    const lectureMinutes = mergedMinutes + fallbackMinutes;
    const lectureHours = round1(lectureMinutes / 60);

    const reasons = [];
    if (taskCount >= 2) {
      reasons.push(`${taskCount} deadlines due on the same day`);
    }
    if (lectureMinutes > 240 && taskCount >= 1) {
      reasons.push(`${lectureHours}h of scheduled classes combined with ${taskCount} due task${taskCount > 1 ? 's' : ''}`);
    }

    return {
      dateStr,
      taskCount,
      eventCount,
      lectureMinutes,
      lectureHours,
      isBusyWarning: reasons.length > 0,
      reasons,
    };
  }

  const api = {
    FACTORS,
    DEFAULT_WEIGHTS,
    WEIGHT_BOUNDS,
    FACTOR_META,
    UNDERSTANDING_LABELS,
    TASK_TYPE_SCORES,
    ADAPTATION_STEP,
    clamp,
    round1,
    round3,
    toLocalDateStr,
    parseLocalDate,
    addDaysToDateStr,
    getDeadlineEndOfDay,
    computeDaysLeft,
    computeCalendarDaysDiff,
    getDeadlineScore,
    standardizeFeatures,
    computeWeightedBreakdown,
    areWeightsAdapted,
    scoreTask,
    rankTasks,
    createOverrideRecord,
    adaptWeightsFromOverrides,
    parseICS,
    analyzeDayLoad,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.SmartStudyML = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
