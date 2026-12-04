/**
 * app.js
 * Application state, localStorage persistence, sample presets, modals/toasts,
 * and reactive DOM rendering for Smart Study Assistant.
 */
(function () {
  "use strict";

  const ML = window.SmartStudyML;
  if (!ML) {
    throw new Error("SmartStudyML module failed to load.");
  }

  const STORAGE_KEY = "smart_study_state_v1";
  const FOCUS_DURATION_SECONDS = 25 * 60;

  const uiState = {
    activePage: "dashboard",
    completedExpanded: false,
    focusedTaskId: null,
    timerSeconds: FOCUS_DURATION_SECONDS,
    timerRunning: false,
    timerIntervalId: null,
    calendarYear: new Date().getFullYear(),
    calendarMonth: new Date().getMonth(),
    selectedDate: ML.toLocalDateStr(new Date()),
    dayEventsExpanded: false,
    breakdownTaskId: null,
    lastFocusedElement: null,
    icsNotice: null, // { type: 'info' | 'warning' | 'success', message: string }
  };

  let appState = loadInitialState();

  // =========================================================================
  // Persistence & Sample Presets
  // =========================================================================

  function createSampleSemester() {
    const todayStr = ML.toLocalDateStr(new Date());
    const nowIso = new Date().toISOString();

    const courses = [
      { id: "crs_chi", name: "Basic Chinese", credits: 2, understanding: 3 },
      { id: "crs_db", name: "Database Systems", credits: 5, understanding: 2 },
      { id: "crs_smart", name: "Smart Systems", credits: 4, understanding: 4 },
      {
        id: "crs_math",
        name: "Discrete Mathematics",
        credits: 4,
        understanding: 1,
      },
      {
        id: "crs_net",
        name: "Computer Networks",
        credits: 5,
        understanding: 3,
      },
    ];

    const tasks = [
      {
        id: "tsk_chi_quiz",
        title: "Chinese Vocabulary Quiz",
        courseId: "crs_chi",
        type: "Weekly Assignment",
        deadline: todayStr,
        completed: false,
        createdAt: nowIso,
      },
      {
        id: "tsk_db_exam",
        title: "Database Systems Midterm Exam",
        courseId: "crs_db",
        type: "Exam",
        deadline: ML.addDaysToDateStr(todayStr, 8),
        completed: false,
        createdAt: nowIso,
      },
      {
        id: "tsk_smart_read",
        title: "Smart Systems Reading Brief",
        courseId: "crs_smart",
        type: "Weekly Assignment",
        deadline: ML.addDaysToDateStr(todayStr, 3),
        completed: false,
        createdAt: nowIso,
      },
      {
        id: "tsk_math_set",
        title: "Graph Theory Problem Set",
        courseId: "crs_math",
        type: "Weekly Assignment",
        deadline: ML.addDaysToDateStr(todayStr, 10),
        completed: false,
        createdAt: nowIso,
      },
      {
        id: "tsk_smart_proj",
        title: "Adaptive Priority Pipeline Prototype",
        courseId: "crs_smart",
        type: "Course Project",
        deadline: ML.addDaysToDateStr(todayStr, 5),
        completed: false,
        createdAt: nowIso,
      },
      {
        id: "tsk_net_proj",
        title: "TCP Socket Programming Lab",
        courseId: "crs_net",
        type: "Course Project",
        deadline: ML.addDaysToDateStr(todayStr, 9),
        completed: false,
        createdAt: nowIso,
      },
      {
        id: "tsk_chi_sheet",
        title: "Chinese Listening Sheet",
        courseId: "crs_chi",
        type: "Weekly Assignment",
        deadline: ML.addDaysToDateStr(todayStr, 16),
        completed: false,
        createdAt: nowIso,
      },
    ];

    return { courses, tasks };
  }

  function createDefaultState() {
    const sample = createSampleSemester();
    return {
      courses: sample.courses,
      tasks: sample.tasks,
      weights: { ...ML.DEFAULT_WEIGHTS },
      cycleThreshold: 3,
      pendingOverrides: [],
      allOverrideLogs: [],
      weightHistory: [],
      calendar: {
        icsUrl: "",
        events: [],
      },
    };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== "object") return createDefaultState();

    const weights = {};
    let weightSum = 0;
    for (const f of ML.FACTORS) {
      const val =
        raw.weights && typeof raw.weights[f] === "number"
          ? raw.weights[f]
          : ML.DEFAULT_WEIGHTS[f];
      weights[f] = ML.round3(val);
      weightSum += weights[f];
    }
    const validWeights =
      Math.abs(weightSum - 1) < 0.01 ? weights : { ...ML.DEFAULT_WEIGHTS };

    return {
      courses: Array.isArray(raw.courses) ? raw.courses : [],
      tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
      weights: validWeights,
      cycleThreshold: raw.cycleThreshold === 20 ? 20 : 3,
      pendingOverrides: Array.isArray(raw.pendingOverrides)
        ? raw.pendingOverrides
        : [],
      allOverrideLogs: Array.isArray(raw.allOverrideLogs)
        ? raw.allOverrideLogs
        : [],
      weightHistory: Array.isArray(raw.weightHistory) ? raw.weightHistory : [],
      calendar: {
        icsUrl:
          raw.calendar && typeof raw.calendar.icsUrl === "string"
            ? raw.calendar.icsUrl
            : "",
        events:
          raw.calendar && Array.isArray(raw.calendar.events)
            ? raw.calendar.events
            : [],
      },
    };
  }

  function loadInitialState() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (!stored) {
        const fresh = createDefaultState();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
        return fresh;
      }
      return normalizeState(JSON.parse(stored));
    } catch (_err) {
      return createDefaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (_err) {
      showToast("Unable to save changes to localStorage.", "warning");
    }
  }

  // =========================================================================
  // Helpers & Formatting
  // =========================================================================

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getCoursesMap() {
    const map = {};
    for (const c of appState.courses) {
      map[c.id] = c;
    }
    return map;
  }

  function formatPercentCompact(weight) {
    return `${(weight * 100).toFixed(1).replace(/\.0$/, "")}%`;
  }

  function formatPercentOne(weight) {
    return `${(weight * 100).toFixed(1)}%`;
  }

  function formatDeadlineLabel(calendarDays, deadlineStr) {
    if (calendarDays < 0) return `${Math.abs(calendarDays)}d overdue`;
    if (calendarDays === 0) return "Due today";
    if (calendarDays === 1) return "Tomorrow";
    if (calendarDays <= 14) return `In ${calendarDays} days`;
    const parsed = ML.parseLocalDate(deadlineStr);
    if (!parsed) return deadlineStr;
    return parsed.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  }

  function getDeadlineBadgeClass(deadlineScore) {
    if (deadlineScore >= 90) return "badge-danger";
    if (deadlineScore >= 70) return "badge-warning";
    return "badge-neutral";
  }

  function formatTimer(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function formatTimestampShort(isoString) {
    if (!isoString) return "—";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  function showToast(message, variant = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${variant}`;
    toast.setAttribute("role", "status");

    const textSpan = document.createElement("span");
    textSpan.textContent = message;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn btn-ghost btn-xs";
    closeBtn.style.color = "#CBD5E1";
    closeBtn.setAttribute("aria-label", "Dismiss notification");
    closeBtn.textContent = "✕";
    closeBtn.addEventListener("click", () => toast.remove());

    toast.appendChild(textSpan);
    toast.appendChild(closeBtn);
    container.appendChild(toast);

    while (container.children.length > 4) {
      container.firstElementChild.remove();
    }

    window.setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, 4500);
  }

  // =========================================================================
  // Core Actions: Tasks, Focus, Adaptation & Courses
  // =========================================================================

  function handleAddTask(e) {
    e.preventDefault();
    const titleEl = document.getElementById("task-title-input");
    const courseEl = document.getElementById("task-course-select");
    const typeEl = document.getElementById("task-type-select");
    const deadlineEl = document.getElementById("task-deadline-input");

    const title = titleEl.value.trim();
    const courseId = courseEl.value;
    const type = typeEl.value;
    const deadline = deadlineEl.value;

    if (!title) {
      showToast("Please enter a task title.", "warning");
      titleEl.focus();
      return;
    }
    if (!courseId) {
      showToast("Please create or select a course first.", "warning");
      openModal("modal-courses");
      return;
    }
    if (!deadline) {
      showToast("Please pick a deadline date.", "warning");
      deadlineEl.focus();
      return;
    }

    appState.tasks.push({
      id: `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      courseId,
      type,
      deadline,
      completed: false,
      createdAt: new Date().toISOString(),
    });

    titleEl.value = "";
    saveState();
    renderAll();
    showToast(`Added "${title}" to priority queue.`, "success");
  }

  function getOverrideDeltaSum(record) {
    return ML.FACTORS.reduce(
      (sum, f) =>
        sum + Number((record && record.deltas && record.deltas[f]) || 0),
      0,
    );
  }

  function getValidOverrides() {
    return appState.allOverrideLogs.filter(
      (rec) => getOverrideDeltaSum(rec) > 0,
    );
  }

  function runRollingAdaptation(validOverrides) {
    const threshold = appState.cycleThreshold;
    if (validOverrides.length < threshold) return;

    const windowOverrides = validOverrides.slice(-threshold);
    appState.pendingOverrides = windowOverrides;

    const stepNumber = appState.weightHistory.length + 1;
    const result = ML.adaptWeightsFromOverrides(
      appState.weights,
      windowOverrides,
      stepNumber,
    );

    if (result.adapted) {
      result.snapshot.windowSize = threshold;
      appState.weights = result.newWeights;
      appState.weightHistory.push(result.snapshot);
      const factorName = ML.FACTOR_META[result.winner].short;
      const pctAdded = (result.actualDelta * 100).toFixed(1);
      const pctNew = (result.newWeights[result.winner] * 100).toFixed(1);
      showToast(
        `Model Adapted (Step #${stepNumber} • Rolling last ${threshold}): ${factorName} +${pctAdded}% → ${pctNew}%`,
        "success",
      );
    } else if (result.reason === "bounded") {
      result.snapshot.windowSize = threshold;
      appState.weightHistory.push(result.snapshot);
      const factorName = ML.FACTOR_META[result.winner].short;
      const ceilingPct = (ML.WEIGHT_BOUNDS[result.winner].max * 100).toFixed(0);
      showToast(
        `Step #${stepNumber} (Rolling last ${threshold}): ${factorName} is at its ${ceilingPct}% safety ceiling — weights unchanged.`,
        "warning",
      );
    } else {
      showToast(
        `Step #${stepNumber}: No positive feature deltas detected — weights unchanged.`,
        "info",
      );
    }
  }

  function recordPreferenceOverride(topRecommended, selected) {
    const record = ML.createOverrideRecord(topRecommended, selected);
    appState.allOverrideLogs.push(record);

    const deltaSum = getOverrideDeltaSum(record);

    if (deltaSum === 0) {
      showToast(
        "Override logged (all Δ = 0 vs #1 — no higher factor to adapt)",
        "info",
      );
      return;
    }

    const validOverrides = getValidOverrides();
    const threshold = appState.cycleThreshold;

    if (validOverrides.length >= threshold) {
      runRollingAdaptation(validOverrides);
    } else {
      appState.pendingOverrides = validOverrides.slice();
      let bestFactor = null;
      let bestDelta = 0;
      for (const f of ML.FACTORS) {
        if (record.deltas[f] > bestDelta) {
          bestDelta = record.deltas[f];
          bestFactor = f;
        }
      }
      const factorLabel = ML.FACTOR_META[bestFactor].short;
      showToast(
        `Preference logged (Warm-up ${validOverrides.length}/${threshold}): Higher ${factorLabel} (+${bestDelta} vs #1)`,
        "info",
      );
    }
  }

  function focusTask(taskId) {
    const coursesById = getCoursesMap();
    const ranked = ML.rankTasks(appState.tasks, coursesById, appState.weights);
    const topRecommended = ranked[0] || null;
    const selected = ranked.find((item) => item.task.id === taskId);

    if (!selected) return;

    if (uiState.focusedTaskId === taskId) {
      clearFocusMode(true);
      showToast(`Stopped focusing on "${selected.task.title}".`, "info");
      return;
    }

    stopFocusTimer();
    uiState.timerSeconds = FOCUS_DURATION_SECONDS;
    uiState.focusedTaskId = taskId;

    if (topRecommended && selected.task.id !== topRecommended.task.id) {
      recordPreferenceOverride(topRecommended, selected);
    } else {
      showToast(`Focusing on #1 recommended: ${selected.task.title}`, "info");
    }

    saveState();
    renderAll();
  }

  function completeTask(taskId) {
    const task = appState.tasks.find((t) => t.id === taskId);
    if (!task || task.completed) return;

    const coursesById = getCoursesMap();
    const ranked = ML.rankTasks(appState.tasks, coursesById, appState.weights);
    const topRecommended = ranked[0] || null;
    const selected = ranked.find((item) => item.task.id === taskId) || null;
    const wasFocused = uiState.focusedTaskId === taskId;

    task.completed = true;
    if (wasFocused) {
      clearFocusMode(false);
    }
    if (uiState.breakdownTaskId === taskId) {
      closeModal("modal-breakdown");
    }

    showToast(`Completed "${task.title}".`, "success");

    if (
      !wasFocused &&
      topRecommended &&
      selected &&
      selected.task.id !== topRecommended.task.id
    ) {
      recordPreferenceOverride(topRecommended, selected);
    }

    saveState();
    renderAll();
  }

  function restoreTask(taskId) {
    const task = appState.tasks.find((t) => t.id === taskId);
    if (!task) return;
    task.completed = false;
    saveState();
    renderAll();
    showToast(`Restored "${task.title}" to active queue.`, "info");
  }

  function deleteTask(taskId) {
    const idx = appState.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return;
    const removed = appState.tasks[idx];
    appState.tasks.splice(idx, 1);

    if (uiState.focusedTaskId === taskId) {
      clearFocusMode(false);
    }
    if (uiState.breakdownTaskId === taskId) {
      closeModal("modal-breakdown");
    }

    saveState();
    renderAll();
    showToast(`Deleted "${removed.title}".`, "info");
  }

  function updateCourseUnderstanding(courseId, newLevel) {
    const course = appState.courses.find((c) => c.id === courseId);
    if (!course) return;
    course.understanding = ML.clamp(Number(newLevel), 1, 5);
    saveState();
    renderAll();
    if (uiState.breakdownTaskId) {
      renderBreakdownModalContent(uiState.breakdownTaskId);
    }
  }

  function handleAddCourse(e) {
    e.preventDefault();
    const nameEl = document.getElementById("course-name-input");
    const creditsEl = document.getElementById("course-credits-select");
    const understandingEl = document.getElementById(
      "course-understanding-select",
    );

    const name = nameEl.value.trim();
    if (!name) {
      showToast("Please enter a course name.", "warning");
      nameEl.focus();
      return;
    }

    const newCourse = {
      id: `crs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      credits: ML.clamp(Number(creditsEl.value), 1, 5),
      understanding: ML.clamp(Number(understandingEl.value), 1, 5),
    };

    appState.courses.push(newCourse);
    nameEl.value = "";
    saveState();
    renderAll();
    showToast(`Added course "${name}" (${newCourse.credits} ECTS).`, "success");
  }

  function deleteCourse(courseId) {
    const usedByTasks = appState.tasks.some((t) => t.courseId === courseId);
    if (usedByTasks) {
      showToast(
        "Cannot delete a course that still has assigned tasks.",
        "warning",
      );
      return;
    }
    const idx = appState.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return;
    const removed = appState.courses[idx];
    appState.courses.splice(idx, 1);
    saveState();
    renderAll();
    showToast(`Removed course "${removed.name}".`, "info");
  }

  function toggleCycleThreshold() {
    const wasProd = appState.cycleThreshold === 20;
    appState.cycleThreshold = wasProd ? 3 : 20;
    const validOverrides = getValidOverrides();

    if (
      wasProd &&
      validOverrides.length >= 3 &&
      appState.weightHistory.length === 0
    ) {
      runRollingAdaptation(validOverrides);
    } else {
      appState.pendingOverrides =
        validOverrides.length >= appState.cycleThreshold
          ? validOverrides.slice(-appState.cycleThreshold)
          : validOverrides.slice();
      showToast(
        appState.cycleThreshold === 3
          ? "Switched to Demo Mode: warm-up 3, then rolling 3-override adaptation."
          : "Switched to Production Mode: warm-up 20, then rolling 20-override adaptation.",
        "info",
      );
    }
    saveState();
    renderAll();
  }

  function loadSamplePreset() {
    const sample = createSampleSemester();
    appState.courses = sample.courses;
    appState.tasks = sample.tasks;
    clearFocusMode(false);
    saveState();
    renderAll();
    showToast("Loaded LUT sample semester (5 courses, 7 tasks).", "success");
  }

  function resetAIState() {
    appState.weights = { ...ML.DEFAULT_WEIGHTS };
    appState.pendingOverrides = [];
    appState.allOverrideLogs = [];
    appState.weightHistory = [];
    saveState();
    renderAll();
    if (uiState.breakdownTaskId) {
      renderBreakdownModalContent(uiState.breakdownTaskId);
    }
    showToast(
      "Reset AI weights to baseline (45 / 20 / 15 / 20) and cleared logs.",
      "info",
    );
  }

  // =========================================================================
  // Study Focus Timer Controls
  // =========================================================================

  function stopFocusTimer() {
    if (uiState.timerIntervalId !== null) {
      window.clearInterval(uiState.timerIntervalId);
      uiState.timerIntervalId = null;
    }
    uiState.timerRunning = false;
  }

  function toggleFocusTimer() {
    if (!uiState.focusedTaskId) return;
    if (uiState.timerRunning) {
      stopFocusTimer();
      renderFocusCard();
      return;
    }

    if (uiState.timerSeconds <= 0) {
      uiState.timerSeconds = FOCUS_DURATION_SECONDS;
    }
    uiState.timerRunning = true;
    uiState.timerIntervalId = window.setInterval(() => {
      uiState.timerSeconds -= 1;
      if (uiState.timerSeconds <= 0) {
        uiState.timerSeconds = 0;
        stopFocusTimer();
        showToast("25-minute focus session complete!", "success");
      }
      const displayEl = document.getElementById("focus-timer-display");
      if (displayEl) displayEl.textContent = formatTimer(uiState.timerSeconds);
      if (!uiState.timerRunning) renderFocusCard();
    }, 1000);
    renderFocusCard();
  }

  function resetFocusTimer() {
    stopFocusTimer();
    uiState.timerSeconds = FOCUS_DURATION_SECONDS;
    renderFocusCard();
  }

  function clearFocusMode(shouldRender = true) {
    stopFocusTimer();
    uiState.focusedTaskId = null;
    uiState.timerSeconds = FOCUS_DURATION_SECONDS;
    if (shouldRender) renderAll();
  }

  // =========================================================================
  // Calendar & .ics Schedule Import
  // =========================================================================

  function buildSampleTimeEditICS() {
    const today = new Date();
    const day0 = ML.toLocalDateStr(today);
    const day1 = ML.addDaysToDateStr(day0, 1);
    const day2 = ML.addDaysToDateStr(day0, 2);
    const day3 = ML.addDaysToDateStr(day0, 3);
    const day4 = ML.addDaysToDateStr(day0, 4);
    const day7 = ML.addDaysToDateStr(day0, 7);
    const day8 = ML.addDaysToDateStr(day0, 8);
    const day9 = ML.addDaysToDateStr(day0, 9);

    const compact = (dateStr) => dateStr.replace(/-/g, "");

    const events = [
      {
        uid: "te-1",
        d: day0,
        s: "101500",
        e: "114500",
        sum: "Smart Systems Lecture",
        loc: "LUT 1314",
      },
      {
        uid: "te-2",
        d: day0,
        s: "141500",
        e: "154500",
        sum: "Basic Chinese I Practice",
        loc: "LUT 2408",
      },
      {
        uid: "te-3",
        d: day1,
        s: "091500",
        e: "110000",
        sum: "Smart Systems Lab",
        loc: "Lab A104",
      },
      {
        uid: "te-4",
        d: day2,
        s: "121500",
        e: "134500",
        sum: "Database Systems Exam Review",
        loc: "LUT 1316",
      },
      // Day +3 intentionally packs >4h of classes alongside "Smart Systems Reading Brief" to demonstrate Busy Day Warning
      {
        uid: "te-5",
        d: day3,
        s: "081500",
        e: "100000",
        sum: "Database Systems Lecture",
        loc: "LUT 1316",
      },
      {
        uid: "te-6",
        d: day3,
        s: "101500",
        e: "120000",
        sum: "Discrete Mathematics Exercise",
        loc: "LUT 2310",
      },
      {
        uid: "te-7",
        d: day3,
        s: "131500",
        e: "150000",
        sum: "Computer Networks Lab",
        loc: "Lab B210",
      },
      {
        uid: "te-8",
        d: day4,
        s: "101500",
        e: "114500",
        sum: "Computer Networks Lecture",
        loc: "LUT 1314",
      },
      {
        uid: "te-9",
        d: day7,
        s: "101500",
        e: "114500",
        sum: "Smart Systems Lecture",
        loc: "LUT 1314",
      },
      {
        uid: "te-10",
        d: day8,
        s: "081500",
        e: "100000",
        sum: "Database Systems Lecture",
        loc: "LUT 1316",
      },
      {
        uid: "te-11",
        d: day9,
        s: "131500",
        e: "150000",
        sum: "Computer Networks Seminar",
        loc: "LUT 2310",
      },
    ];

    const blocks = events.map((ev) =>
      [
        "BEGIN:VEVENT",
        `UID:${ev.uid}@timeedit.lut.fi`,
        `DTSTART;TZID=Europe/Helsinki:${compact(ev.d)}T${ev.s}`,
        `DTEND;TZID=Europe/Helsinki:${compact(ev.d)}T${ev.e}`,
        `SUMMARY:${ev.sum}`,
        `LOCATION:${ev.loc}`,
        "END:VEVENT",
      ].join("\r\n"),
    );

    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//TimeEdit//LUT University Sample//EN",
      ...blocks,
      "END:VCALENDAR",
    ].join("\r\n");
  }

  function applyImportedIcsText(icsText, sourceLabel) {
    const parsed = ML.parseICS(icsText);
    if (parsed.length === 0) {
      uiState.icsNotice = {
        type: "warning",
        message: `No calendar events (VEVENT blocks) were found in ${sourceLabel}. Ensure it is a valid .ics export.`,
      };
      renderCalendarPage();
      showToast("No VEVENT entries found in .ics input.", "warning");
      return;
    }

    appState.calendar.events = parsed;
    uiState.dayEventsExpanded = false;
    const viewedPrefix = `${uiState.calendarYear}-${String(uiState.calendarMonth + 1).padStart(2, "0")}`;
    const hasEventInViewedMonth = parsed.some((ev) =>
      ev.date.startsWith(viewedPrefix),
    );
    if (!hasEventInViewedMonth && parsed[0]) {
      const firstDate = ML.parseLocalDate(parsed[0].date);
      if (firstDate) {
        uiState.calendarYear = firstDate.getFullYear();
        uiState.calendarMonth = firstDate.getMonth();
        uiState.selectedDate = parsed[0].date;
      }
    }
    uiState.icsNotice = {
      type: "success",
      message: `Imported ${parsed.length} scheduled class event${parsed.length === 1 ? "" : "s"} from ${sourceLabel}.`,
    };
    saveState();
    renderCalendarPage();
    showToast(`Imported ${parsed.length} calendar events.`, "success");
  }

  async function handleFetchIcsUrl() {
    const urlInput = document.getElementById("ics-url-input");
    const fetchBtn = document.getElementById("btn-fetch-ics");
    const url = urlInput.value.trim();

    if (!url) {
      showToast("Paste a TimeEdit .ics URL first.", "warning");
      urlInput.focus();
      return;
    }

    appState.calendar.icsUrl = url;
    saveState();

    fetchBtn.disabled = true;
    fetchBtn.textContent = "Fetching...";

    try {
      const response = await fetch(url, { method: "GET" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const text = await response.text();
      applyImportedIcsText(text, "remote URL");
    } catch (_err) {
      uiState.icsNotice = {
        type: "warning",
        message:
          'Browser CORS security prevented fetching that external URL directly in client-side JS. Download the .ics file from TimeEdit and click "Upload .ics File", or click "Load Sample TimeEdit" to test immediately offline.',
      };
      renderCalendarPage();
      showToast(
        "Direct URL fetch blocked by CORS — use Upload .ics File or Load Sample.",
        "warning",
      );
    } finally {
      fetchBtn.disabled = false;
      fetchBtn.textContent = "Fetch URL";
    }
  }

  function handleUploadIcsFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      applyImportedIcsText(String(reader.result || ""), file.name);
    };
    reader.onerror = () => {
      uiState.icsNotice = {
        type: "warning",
        message: `Could not read "${file.name}". Please try another .ics file.`,
      };
      renderCalendarPage();
    };
    reader.readAsText(file);
  }

  function handleLoadSampleIcs() {
    const sampleIcs = buildSampleTimeEditICS();
    applyImportedIcsText(sampleIcs, "Sample TimeEdit LUT Schedule");
  }

  function handleClearIcs() {
    appState.calendar.icsUrl = "";
    appState.calendar.events = [];
    uiState.dayEventsExpanded = false;
    uiState.icsNotice = null;
    const urlInput = document.getElementById("ics-url-input");
    if (urlInput) urlInput.value = "";
    saveState();
    renderCalendarPage();
    showToast("Cleared imported .ics events.", "info");
  }

  // =========================================================================
  // Modals & Navigation
  // =========================================================================

  function switchPage(pageName) {
    uiState.activePage = pageName;
    const pages = ["dashboard", "calendar", "log"];
    for (const p of pages) {
      const section = document.getElementById(`page-${p}`);
      const tab = document.getElementById(`nav-${p}`);
      const active = p === pageName;
      if (section) {
        section.hidden = !active;
        section.classList.toggle("is-active", active);
      }
      if (tab) {
        tab.classList.toggle("is-active", active);
        if (active) {
          tab.setAttribute("aria-current", "page");
        } else {
          tab.removeAttribute("aria-current");
        }
      }
    }
    renderAll();
    window.scrollTo(0, 0);
  }

  function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    uiState.lastFocusedElement = document.activeElement;
    modal.hidden = false;

    const focusTarget = modal.querySelector(
      "input, select, button[data-close-modal]",
    );
    if (focusTarget) focusTarget.focus();
  }

  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    if (modalId === "modal-breakdown") {
      uiState.breakdownTaskId = null;
    }
    if (
      uiState.lastFocusedElement &&
      typeof uiState.lastFocusedElement.focus === "function"
    ) {
      uiState.lastFocusedElement.focus();
    }
    uiState.lastFocusedElement = null;
  }

  function openBreakdownModal(taskId) {
    uiState.breakdownTaskId = taskId;
    renderBreakdownModalContent(taskId);
    openModal("modal-breakdown");
  }

  // =========================================================================
  // Rendering Functions
  // =========================================================================

  function renderHeader() {
    document.getElementById("header-course-count").textContent = String(
      appState.courses.length,
    );

    const toggleBtn = document.getElementById("btn-toggle-cycle");
    const labelEl = document.getElementById("cycle-mode-label");
    const isProd = appState.cycleThreshold === 20;
    toggleBtn.classList.toggle("is-prod-mode", isProd);
    labelEl.textContent = isProd ? "Cycle: Prod (20)" : "Cycle: Demo (3)";
  }

  function renderCourseSelect() {
    const select = document.getElementById("task-course-select");
    if (!select) return;
    const prevValue = select.value;

    if (appState.courses.length === 0) {
      select.innerHTML =
        '<option value="">No courses — click + to add</option>';
      return;
    }

    select.innerHTML = appState.courses
      .map((c) => {
        const uLabel = ML.UNDERSTANDING_LABELS[c.understanding] || "Average";
        return `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${c.credits} ECTS · ${c.understanding}/5 ${escapeHtml(uLabel)})</option>`;
      })
      .join("");

    if (prevValue && appState.courses.some((c) => c.id === prevValue)) {
      select.value = prevValue;
    }
  }

  function renderDashboardPage() {
    const coursesById = getCoursesMap();
    const ranked = ML.rankTasks(appState.tasks, coursesById, appState.weights);
    const completed = appState.tasks.filter((t) => t.completed);

    document.getElementById("active-task-count").textContent =
      `${ranked.length} active`;
    renderRankedTaskList(ranked);
    renderCompletedList(completed, coursesById);
    renderUrgentTasks(ranked);
    renderFocusCard(ranked);
    renderAIStatusWidget();
  }

  function buildDemoSignalBadgeHtml(item, topItem) {
    if (appState.cycleThreshold !== 3 || !topItem || item.task.id === topItem.task.id) {
      return "";
    }

    const positiveDeltas = ML.FACTORS.map((f) => ({
      factor: f,
      delta: Math.max(0, item.scores[f] - topItem.scores[f]),
    }))
      .filter((entry) => entry.delta > 0)
      .sort((a, b) => b.delta - a.delta);

    if (positiveDeltas.length === 0) {
      return `<span class="badge badge-filtered mono" title="No feature exceeds #1; logged transparently but ignored by weight adaptation">Filtered (Δ=0 vs #1)</span>`;
    }

    const parts = positiveDeltas
      .slice(0, 2)
      .map((entry) => `+${entry.delta} ${ML.FACTOR_META[entry.factor].short}`);
    return `<span class="badge badge-signal mono" title="Override signal vs #1 if selected">Signal: ${escapeHtml(parts.join(" · "))}</span>`;
  }

  function renderRankedTaskList(ranked) {
    const container = document.getElementById("ranked-task-list");
    if (!container) return;

    if (ranked.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <strong>All caught up — no active tasks</strong>
          Add a new task above or click <strong>Load Sample</strong> in the header to restore the LUT demo preset.
        </div>
      `;
      return;
    }

    const topItem = ranked[0] || null;

    container.innerHTML = ranked
      .map((item, idx) => {
        const rank = idx + 1;
        const isTop = rank === 1;
        const isFocused = uiState.focusedTaskId === item.task.id;
        const course = item.course;
        const courseName = course ? course.name : "Unknown Course";
        const credits = course ? course.credits : 3;
        const understanding = course ? course.understanding : 3;
        const uLabel = ML.UNDERSTANDING_LABELS[understanding] || "Average";
        const daysBadgeText = formatDeadlineLabel(
          item.calendarDays,
          item.task.deadline,
        );
        const daysBadgeCls = getDeadlineBadgeClass(item.scores.deadline);
        const signalBadgeHtml = buildDemoSignalBadgeHtml(item, topItem);

        let deltaBadgeHtml = "";
        if (item.weightsAdapted && item.delta !== 0) {
          const sign = item.delta > 0 ? "+" : "";
          const deltaCls = item.delta > 0 ? "is-positive" : "is-negative";
          deltaBadgeHtml = `<span class="score-delta mono ${deltaCls}">${sign}${item.delta.toFixed(1)} AI</span>`;
        }

        return `
          <article
            class="task-card${isTop ? " is-top-recommended" : ""}${isFocused ? " is-focused" : ""}"
            data-task-id="${escapeHtml(item.task.id)}"
            tabindex="0"
            role="listitem"
            aria-label="Rank ${rank}: ${escapeHtml(item.task.title)}, Priority Score ${item.priorityScore.toFixed(1)}"
          >
            <div class="task-card-left">
              <div class="rank-badge mono" aria-hidden="true">#${rank}</div>
              <div class="task-main-info">
                <div class="task-title-row">
                  <h3 class="task-title">${escapeHtml(item.task.title)}</h3>
                  ${isTop ? '<span class="badge badge-primary">Top Recommended</span>' : ""}
                  ${isFocused ? '<span class="badge badge-success">Focusing</span>' : ""}
                </div>
                <div class="task-meta-row">
                  <span class="badge badge-neutral">${escapeHtml(courseName)} · ${credits} ECTS · ${escapeHtml(uLabel)} ${understanding}/5</span>
                  <span class="badge badge-neutral">${escapeHtml(item.task.type)}</span>
                  <span class="badge ${daysBadgeCls} mono">${escapeHtml(daysBadgeText)}</span>
                  ${signalBadgeHtml}
                </div>
              </div>
            </div>

            <div class="task-card-right">
              <div class="score-block">
                <span class="score-value mono">${item.priorityScore.toFixed(1)}</span>
                ${deltaBadgeHtml}
              </div>
              <div class="task-actions">
                <button
                  type="button"
                  class="btn ${isFocused ? "btn-primary" : "btn-secondary"} btn-sm"
                  data-action="focus"
                  data-task-id="${escapeHtml(item.task.id)}"
                >
                  ${isFocused ? "Focusing" : "Focus"}
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  data-action="done"
                  data-task-id="${escapeHtml(item.task.id)}"
                >
                  Done
                </button>
                <button
                  type="button"
                  class="btn btn-ghost-danger btn-sm"
                  data-action="delete"
                  data-task-id="${escapeHtml(item.task.id)}"
                  aria-label="Delete ${escapeHtml(item.task.title)}"
                >
                  Delete
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderCompletedList(completed, coursesById) {
    const toggleBtn = document.getElementById("btn-toggle-completed");
    const countLabel = document.getElementById("completed-count-label");
    const listEl = document.getElementById("completed-task-list");

    countLabel.textContent = `Completed Tasks (${completed.length})`;
    toggleBtn.setAttribute("aria-expanded", String(uiState.completedExpanded));
    listEl.hidden = !uiState.completedExpanded;

    if (!uiState.completedExpanded) return;

    if (completed.length === 0) {
      listEl.innerHTML =
        '<div class="completed-item"><span class="completed-item-meta">No completed tasks yet.</span></div>';
      return;
    }

    listEl.innerHTML = completed
      .map((task) => {
        const course = coursesById[task.courseId];
        return `
          <div class="completed-item">
            <div>
              <div class="completed-item-title">${escapeHtml(task.title)}</div>
              <div class="completed-item-meta">${escapeHtml(course ? course.name : "Course")} · ${escapeHtml(task.type)} · ${escapeHtml(task.deadline)}</div>
            </div>
            <div class="task-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-action="restore" data-task-id="${escapeHtml(task.id)}">Restore</button>
              <button type="button" class="btn btn-ghost-danger btn-xs" data-action="delete" data-task-id="${escapeHtml(task.id)}">Delete</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderUrgentTasks(ranked) {
    const urgent = ranked.filter((item) => item.scores.deadline >= 90);
    document.getElementById("urgent-task-count").textContent = String(
      urgent.length,
    );
    const listEl = document.getElementById("urgent-task-list");

    if (urgent.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          No urgent deadlines within the next 3 days.
        </div>
      `;
      return;
    }

    listEl.innerHTML = urgent
      .map((item) => {
        const isFocused = uiState.focusedTaskId === item.task.id;
        const courseName = item.course ? item.course.name : "Unknown";
        const daysText = formatDeadlineLabel(
          item.calendarDays,
          item.task.deadline,
        );
        return `
          <article
            class="urgent-item${isFocused ? " is-focused" : ""}"
            data-task-id="${escapeHtml(item.task.id)}"
            tabindex="0"
            aria-label="Urgent task: ${escapeHtml(item.task.title)}, Score ${item.priorityScore.toFixed(1)}"
          >
            <div class="urgent-item-top">
              <div>
                <h3 class="urgent-item-title">${escapeHtml(item.task.title)}</h3>
                <div class="completed-item-meta">${escapeHtml(courseName)} · ${escapeHtml(daysText)}</div>
              </div>
              <span class="badge badge-danger mono">${item.priorityScore.toFixed(1)}</span>
            </div>
            <div class="urgent-item-bottom">
              <span class="badge badge-neutral">${escapeHtml(item.task.type)}</span>
              <div class="urgent-item-actions">
                <button
                  type="button"
                  class="btn ${isFocused ? "btn-primary" : "btn-secondary"} btn-xs"
                  data-action="focus"
                  data-task-id="${escapeHtml(item.task.id)}"
                >
                  ${isFocused ? "Focusing" : "Focus"}
                </button>
                <button type="button" class="btn btn-secondary btn-xs" data-action="done" data-task-id="${escapeHtml(item.task.id)}">Done</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderFocusCard(rankedArg) {
    const panel = document.getElementById("active-focus-panel");
    if (!panel) return;

    if (!uiState.focusedTaskId) {
      panel.hidden = true;
      return;
    }

    const coursesById = getCoursesMap();
    const ranked =
      rankedArg || ML.rankTasks(appState.tasks, coursesById, appState.weights);
    const item = ranked.find(
      (entry) => entry.task.id === uiState.focusedTaskId,
    );

    if (!item) {
      clearFocusMode(false);
      panel.hidden = true;
      return;
    }

    panel.hidden = false;
    document.getElementById("focus-heading").textContent = item.task.title;
    const courseName = item.course ? item.course.name : "Unknown Course";
    document.getElementById("focus-task-meta").textContent =
      `${courseName} · ${item.task.type} · Score ${item.priorityScore.toFixed(1)}`;
    document.getElementById("focus-timer-display").textContent = formatTimer(
      uiState.timerSeconds,
    );
    document.getElementById("btn-timer-toggle").textContent =
      uiState.timerRunning ? "Pause" : "Start";
  }

  function renderAIStatusWidget() {
    const adapted = ML.areWeightsAdapted(appState.weights);
    const badgeEl = document.getElementById("ai-adapted-badge");
    badgeEl.textContent = adapted ? "Adapted" : "Baseline";
    badgeEl.className = `badge mono ${adapted ? "badge-primary" : "badge-neutral"}`;

    const pillsContainer = document.getElementById("ai-mini-pills");
    pillsContainer.innerHTML = ML.FACTORS.map((f) => {
      const meta = ML.FACTOR_META[f];
      const w = appState.weights[f];
      const changed = Math.abs(w - ML.DEFAULT_WEIGHTS[f]) >= 0.001;
      return `
          <div class="weight-mini-pill mono${changed ? " is-adapted" : ""}" title="${escapeHtml(meta.label)}: ${formatPercentOne(w)}">
            ${meta.code} ${formatPercentCompact(w)}
          </div>
        `;
    }).join("");

    const validCount = getValidOverrides().length;
    const threshold = appState.cycleThreshold;
    const isWarmedUp = validCount >= threshold;
    const pct = isWarmedUp
      ? 100
      : Math.min(100, Math.round((validCount / threshold) * 100));

    document.getElementById("ai-cycle-progress-text").textContent = isWarmedUp
      ? `Active (Rolling window: ${threshold})`
      : `Warm-up: ${validCount} / ${threshold}`;
    const bar = document.getElementById("ai-cycle-progressbar");
    bar.setAttribute("aria-valuemax", String(threshold));
    bar.setAttribute("aria-valuenow", String(Math.min(validCount, threshold)));
    document.getElementById("ai-cycle-progress-fill").style.width = `${pct}%`;
  }

  // =========================================================================
  // Calendar Rendering
  // =========================================================================

  function renderCalendarPage() {
    const urlInput = document.getElementById("ics-url-input");
    if (
      urlInput &&
      urlInput.value !== appState.calendar.icsUrl &&
      document.activeElement !== urlInput
    ) {
      urlInput.value = appState.calendar.icsUrl;
    }

    const events = appState.calendar.events || [];
    document.getElementById("ics-event-count").textContent =
      `${events.length} class${events.length === 1 ? "" : "es"}`;

    const bannerEl = document.getElementById("ics-status-banner");
    if (uiState.icsNotice) {
      bannerEl.hidden = false;
      bannerEl.className = `inline-notice is-${uiState.icsNotice.type}`;
      bannerEl.textContent = uiState.icsNotice.message;
    } else {
      bannerEl.hidden = true;
    }

    const year = uiState.calendarYear;
    const month = uiState.calendarMonth;
    const monthDate = new Date(year, month, 1);
    document.getElementById("calendar-month-label").textContent =
      monthDate.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      });

    const coursesById = getCoursesMap();
    const ranked = ML.rankTasks(appState.tasks, coursesById, appState.weights);
    const tasksByDate = {};
    for (const item of ranked) {
      const d = item.task.deadline;
      if (!tasksByDate[d]) tasksByDate[d] = [];
      tasksByDate[d].push(item);
    }

    const eventsByDate = {};
    for (const ev of events) {
      if (!eventsByDate[ev.date]) eventsByDate[ev.date] = [];
      eventsByDate[ev.date].push(ev);
    }

    // Monday-first 6x7 (or 5x7) grid
    const firstDayOfWeek = (new Date(year, month, 1).getDay() + 6) % 7; // Mon=0 .. Sun=6
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;
    const gridStart = new Date(year, month, 1 - firstDayOfWeek);
    const todayStr = ML.toLocalDateStr(new Date());

    const gridEl = document.getElementById("calendar-grid");
    const cells = [];

    for (let i = 0; i < totalCells; i += 1) {
      const cellDate = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + i,
      );
      const dateStr = ML.toLocalDateStr(cellDate);
      const isOutside = cellDate.getMonth() !== month;
      const isToday = dateStr === todayStr;
      const isSelected = dateStr === uiState.selectedDate;

      const dayTasks = tasksByDate[dateStr] || [];
      const dayEvents = eventsByDate[dateStr] || [];
      const load = ML.analyzeDayLoad(dateStr, dayTasks, dayEvents);

      const chipItems = [];
      for (const t of dayTasks) {
        let chipCls = "chip-planned";
        if (t.scores.deadline >= 90) chipCls = "chip-urgent";
        else if (t.scores.deadline === 70) chipCls = "chip-soon";
        chipItems.push(
          `<div class="cal-chip ${chipCls}" title="${escapeHtml(t.task.title)}">${escapeHtml(t.task.title)}</div>`,
        );
      }
      for (const ev of dayEvents) {
        const prefix =
          ev.startTime && ev.startTime !== "All day" ? `${ev.startTime} ` : "";
        chipItems.push(
          `<div class="cal-chip chip-class" title="${escapeHtml(prefix + ev.summary)}">${escapeHtml(prefix + ev.summary)}</div>`,
        );
      }

      const visibleChips = chipItems.slice(0, 3).join("");
      const overflowCount = chipItems.length > 3 ? chipItems.length - 3 : 0;

      cells.push(`
        <button
          type="button"
          class="cal-day-cell${isOutside ? " is-outside" : ""}${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}"
          data-date="${dateStr}"
          role="gridcell"
          aria-selected="${isSelected}"
          aria-label="${dateStr}, ${dayTasks.length} deadlines, ${dayEvents.length} classes"
        >
          <div class="cal-day-top">
            <span class="cal-day-num mono">${cellDate.getDate()}</span>
            ${load.isBusyWarning ? '<span class="cal-busy-flag" title="Busy day warning">Busy</span>' : ""}
          </div>
          <div class="cal-chips">
            ${visibleChips}
            ${overflowCount > 0 ? `<div class="cal-chip-more">+${overflowCount} more</div>` : ""}
          </div>
        </button>
      `);
    }

    gridEl.innerHTML = cells.join("");
    renderDayDetailPanel(tasksByDate, eventsByDate);
  }

  function renderDayDetailPanel(tasksByDate, eventsByDate) {
    const panel = document.getElementById("calendar-day-detail");
    if (!panel) return;

    const dateStr = uiState.selectedDate;
    const dayTasks = tasksByDate[dateStr] || [];
    const dayEvents = eventsByDate[dateStr] || [];
    const load = ML.analyzeDayLoad(dateStr, dayTasks, dayEvents);

    const parsedDate = ML.parseLocalDate(dateStr);
    const niceDate = parsedDate
      ? parsedDate.toLocaleDateString(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : dateStr;

    const warningHtml = load.isBusyWarning
      ? `
        <div class="busy-warning-box" role="alert">
          <strong>Busy Day Warning</strong>
          <span>${escapeHtml(load.reasons.join(" & "))}. Consider starting these tasks earlier.</span>
        </div>
      `
      : "";

    const tasksHtml =
      dayTasks.length > 0
        ? dayTasks
            .map((item) => {
              const courseName = item.course ? item.course.name : "Unknown";
              return `
                <div class="detail-row">
                  <div class="detail-row-title">${escapeHtml(item.task.title)}</div>
                  <div class="detail-row-meta">
                    ${escapeHtml(courseName)} · ${escapeHtml(item.task.type)} ·
                    <strong class="mono">Score ${item.priorityScore.toFixed(1)}</strong>
                  </div>
                </div>
              `;
            })
            .join("")
        : '<div class="detail-row"><span class="detail-row-meta">No active task deadlines on this date.</span></div>';

    const visibleEvents =
      dayEvents.length > 3 && !uiState.dayEventsExpanded
        ? dayEvents.slice(0, 3)
        : dayEvents;

    const eventsHtml =
      visibleEvents.length > 0
        ? visibleEvents
            .map((ev) => {
              const timeStr = ev.allDay
                ? "All day"
                : `${ev.startTime}–${ev.endTime}`;
              const subInfo = ev.details || ev.location || "";
              const subText = subInfo ? `${timeStr} · ${subInfo}` : timeStr;
              return `
                <div class="detail-row">
                  <div class="detail-row-title detail-row-title-clamp" title="${escapeHtml(ev.summary)}">${escapeHtml(ev.summary)}</div>
                  <div class="detail-row-sub mono" title="${escapeHtml(subText)}">${escapeHtml(subText)}</div>
                </div>
              `;
            })
            .join("")
        : '<div class="detail-row"><span class="detail-row-meta">No imported .ics classes on this date.</span></div>';

    const eventsToggleHtml =
      dayEvents.length > 3
        ? `<button
            type="button"
            class="btn btn-secondary btn-xs btn-block detail-toggle-btn"
            data-action="toggle-day-events"
            aria-expanded="${uiState.dayEventsExpanded}"
          >${uiState.dayEventsExpanded ? "Show less ▴" : `Show all ${dayEvents.length} classes ▾`}</button>`
        : "";

    panel.innerHTML = `
      <div class="day-detail-header">
        <h3 class="day-detail-title">${escapeHtml(niceDate)}</h3>
        <p class="day-detail-sub mono">${dayTasks.length} deadline(s) · ${dayEvents.length} class(es) (${load.lectureHours}h)</p>
      </div>
      ${warningHtml}
      <div class="day-detail-scroll">
        <div>
          <h4 class="detail-section-label">Task Deadlines</h4>
          <div class="detail-list">${tasksHtml}</div>
        </div>
        <div>
          <h4 class="detail-section-label">Imported Schedule (.ics)</h4>
          <div class="detail-list">${eventsHtml}</div>
          ${eventsToggleHtml}
        </div>
      </div>
    `;
  }

  // =========================================================================
  // Page 3: Model & Log Rendering
  // =========================================================================

  function renderLogPage() {
    const w = appState.weights;
    const validCount = getValidOverrides().length;
    const threshold = appState.cycleThreshold;
    const isWarmedUp = validCount >= threshold;

    document.getElementById("log-cycle-mode-badge").textContent =
      threshold === 3 ? "Demo Threshold: 3" : "Prod Threshold: 20";
    const logPendingBadge = document.getElementById("log-pending-badge");
    logPendingBadge.textContent = isWarmedUp
      ? `Active (Rolling window: ${threshold})`
      : `Warm-up: ${validCount} / ${threshold}`;
    logPendingBadge.className = `badge mono ${isWarmedUp ? "badge-primary" : "badge-neutral"}`;

    const weightSum = ML.FACTORS.reduce((acc, f) => acc + w[f], 0);
    document.getElementById("log-weight-sum-badge").textContent =
      `Sum = ${weightSum.toFixed(3)} ✓`;

    // Live formula banner
    const formulaParts = ML.FACTORS.map((f) => {
      const meta = ML.FACTOR_META[f];
      const val = w[f].toFixed(3);
      const changed = Math.abs(w[f] - ML.DEFAULT_WEIGHTS[f]) >= 0.001;
      return `<span class="formula-term${changed ? " is-adapted" : ""}">(S_${meta.code} × ${val})</span>`;
    });
    document.getElementById("live-formula-banner").innerHTML =
      `Priority Score = ${formulaParts.join(" + ")}`;

    // Adaptive weights & safety bounds bars (0% - 60% visual scale)
    const maxScale = 0.6;
    const boundsPanel = document.getElementById("weights-bounds-panel");
    boundsPanel.innerHTML = ML.FACTORS.map((f) => {
      const meta = ML.FACTOR_META[f];
      const b = ML.WEIGHT_BOUNDS[f];
      const base = ML.DEFAULT_WEIGHTS[f];
      const curr = w[f];
      const diff = ML.round3(curr - base);
      const diffSign = diff > 0 ? "+" : "";
      const diffLabel =
        Math.abs(diff) >= 0.001
          ? ` (${diffSign}${(diff * 100).toFixed(1)}% vs baseline)`
          : " (baseline)";

      const guardLeftPct = (b.min / maxScale) * 100;
      const guardWidthPct = ((b.max - b.min) / maxScale) * 100;
      const barWidthPct = (curr / maxScale) * 100;
      const baseLeftPct = (base / maxScale) * 100;

      return `
          <div class="weight-bound-card">
            <div class="weight-bound-top">
              <span class="weight-bound-name">${escapeHtml(meta.label)} (W_${meta.code})</span>
              <span class="weight-bound-val mono">${curr.toFixed(3)} · ${formatPercentOne(curr)}</span>
            </div>
            <div class="weight-track-wrap" aria-hidden="true">
              <div class="weight-guardrail-zone" style="left: ${guardLeftPct.toFixed(2)}%; width: ${guardWidthPct.toFixed(2)}%;"></div>
              <div class="weight-active-bar" style="width: ${barWidthPct.toFixed(2)}%;"></div>
              <div class="weight-baseline-tick" style="left: ${baseLeftPct.toFixed(2)}%;" title="Baseline ${formatPercentOne(base)}"></div>
            </div>
            <div class="weight-bound-foot mono">
              <span>Bounds: ${(b.min * 100).toFixed(0)}%–${(b.max * 100).toFixed(0)}%</span>
              <span>Init: ${formatPercentOne(base)}${escapeHtml(diffLabel)}</span>
            </div>
          </div>
        `;
    }).join("");

    // Cycle adaptation history
    const history = appState.weightHistory;
    document.getElementById("cycle-count-badge").textContent =
      `${history.length} cycle${history.length === 1 ? "" : "s"}`;
    const historyEl = document.getElementById("cycle-history-list");

    if (history.length === 0) {
      const remaining = Math.max(0, threshold - validCount);
      historyEl.innerHTML = `
        <div class="empty-state">
          <strong>No adaptation steps completed yet</strong>
          Override the #1 top-ranked task ${remaining} more valid time${remaining === 1 ? "" : "s"} by clicking <strong>Focus</strong> or <strong>Done</strong> on a lower-ranked task to start rolling adaptation.
        </div>
      `;
    } else {
      historyEl.innerHTML = [...history]
        .reverse()
        .map((snap) => {
          const factorMeta = ML.FACTOR_META[snap.adaptedFactor] || {
            label: snap.adaptedFactor,
            short: snap.adaptedFactor,
          };
          const oldW = snap.oldWeights[snap.adaptedFactor];
          const newW = snap.newWeights[snap.adaptedFactor];
          const gains = snap.cumulativeGains || {};
          const winLabel = snap.windowSize
            ? `Rolling ${snap.windowSize}`
            : `Window`;

          const diffChips = ML.FACTORS.map((f) => {
            const m = ML.FACTOR_META[f];
            const prev = snap.oldWeights[f].toFixed(3);
            const next = snap.newWeights[f].toFixed(3);
            const cls =
              f === snap.adaptedFactor && !snap.bounded
                ? "badge-primary"
                : "badge-neutral";
            return `<span class="badge ${cls} mono">${m.code}: ${prev} → ${next}</span>`;
          }).join("");

          return `
            <div class="cycle-card">
              <div class="cycle-card-top">
                <span class="badge badge-primary mono">Step #${snap.cycleNumber} · ${winLabel}</span>
                ${snap.bounded ? '<span class="badge badge-warning">Ceiling Bounded</span>' : '<span class="badge badge-success">Adapted</span>'}
                <span class="completed-item-meta mono">${escapeHtml(formatTimestampShort(snap.timestamp))}</span>
              </div>
              <div class="cycle-transition">
                Dominant Signal: ${escapeHtml(factorMeta.label)} (${oldW.toFixed(3)} → ${newW.toFixed(3)})
              </div>
              <div class="cycle-gains mono">
                Window Gains: G_D=${gains.deadline || 0}, G_T=${gains.type || 0}, G_C=${gains.credit || 0}, G_K=${gains.gap || 0}
              </div>
              <div class="cycle-weights-diff">${diffChips}</div>
            </div>
          `;
        })
        .join("");
    }

    // Override logs table
    const logs = appState.allOverrideLogs;
    document.getElementById("override-count-badge").textContent =
      `${logs.length} override${logs.length === 1 ? "" : "s"}`;
    const tbody = document.getElementById("override-log-body");

    if (logs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="completed-item-meta" style="text-align:center; padding: 20px;">
            No preference overrides recorded yet.
          </td>
        </tr>
      `;
    } else {
      tbody.innerHTML = [...logs]
        .reverse()
        .map((rec) => {
          const d = rec.deltas || {};
          const totalDelta =
            Number(d.deadline || 0) +
            Number(d.type || 0) +
            Number(d.credit || 0) +
            Number(d.gap || 0);
          const statusPill =
            totalDelta === 0
              ? '<span class="badge badge-filtered mono" title="All Δ = 0 vs #1; ignored by weight adaptation">Filtered</span>'
              : '<span class="badge badge-success mono" title="Included in adaptation cycle">Counted</span>';
          const cell = (val) => {
            const num = Number(val || 0);
            return `<td class="num${num > 0 ? " delta-positive" : ""}">${num > 0 ? `+${num}` : "0"}</td>`;
          };
          return `
            <tr>
              <td class="mono">${escapeHtml(formatTimestampShort(rec.timestamp))}</td>
              <td>${escapeHtml(rec.recommendedTitle)}</td>
              <td>
                <div class="override-selected-cell">
                  <strong>${escapeHtml(rec.selectedTitle)}</strong>
                  ${statusPill}
                </div>
              </td>
              ${cell(d.deadline)}
              ${cell(d.type)}
              ${cell(d.credit)}
              ${cell(d.gap)}
            </tr>
          `;
        })
        .join("");
    }
  }

  // =========================================================================
  // Modals Rendering (Course Manager & Task Breakdown)
  // =========================================================================

  function renderCourseManagerModal() {
    const listEl = document.getElementById("course-manager-list");
    if (!listEl) return;

    if (appState.courses.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <strong>No courses yet</strong>
          Add your first course above to start organizing and scoring study tasks.
        </div>
      `;
      return;
    }

    listEl.innerHTML = appState.courses
      .map((course) => {
        const uLabel =
          ML.UNDERSTANDING_LABELS[course.understanding] || "Average";
        const used = appState.tasks.some((t) => t.courseId === course.id);
        const segButtons = [1, 2, 3, 4, 5]
          .map((lvl) => {
            const active = course.understanding === lvl;
            return `
              <button
                type="button"
                class="seg-btn${active ? " is-active" : ""}"
                data-action="set-understanding"
                data-course-id="${escapeHtml(course.id)}"
                data-level="${lvl}"
                title="${lvl}: ${escapeHtml(ML.UNDERSTANDING_LABELS[lvl])}"
                aria-pressed="${active}"
              >
                ${lvl}
              </button>
            `;
          })
          .join("");

        return `
          <div class="course-row">
            <div class="course-row-info">
              <div class="course-row-name">${escapeHtml(course.name)}</div>
              <div class="completed-item-meta mono">
                ${course.credits} ECTS (S_C=${course.credits * 20}) · Understanding ${course.understanding}/5 (${escapeHtml(uLabel)}, S_K=${(5 - course.understanding) * 25})
              </div>
            </div>
            <div class="course-row-controls">
              <div class="segmented-control" role="group" aria-label="Understanding level for ${escapeHtml(course.name)}">
                ${segButtons}
              </div>
              <button
                type="button"
                class="btn btn-ghost-danger btn-xs"
                data-action="delete-course"
                data-course-id="${escapeHtml(course.id)}"
                ${used ? 'disabled title="Remove tasks in this course before deleting"' : ""}
              >
                Delete
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderBreakdownModalContent(taskId) {
    const coursesById = getCoursesMap();
    const ranked = ML.rankTasks(appState.tasks, coursesById, appState.weights);
    const idx = ranked.findIndex((item) => item.task.id === taskId);
    const item = idx !== -1 ? ranked[idx] : null;

    if (!item) {
      closeModal("modal-breakdown");
      return;
    }

    const rank = idx + 1;
    const course = item.course;
    const courseName = course ? course.name : "Unknown Course";
    const credits = course ? course.credits : 3;
    const understanding = course ? course.understanding : 3;
    const uLabel = ML.UNDERSTANDING_LABELS[understanding] || "Average";

    document.getElementById("breakdown-rank-badge").textContent =
      `Rank #${rank}`;
    document.getElementById("modal-breakdown-title").textContent =
      item.task.title;
    document.getElementById("breakdown-meta").textContent =
      `${courseName} (${credits} ECTS) · ${item.task.type} · Due ${item.task.deadline} (${formatDeadlineLabel(item.calendarDays, item.task.deadline)})`;

    const deltaSign = item.delta > 0 ? "+" : "";
    const deltaStr = `${deltaSign}${item.delta.toFixed(1)}`;

    const factorRows = ML.FACTORS.map((f) => {
      const meta = ML.FACTOR_META[f];
      const rawFeatureScore = item.scores[f];
      const w = appState.weights[f];
      const contrib = item.contributions[f];
      const barPct =
        item.rawScore > 0 ? Math.min(100, (contrib / item.rawScore) * 100) : 0;

      let detailHint = "";
      if (f === "deadline") detailHint = `daysLeft = ${item.daysLeft}`;
      if (f === "type") detailHint = item.task.type;
      if (f === "credit") detailHint = `${credits} ECTS`;
      if (f === "gap")
        detailHint = `Understanding ${understanding}/5 (${uLabel})`;

      return `
        <div class="breakdown-row">
          <div class="breakdown-row-top">
            <span class="breakdown-row-title">${escapeHtml(meta.label)} <span class="completed-item-meta">(${escapeHtml(detailHint)})</span></span>
            <span class="breakdown-row-eq mono">${rawFeatureScore} × ${w.toFixed(3)} = <strong>${contrib.toFixed(2)}</strong></span>
          </div>
          <div class="contrib-track" aria-hidden="true">
            <div class="contrib-fill" style="width: ${barPct.toFixed(1)}%;"></div>
          </div>
        </div>
      `;
    }).join("");

    const understandingBtns = course
      ? [1, 2, 3, 4, 5]
          .map((lvl) => {
            const active = course.understanding === lvl;
            return `
              <button
                type="button"
                class="seg-btn${active ? " is-active" : ""}"
                data-action="modal-set-understanding"
                data-course-id="${escapeHtml(course.id)}"
                data-level="${lvl}"
                title="${lvl}: ${escapeHtml(ML.UNDERSTANDING_LABELS[lvl])}"
                aria-pressed="${active}"
              >
                ${lvl}
              </button>
            `;
          })
          .join("")
      : "";

    document.getElementById("breakdown-body").innerHTML = `
      <div class="breakdown-summary-grid">
        <div class="breakdown-stat">
          <div class="breakdown-stat-label">Personalized Score</div>
          <div class="breakdown-stat-value mono" style="color: var(--primary);">${item.priorityScore.toFixed(1)}</div>
        </div>
        <div class="breakdown-stat">
          <div class="breakdown-stat-label">Baseline Score (45/20/15/20)</div>
          <div class="breakdown-stat-value mono">${item.baselineScore.toFixed(1)}</div>
        </div>
        <div class="breakdown-stat">
          <div class="breakdown-stat-label">AI Adaptation Delta</div>
          <div class="breakdown-stat-value mono">${item.weightsAdapted ? deltaStr : "0.0"}</div>
        </div>
      </div>

      <div class="breakdown-rows">${factorRows}</div>

      ${
        course
          ? `
            <div class="breakdown-understanding-box">
              <div>
                <div class="weight-bound-name">Update "${escapeHtml(course.name)}" Understanding</div>
                <div class="completed-item-meta">Currently ${understanding}/5 (${escapeHtml(uLabel)}) → Knowledge Gap S_K = ${(5 - understanding) * 25}</div>
              </div>
              <div class="segmented-control" role="group" aria-label="Course understanding level">
                ${understandingBtns}
              </div>
            </div>
          `
          : ""
      }

      <div class="breakdown-footer-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="modal-focus" data-task-id="${escapeHtml(item.task.id)}">
          Focus Task
        </button>
        <button type="button" class="btn btn-success btn-sm" data-action="modal-done" data-task-id="${escapeHtml(item.task.id)}">
          Mark Done
        </button>
        <button type="button" class="btn btn-secondary btn-sm" data-close-modal="modal-breakdown">
          Close
        </button>
      </div>
    `;
  }

  function renderAll() {
    renderHeader();
    renderCourseSelect();
    renderDashboardPage();
    renderCalendarPage();
    renderLogPage();
    renderCourseManagerModal();
  }

  // =========================================================================
  // Event Binding
  // =========================================================================

  function initEventListeners() {
    // Navigation tabs
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        switchPage(tab.dataset.page);
      });
    });

    // Header controls
    document
      .getElementById("btn-open-courses")
      .addEventListener("click", () => openModal("modal-courses"));
    document
      .getElementById("btn-quick-add-course")
      .addEventListener("click", () => openModal("modal-courses"));
    document
      .getElementById("btn-toggle-cycle")
      .addEventListener("click", toggleCycleThreshold);
    document
      .getElementById("btn-load-sample")
      .addEventListener("click", loadSamplePreset);
    document
      .getElementById("btn-reset-ai")
      .addEventListener("click", resetAIState);

    // Quick-Add task form
    document
      .getElementById("quick-add-form")
      .addEventListener("submit", handleAddTask);

    // Ranked task list delegation (card click -> breakdown modal; action buttons -> focus/done/delete)
    const rankedList = document.getElementById("ranked-task-list");
    rankedList.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-action]");
      if (btn) {
        e.stopPropagation();
        const { action, taskId } = btn.dataset;
        if (action === "focus") focusTask(taskId);
        else if (action === "done") completeTask(taskId);
        else if (action === "delete") deleteTask(taskId);
        return;
      }

      const card = e.target.closest(".task-card");
      if (card && card.dataset.taskId) {
        openBreakdownModal(card.dataset.taskId);
      }
    });

    rankedList.addEventListener("keydown", (e) => {
      if (e.target.closest("button")) return;
      if (e.key === "Enter" || e.key === " ") {
        const card = e.target.closest(".task-card");
        if (card && card.dataset.taskId) {
          e.preventDefault();
          openBreakdownModal(card.dataset.taskId);
        }
      }
    });

    // Completed tasks footer
    document
      .getElementById("btn-toggle-completed")
      .addEventListener("click", () => {
        uiState.completedExpanded = !uiState.completedExpanded;
        renderDashboardPage();
      });

    document
      .getElementById("completed-task-list")
      .addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-action]");
        if (!btn) return;
        const { action, taskId } = btn.dataset;
        if (action === "restore") restoreTask(taskId);
        else if (action === "delete") deleteTask(taskId);
      });

    // Urgent tasks panel (card click -> breakdown modal; action buttons -> focus/done)
    const urgentList = document.getElementById("urgent-task-list");
    urgentList.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-action]");
      if (btn) {
        e.stopPropagation();
        const { action, taskId } = btn.dataset;
        if (action === "focus") focusTask(taskId);
        else if (action === "done") completeTask(taskId);
        return;
      }

      const itemEl = e.target.closest(".urgent-item");
      if (itemEl && itemEl.dataset.taskId) {
        openBreakdownModal(itemEl.dataset.taskId);
      }
    });

    urgentList.addEventListener("keydown", (e) => {
      if (e.target.closest("button")) return;
      if (e.key === "Enter" || e.key === " ") {
        const itemEl = e.target.closest(".urgent-item");
        if (itemEl && itemEl.dataset.taskId) {
          e.preventDefault();
          openBreakdownModal(itemEl.dataset.taskId);
        }
      }
    });

    // Focus timer controls
    document
      .getElementById("btn-clear-focus")
      .addEventListener("click", () => clearFocusMode(true));
    document
      .getElementById("btn-timer-toggle")
      .addEventListener("click", toggleFocusTimer);
    document
      .getElementById("btn-timer-reset")
      .addEventListener("click", resetFocusTimer);
    document
      .getElementById("btn-focus-complete")
      .addEventListener("click", () => {
        if (uiState.focusedTaskId) completeTask(uiState.focusedTaskId);
      });

    // Compact AI widget jump link
    document
      .getElementById("btn-inspect-log")
      .addEventListener("click", () => switchPage("log"));

    // Calendar controls
    document
      .getElementById("btn-fetch-ics")
      .addEventListener("click", handleFetchIcsUrl);
    document
      .getElementById("ics-url-input")
      .addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleFetchIcsUrl();
        }
      });
    document.getElementById("btn-upload-ics").addEventListener("click", () => {
      document.getElementById("ics-file-input").click();
    });
    document
      .getElementById("ics-file-input")
      .addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) handleUploadIcsFile(file);
        e.target.value = "";
      });
    document
      .getElementById("btn-load-sample-ics")
      .addEventListener("click", handleLoadSampleIcs);
    document
      .getElementById("btn-clear-ics")
      .addEventListener("click", handleClearIcs);

    document.getElementById("btn-cal-prev").addEventListener("click", () => {
      uiState.calendarMonth -= 1;
      if (uiState.calendarMonth < 0) {
        uiState.calendarMonth = 11;
        uiState.calendarYear -= 1;
      }
      renderCalendarPage();
    });

    document.getElementById("btn-cal-next").addEventListener("click", () => {
      uiState.calendarMonth += 1;
      if (uiState.calendarMonth > 11) {
        uiState.calendarMonth = 0;
        uiState.calendarYear += 1;
      }
      renderCalendarPage();
    });

    document.getElementById("btn-cal-today").addEventListener("click", () => {
      const now = new Date();
      const todayStr = ML.toLocalDateStr(now);
      if (uiState.selectedDate !== todayStr) {
        uiState.dayEventsExpanded = false;
      }
      uiState.calendarYear = now.getFullYear();
      uiState.calendarMonth = now.getMonth();
      uiState.selectedDate = todayStr;
      renderCalendarPage();
    });

    document.getElementById("calendar-grid").addEventListener("click", (e) => {
      const cell = e.target.closest(".cal-day-cell");
      if (!cell || !cell.dataset.date) return;
      if (uiState.selectedDate !== cell.dataset.date) {
        uiState.dayEventsExpanded = false;
      }
      uiState.selectedDate = cell.dataset.date;
      const parsed = ML.parseLocalDate(cell.dataset.date);
      if (parsed) {
        uiState.calendarYear = parsed.getFullYear();
        uiState.calendarMonth = parsed.getMonth();
      }
      renderCalendarPage();
    });

    document
      .getElementById("calendar-day-detail")
      .addEventListener("click", (e) => {
        const btn = e.target.closest('button[data-action="toggle-day-events"]');
        if (!btn) return;
        uiState.dayEventsExpanded = !uiState.dayEventsExpanded;
        renderCalendarPage();
      });

    // Course manager form & actions
    document
      .getElementById("add-course-form")
      .addEventListener("submit", handleAddCourse);
    document
      .getElementById("course-manager-list")
      .addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-action]");
        if (!btn) return;
        const { action, courseId, level } = btn.dataset;
        if (action === "set-understanding") {
          updateCourseUnderstanding(courseId, Number(level));
        } else if (action === "delete-course") {
          deleteCourse(courseId);
        }
      });

    // Breakdown modal interactive controls
    document.getElementById("breakdown-body").addEventListener("click", (e) => {
      const closeBtn = e.target.closest("[data-close-modal]");
      if (closeBtn) {
        closeModal(closeBtn.dataset.closeModal);
        return;
      }

      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const { action, courseId, level, taskId } = btn.dataset;
      if (action === "modal-set-understanding") {
        updateCourseUnderstanding(courseId, Number(level));
      } else if (action === "modal-focus") {
        closeModal("modal-breakdown");
        focusTask(taskId);
      } else if (action === "modal-done") {
        completeTask(taskId);
      }
    });

    // Modal close buttons, backdrop clicks & ESC key
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) {
          closeModal(backdrop.id);
        }
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!document.getElementById("modal-breakdown").hidden) {
          closeModal("modal-breakdown");
        } else if (!document.getElementById("modal-courses").hidden) {
          closeModal("modal-courses");
        }
      }
    });
  }

  function initDefaults() {
    const deadlineInput = document.getElementById("task-deadline-input");
    if (deadlineInput && !deadlineInput.value) {
      deadlineInput.value = ML.addDaysToDateStr(
        ML.toLocalDateStr(new Date()),
        3,
      );
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    initDefaults();
    initEventListeners();
    renderAll();
  });
})();
