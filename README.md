# WeekToDo v3

Planificador semanal minimalista, *local-first*, de código abierto y multiplataforma (Desktop + Mobile), construido con **Svelte 5**, **Tailwind CSS v4**, **shadcn-svelte**, **Tauri v2** y **SQLite**.

Consulta [ARCHITECTURE.md](./ARCHITECTURE.md) para el diseño de producto, modelo de datos y hoja de ruta.

## Desarrollo

### Requisitos previos

- Node.js 22+ y `pnpm`
- Rust y Cargo (`rustup`) para compilar el runtime nativo de Tauri v2

### Comandos principales

```bash
# Instalar dependencias
pnpm install

# Verificar tipos y Svelte 5
pnpm check

# Servidor de desarrollo solo frontend
pnpm dev

# Compilar frontend estático
pnpm build

# Ejecutar aplicación de escritorio con Tauri v2
pnpm tauri dev
```
