# Task Map Standalone

Herramienta standalone para gestionar un mapa de tareas ramificado con:

- fases
- categorias por fase
- tareas con estructura padre/hijo
- dependencias logicas
- prioridades
- responsables opcionales
- importacion y exportacion JSON

## Ejecutar

```bash
npm install
npm run dev
```

La aplicacion queda disponible en `http://localhost:8181`.

## Persistencia

La fuente de verdad es `data/task-map.json`, gestionada por el servidor.
No se usa `localStorage` para datos de negocio.

## Integracion opcional read-only

TASK funciona solo, pero puede recibir datos desde otra fuente sin escribir de vuelta.

Importar un snapshot JSON desde un archivo:

```bash
npm run sync:import -- C:\ruta\archivo.json
```

Importar un snapshot JSON desde un endpoint read-only:

```bash
npm run sync:url -- https://origen/read-only/task-map.json
```

TASK nunca escribe en el sistema origen. Solo valida el snapshot y actualiza su propio `data/task-map.json`.
