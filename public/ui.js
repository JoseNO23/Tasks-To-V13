const STATUS_LABELS = {
  pending: "Pendiente",
  blocked: "Bloqueada",
  in_progress: "En progreso",
  completed: "Completada",
  discarded: "Descartada",
};

const PRIORITY_LABELS = {
  critical: "Crítica",
  high: "Alta",
  medium: "Media",
  low: "Baja",
};

export function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}

export function priorityLabel(priority) {
  return PRIORITY_LABELS[priority] || priority;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function formatSavedAt(value) {
  if (!value) {
    return "Sin guardar todavía";
  }

  return new Intl.DateTimeFormat("es-PE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function highlight(text, search) {
  const source = String(text ?? "");
  if (!search) {
    return escapeHtml(source);
  }

  const safe = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(`(${safe})`, "gi");
  return escapeHtml(source).replace(matcher, "<mark>$1</mark>");
}

function taskMatches(task, filters) {
  if (filters.status !== "all" && task.effectiveStatus !== filters.status) {
    return false;
  }
  if (filters.priority !== "all" && task.priority !== filters.priority) {
    return false;
  }

  if (!filters.search) {
    return true;
  }

  const haystack = [
    task.title,
    task.description,
    task.notes,
    task.assignee,
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(filters.search.toLowerCase());
}

export function buildIndexes(workspace) {
  const tasksById = new Map();
  const categoriesByPhase = new Map();
  const tasksByCategory = new Map();

  for (const phase of workspace.phases) {
    categoriesByPhase.set(phase.id, []);
  }

  for (const category of workspace.categories) {
    if (!categoriesByPhase.has(category.phaseId)) {
      categoriesByPhase.set(category.phaseId, []);
    }
    categoriesByPhase.get(category.phaseId).push(category);
  }

  for (const task of workspace.tasks) {
    tasksById.set(task.id, task);
    const categoryKey = `${task.phaseId}::${task.categoryId}`;
    if (!tasksByCategory.has(categoryKey)) {
      tasksByCategory.set(categoryKey, []);
    }
    tasksByCategory.get(categoryKey).push(task);
  }

  return {
    tasksById,
    categoriesByPhase,
    tasksByCategory,
  };
}

export function renderStats(workspace) {
  return `
    <article class="stat-card">
      <strong>${workspace.stats.total}</strong>
      <span>Total</span>
    </article>
    <article class="stat-card">
      <strong>${workspace.stats.completed}</strong>
      <span>Completadas</span>
    </article>
    <article class="stat-card">
      <strong>${workspace.stats.inProgress}</strong>
      <span>En progreso</span>
    </article>
    <article class="stat-card">
      <strong>${workspace.stats.blocked}</strong>
      <span>Bloqueadas</span>
    </article>
  `;
}

function renderTask(task, indexes, filters, uiState, visibilityCache) {
  const visibleChildren = task.childIds
    .map((childId) => indexes.tasksById.get(childId))
    .filter((childTask) => visibilityCache.get(childTask.id));

  const ownMatch = taskMatches(task, filters);
  if (!ownMatch && visibleChildren.length === 0) {
    return "";
  }

  const searchIsActive = Boolean(filters.search);
  const isOpen = searchIsActive || Boolean(uiState.taskOpen[task.id]);
  const statusClass = task.effectiveStatus;
  const parent = task.parentTaskId ? indexes.tasksById.get(task.parentTaskId) : null;
  const dependencyNames = task.dependencyIds.map((dependencyId) => indexes.tasksById.get(dependencyId)?.title).filter(Boolean);
  const blockedByNames = task.blockedByIds.map((dependencyId) => indexes.tasksById.get(dependencyId)?.title).filter(Boolean);
  const unlockNames = task.unlocksIds.map((unlockId) => indexes.tasksById.get(unlockId)?.title).filter(Boolean);
  const disableStatusAction = task.effectiveStatus === "blocked";

  return `
    <article class="task-row">
      <div class="task-card ${statusClass === "blocked" ? "is-blocked" : ""} ${statusClass === "completed" ? "is-completed" : ""}">
        <button
          class="tree-toggle ${task.childIds.length ? "" : "is-leaf"}"
          type="button"
          data-action="toggle-task"
          data-task-id="${task.id}"
          ${task.childIds.length ? "" : "disabled"}
          aria-label="${task.childIds.length ? "Expandir o colapsar" : "Sin hijos"}"
        >
          ${task.childIds.length ? (isOpen ? "–" : "+") : "·"}
        </button>

        <button
          class="status-button status-${statusClass}"
          type="button"
          data-action="cycle-status"
          data-task-id="${task.id}"
          ${disableStatusAction ? "disabled" : ""}
          title="${disableStatusAction ? "Completa primero sus dependencias" : "Cambiar estado"}"
        >
          ${statusClass === "completed" ? "✓" : statusClass === "in_progress" ? "→" : statusClass === "discarded" ? "×" : statusClass === "blocked" ? "!" : "○"}
        </button>

        <div class="task-main">
          <div class="task-title-row">
            <span class="task-title">${highlight(task.title, filters.search)}</span>
          </div>

          <div class="badge-row">
            <span class="badge status-${statusClass}">${statusLabel(statusClass)}</span>
            <span class="badge priority-${task.priority}">${priorityLabel(task.priority)}</span>
            ${task.assignee ? `<span class="meta-pill">@ ${escapeHtml(task.assignee)}</span>` : ""}
            ${task.childIds.length ? `<span class="meta-pill">${task.childIds.length} subtarea${task.childIds.length === 1 ? "" : "s"}</span>` : ""}
          </div>

          ${task.description ? `<div class="task-description">${highlight(task.description, filters.search)}</div>` : ""}
          ${task.notes ? `<div class="task-notes">${highlight(task.notes, filters.search)}</div>` : ""}

          <div class="task-links">
            <div class="task-meta-line">
              <strong>Estructura:</strong>
              <span>${parent ? `Hija de ${escapeHtml(parent.title)}` : "Raíz"}</span>
            </div>

            <div class="task-meta-line">
              <strong>Depende de:</strong>
              <span>${dependencyNames.length ? dependencyNames.map((name) => escapeHtml(name)).join(", ") : "Sin dependencias"}</span>
            </div>

            ${blockedByNames.length ? `
              <div class="task-meta-line">
                <strong>Bloqueada por:</strong>
                <span>${blockedByNames.map((name) => escapeHtml(name)).join(", ")}</span>
              </div>
            ` : ""}

            <div class="task-meta-line">
              <strong>Desbloquea a:</strong>
              <span>${unlockNames.length ? unlockNames.map((name) => escapeHtml(name)).join(", ") : "Ninguna"}</span>
            </div>
          </div>
        </div>

        <div class="task-actions">
          <button class="button button-ghost" type="button" data-action="create-child-task" data-task-id="${task.id}">Subtarea</button>
          <button class="button button-ghost" type="button" data-action="edit-task" data-task-id="${task.id}">Editar</button>
          <button class="button button-danger" type="button" data-action="delete-task" data-task-id="${task.id}">Eliminar</button>
        </div>
      </div>

      ${visibleChildren.length ? `
        <div class="task-children ${isOpen ? "" : "is-hidden"}">
          ${visibleChildren.map((childTask) => renderTask(childTask, indexes, filters, uiState, visibilityCache)).join("")}
        </div>
      ` : ""}
    </article>
  `;
}

export function renderMap(workspace, filters, uiState) {
  if (workspace.phases.length === 0) {
    return `
      <section class="empty-card">
        <h3>No hay fases todavía</h3>
        <p>Crea la primera fase para empezar a construir el mapa.</p>
        <button class="button button-primary" type="button" data-action="create-phase">Crear fase</button>
      </section>
    `;
  }

  const indexes = buildIndexes(workspace);
  const visibilityCache = new Map();
  const hasActiveFilters = Boolean(filters.search) || filters.status !== "all" || filters.priority !== "all";

  function resolveVisibility(task) {
    if (visibilityCache.has(task.id)) {
      return visibilityCache.get(task.id);
    }

    const ownMatch = taskMatches(task, filters);
    const childMatch = task.childIds.some((childId) => {
      const childTask = indexes.tasksById.get(childId);
      return childTask ? resolveVisibility(childTask) : false;
    });

    const visible = ownMatch || childMatch;
    visibilityCache.set(task.id, visible);
    return visible;
  }

  for (const task of workspace.tasks) {
    resolveVisibility(task);
  }

  const phasesHtml = workspace.phases
    .map((phase) => {
      const categories = indexes.categoriesByPhase.get(phase.id) ?? [];
      const phaseTasks = workspace.tasks.filter((task) => task.phaseId === phase.id);
      const completed = phaseTasks.filter((task) => task.effectiveStatus === "completed").length;
      const phaseOpen = uiState.phaseOpen[phase.id] !== false;

      const categoriesHtml = categories
        .map((category) => {
          const categoryKey = `${phase.id}::${category.id}`;
          const tasksInCategory = (indexes.tasksByCategory.get(categoryKey) ?? []).filter((task) => !task.parentTaskId);
          const visibleRoots = tasksInCategory.filter((task) => visibilityCache.get(task.id));
          const categoryOpen = uiState.categoryOpen[category.id] !== false;

          if (hasActiveFilters && visibleRoots.length === 0) {
            return "";
          }

          return `
            <article class="category-card">
              <header class="category-header">
                <div class="category-header-main">
                  <div class="category-title-row">
                    <span class="category-title">${escapeHtml(category.name)}</span>
                    <span class="meta-pill">${tasksInCategory.length} tarea${tasksInCategory.length === 1 ? "" : "s"}</span>
                  </div>
                </div>

                <div class="category-actions">
                  <button class="icon-button" type="button" data-action="toggle-category" data-category-id="${category.id}" aria-label="Colapsar categoría">
                    ${categoryOpen ? "–" : "+"}
                  </button>
                  <button class="icon-button" type="button" data-action="move-category-up" data-category-id="${category.id}" aria-label="Subir categoría">↑</button>
                  <button class="icon-button" type="button" data-action="move-category-down" data-category-id="${category.id}" aria-label="Bajar categoría">↓</button>
                  <button class="icon-button" type="button" data-action="edit-category" data-category-id="${category.id}" aria-label="Editar categoría">✎</button>
                  <button class="icon-button" type="button" data-action="create-task" data-phase-id="${phase.id}" data-category-id="${category.id}" aria-label="Nueva tarea">＋</button>
                  <button class="icon-button" type="button" data-action="delete-category" data-category-id="${category.id}" aria-label="Eliminar categoría">×</button>
                </div>
              </header>

              <div class="category-body ${categoryOpen ? "" : "is-hidden"}">
                ${visibleRoots.length ? `
                  <div class="task-tree">
                    ${visibleRoots.map((task) => renderTask(task, indexes, filters, uiState, visibilityCache)).join("")}
                  </div>
                ` : `
                  <section class="empty-card">
                    <h3>Sin tareas</h3>
                    <p>Esta categoría todavía no tiene tareas.</p>
                    <button class="button button-primary" type="button" data-action="create-task" data-phase-id="${phase.id}" data-category-id="${category.id}">Crear tarea</button>
                  </section>
                `}
              </div>
            </article>
          `;
        })
        .filter(Boolean)
        .join("");

      if (hasActiveFilters && !categoriesHtml) {
        return "";
      }

      return `
        <section class="phase-card">
          <header class="phase-header">
            <div class="phase-header-main">
              <div class="phase-title-row">
                <span class="phase-title">${escapeHtml(phase.name)}</span>
                <span class="meta-pill">${completed}/${phaseTasks.length || 0} completadas</span>
              </div>
              <div class="phase-progress">${phaseTasks.length ? `${Math.round((completed / phaseTasks.length) * 100)}% del total de la fase` : "Sin tareas todavía"}</div>
            </div>

            <div class="phase-actions">
              <button class="icon-button" type="button" data-action="toggle-phase" data-phase-id="${phase.id}" aria-label="Colapsar fase">
                ${phaseOpen ? "–" : "+"}
              </button>
              <button class="icon-button" type="button" data-action="move-phase-up" data-phase-id="${phase.id}" aria-label="Subir fase">↑</button>
              <button class="icon-button" type="button" data-action="move-phase-down" data-phase-id="${phase.id}" aria-label="Bajar fase">↓</button>
              <button class="icon-button" type="button" data-action="edit-phase" data-phase-id="${phase.id}" aria-label="Editar fase">✎</button>
              <button class="icon-button" type="button" data-action="create-category" data-phase-id="${phase.id}" aria-label="Nueva categoría">＋</button>
              <button class="icon-button" type="button" data-action="delete-phase" data-phase-id="${phase.id}" aria-label="Eliminar fase">×</button>
            </div>
          </header>

          <div class="phase-body ${phaseOpen ? "" : "is-hidden"}">
            ${categoriesHtml || `
              <section class="empty-card">
                <h3>Sin categorías</h3>
                <p>Agrega una categoría para empezar a organizar esta fase.</p>
                <button class="button button-primary" type="button" data-action="create-category" data-phase-id="${phase.id}">Crear categoría</button>
              </section>
            `}
          </div>
        </section>
      `;
    })
    .filter(Boolean)
    .join("");

  if (!phasesHtml) {
    return `
      <section class="empty-card">
        <h3>Sin resultados</h3>
        <p>No hay tareas que coincidan con los filtros actuales.</p>
      </section>
    `;
  }

  return phasesHtml;
}
