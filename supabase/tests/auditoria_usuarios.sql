-- Pruebas del historial de cambios a usuarios (auditoria_usuarios, OWASP-A09-001).
-- Se ejecutan dentro de una transacción que termina en ROLLBACK: no dejan datos.
-- Cada fallo lanza una excepción «FALLA: …»; si todo pasa, la última consulta devuelve 'OK'.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000a0d01', 'admin.aud@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000a0d02', 'lector.aud@ejemplo.test');
update public.perfiles set activo = true, rol = 'admin', nombre = 'Admin Aud'
 where id = '00000000-0000-4000-8000-0000000a0d01';
update public.perfiles set activo = true, nombre = 'Lector Aud'
 where id = '00000000-0000-4000-8000-0000000a0d02';

-- Los cambios hechos directo en la base (sin sesión) quedan registrados sin autor.
do $$ begin
  if not exists (select 1 from public.auditoria_usuarios
                  where usuario_id = '00000000-0000-4000-8000-0000000a0d02'
                    and autor_id is null and cambios ? 'activo') then
    raise exception 'FALLA: no se registró la activación hecha sin sesión';
  end if;
end $$;

-- ── Un Administrador cambia el rol de otro usuario: queda quién, a quién y qué ──
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000a0d01","role":"authenticated"}', true);
set local role authenticated;
update public.perfiles set rol = 'admin' where id = '00000000-0000-4000-8000-0000000a0d02';
do $$ begin
  if not exists (select 1 from public.auditoria_usuarios
                  where usuario_id = '00000000-0000-4000-8000-0000000a0d02'
                    and autor_id = '00000000-0000-4000-8000-0000000a0d01'
                    and cambios = '{"rol": ["lector", "admin"]}'::jsonb) then
    raise exception 'FALLA: el cambio de rol no quedó en el historial con su autor';
  end if;
end $$;

-- Desactivar también queda; editar nombre y puesto por la función de la P-60, igual.
update public.perfiles set activo = false where id = '00000000-0000-4000-8000-0000000a0d02';
select public.actualizar_datos_usuario('00000000-0000-4000-8000-0000000a0d01', 'Admin Auditoría', 'Sistemas');
do $$ begin
  if not exists (select 1 from public.auditoria_usuarios
                  where usuario_id = '00000000-0000-4000-8000-0000000a0d02'
                    and cambios = '{"activo": [true, false]}'::jsonb) then
    raise exception 'FALLA: la desactivación no quedó en el historial';
  end if;
  if not exists (select 1 from public.auditoria_usuarios
                  where usuario_id = '00000000-0000-4000-8000-0000000a0d01'
                    and cambios ? 'nombre' and cambios ? 'puesto') then
    raise exception 'FALLA: el cambio de nombre y puesto no quedó en el historial';
  end if;
end $$;

-- Un update que no cambia nada no deja fila.
do $$
declare v_antes bigint := (select count(*) from public.auditoria_usuarios);
begin
  update public.perfiles set rol = rol where id = '00000000-0000-4000-8000-0000000a0d01';
  if (select count(*) from public.auditoria_usuarios) <> v_antes then
    raise exception 'FALLA: un update sin cambios dejó una fila en el historial';
  end if;
end $$;

-- Nadie escribe ni borra el historial por la API, ni siquiera un Administrador.
do $$ begin
  insert into public.auditoria_usuarios (usuario_email, cambios) values ('x@ejemplo.test', '{"rol": [1, 2]}');
  raise exception 'FALLA: un Administrador pudo escribir en auditoria_usuarios';
exception when insufficient_privilege then null; end $$;
do $$ begin
  delete from public.auditoria_usuarios;
  raise exception 'FALLA: un Administrador pudo borrar auditoria_usuarios';
exception when insufficient_privilege then null; end $$;
reset role;

-- ── Un Lector (reactivado) no lo ve ──────────────────────────────────────────
update public.perfiles set activo = true, rol = 'lector' where id = '00000000-0000-4000-8000-0000000a0d02';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000a0d02","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if exists (select 1 from public.auditoria_usuarios) then
    raise exception 'FALLA: un Lector leyó el historial de usuarios';
  end if;
end $$;
reset role;

-- Sin sesión: nada.
set local role anon;
do $$ begin
  perform 1 from public.auditoria_usuarios;
  raise exception 'FALLA: anon leyó el historial de usuarios';
exception when insufficient_privilege then null; end $$;

reset role;
select 'OK' as resultado;
rollback;
