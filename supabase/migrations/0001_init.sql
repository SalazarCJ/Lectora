-- Lectora · esquema en la nube (Supabase / PostgreSQL)
-- Espejo de las tablas locales que se sincronizan. Los libros se identifican por
-- (user_id, fingerprint) para que el mismo archivo en dos dispositivos sea el mismo libro.
-- Resolución de conflictos: gana el `updated_at` más reciente (last-write-wins), aplicado
-- en el servidor por el trigger `lww_guard`.

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------

create table public.books (
  user_id       uuid not null references auth.users (id) on delete cascade,
  fingerprint   text not null,
  format        text not null check (format in ('pdf', 'epub', 'txt', 'cbz', 'mobi')),
  title         text not null,
  author        text,
  language      text,
  total_pages   integer,
  file_size     bigint not null,
  file_name     text not null,
  status        text not null default 'unread' check (status in ('unread', 'reading', 'finished')),
  is_favorite   boolean not null default false,
  storage_path  text,                     -- {user_id}/{fingerprint}.{ext} si hay respaldo
  added_at      bigint not null,          -- epoch ms
  updated_at    bigint not null,          -- epoch ms (reloj del cliente que escribió)
  deleted_at    bigint,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, fingerprint)
);

create table public.reading_progress (
  user_id          uuid not null references auth.users (id) on delete cascade,
  book_fingerprint text not null,
  current_page     integer not null default 0,
  total_pages      integer,
  percentage       real not null default 0 check (percentage between 0 and 100),
  epub_cfi         text,
  chapter_href     text,
  last_read_at     bigint,
  device_id        text,
  updated_at       bigint not null,
  deleted_at       bigint,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, book_fingerprint),
  foreign key (user_id, book_fingerprint) references public.books (user_id, fingerprint) on delete cascade
);

create table public.bookmarks (
  id               uuid primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  book_fingerprint text not null,
  page             integer,
  epub_cfi         text,
  label            text,
  created_at       bigint not null,
  updated_at       bigint not null,
  deleted_at       bigint,
  server_updated_at timestamptz not null default now(),
  foreign key (user_id, book_fingerprint) references public.books (user_id, fingerprint) on delete cascade
);

create table public.highlights (
  id               uuid primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  book_fingerprint text not null,
  epub_cfi_range   text,
  page             integer,
  text             text,
  color            text not null default 'yellow' check (color in ('yellow', 'green', 'blue', 'pink')),
  note             text,
  created_at       bigint not null,
  updated_at       bigint not null,
  deleted_at       bigint,
  server_updated_at timestamptz not null default now(),
  foreign key (user_id, book_fingerprint) references public.books (user_id, fingerprint) on delete cascade
);

-- Solo inserción (estadísticas). Sin conflictos posibles.
create table public.reading_sessions (
  id               uuid primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  book_fingerprint text not null,
  started_at       bigint not null,
  ended_at         bigint not null,
  duration_ms      integer not null check (duration_ms >= 0),
  start_page       integer,
  end_page         integer,
  pages_read       integer not null default 0,
  device_id        text,
  server_updated_at timestamptz not null default now()
);

-- Índices para el "pull" incremental (cambios desde la última sincronización)
create index books_pull_idx            on public.books            (user_id, server_updated_at);
create index progress_pull_idx         on public.reading_progress (user_id, server_updated_at);
create index bookmarks_pull_idx        on public.bookmarks        (user_id, server_updated_at);
create index highlights_pull_idx       on public.highlights       (user_id, server_updated_at);
create index sessions_pull_idx         on public.reading_sessions (user_id, server_updated_at);
create index bookmarks_book_idx        on public.bookmarks        (user_id, book_fingerprint);
create index highlights_book_idx       on public.highlights       (user_id, book_fingerprint);

-- ---------------------------------------------------------------------------
-- Last-write-wins en el servidor
-- Un UPDATE con `updated_at` más antiguo que el guardado se descarta en silencio, así
-- un dispositivo que estuvo offline no pisa cambios más nuevos de otro.
-- `server_updated_at` siempre lo pone el servidor: es la marca que usa el pull.
-- ---------------------------------------------------------------------------

create or replace function public.lww_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null; -- se queda la versión más reciente
  end if;
  new.server_updated_at := now();
  return new;
end $$;

create or replace function public.touch_server_updated_at() returns trigger
language plpgsql as $$
begin
  new.server_updated_at := now();
  return new;
end $$;

create trigger books_lww       before insert or update on public.books            for each row execute function public.lww_guard();
create trigger progress_lww    before insert or update on public.reading_progress for each row execute function public.lww_guard();
create trigger bookmarks_lww   before insert or update on public.bookmarks        for each row execute function public.lww_guard();
create trigger highlights_lww  before insert or update on public.highlights       for each row execute function public.lww_guard();
create trigger sessions_touch  before insert or update on public.reading_sessions for each row execute function public.touch_server_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: cada usuario solo ve y escribe sus filas
-- ---------------------------------------------------------------------------

alter table public.books            enable row level security;
alter table public.reading_progress enable row level security;
alter table public.bookmarks        enable row level security;
alter table public.highlights       enable row level security;
alter table public.reading_sessions enable row level security;

create policy "own rows" on public.books            for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.reading_progress for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.bookmarks        for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.highlights       for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.reading_sessions for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Realtime para que el progreso llegue al instante a otros dispositivos con el libro abierto
alter publication supabase_realtime add table public.reading_progress;

-- ---------------------------------------------------------------------------
-- Storage: respaldo opcional de archivos de libros, bucket privado
-- Ruta: {user_id}/{fingerprint}.{ext}
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('books', 'books', false)
on conflict (id) do nothing;

create policy "books: leer los propios" on storage.objects for select to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "books: subir los propios" on storage.objects for insert to authenticated
  with check (bucket_id = 'books' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "books: actualizar los propios" on storage.objects for update to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "books: borrar los propios" on storage.objects for delete to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = (select auth.uid())::text);
