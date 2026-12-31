"use strict";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const REGISTER_NO_RE = /^[A-Za-z0-9\-_/]+$/;

const COURSE_TONES = {
  "B.Sc. Computer Science": "tone-0",
  "B.Sc. Data Science": "tone-1",
  "B.Tech Information Technology": "tone-2",
  "B.Des. Interaction Design": "tone-3",
  "B.A. Economics": "tone-4",
  "B.Com. Accounting & Finance": "tone-5",
  "BBA Business Management": "tone-6",
  "M.Sc. Software Engineering": "tone-7",
};

function getToneClass(text) {
  if (COURSE_TONES[text]) return COURSE_TONES[text];
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) % 8;
  }
  return `tone-${hash}`;
}

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const state = {
  students: [],
  pendingConfirmAction: null,
  editingStudent: null,
};

// Elements
const els = {
  statTotal: document.getElementById("statTotal"),
  statCourses: document.getElementById("statCourses"),
  listCountText: document.getElementById("listCountText"),
  kpiTotal: document.getElementById("kpiTotal"),
  kpiTotalSub: document.getElementById("kpiTotalSub"),
  kpiCourses: document.getElementById("kpiCourses"),
  kpiCoursesSub: document.getElementById("kpiCoursesSub"),
  kpiTopCourse: document.getElementById("kpiTopCourse"),
  kpiTopCourseSub: document.getElementById("kpiTopCourseSub"),
  kpiLatestName: document.getElementById("kpiLatestName"),
  kpiLatestReg: document.getElementById("kpiLatestReg"),
  courseChart: document.getElementById("courseChart"),
  recentList: document.getElementById("recentList"),
  clearCourseFilterBtn: document.getElementById("clearCourseFilterBtn"),
  searchInput: document.getElementById("searchInput"),
  courseFilter: document.getElementById("courseFilter"),
  tableWrap: document.getElementById("tableWrap"),
  tableBody: document.getElementById("studentTableBody"),
  stateMessage: document.getElementById("stateMessage"),
  toastRegion: document.getElementById("toastRegion"),

  // Create form
  registerForm: document.getElementById("registerForm"),
  registerSubmitBtn: document.getElementById("registerSubmitBtn"),
  regFields: {
    name: { input: document.getElementById("regName"), error: document.getElementById("regNameError") },
    email: { input: document.getElementById("regEmail"), error: document.getElementById("regEmailError") },
    register_number: { input: document.getElementById("regNumber"), error: document.getElementById("regNumberError") },
    course: { input: document.getElementById("regCourse"), error: document.getElementById("regCourseError") },
  },

  // Edit modal
  editModal: document.getElementById("editModal"),
  editForm: document.getElementById("editForm"),
  editId: document.getElementById("editId"),
  editSubmitBtn: document.getElementById("editSubmitBtn"),
  editFields: {
    name: { input: document.getElementById("editName"), error: document.getElementById("editNameError") },
    email: { input: document.getElementById("editEmail"), error: document.getElementById("editEmailError") },
    register_number: { input: document.getElementById("editNumber"), error: document.getElementById("editNumberError") },
    course: { input: document.getElementById("editCourse"), error: document.getElementById("editCourseError") },
  },

  // Confirmation modal
  confirmModal: document.getElementById("confirmModal"),
  confirmTitle: document.getElementById("confirmTitle"),
  confirmMessage: document.getElementById("confirmMessage"),
  confirmDetail: document.getElementById("confirmDetail"),
  confirmAcceptBtn: document.getElementById("confirmAcceptBtn"),
  confirmCancelBtn: document.getElementById("confirmCancelBtn"),
};

// ---- Helpers ----

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastRegion.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 3600);
}

function clearFieldErrors(fieldMap) {
  Object.values(fieldMap).forEach(({ input, error }) => {
    input.removeAttribute("aria-invalid");
    error.textContent = "";
  });
}

function setFieldErrors(fieldMap, errors) {
  let firstInvalid = null;
  Object.entries(errors).forEach(([key, msg]) => {
    const entry = fieldMap[key];
    if (!entry) return;
    entry.input.setAttribute("aria-invalid", "true");
    entry.error.textContent = msg;
    if (!firstInvalid) firstInvalid = entry.input;
  });
  if (firstInvalid) firstInvalid.focus();
}

function readFormValues(fieldMap) {
  return {
    name: fieldMap.name.input.value.trim(),
    email: fieldMap.email.input.value.trim().toLowerCase(),
    register_number: fieldMap.register_number.input.value.trim().toUpperCase(),
    course: fieldMap.course.input.value.trim(),
  };
}

function validateStudent(values, excludeId = null) {
  const errors = {};

  if (!values.name) {
    errors.name = "Student name is required.";
  } else if (values.name.length < 2) {
    errors.name = "Student name must be at least 2 characters.";
  }

  if (!values.email) {
    errors.email = "Email address is required.";
  } else if (!EMAIL_RE.test(values.email)) {
    errors.email = "Please enter a valid email address.";
  }

  if (!values.register_number) {
    errors.register_number = "Register number is required.";
  } else if (values.register_number.length < 3 || values.register_number.length > 30) {
    errors.register_number = "Register number must be between 3 and 30 characters.";
  } else if (!REGISTER_NO_RE.test(values.register_number)) {
    errors.register_number = "Use only letters, numbers, hyphens (-), underscores (_), or slashes (/).";
  } else {
    const duplicate = state.students.find(
      (s) =>
        s.id !== excludeId &&
        s.register_number.toUpperCase() === values.register_number
    );
    if (duplicate) {
      errors.register_number = `Register number ${values.register_number} is already registered to ${duplicate.name}.`;
    }
  }

  if (!values.course) {
    errors.course = "Please select a course.";
  }

  return errors;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  let body = {};
  try {
    body = await response.json();
  } catch {
    body = {};
  }
  if (!response.ok) {
    const err = new Error(body.error || `Request failed (${response.status}).`);
    err.status = response.status;
    err.fields = body.fields || null;
    throw err;
  }
  return body;
}

// ---- Rendering ----

function updateCourseFilterOptions() {
  const selected = els.courseFilter.value;
  const courses = Array.from(new Set(state.students.map((s) => s.course))).sort();
  els.courseFilter.innerHTML = "";

  const allOpt = document.createElement("option");
  allOpt.value = "";
  allOpt.textContent = "All Courses";
  els.courseFilter.appendChild(allOpt);

  courses.forEach((course) => {
    const opt = document.createElement("option");
    opt.value = course;
    opt.textContent = course;
    els.courseFilter.appendChild(opt);
  });

  if (courses.includes(selected)) {
    els.courseFilter.value = selected;
  }
}

function getFilteredStudents() {
  const query = els.searchInput.value.trim().toLowerCase();
  const course = els.courseFilter.value;

  return state.students.filter((student) => {
    if (course && student.course !== course) return false;
    if (!query) return true;
    return (
      student.name.toLowerCase().includes(query) ||
      student.email.toLowerCase().includes(query) ||
      student.register_number.toLowerCase().includes(query) ||
      student.course.toLowerCase().includes(query)
    );
  });
}

function getToneIndex(text) {
  const tone = getToneClass(text);
  const idx = parseInt(tone.replace("tone-", ""), 10);
  return Number.isNaN(idx) ? 0 : idx;
}

function formatShortDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function renderDashboard() {
  const total = state.students.length;
  const counts = new Map();
  state.students.forEach((student) => {
    counts.set(student.course, (counts.get(student.course) || 0) + 1);
  });
  const sortedCourses = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return a[0].localeCompare(b[0]);
  });

  // KPI cards
  els.kpiTotal.textContent = String(total);
  els.kpiTotalSub.textContent =
    total === 0
      ? "No registrations yet"
      : `${total} ${total === 1 ? "student" : "students"} stored in SQLite`;

  els.kpiCourses.textContent = String(sortedCourses.length);
  els.kpiCoursesSub.textContent =
    sortedCourses.length === 0
      ? "Add a student to start"
      : `Across ${sortedCourses.length} ${sortedCourses.length === 1 ? "program" : "programs"}`;

  if (sortedCourses.length > 0) {
    const [topName, topCount] = sortedCourses[0];
    els.kpiTopCourse.textContent = topName;
    els.kpiTopCourse.title = topName;
    els.kpiTopCourseSub.textContent = `${topCount} ${topCount === 1 ? "student" : "students"} enrolled`;
  } else {
    els.kpiTopCourse.textContent = "—";
    els.kpiTopCourse.removeAttribute("title");
    els.kpiTopCourseSub.textContent = "No enrollments yet";
  }

  if (total > 0) {
    const latest = state.students[0];
    els.kpiLatestName.textContent = latest.name;
    els.kpiLatestName.title = latest.name;
    els.kpiLatestReg.textContent = `${latest.register_number} · ${formatShortDate(latest.created_at) || "Just now"}`;
  } else {
    els.kpiLatestName.textContent = "—";
    els.kpiLatestName.removeAttribute("title");
    els.kpiLatestReg.textContent = "Waiting for first entry";
  }

  // Toggle clear-filter button
  els.clearCourseFilterBtn.classList.toggle("hidden", !els.courseFilter.value);

  // Course bar chart
  els.courseChart.innerHTML = "";
  if (sortedCourses.length === 0) {
    const empty = document.createElement("div");
    empty.className = "insight-empty";
    empty.textContent = "Course breakdown will appear once students are registered.";
    els.courseChart.appendChild(empty);
  } else {
    const maxCount = sortedCourses[0][1];
    sortedCourses.forEach(([course, count]) => {
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      const barWidth = maxCount > 0 ? Math.round((count / maxCount) * 100) : 0;
      const toneIdx = getToneIndex(course);

      const rowBtn = document.createElement("button");
      rowBtn.type = "button";
      rowBtn.className = `chart-row chart-bg-${toneIdx}`;
      if (els.courseFilter.value === course) {
        rowBtn.classList.add("active");
      }
      rowBtn.addEventListener("click", () => {
        els.courseFilter.value = els.courseFilter.value === course ? "" : course;
        renderStudents();
      });

      const top = document.createElement("div");
      top.className = "chart-row-top";
      const nameSpan = document.createElement("span");
      nameSpan.className = `chart-course-name name-tone-${toneIdx}`;
      nameSpan.textContent = course;
      const countSpan = document.createElement("span");
      countSpan.className = `chart-course-count tone-${toneIdx}`;
      countSpan.textContent = `${count} (${pct}%)`;
      top.append(nameSpan, countSpan);

      const track = document.createElement("div");
      track.className = "chart-track";
      const fill = document.createElement("div");
      fill.className = `chart-fill fill-${toneIdx}`;
      fill.style.width = `${barWidth}%`;
      track.appendChild(fill);

      rowBtn.append(top, track);
      els.courseChart.appendChild(rowBtn);
    });
  }

  // Recent registrations list (top 5 newest)
  els.recentList.innerHTML = "";
  if (total === 0) {
    const li = document.createElement("li");
    li.className = "insight-empty";
    li.textContent = "Recent registrations will appear here.";
    els.recentList.appendChild(li);
  } else {
    state.students.slice(0, 5).forEach((student) => {
      const li = document.createElement("li");
      li.className = "recent-item";

      const avatar = document.createElement("div");
      avatar.className = `student-avatar ${getToneClass(student.name)}`;
      avatar.textContent = getInitials(student.name);
      avatar.setAttribute("aria-hidden", "true");

      const meta = document.createElement("div");
      meta.className = "recent-meta";
      const name = document.createElement("div");
      name.className = "recent-name";
      name.textContent = student.name;
      const sub = document.createElement("div");
      sub.className = "recent-sub";
      sub.textContent = `${student.register_number} · ${student.course}`;
      meta.append(name, sub);

      const time = document.createElement("div");
      time.className = "recent-time";
      time.textContent = formatShortDate(student.created_at) || "New";

      li.append(avatar, meta, time);
      els.recentList.appendChild(li);
    });
  }
}

function renderStudents() {
  const total = state.students.length;
  const courseCount = new Set(state.students.map((s) => s.course)).size;
  els.statTotal.textContent = String(total);
  els.statCourses.textContent = String(courseCount);
  renderDashboard();

  const filtered = getFilteredStudents();
  els.tableBody.innerHTML = "";

  if (total === 0) {
    els.tableWrap.classList.add("hidden");
    els.stateMessage.classList.remove("hidden");
    els.stateMessage.innerHTML = "";
    const title = document.createElement("strong");
    title.textContent = "No students registered yet";
    const desc = document.createElement("span");
    desc.textContent = "Use the registration form to add the first student record.";
    els.stateMessage.append(title, desc);
    els.listCountText.textContent = "0 students registered";
    return;
  }

  if (filtered.length === 0) {
    els.tableWrap.classList.add("hidden");
    els.stateMessage.classList.remove("hidden");
    els.stateMessage.innerHTML = "";
    const title = document.createElement("strong");
    title.textContent = "No matching students";
    const desc = document.createElement("span");
    desc.textContent = "Try clearing your search or selecting a different course.";
    els.stateMessage.append(title, desc);
    els.listCountText.textContent = `Showing 0 of ${total} students`;
    return;
  }

  els.stateMessage.classList.add("hidden");
  els.tableWrap.classList.remove("hidden");
  els.listCountText.textContent =
    filtered.length === total
      ? `Showing ${total} ${total === 1 ? "student" : "students"}`
      : `Showing ${filtered.length} of ${total} students`;

  filtered.forEach((student) => {
    const tr = document.createElement("tr");

    // Register No.
    const tdReg = document.createElement("td");
    tdReg.dataset.label = "Register No.";
    const regBadge = document.createElement("span");
    regBadge.className = "reg-badge";
    regBadge.textContent = student.register_number;
    tdReg.appendChild(regBadge);

    // Student Name + Email + colored initials avatar
    const tdStudent = document.createElement("td");
    tdStudent.dataset.label = "Student";
    const studentCell = document.createElement("div");
    studentCell.className = "student-cell";
    const avatar = document.createElement("div");
    avatar.className = `student-avatar ${getToneClass(student.name)}`;
    avatar.textContent = getInitials(student.name);
    avatar.setAttribute("aria-hidden", "true");
    const studentBox = document.createElement("div");
    const nameEl = document.createElement("div");
    nameEl.className = "student-name";
    nameEl.textContent = student.name;
    const emailEl = document.createElement("div");
    emailEl.className = "student-email";
    emailEl.textContent = student.email;
    studentBox.append(nameEl, emailEl);
    studentCell.append(avatar, studentBox);
    tdStudent.appendChild(studentCell);

    // Course
    const tdCourse = document.createElement("td");
    tdCourse.dataset.label = "Course";
    const courseChip = document.createElement("span");
    courseChip.className = `course-chip ${getToneClass(student.course)}`;
    courseChip.textContent = student.course;
    tdCourse.appendChild(courseChip);

    // Actions
    const tdActions = document.createElement("td");
    tdActions.className = "col-actions";
    const actionsWrap = document.createElement("div");
    actionsWrap.className = "row-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-sm btn-edit";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => openEditModal(student));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-sm btn-delete";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => promptDeleteStudent(student));

    actionsWrap.append(editBtn, deleteBtn);
    tdActions.appendChild(actionsWrap);

    tr.append(tdReg, tdStudent, tdCourse, tdActions);
    els.tableBody.appendChild(tr);
  });
}

// ---- Data Loading ----

async function loadStudents() {
  if (window.location.protocol === "file:") {
    els.tableWrap.classList.add("hidden");
    els.stateMessage.classList.remove("hidden");
    els.stateMessage.innerHTML = "";
    const title = document.createElement("strong");
    title.textContent = "Backend server required";
    const desc = document.createElement("span");
    desc.textContent = "Do not open index.html directly. Run \"python app.py\" in the project folder and visit http://127.0.0.1:8000.";
    els.stateMessage.append(title, desc);
    els.listCountText.textContent = "Server not connected";
    return;
  }

  try {
    const data = await apiRequest("/api/students");
    state.students = Array.isArray(data.students) ? data.students : [];
    updateCourseFilterOptions();
    renderStudents();
  } catch (err) {
    els.tableWrap.classList.add("hidden");
    els.stateMessage.classList.remove("hidden");
    els.stateMessage.textContent = err.message || "Unable to load student records.";
    els.listCountText.textContent = "Connection error";
    showToast("Could not load registrations from the server.", "error");
  }
}

// ---- Modals ----

function openConfirmModal({ title, message, detailLines, confirmLabel, variant, onConfirm }) {
  els.confirmTitle.textContent = title;
  els.confirmMessage.textContent = message;
  els.confirmDetail.innerHTML = "";

  detailLines.forEach((line) => {
    const div = document.createElement("div");
    div.textContent = line;
    els.confirmDetail.appendChild(div);
  });

  els.confirmAcceptBtn.textContent = confirmLabel;
  els.confirmAcceptBtn.className =
    variant === "danger" ? "btn btn-danger" : "btn btn-primary";

  state.pendingConfirmAction = onConfirm;
  els.confirmModal.classList.remove("hidden");
  els.confirmCancelBtn.focus();
}

function closeConfirmModal() {
  els.confirmModal.classList.add("hidden");
  state.pendingConfirmAction = null;
}

function openEditModal(student) {
  state.editingStudent = student;
  clearFieldErrors(els.editFields);
  els.editId.value = String(student.id);
  els.editFields.name.input.value = student.name;
  els.editFields.email.input.value = student.email;
  els.editFields.register_number.input.value = student.register_number;

  // Ensure the course option exists even if a record was added via API with a custom course
  const courseSelect = els.editFields.course.input;
  const hasOption = Array.from(courseSelect.options).some((opt) => opt.value === student.course);
  if (!hasOption && student.course) {
    const customOpt = document.createElement("option");
    customOpt.value = student.course;
    customOpt.textContent = student.course;
    courseSelect.appendChild(customOpt);
  }
  courseSelect.value = student.course;

  els.editModal.classList.remove("hidden");
  els.editFields.name.input.focus();
}

function closeEditModal() {
  els.editModal.classList.add("hidden");
  state.editingStudent = null;
}

function promptDeleteStudent(student) {
  openConfirmModal({
    title: "Delete Registration",
    message: "Are you sure you want to permanently remove this student registration? This action cannot be undone.",
    detailLines: [
      `${student.name} (${student.register_number})`,
      `${student.email} · ${student.course}`,
    ],
    confirmLabel: "Delete",
    variant: "danger",
    onConfirm: async () => {
      try {
        const result = await apiRequest(`/api/students/${student.id}`, {
          method: "DELETE",
        });
        state.students = state.students.filter((s) => s.id !== student.id);
        updateCourseFilterOptions();
        renderStudents();
        showToast(result.message || "Student registration deleted.", "success");
      } catch (err) {
        showToast(err.message || "Failed to delete registration.", "error");
      }
    },
  });
}

// ---- Event Listeners ----

// Clear inline error as soon as the user edits a field
[els.regFields, els.editFields].forEach((fieldMap) => {
  Object.values(fieldMap).forEach(({ input, error }) => {
    input.addEventListener("input", () => {
      input.removeAttribute("aria-invalid");
      error.textContent = "";
    });
    input.addEventListener("change", () => {
      input.removeAttribute("aria-invalid");
      error.textContent = "";
    });
  });
});

// Create student
els.registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearFieldErrors(els.regFields);

  const values = readFormValues(els.regFields);
  const errors = validateStudent(values);
  if (Object.keys(errors).length > 0) {
    setFieldErrors(els.regFields, errors);
    return;
  }

  els.registerSubmitBtn.disabled = true;
  els.registerSubmitBtn.textContent = "Registering…";
  try {
    const result = await apiRequest("/api/students", {
      method: "POST",
      body: JSON.stringify(values),
    });
    state.students.unshift(result.student);
    updateCourseFilterOptions();
    renderStudents();
    els.registerForm.reset();
    showToast(`Registered ${result.student.name} (${result.student.register_number}).`, "success");
  } catch (err) {
    if (err.fields) {
      setFieldErrors(els.regFields, err.fields);
    }
    showToast(err.message || "Registration failed.", "error");
  } finally {
    els.registerSubmitBtn.disabled = false;
    els.registerSubmitBtn.textContent = "Register Student";
  }
});

els.registerForm.addEventListener("reset", () => {
  clearFieldErrors(els.regFields);
});

// Save edited student (with confirmation dialog)
els.editForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!state.editingStudent) return;

  clearFieldErrors(els.editFields);
  const student = state.editingStudent;
  const values = readFormValues(els.editFields);
  const errors = validateStudent(values, student.id);
  if (Object.keys(errors).length > 0) {
    setFieldErrors(els.editFields, errors);
    return;
  }

  const unchanged =
    values.name === student.name &&
    values.email === student.email &&
    values.register_number === student.register_number &&
    values.course === student.course;

  if (unchanged) {
    closeEditModal();
    showToast("No changes to save.", "info");
    return;
  }

  openConfirmModal({
    title: "Confirm Update",
    message: "Are you sure you want to save these changes to the student's registration?",
    detailLines: [
      `${values.name} (${values.register_number})`,
      `${values.email} · ${values.course}`,
    ],
    confirmLabel: "Save Changes",
    variant: "primary",
    onConfirm: async () => {
      els.editSubmitBtn.disabled = true;
      try {
        const result = await apiRequest(`/api/students/${student.id}`, {
          method: "PUT",
          body: JSON.stringify(values),
        });
        state.students = state.students.map((s) =>
          s.id === student.id ? result.student : s
        );
        updateCourseFilterOptions();
        renderStudents();
        closeEditModal();
        showToast(`Updated ${result.student.name}'s registration.`, "success");
      } catch (err) {
        if (err.fields) {
          setFieldErrors(els.editFields, err.fields);
        }
        showToast(err.message || "Update failed.", "error");
      } finally {
        els.editSubmitBtn.disabled = false;
      }
    },
  });
});

// Confirm modal button
els.confirmAcceptBtn.addEventListener("click", async () => {
  const action = state.pendingConfirmAction;
  closeConfirmModal();
  if (typeof action === "function") {
    await action();
  }
});

// Close modal buttons & backdrop clicks
document.querySelectorAll("[data-close-edit]").forEach((btn) => {
  btn.addEventListener("click", closeEditModal);
});
document.querySelectorAll("[data-close-confirm]").forEach((btn) => {
  btn.addEventListener("click", closeConfirmModal);
});

els.editModal.addEventListener("click", (event) => {
  if (event.target === els.editModal) closeEditModal();
});
els.confirmModal.addEventListener("click", (event) => {
  if (event.target === els.confirmModal) closeConfirmModal();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!els.confirmModal.classList.contains("hidden")) {
    closeConfirmModal();
  } else if (!els.editModal.classList.contains("hidden")) {
    closeEditModal();
  }
});

// Search & Filter
els.searchInput.addEventListener("input", renderStudents);
els.courseFilter.addEventListener("change", renderStudents);
els.clearCourseFilterBtn.addEventListener("click", () => {
  els.courseFilter.value = "";
  renderStudents();
});

// Sidebar active nav highlight
document.querySelectorAll(".sidebar-nav .nav-link").forEach((link) => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".sidebar-nav .nav-link").forEach((el) => {
      el.classList.remove("active");
    });
    link.classList.add("active");
  });
});

// Initial load
loadStudents();
