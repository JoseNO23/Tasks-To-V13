import test from "node:test";
import assert from "node:assert/strict";
import { TaskMapService } from "../src/domain/task-map-service.js";
import { createEmptySnapshot } from "../src/sample/empty-snapshot.js";

class MemoryStore {
  constructor(snapshot = createEmptySnapshot()) {
    this.snapshot = structuredClone(snapshot);
  }

  async read() {
    return structuredClone(this.snapshot);
  }

  async replace(snapshot) {
    this.snapshot = structuredClone(snapshot);
    return this.read();
  }

  async update(mutator) {
    const draft = structuredClone(this.snapshot);
    const result = await mutator(draft);
    this.snapshot = structuredClone(result ?? draft);
    return this.read();
  }
}

async function buildServiceWithBasicMap() {
  const store = new MemoryStore();
  const service = new TaskMapService(store);
  await service.createPhase({ name: "Planificacion" });
  const { phases } = await service.getWorkspace();
  await service.createCategory({ phaseId: phases[0].id, name: "General" });
  const workspace = await service.getWorkspace();
  return { service, phaseId: workspace.phases[0].id, categoryId: workspace.categories[0].id };
}

test("rechaza self dependency", async () => {
  const { service, phaseId, categoryId } = await buildServiceWithBasicMap();
  const workspace = await service.createTask({
    title: "Base",
    phaseId,
    categoryId,
  });
  const taskId = workspace.tasks[0].id;

  await assert.rejects(
    () =>
      service.updateTask(taskId, {
        dependencyIds: [taskId],
      }),
    /no puede depender de si misma/i,
  );
});

test("rechaza dependencia circular", async () => {
  const { service, phaseId, categoryId } = await buildServiceWithBasicMap();
  let workspace = await service.createTask({ title: "A", phaseId, categoryId });
  const taskA = workspace.tasks.find((task) => task.title === "A");
  workspace = await service.createTask({ title: "B", phaseId, categoryId, dependencyIds: [taskA.id] });
  const taskB = workspace.tasks.find((task) => task.title === "B");

  await assert.rejects(
    () =>
      service.updateTask(taskA.id, {
        dependencyIds: [taskB.id],
      }),
    /ciclo/i,
  );
});

test("no permite iniciar una tarea bloqueada", async () => {
  const { service, phaseId, categoryId } = await buildServiceWithBasicMap();
  let workspace = await service.createTask({ title: "Base", phaseId, categoryId });
  const baseTask = workspace.tasks.find((task) => task.title === "Base");
  workspace = await service.createTask({
    title: "Dependiente",
    phaseId,
    categoryId,
    dependencyIds: [baseTask.id],
  });
  const dependentTask = workspace.tasks.find((task) => task.title === "Dependiente");

  await assert.rejects(
    () =>
      service.setTaskStatus(dependentTask.id, "in_progress"),
    /bloqueada/i,
  );
});

test("eliminar rama limpia descendientes y referencias", async () => {
  const { service, phaseId, categoryId } = await buildServiceWithBasicMap();
  let workspace = await service.createTask({ title: "Raiz", phaseId, categoryId });
  const root = workspace.tasks.find((task) => task.title === "Raiz");
  workspace = await service.createTask({ title: "Hija", phaseId, categoryId, parentTaskId: root.id });
  const child = workspace.tasks.find((task) => task.title === "Hija");
  workspace = await service.createTask({
    title: "Bloqueada por hija",
    phaseId,
    categoryId,
    dependencyIds: [child.id],
  });

  workspace = await service.deleteTask(root.id, "branch");
  assert.equal(workspace.tasks.length, 1);
  assert.deepEqual(workspace.tasks[0].dependencyIds, []);
});

test("promover hijos falla si hay dependencias externas al nodo", async () => {
  const { service, phaseId, categoryId } = await buildServiceWithBasicMap();
  let workspace = await service.createTask({ title: "Nodo", phaseId, categoryId });
  const node = workspace.tasks.find((task) => task.title === "Nodo");
  workspace = await service.createTask({ title: "Hija", phaseId, categoryId, parentTaskId: node.id });
  workspace = await service.createTask({
    title: "Externa",
    phaseId,
    categoryId,
    dependencyIds: [node.id],
  });

  await assert.rejects(
    () => service.deleteTask(node.id, "promote"),
    /dependan de este nodo/i,
  );
});

test("promover hijos reasigna parentTaskId", async () => {
  const { service, phaseId, categoryId } = await buildServiceWithBasicMap();
  let workspace = await service.createTask({ title: "Raiz", phaseId, categoryId });
  const root = workspace.tasks.find((task) => task.title === "Raiz");
  workspace = await service.createTask({ title: "Nodo", phaseId, categoryId, parentTaskId: root.id });
  const node = workspace.tasks.find((task) => task.title === "Nodo");
  workspace = await service.createTask({ title: "Hija", phaseId, categoryId, parentTaskId: node.id });
  const child = workspace.tasks.find((task) => task.title === "Hija");

  workspace = await service.deleteTask(node.id, "promote");
  const movedChild = workspace.tasks.find((task) => task.id === child.id);
  assert.equal(movedChild.parentTaskId, root.id);
});
