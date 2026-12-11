-- Fase 2 de la auditoría (OWASP-A09-001 y B-06): historial de cambios a usuarios e índice de equipos.marca.

-- ── Historial de cambios a usuarios ────────────────────────────────────────────────────────────────
-- Cada cambio de rol, acceso, nombre, puesto o correo de un perfil deja una fila: a quién, quién lo hizo y
-- qué cambió ({"campo": [antes, después]}). La Edge Function admin-usuarios actualiza los perfiles con la sesión
-- del Administrador que la llama, así que `autor_id` es esa persona; queda vacío solo si el cambio se hizo con
-- la llave de servicio o directo en la base (p. ej. desde el servidor).
-- El correo se guarda aparte para que la fila conserve a quién se refería aunque el usuario se borre de Auth.
create table public.auditoria_usuarios (
  id bigint generated always as identity primary key,
  usuario_id uuid references public.perfiles (id) on delete set null,
  usuario_email text not null,
  autor_id uuid references public.perfiles (id) on delete set null,
  cambios jsonb not null check (jsonb_typeof(cambios) = 'object' and cambios <> '{}'::jsonb),
  creado_en timestamptz not null default now()
);
comment on table public.auditoria_usuarios is
  'Historial de cambios a perfiles de usuario (rol, acceso, nombre, puesto, correo). Solo lo escribe un trigger.';

create index auditoria_usuarios_usuario_idx on public.auditoria_usuarios (usuario_id, creado_en desc);
create index auditoria_usuarios_autor_idx on public.auditoria_usuarios (autor_id);
create index auditoria_usuarios_creado_idx on public.auditoria_usuarios (creado_en desc);

-- Solo lectura para Administradores activos; nadie la escribe por la API.
alter table public.auditoria_usuarios enable row level security;
revoke all on public.auditoria_usuarios from anon, authenticated;
grant select on public.auditoria_usuarios to authenticated;
create policy auditoria_usuarios_select on public.auditoria_usuarios for select to authenticated
  using ((select privado.es_admin()));

create function privado.auditar_perfil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cambios jsonb := '{}'::jsonb;
begin
  if new.rol is distinct from old.rol then
    v_cambios := v_cambios || jsonb_build_object('rol', jsonb_build_array(old.rol, new.rol));
  end if;
  if new.activo is distinct from old.activo then
    v_cambios := v_cambios || jsonb_build_object('activo', jsonb_build_array(old.activo, new.activo));
  end if;
  if new.nombre is distinct from old.nombre then
    v_cambios := v_cambios || jsonb_build_object('nombre', jsonb_build_array(old.nombre, new.nombre));
  end if;
  if new.puesto is distinct from old.puesto then
    v_cambios := v_cambios || jsonb_build_object('puesto', jsonb_build_array(old.puesto, new.puesto));
  end if;
  if new.email is distinct from old.email then
    v_cambios := v_cambios || jsonb_build_object('email', jsonb_build_array(old.email, new.email));
  end if;

  if v_cambios <> '{}'::jsonb then
    insert into public.auditoria_usuarios (usuario_id, usuario_email, autor_id, cambios)
    values (new.id, new.email, (select auth.uid()), v_cambios);
  end if;
  return null;
end;
$$;
revoke execute on function privado.auditar_perfil() from public, anon, authenticated;

create trigger perfiles_auditoria after update on public.perfiles
  for each row execute function privado.auditar_perfil();

-- ── Índice de la llave foránea equipos.marca (advisor 0001) ─────────────────────────────────────────
-- Renombrar o borrar una marca revisa sus equipos. La tabla es chica (~1,500 filas): el índice normal se
-- construye en milisegundos y CONCURRENTLY no se puede usar dentro de la transacción de la migración.
create index equipos_marca_idx on public.equipos (marca);
