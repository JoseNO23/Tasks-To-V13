import { AppError } from "../utils/errors.js";
import { TASK_PRIORITIES, TASK_STATUSES } from "./task-map-constants.js";

function asTrimmedString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function ensureArray(value, fieldName) {
  if (!Array.isArray(value)) {
    throw new AppError(400, "invalid_payload", `${fieldName} debe ser un arreglo.`);
  }
}

function ensureUniqueIds(items, label) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.id)) {
      throw new AppError(400, "duplicate_id", `Hay ${label} con IDs duplicados.`);
    }
    seen.add(item.id);
  }
}

function ensureUniqueNames(items, label, scopeKey = null) {
  const seen = new Set();
  for (const item of items) {
    const base = asTrimmedString(item.name).toLowerCase();
    const scoped = scopeKey ? `${item[scopeKey]}::${base}` : base;
    if (seen.has(scoped)) {
      throw new AppError(400, "duplicate_name", `Hay ${label} con nombres duplicados.`);
    }
    seen.add(scoped);
  }
}

function detectParentCycles(taskMap) {
  const visiting = new Set();
  const visited = new Set();

  function walk(taskId) {
    if (visited.has(taskId)) {
      return;
    }
    if (visiting.has(taskId)) {
      throw new AppError(400, "parent_cycle", "La estructura local tiene un ciclo.");
    }
    visiting.add(taskId);
    const task = taskMap.get(taskId);
    if (task?.parentTaskId) {
      walk(task.parentTaskId);
    }
    visiting.delete(taskId);
    visited.add(taskId);
  }

  for (const taskId of taskMap.keys()) {
    walk(taskId);
  }
}

function detectDependencyCycles(taskMap) {
  const visiting = new Set();
  const visited = new Set();

  function walk(taskId) {
    if (visited.has(taskId)) {
      return;
    }
    if (visiting.has(taskId)) {
      throw new AppError(400, "dependency_cycle", "Las dependencias contienen un ciclo.");
    }
    visiting.add(taskId);
    const task = taskMap.get(taskId);
    for (const dependencyId of task.dependencyIds) {
      walk(dependencyId);
    }
    visiting.delete(taskId);
    visited.add(taskId);
  }

  for (const taskId of taskMap.keys()) {
    walk(taskId);
  }
}

function collectBlockedBy(task, taskMap) {
  return task.dependencyIds.filter((dependencyId) => {
    const dependency = taskMap.get(dependencyId);
    return dependency.status !== "completed";
  });
}

export function normalizeTaskInput(input, options = {}) {
  const now = options.now ?? new Date().toISOString();
  const previous = options.previous ?? null;

  const dependencyIds = Array.isArray(input.dependencyIds)
    ? input.dependencyIds.map((item) => asTrimmedString(item)).filter(Boolean)
    : [];

  return {
    id: input.id,
    title: asTrimmedString(input.title),
    description: asTrimmedString(input.description),
    phaseId: asTrimmedString(input.phaseId),
    categoryId: asTrimmedString(input.categoryId),
    parentTaskId: asTrimmedString(input.parentTaskId) || null,
    dependencyIds: [...new Set(dependencyIds)],
    status: asTrimmedString(input.status || previous?.status || "pending"),
    priority: asTrimmedString(input.priority || previous?.priority || "medium"),
    notes: asTrimmedString(input.notes),
    assignee: asTrimmedString(input.assignee),
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
}

export function validateSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") {
    throw new AppError(400, "invalid_payload", "El snapshot no es valido.");
  }

  ensureArray(snapshot.phases, "phases");
  ensureArray(snapshot.categories, "categories");
  ensureArray(snapshot.tasks, "tasks");

  ensureUniqueIds(snapshot.phases, "fases");
  ensureUniqueIds(snapshot.categories, "categorias");
  ensureUniqueIds(snapshot.tasks, "tareas");
  ensureUniqueNames(snapshot.phases, "fases");
  ensureUniqueNames(snapshot.categories, "categorias", "phaseId");

  const phaseMap = new Map();
  for (const phase of snapshot.phases) {
    const name = asTrimmedString(phase.name);
    if (!phase.id || !name) {
      throw new AppError(400, "invalid_phase", "Cada fase debe tener id y nombre.");
    }
    phaseMap.set(phase.id, { ...phase, name });
  }

  const categoryMap = new Map();
  for (const category of snapshot.categories) {
    const name = asTrimmedString(category.name);
    if (!category.id || !name || !category.phaseId) {
      throw new AppError(400, "invalid_category", "Cada categoria debe tener id, nombre y fase.");
    }
    if (!phaseMap.has(category.phaseId)) {
      throw new AppError(400, "invalid_category_phase", "Una categoria referencia una fase inexistente.");
    }
    categoryMap.set(category.id, { ...category, name });
  }

  const taskMap = new Map();
  for (const rawTask of snapshot.tasks) {
    if (!rawTask.id) {
      throw new AppError(400, "invalid_task", "Cada tarea debe tener id.");
    }
    const task = normalizeTaskInput(rawTask, { now: rawTask.updatedAt, previous: rawTask });
    if (!task.title) {
      throw new AppError(400, "invalid_task", "Cada tarea debe tener titulo.");
    }
    if (!phaseMap.has(task.phaseId)) {
      throw new AppError(400, "invalid_task_phase", `La tarea "${task.title}" referencia una fase inexistente.`);
    }
    const category = categoryMap.get(task.categoryId);
    if (!category) {
      throw new AppError(400, "invalid_task_category", `La tarea "${task.title}" referencia una categoria inexistente.`);
    }
    if (category.phaseId !== task.phaseId) {
      throw new AppError(400, "phase_category_mismatch", `La tarea "${task.title}" no coincide con la fase de su categoria.`);
    }
    if (!TASK_STATUSES.includes(task.status)) {
      throw new AppError(400, "invalid_status", `La tarea "${task.title}" tiene un estado invalido.`);
    }
    if (!TASK_PRIORITIES.includes(task.priority)) {
      throw new AppError(400, "invalid_priority", `La tarea "${task.title}" tiene una prioridad invalida.`);
    }
    taskMap.set(task.id, task);
  }

  for (const task of taskMap.values()) {
    if (task.parentTaskId) {
      if (task.parentTaskId === task.id) {
        throw new AppError(400, "invalid_parent", `La tarea "${task.title}" no puede ser hija de si misma.`);
      }
      const parent = taskMap.get(task.parentTaskId);
      if (!parent) {
        throw new AppError(400, "missing_parent", `La tarea "${task.title}" referencia un padre inexistente.`);
      }
      if (parent.phaseId !== task.phaseId || parent.categoryId !== task.categoryId) {
        throw new AppError(400, "parent_scope_mismatch", `La tarea "${task.title}" debe compartir fase y categoria con su padre.`);
      }
    }

    for (const dependencyId of task.dependencyIds) {
      if (dependencyId === task.id) {
        throw new AppError(400, "self_dependency", `La tarea "${task.title}" no puede depender de si misma.`);
      }
      if (!taskMap.has(dependencyId)) {
        throw new AppError(400, "missing_dependency", `La tarea "${task.title}" tiene una dependencia inexistente.`);
      }
    }
  }

  detectParentCycles(taskMap);
  detectDependencyCycles(taskMap);

  for (const task of taskMap.values()) {
    const blockedBy = collectBlockedBy(task, taskMap);
    if (blockedBy.length && (task.status === "in_progress" || task.status === "completed")) {
      throw new AppError(
        400,
        "blocked_transition",
        `La tarea "${task.title}" no puede estar en progreso o completada mientras siga bloqueada.`,
      );
    }
  }

  return {
    version: Number(snapshot.version) || 1,
    savedAt: snapshot.savedAt || new Date().toISOString(),
    phases: snapshot.phases.map((phase) => phaseMap.get(phase.id)),
    categories: snapshot.categories.map((category) => categoryMap.get(category.id)),
    tasks: snapshot.tasks.map((task) => taskMap.get(task.id)),
  };
}
