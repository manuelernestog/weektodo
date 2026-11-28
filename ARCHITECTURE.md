# WeekToDo v3 — Diseño de Producto y Arquitectura

Documento vivo de especificación para la reimplementación desde cero de **WeekToDo v3**: un planificador semanal minimalista, *local-first*, de código abierto y multiplataforma (Desktop + Mobile desde una sola base de código).

---

## 1. Visión y Principios

1. **Minimalismo:** Conservar la ligereza y claridad visual que definieron a WeekToDo v1/v2. Las funciones nuevas (bloques de tiempo, listas evolucionadas, sincronización, IA) deben ser progresivas: invisibles si no las usas, inmediatas si las necesitas.
2. **Local-First real:** La app funciona 100% offline, instantáneamente y sin cuenta obligatoria. Los datos pertenecen al usuario en una base de datos SQLite local.
3. **Una sola app para todo:** Un único proyecto con **Tauri v2 + Svelte 5** compilando para **macOS, Windows, Linux, iOS y Android**. *(Web/PWA se descarta en v3.0 para evitar fricciones de CORS, almacenamiento efímero y alarmas en segundo plano, aunque la arquitectura de repositorio deja la puerta abierta a futuro).*
4. **Open Source sostenible:** Todas las funciones de productividad y la sincronización en tu propia nube (*BYO-Cloud*) son gratuitas y de código abierto. La sostenibilidad viene primero de donaciones/supporters y luego de **WeekToDo Cloud** (comodidad gestionada).
5. **100% Personal (Fuera de alcance en v3.0):** WeekToDo está diseñado para productividad personal. Quedan explícitamente **fuera de alcance en v3.0**: colaboración multiusuario/equipos, sincronización bidireccional con calendarios externos (Google/Outlook/CalDAV) y versión Web/PWA.

---

## 2. Stack Tecnológico

| Capa | Tecnología | Justificación |
| :--- | :--- | :--- |
| **Frontend** | **Svelte 5** (SvelteKit en modo SPA estático) | Runes (`$state`, `$derived`), rendimiento nativo y bundle mínimo ideal para móvil y desktop. |
| **UI & Estilos** | **Tailwind CSS v4** + **shadcn-svelte** (Bits UI) | Componentes accesibles cuyo código vive en el repo; fácil personalización minimalista y adaptación *Dialog* (Desktop) ↔ *Drawer/Sheet* (Mobile). |
| **Runtime Nativo** | **Tauri v2** (Rust) | Un solo proyecto para Desktop + iOS + Android, binarios ligeros y acceso nativo a notificaciones y filesystem. |
| **Base de Datos** | **SQLite** (`tauri-plugin-sql` / `rusqlite`) | Estándar industrial para apps *local-first*: transacciones ACID, consultas rápidas, cero servidor. |
| **Recurrencia** | Estándar **RRULE (RFC 5545)** | Reglas flexibles (diario, días específicos de la semana, mensual, etc.) sin inventar formatos propietarios. |
| **Notificaciones** | `tauri-plugin-notification` | Alarmas y recordatorios locales nativos en Desktop, iOS y Android. |
| **i18n** | **Paraglide JS** (o similar ligero para Svelte 5) | Multi-idioma con tipado seguro y bundle mínimo. |

---

## 3. Modelo de Dominio y Base de Datos (SQLite)

### 3.1. Concepto Clave: `Space` (opcional), `List` y `Task`

- **Espacios (`spaces`, opcional y progresivo):** Agrupadores ligeros por encima de las listas (ej. *Trabajo*, *Proyecto WeekToDo v3*, *Casa*). Por defecto todas las listas viven en **Principal** (`space_id = NULL`), de modo que si el usuario no crea espacios adicionales la capa es completamente invisible. Si los crea, puede organizar múltiples listas por contexto o proyecto (funcionando incluso como un Kanban ligero sin añadir pantallas complejas).
- **Listas (`lists`):** Evolución directa de las *Custom Lists* de WeekToDo. Pertenecen opcionalmente a un `space_id` (`NULL` = Principal). Admiten color, icono, fecha objetivo y muestran progreso automático (`completadas / total`).
- **Tareas y Bloques unificados (`tasks`):** Una tarea, una subtarea y un bloque de tiempo son **la misma entidad**. Las tareas raíz (`parent_id IS NULL`) siguen el principio de **contenedores excluyentes** (igual que WeekToDo v2): viven en **un solo lugar a la vez** —*o* en una Lista, *o* en un Día del calendario:
  1. `list_id` **XOR** `scheduled_date`:
     - Si tiene `list_id` (`scheduled_date = NULL`) → vive dentro de esa **Lista**.
     - Si tiene `scheduled_date` (`list_id = NULL`) → vive en ese **Día** del calendario.
  2. `start_minute` / `duration_minutes` *(opcionales)*: en SQLite se guardan como enteros en minutos (`start_minute` `0..1439` + `duration_minutes > 0`), mientras que en la UI se muestra y edita como **hora de inicio y fin** (`09:00 – 10:30`) con presets rápidos de duración. `start_minute` solo aplica cuando existe `scheduled_date`; `duration_minutes` puede definirse también antes de agendar como duración estimada.
  3. `linked_list_id` / `linked_space_id` *(opcionales y mutuamente excluyentes, solo en tareas con `scheduled_date`)*: convierte la tarea/bloque del día en un **bloque de enfoque vinculado** a una lista concreta o a un espacio completo. Al hacer clic, despliega la lista o cambia el selector del panel inferior a ese espacio para trabajar en flujo sin sacar las tareas de su sitio.
  4. `parent_id` *(opcional)*: auto-relación para subtareas con **profundidad máxima de 1 nivel** (`parent.parent_id IS NULL`). Las subtareas heredan el contenedor de su padre y pueden promoverse a tarea principal o anidarse dentro de otra arrastrándolas, manteniendo el mismo ID y simplificando el esquema y la sincronización.

> **Reglas de integridad:**
> - **Contenedor único (raíz):** Para toda tarea raíz (`parent_id IS NULL`), exactamente uno de `list_id` o `scheduled_date` debe estar definido (`(list_id IS NULL) != (scheduled_date IS NULL)`).
> - **Subtareas:** Para toda subtarea (`parent_id IS NOT NULL`), `list_id`, `scheduled_date`, `start_minute`, `linked_list_id` y `linked_space_id` son `NULL` (hereda el contenedor del padre), y no puede tener subtareas propias (máx. 1 nivel). Al promoverla a tarea raíz mediante Drag & Drop recibe el `list_id` o `scheduled_date` destino.
> - **Bloque vinculado:** `linked_list_id` y `linked_space_id` son mutuamente excluyentes y solo aplican a tareas raíz con `scheduled_date IS NOT NULL`.
> - **Bloque horario:** `start_minute` solo aplica cuando `scheduled_date IS NOT NULL`. Si `start_minute IS NOT NULL`, `duration_minutes` debe ser `> 0`.
> - **Instancias recurrentes:** Índice único parcial sobre `(recurrence_id, occurrence_date)` cuando `recurrence_id IS NOT NULL` y `deleted_at IS NULL`.

### 3.2. Diagrama Entidad-Relación

```mermaid
erDiagram
    SPACES ||--o{ LISTS : "agrupa (space_id)"
    SPACES ||--o{ TASKS : "vinculado como bloque (linked_space_id)"
    SPACES ||--o{ RECURRENCE_RULES : "plantilla linked_space_id"
    LISTS ||--o{ TASKS : "contiene (list_id)"
    LISTS ||--o{ TASKS : "vinculada como bloque (linked_list_id)"
    TASKS ||--o{ TASKS : "subtareas (parent_id, max 1 nivel)"
    RECURRENCE_RULES ||--o{ TASKS : "materializa instancias"
    LISTS ||--o{ RECURRENCE_RULES : "plantilla linked_list_id"

    SPACES {
        text id PK "UUIDv7"
        text title
        text color
        text icon
        real sort_order
        int is_archived
        int updated_at "Epoch ms UTC"
        int deleted_at "Soft delete"
    }

    LISTS {
        text id PK "UUIDv7"
        text space_id FK "NULL = Principal"
        text title
        text description
        text color
        text icon
        text due_date "YYYY-MM-DD (opcional)"
        real sort_order
        int is_archived
        int updated_at "Epoch ms UTC"
        int deleted_at "Soft delete"
    }

    TASKS {
        text id PK "UUIDv7"
        text parent_id FK "Tarea padre (opcional, max 1 nivel)"
        text title
        text notes
        int completed "0 o 1"
        int completed_at
        text scheduled_date "YYYY-MM-DD (opcional)"
        int start_minute "0..1439 (opcional)"
        int duration_minutes "ej. 30, 60, 90 (opcional)"
        text color
        int reminder_at "Epoch ms UTC (opcional)"
        text list_id FK "Pertenencia (opcional)"
        text linked_list_id FK "Bloque de lista (opcional)"
        text linked_space_id FK "Bloque de espacio (opcional)"
        text recurrence_id FK "Si proviene de regla"
        text occurrence_date "YYYY-MM-DD de la ocurrencia"
        int is_skipped "1 si la ocurrencia fue omitida"
        real sort_order
        int updated_at
        int deleted_at
    }

    RECURRENCE_RULES {
        text id PK "UUIDv7"
        text title
        text notes
        text rrule "RFC 5545 ej. FREQ=WEEKLY;BYDAY=MO,WE,FR"
        text start_date "YYYY-MM-DD"
        text end_date "YYYY-MM-DD (opcional)"
        int start_minute "opcional"
        int duration_minutes "opcional"
        text color
        int reminder_offset_minutes "ej. 10 min antes"
        text linked_list_id FK "Bloque recurrente de lista (opcional)"
        text linked_space_id FK "Bloque recurrente de espacio (opcional)"
        text subtask_templates_json "JSON array de títulos"
        int updated_at
        int deleted_at
    }
```

### 3.3. Estrategia de Recurrencia (Regla + Instancias bajo demanda)

Para evitar llenar SQLite con cientos de tareas futuras y resolver limpio el historial y las excepciones:

1. **Ocurrencias futuras = virtuales:** Al renderizar una semana (ej. Lunes–Domingo), el motor de recurrencia evalúa las `recurrence_rules` activas y proyecta en memoria las ocurrencias que aún no han sido tocadas.
2. **Al interactuar = se materializa:** Cuando el usuario completa, cambia la hora, edita el título, marca una subtarea o salta (`is_skipped = 1`) una ocurrencia puntual, se inserta esa fila concreta en `tasks` con `(recurrence_id, occurrence_date)` (y, si tiene subtareas plantilla, se materializan como filas hijas con `parent_id = instancia.id`).
3. **Edición de serie:**
   - *"Solo este día"* → edita/crea la fila materializada en `tasks`.
   - *"Esta y todas las futuras"* → actualiza `end_date` en la regla vieja (si hay pasado) o actualiza la regla directamente, sin alterar las instancias pasadas ya completadas.

---

## 4. Diseño de Producto y UX

### 4.1. Desktop: Split View (3 Modos) + Vista Semanal Dual + Espacios

Se conserva el rasgo icónico de WeekToDo —**semana arriba, listas abajo**— con un divisor redimensionable y un selector de layout de **3 modos** (`Solo Semana` | `Dividida` | `Solo Listas`, por defecto `Dividida`):

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ < Nov 30–Dic 6 > [Hoy]   [☰ Lista | ◫ Bloques]   [Semana|Dividida|Listas] ⚙ ☁│
├──────────────────────────────────────────────────────────────────────────────┤
│  PANEL SUPERIOR: SEMANA (alterna instantáneamente entre las 2 vistas)        │
│                                                                              │
│  • Vista Clásica: Columnas por día (L–D) con tareas en lista.                │
│    Las tareas con hora muestran un badge discreto (ej. "09:00").             │
│    Los bloques vinculados muestran icono + progreso (ej. "🗂 v3 · 3/7").     │
│                                                                              │
│  • Vista Bloques: Columnas por día con bandeja superior "Sin hora"           │
│    + grilla horaria con bloques redimensionables y arrastrables.             │
├═════════════════════════════════ divisor ════════════════════════════════════┤
│  PANEL INFERIOR: LISTAS   [ Principal ▾ ]  (+ Nuevo espacio al final)  [ + ] │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐            │
│  │ 🗂 Backlog       │  │ 🏠 Personal      │  │ 💡 Ideas         │   +        │
│  │ ▓▓▓▓░░░░░  3/7   │  │ ▓▓▓▓▓▓░░░  4/6   │  │                  │            │
│  │ ○ Diseñar DB     │  │ ○ Pagar internet │  │ ○ Tema sepia     │            │
│  │ ○ Setup Tauri    │  │ ○ Comprar café   │  │                  │            │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘            │
└──────────────────────────────────────────────────────────────────────────────┘
```

#### Interacciones clave de Drag & Drop (Mover siempre):
- **Tarea de una lista → Día (Vista Clásica):** **Mueve** la tarea fuera de la lista hacia ese día (`list_id = NULL`, `scheduled_date = día`). Arrastrarla de vuelta a una lista la mueve de regreso.
- **Tarea de una lista o de "Sin hora" → Hora (Vista Bloques):** **Mueve** la tarea a ese día y asigna `start_minute` + `duration_minutes` (si ya tenía duración estimada la conserva; si no, usa un valor por defecto, ej. 60 min).
- **Cabecera de una lista (o Espacio) → Día / Hora:** Crea un **bloque de enfoque vinculado** (`linked_list_id` o `linked_space_id`) en ese día/franja horaria, dejando intactas todas las tareas dentro de la lista/espacio con su progreso.
- **Subtarea ↔ Tarea principal:** Arrastrar una subtarea fuera de su padre la promueve a tarea principal (`parent_id = NULL`), o arrastrar una tarea simple sobre otra la anida como subtarea (máx. 1 nivel).
- **Clic en un bloque vinculado:**
  - Si apunta a una **Lista**: abre un *Focus Drawer/Popover* con las tareas pendientes de esa lista para ir tachándolas en flujo.
  - Si apunta a un **Espacio**: cambia el `<Select>` del panel inferior a ese espacio (o lo abre en pantalla completa / *Focus Drawer* si estás en *Solo Semana* o Mobile).

### 4.2. Mobile (iOS / Android)

Misma base de código Svelte 5, layout adaptado a una mano:
- **Barra inferior (2 pestañas + botón central):**
  1. **Semana / Hoy:** Vista de 1 día o 3 días con switch rápido `Lista ↔ Bloques`.
  2. **Botón `+` rápido:** Captura inmediata (título, día/hora opcional, lista opcional).
  3. **Listas:** Reutiliza la vista completa de Listas con el mismo `<Select>` de Espacios (`[ Principal ▾ ]`) en la parte superior.
- **Sheets / Drawers nativos:** Edición de tareas, subtareas, recurrencia y vista de bloque vinculado en *bottom sheets* deslizables.

### 4.3. Paridad con WeekToDo v2
- **Rollover automático:** Opción para mover automáticamente las tareas incompletas de días anteriores al día de hoy.
- **Subtareas:** Checklist rápido dentro de cada tarea con progreso visual.
- **Alarmas y recordatorios:** Notificaciones locales nativas programadas en el sistema operativo.
- **Personalización:** Modo claro/oscuro, colores por tarea/lista, primer día de la semana (Lunes/Domingo), ocultar fines de semana, formato 12h/24h, atajos de teclado.
- **Portabilidad:** Exportar/Importar JSON completo (y migrador desde backup JSON de WeekToDo v2).

---

## 5. Arquitectura de Software y Capa de Comandos (*Tool-First*)

Toda mutación en la app pasa por una **capa de comandos tipada** en lugar de que los componentes UI escriban directo en SQLite.

```mermaid
flowchart TD
    UI["Svelte 5 UI (Desktop & Mobile)"] --> CMD["Capa de Comandos / Acciones"]
    AI["IA Externa / MCP (Fase Final)"] -.-> CMD
    CMD --> DOMAIN["Motor de Dominio (Recurrencia, Rollover, Validaciones)"]
    DOMAIN --> REPO["SQLite Repository"]
    REPO --> DB[("SQLite Local")]
    REPO --> OPLOG["Sync Changelog"]
    OPLOG --> SYNC["Motor de Sincronización + E2EE"]
    SYNC --> ADAPTERS["SyncAdapter (WebDAV / Drive / iCloud / Folder / WeekToDo Cloud)"]
```

### Beneficios inmediatos de la Capa de Comandos:
1. **Undo / Redo** centralizado y confiable.
2. **Registro automático para Sync:** cada comando escribe de forma atómica en SQLite + log de cambios.
3. **Listo para IA desde el Día 1:** exponer `getWeekSchedule`, `createTask`, `scheduleTask`, `createListBlock`, `completeTask`, `rolloverPendingTasks` como *tools* para un LLM no requiere refactorizar la app.

### Estructura de Carpetas Propuesta

```text
weektodo-v3/
├── src/                        # Frontend Svelte 5 + SvelteKit (SPA)
│   ├── lib/
│   │   ├── components/
│   │   │   ├── ui/             # Componentes shadcn-svelte
│   │   │   ├── week/           # Vista Clásica, Vista Bloques, TimeGrid
│   │   │   ├── lists/          # Panel de listas evolucionadas y Focus Drawer
│   │   │   └── tasks/          # TaskItem, TaskEditor, RecurrencePicker
│   │   ├── commands/           # Capa única de acciones (Tool-First)
│   │   ├── domain/             # Motor RRULE, validaciones, tipos
│   │   ├── db/                 # Repositorio SQLite + migraciones
│   │   ├── sync/               # Motor de sync, E2EE y SyncAdapters
│   │   ├── stores/             # Estado reactivo Svelte 5 ($state)
│   │   └── i18n/               # Traducciones
│   └── routes/                 # Layout responsivo Desktop / Mobile
├── src-tauri/                  # Backend Rust (Tauri v2)
│   ├── src/
│   │   ├── main.rs / lib.rs
│   │   ├── sync_transport/     # HTTP/WebDAV/FS nativo sin CORS
│   │   └── notifications/      # Programación de alarmas locales
│   ├── capabilities/           # Permisos Tauri v2 (Desktop + Mobile)
│   └── tauri.conf.json
├── ARCHITECTURE.md
└── package.json
```

---

## 6. Arquitectura de Sincronización (Costo $0 → WeekToDo Cloud)

### 6.1. Principio: Separar Motor de Sync y Transporte

El motor de sincronización vive 100% en el cliente y habla contra una interfaz mínima `SyncAdapter`:

```ts
interface SyncAdapter {
  readonly id: string;
  list(prefix: string): Promise<string[]>;
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, data: Uint8Array): Promise<void>;
  delete(path: string): Promise<void>;
}
```

### 6.2. Funcionamiento del Protocolo (Sin corrupción de archivos)

En lugar de subir y sobrescribir un único archivo `.db` completo (propenso a conflictos cuando editas en móvil y desktop a la vez):
1. **Tabla `sync_oplog` local:** Cada mutación registra una operación compacta (`op_id`, `entity`, `entity_id`, `payload`, `hlc_timestamp`, `device_id`).
2. **Push:** El dispositivo agrupa sus operaciones pendientes en un pequeño archivo delta (`/deltas/{device_id}/{timestamp}.json.enc`) y lo sube mediante el `SyncAdapter`.
3. **Pull & Merge:** Descarga los archivos delta nuevos de otros `device_id`, los aplica en orden de reloj lógico (*Last-Write-Wins* a nivel de registro/campo, respetando `deleted_at`) y guarda su cursor local.
4. **Compactación periódica:** Cada cierto número de deltas se genera un *snapshot* limpio para que dispositivos nuevos sincronicen en un solo paso.
5. **Cifrado E2EE (opcional):** Si el usuario define una contraseña de sincronización, los deltas se cifran localmente (AES-256-GCM con clave derivada vía Argon2id/PBKDF2) antes de salir del dispositivo.

### 6.3. Adaptadores Planificados

1. **Carpeta Local** (Desktop): sincronización instantánea vía Dropbox, Syncthing, iCloud Drive o Google Drive Desktop.
2. **WebDAV** (Desktop + Mobile): Nextcloud, Koofr, pCloud, servidores propios. Cero aprobaciones de terceros.
3. **Google Drive (`appDataFolder`)** / **iCloud** (Desktop + Mobile): experiencia de 1 clic para usuarios no técnicos a costo $0.
4. **WeekToDo Cloud** *(fase de monetización)*: un adaptador más apuntando a un backend ligero propio (ej. Cloudflare Workers + R2/D1 o VPS pequeño), reutilizando el 100% del motor y el cifrado E2EE.

---

## 7. Modelo de Monetización Open Source

| Etapa | Modelo | Qué incluye |
| :--- | :--- | :--- |
| **Lanzamiento (v3.0)** | **100% Open Source + Donaciones** | Todas las features + Sync BYO-Cloud gratis. GitHub Sponsors / Ko-fi / compra opcional "Supporter" en App Store / Play Store para cubrir licencias de desarrollador. |
| **Crecimiento (v3.1+)** | **+ WeekToDo Cloud (Opcional)** | Suscripción accesible (ej. 3 USD/mes o 25–30 USD/año) para sync instantáneo en 1 clic, cifrado E2EE y backups automáticos, sin tocar ni restringir la versión gratuita. |

---

## 8. Integración con IA Externa (Fase Final)

Se diseña desde ahora gracias a la capa de comandos, pero se implementa al final para no desviar el foco del producto base:

- **Proveedores a costo $0:** **BYOK** (*Bring Your Own Key*: Gemini, OpenAI, Anthropic, OpenRouter) + modelos locales (**Ollama / LM Studio**).
- **Capacidades:** Consultar tu semana y tus listas, crear tareas, sugerir un plan de bloques de tiempo para el día, reprogramar pendientes o resumir tu semana.
- **UX Segura:** La IA propone un conjunto de cambios en una tarjeta de **Previsualización** con botón **Aplicar** (y soporte de **Deshacer**), evitando modificaciones silenciosas.
- **Extensión futura (Desktop):** Exponer la misma capa de comandos como un **servidor MCP local** para agentes externos.

---

## 9. Hoja de Ruta por Fases

### Fase 0 — Cimientos del Proyecto
- Inicializar repositorio con **Svelte 5 + SvelteKit + Tailwind v4 + shadcn-svelte + Tauri v2**.
- Configurar **SQLite** con sistema de migraciones y pruebas en Desktop + emuladores iOS/Android.
- Definir la **Capa de Comandos** base y el sistema de diseño minimalista (temas claro/oscuro).

### Fase 1 — MVP Funcional (Paridad Clásica WeekToDo)
- Split View Desktop con los **3 modos de layout** (`Solo Semana` | `Dividida` | `Solo Listas`), `<Select>` de **Espacios** (`Principal` por defecto + `+ Nuevo espacio`) y navegación Mobile.
- CRUD completo de Espacios, Listas, Tareas y Subtareas (`parent_id`, máx. 1 nivel).
- Drag & Drop (mover siempre) entre listas, días y subtareas ↔ tareas.
- Rollover automático de tareas pendientes, import/export JSON (incluyendo importador de WeekToDo v2) e i18n.

### Fase 2 — El Salto v3 (Bloques de Tiempo + Recurrencia + Alarmas)
- Vista semanal de **Bloques de Tiempo** con switch instantáneo (`Lista ↔ Bloques`).
- **Bloques vinculados a Listas y Espacios** (`linked_list_id` / `linked_space_id`), Drag & Drop de cabeceras de lista/espacio y *Focus Drawer*.
- Motor de **tareas y bloques recurrentes** (RRULE + instancias bajo demanda).
- **Alarmas y notificaciones** locales nativas (Desktop, iOS, Android).

### Fase 3 — Sincronización en la Nube (BYO-Cloud)
- Tabla `sync_oplog`, motor de merge y cifrado E2EE opcional.
- Adaptadores: **Carpeta Local**, **WebDAV** y **Google Drive (`appDataFolder`) / iCloud**.

### Fase 4 — Publicación, Monetización e IA
- Empaquetado y distribución (GitHub Releases, App Store, Play Store, Flathub/Homebrew/Winget).
- Asistente de **IA externa** (BYOK + Ollama) sobre la capa de comandos.
- Si hay tracción: lanzamiento del adaptador **WeekToDo Cloud**.
