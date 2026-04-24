import {
  createCategory,
  createPhase,
  createTask,
  deleteCategory,
  deletePhase,
  deleteTask,
  exportSnapshot,
  fetchWorkspace,
  importSnapshot,
  moveCategory,
  movePhase,
  setTaskStatus,
  updateCategory,
  updatePhase,
  updateTask,
} from "./api.js";
import {
  buildIndexes,
  escapeHtml,
  formatSavedAt,
  priorityLabel,
  renderMap,
  renderStats,
  statusLabel,
} from "./ui.js";

const STORAGE_KEY = "task-map-ui-state";
const STATUS_CYCLE = ["pending", "in_progress", "completed", "discarded"];

const refs = {
  statsBar: document.getElementById("stats-bar"),
  mapRoot: document.getElementById("map-root"),
  savedAtLabel: document.getElementById("saved-at-label"),
  searchInput: document.getElementById("search-input"),
  statusFilter: document.getElementById("status-filter"),
  priorityFilter: document.getElementById("priority-filter"),
  importFile: document.getElementById("import-file"),
  entityDialog: document.getElementById("entity-dialog"),
  entityForm: document.getElementById("entity-form"),
  entityDialogType: document.getElementById("entity-dialog-type"),
  entityDialogTitle: document.getElementById("entity-dialog-title"),
  entityPhaseField: document.getElementById("entity-phase-field"),
  entityPhaseSelect: document.getElementById("entity-phase-select"),
  entityNameInput: document.getElementById("entity-name-input"),
  taskDialog: document.getElementById("task-dialog"),
  taskForm: document.getElementById("task-form"),
  taskDialogTitle: document.getElementById("task-dialog-title"),
  taskTitleInput: document.getElementById("task-title-input"),
  taskAssigneeInput: document.getElementById("task-assignee-input"),
  taskDescriptionInput: document.getElementById("task-description-input"),
  taskPhaseSelect: document.getElementById("task-phase-select"),
  taskCategorySelect: document.getElementById("task-category-select"),
  taskParentSelect: document.getElementById("task-parent-select"),
  taskStatusSelect: document.getElementById("task-status-select"),
  taskPrioritySelect: document.getElementById("task-priority-select"),
  taskNotesInput: document.getElementById("task-notes-input"),
  taskDependencySearch: document.getElementById("task-dependency-search"),
  taskDependencySelected: document.getElementById("task-dependency-selected"),
  taskDependencyOptions: document.getElementById("task-dependency-options"),
  deleteDialog: document.getElementById("delete-dialog"),
  deleteForm: document.getElementById("delete-form"),
  deleteDialogTitle: document.getElementById("delete-dialog-title"),
  deleteDialogMessage: document.getElementById("delete-dialog-message"),
  deleteDialogImpact: document.getElementById("delete-dialog-impact"),
  deleteStrategyField: document.getElementById("delete-strategy-field"),
  deletePromoteOption: document.getElementById("delete-promote-option"),
  toastRoot: document.getElementById("toast-root"),
  topCreateCategoryButton: document.querySelector('.header-actions [data-action="create-category"]'),
  topCreateTaskButton: document.querySelector('.header-actions [data-action="create-task"]'),
};

const defaultUiState = {
  filters: {
    search: "",
    status: "all",
    priority: "all",
  },
  phaseOpen: {},
  categoryOpen: {},
  taskOpen: {},
};

const state = {
  workspace: null,
  ui: loadUiState(),
  dialogs: {
    entity: null,
    task: null,
    delete: null,
  },
};

function loadUiState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return structuredClone(defaultUiState);
    }
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(defaultUiState),
      ...parsed,
      filters: {
        ...structuredClone(defaultUiState).filters,
        ...parsed.filters,
      },
    };
  } catch {
    return structuredClone(defaultUiState);
  }
}

function saveUiState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      filters: state.ui.filters,
      phaseOpen: state.ui.phaseOpen,
      categoryOpen: state.ui.categoryOpen,
      taskOpen: state.ui.taskOpen,
    }),
  );
}

function getIndexes() {
  return buildIndexes(state.workspace);
}

function findTask(taskId) {
  return state.workspace.tasks.find((task) => task.id === taskId) || null;
}

function findPhase(phaseId) {
  return state.workspace.phases.find((phase) => phase.id === phaseId) || null;
}

function findCategory(categoryId) {
  return state.workspace.categories.find((category) => category.id === categoryId) || null;
}

function getPhaseCategories(phaseId) {
  return state.workspace.categories.filter((category) => category.phaseId === phaseId);
}

function normalizeOpenState() {
  const phaseIds = new Set(state.workspace.phases.map((phase) => phase.id));
  const categoryIds = new Set(state.workspace.categories.map((category) => category.id));
  const taskIds = new Set(state.workspace.tasks.map((task) => task.id));

  state.ui.phaseOpen = Object.fromEntries(
    [...phaseIds].map((phaseId) => [phaseId, state.ui.phaseOpen[phaseId] ?? true]),
  );
  state.ui.categoryOpen = Object.fromEntries(
    [...categoryIds].map((categoryId) => [categoryId, state.ui.categoryOpen[categoryId] ?? true]),
  );
  state.ui.taskOpen = Object.fromEntries(
    [...taskIds].map((taskId) => [taskId, state.ui.taskOpen[taskId] ?? false]),
  );
}

function applyWorkspace(workspace, afterUpdate) {
  state.workspace = workspace;
  if (typeof afterUpdate === "function") {
    afterUpdate(workspace);
  }
  normalizeOpenState();
  saveUiState();
  render();
}

function render() {
  refs.statsBar.innerHTML = renderStats(state.workspace);
  refs.savedAtLabel.textContent = `Último guardado: ${formatSavedAt(state.workspace.savedAt)}`;
  refs.mapRoot.innerHTML = renderMap(state.workspace, state.ui.filters, state.ui);
  refs.searchInput.value = state.ui.filters.search;
  refs.statusFilter.value = state.ui.filters.status;
  refs.priorityFilter.value = state.ui.filters.priority;
  refs.topCreateCategoryButton.disabled = state.workspace.phases.length === 0;
  refs.topCreateTaskButton.disabled = state.workspace.categories.length === 0;
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  refs.toastRoot.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 3200);
}

async function performMutation(operation, successMessage, afterUpdate) {
  try {
    const workspace = await operation();
    applyWorkspace(workspace, afterUpdate);
    if (successMessage) {
      showToast(successMessage, "success");
    }
    return true;
  } catch (error) {
    showToast(error.message, "error");
    return false;
  }
}

function closeDialog(dialog) {
  if (dialog.open) {
    dialog.close();
  }
}

function openEntityDialog(config) {
  state.dialogs.entity = config;
  const isCategory = config.type === "category";
  const currentEntity = config.id ? (isCategory ? findCategory(config.id) : findPhase(config.id)) : null;

  refs.entityDialogType.textContent = isCategory ? "Categoría" : "Fase";
  refs.entityDialogTitle.textContent = config.mode === "edit"
    ? `Editar ${isCategory ? "categoría" : "fase"}`
    : `Nueva ${isCategory ? "categoría" : "fase"}`;

  refs.entityNameInput.value = currentEntity?.name ?? "";
  refs.entityPhaseField.classList.toggle("is-hidden", !isCategory);
  refs.entityPhaseSelect.disabled = config.mode === "edit";

  refs.entityPhaseSelect.innerHTML = state.workspace.phases
    .map((phase) => `<option value="${phase.id}">${escapeHtml(phase.name)}</option>`)
    .join("");

  if (isCategory) {
    refs.entityPhaseSelect.value = currentEntity?.phaseId ?? config.phaseId ?? state.workspace.phases[0]?.id ?? "";
  }

  refs.entityDialog.showModal();
  refs.entityNameInput.focus();
}

async function handleEntitySubmit(event) {
  event.preventDefault();
  const dialogState = state.dialogs.entity;
  if (!dialogState) {
    return;
  }

  const name = refs.entityNameInput.value.trim();
  if (!name) {
    showToast("El nombre es obligatorio.", "error");
    return;
  }

  const ok = dialogState.type === "phase"
    ? await performMutation(
      () => (dialogState.mode === "edit" ? updatePhase(dialogState.id, name) : createPhase(name)),
      dialogState.mode === "edit" ? "Fase actualizada." : "Fase creada.",
    )
    : await performMutation(
      () =>
        dialogState.mode === "edit"
          ? updateCategory(dialogState.id, name)
          : createCategory({ phaseId: refs.entityPhaseSelect.value, name }),
      dialogState.mode === "edit" ? "Categoría actualizada." : "Categoría creada.",
      () => {
        state.ui.phaseOpen[refs.entityPhaseSelect.value] = true;
      },
    );

  if (ok) {
    closeDialog(refs.entityDialog);
    state.dialogs.entity = null;
  }
}

function getFirstCategory() {
  return state.workspace.categories[0] ?? null;
}

function getFirstPhaseWithCategories() {
  const firstCategory = getFirstCategory();
  return firstCategory ? findPhase(firstCategory.phaseId) : state.workspace.phases[0] ?? null;
}

function collectPhaseOptions() {
  return state.workspace.phases
    .map((phase) => `<option value="${phase.id}">${escapeHtml(phase.name)}</option>`)
    .join("");
}

function openTaskDialog(config = {}) {
  if (state.workspace.phases.length === 0 || state.workspace.categories.length === 0) {
    showToast("Necesitas al menos una fase y una categoría para crear tareas.", "error");
    return;
  }

  const task = config.taskId ? findTask(config.taskId) : null;
  const defaults = config.defaults ?? {};
  const firstPhaseWithCategories = getFirstPhaseWithCategories();
  const firstCategory = getFirstCategory();
  const fallbackPhaseId = defaults.phaseId ?? task?.phaseId ?? firstPhaseWithCategories?.id ?? "";
  const fallbackCategoryId = defaults.categoryId ?? task?.categoryId ?? firstCategory?.id ?? "";

  state.dialogs.task = {
    mode: task ? "edit" : "create",
    taskId: task?.id ?? null,
    dependencyIds: [...(task?.dependencyIds ?? defaults.dependencyIds ?? [])],
    dependencyFilter: "",
    defaults: {
      phaseId: fallbackPhaseId,
      categoryId: fallbackCategoryId,
      parentTaskId: defaults.parentTaskId ?? task?.parentTaskId ?? "",
    },
  };

  refs.taskDialogTitle.textContent = task ? "Editar tarea" : "Nueva tarea";
  refs.taskTitleInput.value = task?.title ?? "";
  refs.taskAssigneeInput.value = task?.assignee ?? "";
  refs.taskDescriptionInput.value = task?.description ?? "";
  refs.taskStatusSelect.value = task?.status ?? "pending";
  refs.taskPrioritySelect.value = task?.priority ?? "medium";
  refs.taskNotesInput.value = task?.notes ?? "";
  refs.taskDependencySearch.value = "";

  refs.taskPhaseSelect.innerHTML = collectPhaseOptions();
  refs.taskPhaseSelect.value = fallbackPhaseId;

  syncTaskDialogScopedOptions();
  refs.taskDialog.showModal();
  refs.taskTitleInput.focus();
}

function syncTaskDialogScopedOptions() {
  const dialogState = state.dialogs.task;
  if (!dialogState) {
    return;
  }

  const selectedPhaseId = refs.taskPhaseSelect.value;
  const categories = getPhaseCategories(selectedPhaseId);
  const selectedCategoryBefore = refs.taskCategorySelect.value || dialogState.defaults.categoryId;

  refs.taskCategorySelect.innerHTML = categories.length
    ? categories
        .map((category) => `<option value="${category.id}">${escapeHtml(category.name)}</option>`)
        .join("")
    : '<option value="">Sin categorías</option>';

  refs.taskCategorySelect.value = categories.some((category) => category.id === selectedCategoryBefore)
    ? selectedCategoryBefore
    : categories[0]?.id ?? "";

  const currentTaskId = dialogState.taskId;
  const excludedParentIds = new Set([currentTaskId, ...collectDescendantIds(currentTaskId)].filter(Boolean));
  const selectedParentBefore = refs.taskParentSelect.value || dialogState.defaults.parentTaskId || "";
  const parentOptions = state.workspace.tasks.filter((task) => {
    return (
      task.phaseId === selectedPhaseId &&
      task.categoryId === refs.taskCategorySelect.value &&
      !excludedParentIds.has(task.id)
    );
  });

  refs.taskParentSelect.innerHTML = [
    '<option value="">Sin padre</option>',
    ...parentOptions.map((task) => `<option value="${task.id}">${escapeHtml(task.title)}</option>`),
  ].join("");

  refs.taskParentSelect.value = parentOptions.some((task) => task.id === selectedParentBefore) ? selectedParentBefore : "";
  renderDependencyOptions();
}

function renderDependencyOptions() {
  const dialogState = state.dialogs.task;
  if (!dialogState) {
    return;
  }

  const currentTaskId = dialogState.taskId;
  const filterValue = dialogState.dependencyFilter.trim().toLowerCase();
  const selectedIds = new Set(dialogState.dependencyIds);
  const tasks = sortTasksForPicker(
    state.workspace.tasks.filter((task) => {
      if (task.id === currentTaskId) {
        return false;
      }
      if (!filterValue) {
        return true;
      }
      return [task.title, task.description, task.notes, task.assignee]
        .join(" ")
        .toLowerCase()
        .includes(filterValue);
    }),
  );

  refs.taskDependencySelected.innerHTML = dialogState.dependencyIds.length
    ? dialogState.dependencyIds
        .map((taskId) => findTask(taskId))
        .filter(Boolean)
        .map((task) => `<span class="chip">${escapeHtml(task.title)}</span>`)
        .join("")
    : '<span class="task-supporting">Sin dependencias seleccionadas.</span>';

  refs.taskDependencyOptions.innerHTML = tasks.length
    ? tasks
        .map((task) => {
          const phase = findPhase(task.phaseId);
          const category = findCategory(task.categoryId);
          return `
            <label class="dependency-option">
              <input type="checkbox" value="${task.id}" ${selectedIds.has(task.id) ? "checked" : ""} />
              <span>
                <strong>${escapeHtml(task.title)}</strong>
                <small>${escapeHtml(phase?.name ?? "Sin fase")} / ${escapeHtml(category?.name ?? "Sin categoría")} · ${statusLabel(task.effectiveStatus)} · ${priorityLabel(task.priority)}</small>
              </span>
            </label>
          `;
        })
        .join("")
    : '<div class="dependency-option"><span>No hay tareas para mostrar.</span></div>';
}

async function handleTaskSubmit(event) {
  event.preventDefault();
  const dialogState = state.dialogs.task;
  if (!dialogState) {
    return;
  }

  const title = refs.taskTitleInput.value.trim();
  if (!title) {
    showToast("El título es obligatorio.", "error");
    return;
  }

  if (!refs.taskCategorySelect.value) {
    showToast("La fase seleccionada necesita al menos una categoría.", "error");
    return;
  }

  const payload = {
    title,
    assignee: refs.taskAssigneeInput.value.trim(),
    description: refs.taskDescriptionInput.value.trim(),
    phaseId: refs.taskPhaseSelect.value,
    categoryId: refs.taskCategorySelect.value,
    parentTaskId: refs.taskParentSelect.value || null,
    status: refs.taskStatusSelect.value,
    priority: refs.taskPrioritySelect.value,
    notes: refs.taskNotesInput.value.trim(),
    dependencyIds: dialogState.dependencyIds,
  };

  const successMessage = dialogState.mode === "edit" ? "Tarea actualizada." : "Tarea creada.";
  const ok = await performMutation(
    () => (dialogState.mode === "edit" ? updateTask(dialogState.taskId, payload) : createTask(payload)),
    successMessage,
    () => {
      state.ui.phaseOpen[payload.phaseId] = true;
      state.ui.categoryOpen[payload.categoryId] = true;
      if (payload.parentTaskId) {
        state.ui.taskOpen[payload.parentTaskId] = true;
      }
    },
  );

  if (ok) {
    closeDialog(refs.taskDialog);
    state.dialogs.task = null;
  }
}

async function handleDeleteSubmit(event) {
  event.preventDefault();
  const dialogState = state.dialogs.delete;
  if (!dialogState) {
    return;
  }

  const chosen = refs.deleteForm.querySelector('input[name="deleteStrategy"]:checked')?.value || "branch";
  const ok = await performMutation(
    () => deleteTask(dialogState.taskId, chosen),
    "Tarea eliminada.",
  );

  if (ok) {
    closeDialog(refs.deleteDialog);
    state.dialogs.delete = null;
  }
}

function collectDescendantIds(taskId) {
  if (!taskId) {
    return [];
  }

  const indexes = getIndexes();
  const found = [];
  const queue = [...(indexes.tasksById.get(taskId)?.childIds ?? [])];

  while (queue.length) {
    const currentId = queue.shift();
    found.push(currentId);
    const currentTask = indexes.tasksById.get(currentId);
    if (currentTask) {
      queue.push(...currentTask.childIds);
    }
  }

  return found;
}

function sortTasksForPicker(tasks) {
  const phaseOrder = new Map(state.workspace.phases.map((phase, index) => [phase.id, index]));
  const categoryOrder = new Map(state.workspace.categories.map((category, index) => [category.id, index]));
  return [...tasks].sort((left, right) => {
    const phaseDiff = (phaseOrder.get(left.phaseId) ?? 0) - (phaseOrder.get(right.phaseId) ?? 0);
    if (phaseDiff !== 0) {
      return phaseDiff;
    }
    const categoryDiff = (categoryOrder.get(left.categoryId) ?? 0) - (categoryOrder.get(right.categoryId) ?? 0);
    if (categoryDiff !== 0) {
      return categoryDiff;
    }
    return left.title.localeCompare(right.title, "es");
  });
}

function nextStatus(task) {
  const currentIndex = STATUS_CYCLE.indexOf(task.status);
  return STATUS_CYCLE[(currentIndex + 1) % STATUS_CYCLE.length];
}

function openDeleteDialog(taskId) {
  const task = findTask(taskId);
  if (!task) {
    return;
  }

  const descendants = collectDescendantIds(taskId);
  const externalDependents = state.workspace.tasks.filter((item) => item.id !== taskId && item.dependencyIds.includes(taskId));
  const promoteAllowed = externalDependents.length === 0;
  const promoteHelp = refs.deletePromoteOption.querySelector("small");

  state.dialogs.delete = {
    taskId,
    strategy: "branch",
  };

  refs.deleteDialogTitle.textContent = `Eliminar "${task.title}"`;
  refs.deleteDialogMessage.textContent = descendants.length
    ? "Elige cómo resolver la rama antes de borrar."
    : "Esta tarea no tiene hijos. Se eliminará y se limpiarán sus referencias.";
  refs.deleteDialogImpact.innerHTML = `
    <div><strong>Descendientes:</strong> ${descendants.length}</div>
    <div><strong>Tareas que dependen de este nodo:</strong> ${externalDependents.length}</div>
  `;

  refs.deleteStrategyField.classList.toggle("is-hidden", descendants.length === 0);
  refs.deletePromoteOption.classList.toggle("is-disabled", !promoteAllowed);
  refs.deletePromoteOption.querySelector('input[value="promote"]').disabled = !promoteAllowed;
  promoteHelp.textContent = promoteAllowed
    ? "Promueve sus hijos al nivel superior inmediato."
    : "Requiere quitar dependencias hacia este nodo antes de promover hijos.";

  const branchInput = refs.deleteForm.querySelector('input[value="branch"]');
  const promoteInput = refs.deleteForm.querySelector('input[value="promote"]');
  branchInput.checked = true;
  promoteInput.checked = false;

  refs.deleteDialog.showModal();
}

async function handleStatusCycle(taskId) {
  const task = findTask(taskId);
  if (!task) {
    return;
  }

  if (task.effectiveStatus === "blocked") {
    showToast("Esta tarea sigue bloqueada por dependencias pendientes.", "error");
    return;
  }

  const next = nextStatus(task);
  await performMutation(
    () => setTaskStatus(taskId, next),
    `Estado actualizado a ${statusLabel(next)}.`,
  );
}

function confirmWithBrowser(message) {
  return window.confirm(message);
}

function setAllOpen(value) {
  for (const phase of state.workspace.phases) {
    state.ui.phaseOpen[phase.id] = value;
  }
  for (const category of state.workspace.categories) {
    state.ui.categoryOpen[category.id] = value;
  }
  for (const task of state.workspace.tasks) {
    state.ui.taskOpen[task.id] = value;
  }
  saveUiState();
  render();
}

async function handleDocumentClick(event) {
  const actionTarget = event.target.closest("[data-action]");
  if (!actionTarget) {
    return;
  }

  const action = actionTarget.dataset.action;
  const phaseId = actionTarget.dataset.phaseId;
  const categoryId = actionTarget.dataset.categoryId;
  const taskId = actionTarget.dataset.taskId;

  switch (action) {
    case "create-phase":
      openEntityDialog({ type: "phase", mode: "create" });
      break;
    case "create-category":
      if (state.workspace.phases.length === 0) {
        showToast("Primero crea una fase.", "error");
        return;
      }
      openEntityDialog({ type: "category", mode: "create", phaseId: phaseId || state.workspace.phases[0].id });
      break;
    case "create-task":
      openTaskDialog({ defaults: { phaseId, categoryId } });
      break;
    case "create-child-task": {
      const parent = findTask(taskId);
      if (!parent) {
        return;
      }
      openTaskDialog({
        defaults: {
          phaseId: parent.phaseId,
          categoryId: parent.categoryId,
          parentTaskId: parent.id,
        },
      });
      break;
    }
    case "edit-phase":
      openEntityDialog({ type: "phase", mode: "edit", id: phaseId });
      break;
    case "edit-category":
      openEntityDialog({ type: "category", mode: "edit", id: categoryId });
      break;
    case "edit-task":
      openTaskDialog({ taskId });
      break;
    case "move-phase-up":
      await performMutation(() => movePhase(phaseId, "up"), "Fase reordenada.");
      break;
    case "move-phase-down":
      await performMutation(() => movePhase(phaseId, "down"), "Fase reordenada.");
      break;
    case "move-category-up":
      await performMutation(() => moveCategory(categoryId, "up"), "Categoría reordenada.");
      break;
    case "move-category-down":
      await performMutation(() => moveCategory(categoryId, "down"), "Categoría reordenada.");
      break;
    case "delete-phase":
      if (!confirmWithBrowser("¿Eliminar esta fase vacía?")) {
        return;
      }
      await performMutation(() => deletePhase(phaseId), "Fase eliminada.");
      break;
    case "delete-category":
      if (!confirmWithBrowser("¿Eliminar esta categoría vacía?")) {
        return;
      }
      await performMutation(() => deleteCategory(categoryId), "Categoría eliminada.");
      break;
    case "delete-task":
      openDeleteDialog(taskId);
      break;
    case "toggle-phase":
      state.ui.phaseOpen[phaseId] = state.ui.phaseOpen[phaseId] === false;
      saveUiState();
      render();
      break;
    case "toggle-category":
      state.ui.categoryOpen[categoryId] = state.ui.categoryOpen[categoryId] === false;
      saveUiState();
      render();
      break;
    case "toggle-task":
      state.ui.taskOpen[taskId] = !state.ui.taskOpen[taskId];
      saveUiState();
      render();
      break;
    case "cycle-status":
      await handleStatusCycle(taskId);
      break;
    case "export-json":
      await handleExport();
      break;
    case "import-json":
      refs.importFile.click();
      break;
    case "expand-all":
      setAllOpen(true);
      break;
    case "collapse-all":
      setAllOpen(false);
      break;
    case "close-entity-dialog":
      closeDialog(refs.entityDialog);
      state.dialogs.entity = null;
      break;
    case "close-task-dialog":
      closeDialog(refs.taskDialog);
      state.dialogs.task = null;
      break;
    case "close-delete-dialog":
      closeDialog(refs.deleteDialog);
      state.dialogs.delete = null;
      break;
    default:
      break;
  }
}

async function handleExport() {
  try {
    const snapshot = await exportSnapshot();
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `task-map-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("JSON exportado.", "success");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function handleImportFile(event) {
  const file = event.target.files[0];
  if (!file) {
    return;
  }

  try {
    if (state.workspace.tasks.length > 0 || state.workspace.phases.length > 0 || state.workspace.categories.length > 0) {
      const accepted = confirmWithBrowser("Importar reemplazará el estado actual de TASK. ¿Continuar?");
      if (!accepted) {
        refs.importFile.value = "";
        return;
      }
    }

    const raw = await file.text();
    const snapshot = JSON.parse(raw);
    await performMutation(() => importSnapshot(snapshot), "Mapa importado.");
  } catch (error) {
    showToast(error.message || "No se pudo importar el archivo.", "error");
  } finally {
    refs.importFile.value = "";
  }
}

function handleDependencyListChange(event) {
  const checkbox = event.target.closest('input[type="checkbox"]');
  if (!checkbox || !state.dialogs.task) {
    return;
  }

  const current = new Set(state.dialogs.task.dependencyIds);
  if (checkbox.checked) {
    current.add(checkbox.value);
  } else {
    current.delete(checkbox.value);
  }
  state.dialogs.task.dependencyIds = [...current];
  renderDependencyOptions();
}

async function init() {
  refs.searchInput.addEventListener("input", () => {
    state.ui.filters.search = refs.searchInput.value.trim();
    saveUiState();
    render();
  });

  refs.statusFilter.addEventListener("change", () => {
    state.ui.filters.status = refs.statusFilter.value;
    saveUiState();
    render();
  });

  refs.priorityFilter.addEventListener("change", () => {
    state.ui.filters.priority = refs.priorityFilter.value;
    saveUiState();
    render();
  });

  refs.entityForm.addEventListener("submit", handleEntitySubmit);
  refs.taskForm.addEventListener("submit", handleTaskSubmit);
  refs.deleteForm.addEventListener("submit", handleDeleteSubmit);
  refs.importFile.addEventListener("change", handleImportFile);
  refs.taskPhaseSelect.addEventListener("change", syncTaskDialogScopedOptions);
  refs.taskCategorySelect.addEventListener("change", syncTaskDialogScopedOptions);
  refs.taskDependencySearch.addEventListener("input", () => {
    if (!state.dialogs.task) {
      return;
    }
    state.dialogs.task.dependencyFilter = refs.taskDependencySearch.value;
    renderDependencyOptions();
  });
  refs.taskDependencyOptions.addEventListener("change", handleDependencyListChange);
  document.addEventListener("click", (event) => {
    void handleDocumentClick(event);
  });

  try {
    const workspace = await fetchWorkspace();
    applyWorkspace(workspace);
  } catch (error) {
    showToast(error.message, "error");
  }
}

void init();
