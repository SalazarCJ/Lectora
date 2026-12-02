-- Lectora · permisos de tabla para usuarios con sesión
-- Los proyectos nuevos de Supabase ya no conceden privilegios por defecto a los roles
-- `anon` / `authenticated` sobre las tablas creadas en `public`. Sin esto, la API
-- responde "permission denied for table …" aunque las políticas RLS existan.
-- Solo `authenticated`: un usuario sin sesión no puede leer ni escribir nada.
-- RLS sigue limitando cada fila a su dueño.

grant select, insert, update, delete on table
  public.books,
  public.reading_progress,
  public.bookmarks,
  public.highlights
to authenticated;

-- Las sesiones de lectura son solo de inserción (estadísticas)
grant select, insert on table public.reading_sessions to authenticated;
