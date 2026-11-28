# AGENTS.md — Guía para Agentes en WeekToDo v3

Instrucciones obligatorias para cualquier agente de IA que colabore en este repositorio.

---

## 1. Reglas Estrictas de Git (Prioridad Máxima)

- **PROHIBIDO hacer `git commit` o `git push`.**
- **PROHIBIDO** crear tags, hacer `git reset --hard`, `git rebase`, `git amend`, o alterar el historial de Git.
- El usuario revisará siempre los cambios en el árbol de trabajo y decidirá cuándo hacer commit o push.
- Solo se permiten comandos de Git de **solo lectura** (`git status`, `git diff`, `git log`).

---

## 2. Visión y Fuente de Verdad

- **WeekToDo v3** es un planificador semanal minimalista, *local-first*, 100% personal, de código abierto y multiplataforma (Desktop + Mobile desde una única base de código).
- **Fuente de verdad:** Consulta [ARCHITECTURE.md](./ARCHITECTURE.md) antes de diseñar o implementar cualquier módulo.
- **Fuera de alcance en v3.0 (no implementar):**
  - Colaboración multiusuario / equipos / cuentas obligatorias.
  - Sincronización bidireccional con calendarios externos (Google Calendar, Outlook, CalDAV).
  - Versión Web / PWA como target principal (solo runtime nativo Tauri v2).

---

## 3. Stack Tecnológico y Convenciones de Código

- **Gestor de paquetes:** Usa siempre **`pnpm`** (no `npm` ni `yarn`).
- **Frontend:** **Svelte 5** + **SvelteKit** en modo SPA estático (`export const ssr = false`).
  - Usa exclusivamente **Svelte 5 Runes** (`$state`, `$derived`, `$effect`, `$props`, `$bindable`) y snippets (`{@render ...}`).
  - **Prohibido** usar sintaxis legacy de Svelte 4 (`export let`, `$:`, `createEventDispatcher`, `<slot>`).
- **UI y Estilos:** **Tailwind CSS v4** + componentes estilo **shadcn-svelte** (`bits-ui`) en `src/lib/components/ui/`. Mantén la interfaz minimalista, limpia y responsiva (Desktop + Mobile).
- **Runtime y Persistencia:** **Tauri v2** (Rust) + **SQLite** (`tauri-plugin-sql`, migraciones en `src-tauri/migrations/`).

### Estructura de Carpetas

```text
src/lib/
├── commands/     # Capa única de mutaciones (Tool-First)
├── components/
│   ├── ui/       # Componentes base shadcn-svelte
│   ├── week/     # Vista Clásica y Vista Bloques de Tiempo
│   ├── lists/    # Panel de Listas Evolucionadas y selector de Espacios
│   └── tasks/    # Ítems de tarea, subtareas, editores
├── db/           # Repositorios SQLite y consultas
├── domain/       # Tipos, validaciones, motor RRULE y rollover
├── i18n/         # Internacionalización
├── stores/       # Estado reactivo Svelte 5 (*.svelte.ts)
└── sync/         # Motor de sincronización, oplog y SyncAdapters
src-tauri/
├── migrations/   # Migraciones SQLite versionadas
├── capabilities/ # Permisos Tauri v2
└── src/          # Backend Rust
```

---

## 4. Reglas de Arquitectura y Dominio (No Romper)

1. **Capa de Comandos (*Tool-First*):**
   - Toda creación, edición, movimiento o borrado de datos debe pasar por `src/lib/commands/`.
   - **Nunca** ejecutes SQL ni mutaciones de base de datos directamente desde componentes `.svelte`.
2. **Contenedores Excluyentes (`tasks`):**
   - Toda tarea raíz (`parent_id IS NULL`) vive en **un solo lugar a la vez**: `list_id` **XOR** `scheduled_date`.
   - **Drag & Drop siempre mueve** (no clona ni mantiene la tarea en ambos sitios).
3. **Subtareas (`parent_id`):**
   - Auto-relación en la misma tabla `tasks` con **profundidad máxima de 1 nivel** (`parent.parent_id IS NULL`).
   - Las subtareas heredan el contenedor del padre (`list_id`, `scheduled_date`, `start_minute`, `linked_list_id`, `linked_space_id` deben ser `NULL`).
4. **Bloques de Tiempo y Bloques Vinculados:**
   - En SQLite se guardan `start_minute` (`0..1439`) + `duration_minutes > 0`; la UI los muestra y edita como **hora de inicio–fin** y duración.
   - `linked_list_id` y `linked_space_id` son mutuamente excluyentes y solo aplican a tareas raíz agendadas (`scheduled_date IS NOT NULL`).
5. **Espacios (`spaces`):**
   - Agrupadores opcionales y progresivos (`space_id = NULL` → *Principal*), seleccionados desde un `<Select>` discreto que incluye `+ Nuevo espacio` al final.
6. **Preparado para Sync (desde el Día 1):**
   - Usa IDs **UUIDv7**, timestamps `updated_at` en **epoch ms UTC** y borrado lógico mediante `deleted_at` (*soft delete*). Nunca hagas `DELETE` físico de entidades de usuario fuera de compactación/limpieza explícita.
7. **Diseño Dual (Desktop + Mobile):**
   - En Desktop soporta los **3 modos de layout** (`Semana` | `Dividida` | `Listas`) y el switch de semana (`Lista` | `Bloques`).
   - En Mobile prioriza ergonomía a una mano y *bottom sheets/drawers* en lugar de modales rígidos.

---

## 5. Verificación y Flujo de Trabajo

Antes de dar cualquier tarea por finalizada:

1. Ejecuta y verifica que pasen sin errores ni advertencias críticas:
   ```bash
   pnpm check && pnpm build
   ```
2. Si modificaste archivos dentro de `src-tauri/` (Rust, `Cargo.toml`, `tauri.conf.json`, `capabilities/`, `migrations/`), ejecuta además:
   ```bash
   cargo check --manifest-path src-tauri/Cargo.toml
   ```
3. Mantén el alcance acotado a la fase o tarea solicitada, respeta las convenciones de `ARCHITECTURE.md` y reporta exactamente qué archivos tocaste y qué verificaciones ejecutaste.
4. **Recuerda:** deja los cambios listos en el working tree **sin hacer `git commit` ni `git push`**.
