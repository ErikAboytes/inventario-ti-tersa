-- Pruebas del chatbot (etapa 3): consultas, avisos de datos faltantes, límite diario, uso y reportes.
-- Transacción con ROLLBACK: no deja datos. Cada fallo lanza «FALLA: …»; si todo pasa devuelve 'OK'.
begin;

insert into public.marcas (nombre) values ('PRBCHAT') on conflict do nothing;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000ca0a1', 'admin.chat@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000ca0b2', 'lector.chat@ejemplo.test'),
  ('00000000-0000-4000-8000-0000000ca0c3', 'inactivo.chat@ejemplo.test');
update public.perfiles set rol = 'admin', activo = true where id = '00000000-0000-4000-8000-0000000ca0a1';
update public.perfiles set rol = 'lector', activo = true where id = '00000000-0000-4000-8000-0000000ca0b2';
update public.perfiles set activo = false where id = '00000000-0000-4000-8000-0000000ca0c3';

insert into public.empresas (id, clave, razon_social) values
  ('00000000-0000-4000-8000-0000000ca101', 'PRBCHAT', 'Empresa de Prueba Chat');
insert into public.ubicaciones (id, nombre, ciudad, estado_republica) values
  ('00000000-0000-4000-8000-0000000ca201', 'PRBCHAT Centro', 'PRBCHAT Ciudad', 'PRBCHAT Estado'),
  ('00000000-0000-4000-8000-0000000ca202', 'PRBCHAT Norte', 'PRBCHAT Ciudad', 'PRBCHAT Estado');
insert into public.contratos (id, operacion, empresa_id, fecha_vencimiento) values
  ('00000000-0000-4000-8000-0000000ca301', 'PRBCHAT-VENCIDO', '00000000-0000-4000-8000-0000000ca101', privado.hoy() - 1),
  ('00000000-0000-4000-8000-0000000ca302', 'PRBCHAT-HOY', '00000000-0000-4000-8000-0000000ca101', privado.hoy()),
  ('00000000-0000-4000-8000-0000000ca303', 'PRBCHAT-90', '00000000-0000-4000-8000-0000000ca101', privado.hoy() + 90),
  ('00000000-0000-4000-8000-0000000ca304', 'PRBCHAT-91', '00000000-0000-4000-8000-0000000ca101', privado.hoy() + 91),
  ('00000000-0000-4000-8000-0000000ca305', 'PRBCHAT-SINFECHA', '00000000-0000-4000-8000-0000000ca101', null);

insert into public.equipos
  (id, categoria, serie, marca, modelo, estado, apartado_para, motivo_desactivacion, ubicacion_id, ram_gb, condicion,
   empresa_id, contrato_id, observaciones_estado) values
  ('00000000-0000-4000-8000-0000000cae01', 'laptop', 'PRBCHAT-1', 'PRBCHAT', 'A', 'stock', null, null,
   '00000000-0000-4000-8000-0000000ca201', 16, 'buen_estado',
   '00000000-0000-4000-8000-0000000ca101', '00000000-0000-4000-8000-0000000ca301', null),
  ('00000000-0000-4000-8000-0000000cae02', 'laptop', 'PRBCHAT-2', 'PRBCHAT', 'A', 'stock', null, null,
   '00000000-0000-4000-8000-0000000ca202', 8, null,
   '00000000-0000-4000-8000-0000000ca101', '00000000-0000-4000-8000-0000000ca305', null),
  ('00000000-0000-4000-8000-0000000cae03', 'desktop', 'PRBCHAT-3', 'PRBCHAT', 'B', 'stock', null, null,
   null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000cae04', 'monitor', 'PRBCHAT-4', 'PRBCHAT', 'C', 'stock', null, null,
   '00000000-0000-4000-8000-0000000ca201', null, 'danado', null, null, 'Pantalla rota'),
  ('00000000-0000-4000-8000-0000000cae05', 'laptop', 'PRBCHAT-5', 'PRBCHAT', 'A', 'desactivado', null, 'Prueba',
   '00000000-0000-4000-8000-0000000ca201', 32, null,
   '00000000-0000-4000-8000-0000000ca101', '00000000-0000-4000-8000-0000000ca301', null),
  ('00000000-0000-4000-8000-0000000cae06', 'laptop', 'PRBCHAT-6', 'PRBCHAT', 'A', 'mantenimiento', null, null,
   null, 16, null, null, null, null),
  ('00000000-0000-4000-8000-0000000cae07', 'laptop', 'PRBCHAT-7', 'PRBCHAT', 'A', 'mantenimiento', null, null,
   null, 16, null, null, null, null);
update public.movimientos set creado_en = now() - interval '40 days'
 where equipo_id = '00000000-0000-4000-8000-0000000cae06';

-- ── Consultas como Lector ────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000ca0b2","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  r jsonb;
  f jsonb;
begin
  -- Sin filtros: lo mismo que el panel.
  if public.chat_equipos() -> 'total' is distinct from public.metricas_panel() #> '{cifras,activos}' then
    raise exception 'FALLA: el total no coincide con el panel';
  end if;

  -- Los desactivados solo cuentan si se piden.
  if (public.chat_equipos('{"marca":"PRBCHAT"}') ->> 'total')::int <> 6 then
    raise exception 'FALLA: el total incluyó desactivados';
  end if;
  if (public.chat_equipos('{"marca":"PRBCHAT","estados":["desactivado"]}') ->> 'total')::int <> 1 then
    raise exception 'FALLA: no contó los desactivados pedidos';
  end if;

  -- Filtros combinados, orden y límite de la lista.
  r := public.chat_equipos('{"marca":"PRBCHAT","categorias":["laptop","desktop"],"estados":["stock"]}', null, 2);
  if (r ->> 'total')::int <> 3 or jsonb_array_length(r -> 'equipos') <> 2
     or r #>> '{equipos,0,serie}' <> 'PRBCHAT-1' then
    raise exception 'FALLA: lista filtrada: %', r;
  end if;

  -- RAM: avisa del equipo de cómputo sin RAM registrada, no del monitor.
  r := public.chat_equipos('{"marca":"PRBCHAT","estados":["stock"],"ram_min":16}');
  if (r ->> 'total')::int <> 1 or r -> 'sin_dato' <> '{"ram":1}' then
    raise exception 'FALLA: RAM mínima: %', r;
  end if;

  -- Ciudad: junta sus ubicaciones y avisa de los equipos sin ubicación.
  r := public.chat_equipos('{"marca":"PRBCHAT","estados":["stock"],"ciudad":"PRBCHAT Ciudad"}');
  if (r ->> 'total')::int <> 3 or r -> 'sin_dato' <> '{"ubicacion":1}' then
    raise exception 'FALLA: ciudad: %', r;
  end if;
  if (public.chat_equipos('{"marca":"PRBCHAT","ubicacion_id":"00000000-0000-4000-8000-0000000ca202"}')
        ->> 'total')::int <> 1
     or (public.chat_equipos('{"marca":"PRBCHAT","estado_republica":"PRBCHAT Estado"}') ->> 'total')::int <> 3 then
    raise exception 'FALLA: ubicación o estado de la República';
  end if;

  -- Condición, y «sin revisar» como valor propio.
  r := public.chat_equipos('{"marca":"PRBCHAT","estados":["stock"],"condiciones":["danado"]}');
  if (r ->> 'total')::int <> 1 or r -> 'sin_dato' <> '{"condicion":2}' then
    raise exception 'FALLA: condición: %', r;
  end if;
  r := public.chat_equipos('{"marca":"PRBCHAT","estados":["stock"],"condiciones":["sin_revisar"]}');
  if (r ->> 'total')::int <> 2 or r -> 'sin_dato' <> '{}' then
    raise exception 'FALLA: sin revisar: %', r;
  end if;

  -- Días en el estado.
  r := public.chat_equipos('{"marca":"PRBCHAT","estados":["mantenimiento"],"dias_en_estado":30}');
  if (r ->> 'total')::int <> 1 or r #>> '{equipos,0,serie}' <> 'PRBCHAT-6' then
    raise exception 'FALLA: días en estado: %', r;
  end if;

  -- Empresa y contrato del equipo. «Sin fecha» exige tener contrato.
  if (public.chat_equipos('{"marca":"PRBCHAT","sin_empresa":true}') ->> 'total')::int <> 4
     or (public.chat_equipos('{"marca":"PRBCHAT","situacion_contrato":"vencido"}') ->> 'total')::int <> 1
     or (public.chat_equipos('{"marca":"PRBCHAT","situacion_contrato":"sin_fecha"}') ->> 'total')::int <> 1 then
    raise exception 'FALLA: empresa o contrato del equipo';
  end if;

  -- Grupos: de mayor a menor, «sin dato» al final, y suman el total.
  r := public.chat_equipos('{"marca":"PRBCHAT"}', 'ubicacion');
  if r #>> '{grupos,0,nombre}' <> 'PRBCHAT Centro' or (r #>> '{grupos,0,total}')::int <> 2
     or r #> '{grupos,2,valor}' <> 'null' or (r #>> '{grupos,2,total}')::int <> 3
     or (r ->> 'grupos_total')::int <> 3 or r ? 'equipos' then
    raise exception 'FALLA: grupos: %', r;
  end if;
  if jsonb_array_length(public.chat_equipos('{"marca":"PRBCHAT"}', 'estado', 1) -> 'grupos') <> 1 then
    raise exception 'FALLA: no limitó los grupos';
  end if;

  -- Contratos: hoy y el día 90 entran; ayer y el 91, no.
  f := '{"empresa_id":"00000000-0000-4000-8000-0000000ca101"}';
  r := public.chat_contratos(f || '{"situacion_contrato":"por_vencer"}');
  if (r ->> 'total')::int <> 2 or r #>> '{contratos,0,operacion}' <> 'PRBCHAT-HOY'
     or r -> 'sin_dato' <> '{"vencimiento":1}' then
    raise exception 'FALLA: contratos por vencer: %', r;
  end if;
  r := public.chat_contratos(f || '{"situacion_contrato":"vencido"}');
  if (r ->> 'total')::int <> 1 or (r #>> '{contratos,0,equipos}')::int <> 1 then
    raise exception 'FALLA: contratos vencidos (o contó equipos desactivados): %', r;
  end if;
  if (public.chat_contratos(f || '{"situacion_contrato":"sin_fecha"}') ->> 'total')::int <> 1
     or (public.chat_contratos(f) ->> 'total')::int <> 5 then
    raise exception 'FALLA: contratos sin fecha o en total';
  end if;
end $$;

-- Lo que no se conoce se rechaza; nunca se ignora.
do $$
declare
  consulta text;
begin
  foreach consulta in array array[
    $q$select public.chat_equipos('{"color":"gris"}')$q$,
    $q$select public.chat_equipos('[]')$q$,
    $q$select public.chat_equipos(null)$q$,
    $q$select public.chat_equipos('{"estados":["robado"]}')$q$,
    $q$select public.chat_equipos('{"condiciones":["roto"]}')$q$,
    $q$select public.chat_equipos('{"situacion_contrato":"otra"}')$q$,
    $q$select public.chat_equipos('{}', 'serie')$q$,
    $q$select public.chat_contratos('{"marca":"HP"}')$q$,
    $q$select public.chat_entregas('otra')$q$,
    $q$select public.chat_movimientos('{}')$q$,
    $q$select public.chat_movimientos('{"tipo_movimiento":"alta","estado_nuevo":"stock"}')$q$
  ] loop
    begin
      execute consulta;
    exception when invalid_parameter_value or invalid_text_representation then
      continue;
    end;
    raise exception 'FALLA: aceptó %', consulta;
  end loop;
end $$;
reset role;

-- ── Entregas, devoluciones y movimientos ─────────────────────────────────────
-- En un mes lejano, para no mezclarse con los datos de la base.
insert into public.colaboradores (id, nombre_completo, activo) values
  ('00000000-0000-4000-8000-0000000cac01', 'Persona Ficticia Chat', false);
insert into public.asignaciones (id, folio, colaborador_id, fecha_entrega, es_historica, fecha_conocida, cerrada_en) values
  ('00000000-0000-4000-8000-0000000caa01', 'PRBCHAT-A1', '00000000-0000-4000-8000-0000000cac01', '2001-03-01', false, true, null),
  ('00000000-0000-4000-8000-0000000caa02', 'PRBCHAT-A2', '00000000-0000-4000-8000-0000000cac01', '2001-03-31', false, true, now()),
  ('00000000-0000-4000-8000-0000000caa03', 'PRBCHAT-A3', '00000000-0000-4000-8000-0000000cac01', '2001-03-15', true, false, now());
insert into public.devoluciones (id, folio, asignacion_id, fecha, es_cierre_incidencia) values
  ('00000000-0000-4000-8000-0000000cad01', 'PRBCHAT-D1', '00000000-0000-4000-8000-0000000caa02', '2001-03-31', false),
  ('00000000-0000-4000-8000-0000000cad02', 'PRBCHAT-D2', '00000000-0000-4000-8000-0000000caa03', '2001-03-31', true);
insert into public.asignacion_equipos (asignacion_id, equipo_id) values
  ('00000000-0000-4000-8000-0000000caa01', '00000000-0000-4000-8000-0000000cae01');
-- Sin triggers: «Asignado» solo se pone al registrar una entrega.
set local session_replication_role = replica;
update public.equipos set estado = 'asignado' where id = '00000000-0000-4000-8000-0000000cae01';
set local session_replication_role = origin;

delete from public.movimientos where equipo_id in
  ('00000000-0000-4000-8000-0000000cae02', '00000000-0000-4000-8000-0000000cae03');
insert into public.movimientos (equipo_id, tipo, estado_anterior, estado_nuevo, creado_en) values
  -- 31 de marzo a las 23:30 en Tijuana ya es 1 de abril en UTC.
  ('00000000-0000-4000-8000-0000000cae02', 'alta', null, 'stock', '2001-03-31 23:30 America/Tijuana'),
  ('00000000-0000-4000-8000-0000000cae03', 'importacion', null, 'stock', '2001-03-10 12:00 America/Tijuana'),
  ('00000000-0000-4000-8000-0000000cae02', 'cambio_estado', 'stock', 'mantenimiento', '2001-03-20 12:00 America/Tijuana'),
  ('00000000-0000-4000-8000-0000000cae02', 'edicion', 'stock', 'stock', '2001-03-21 12:00 America/Tijuana'),
  ('00000000-0000-4000-8000-0000000cae03', 'asignacion', 'stock', 'asignado', '2001-03-22 12:00 America/Tijuana');

set local role authenticated;
do $$
declare
  r jsonb;
  marzo jsonb := '{"desde":"2001-03-01","hasta":"2001-03-31"}';
begin
  r := public.chat_entregas('entregas', '2001-03-01', '2001-03-31');
  if (r ->> 'total')::int <> 2 or (r ->> 'equipos')::int <> 1 or (r #>> '{sin_dato,fecha}')::int < 1 then
    raise exception 'FALLA: entregas (contó una sin fecha real, o faltó un extremo): %', r;
  end if;
  r := public.chat_entregas('devoluciones', '2001-03-01', '2001-03-31');
  if (r ->> 'total')::int <> 1 or r #>> '{documentos,0,folio}' <> 'PRBCHAT-D1' then
    raise exception 'FALLA: devoluciones (contó un cierre por incidencia): %', r;
  end if;

  r := public.chat_movimientos(marzo || '{"tipo_movimiento":"alta"}');
  if (r ->> 'total')::int <> 1 or r -> 'sin_dato' <> '{"importados":1}' then
    raise exception 'FALLA: altas (zona horaria o importación): %', r;
  end if;
  if (public.chat_movimientos(marzo || '{"tipo_movimiento":"cambio_estado"}') ->> 'total')::int <> 2 then
    raise exception 'FALLA: cambios de estado';
  end if;
  r := public.chat_movimientos(marzo || '{"tipo_movimiento":"cambio_estado","estado_nuevo":"mantenimiento"}');
  if (r ->> 'total')::int <> 1 or r #>> '{movimientos,0,serie}' <> 'PRBCHAT-2' then
    raise exception 'FALLA: cambios a mantenimiento: %', r;
  end if;

  r := public.chat_equipos('{"marca":"PRBCHAT","asignado_a_baja":true}');
  if (r ->> 'total')::int <> 1 or r #>> '{equipos,0,colaborador_nombre}' <> 'Persona Ficticia Chat' then
    raise exception 'FALLA: asignados a personas dadas de baja: %', r;
  end if;
end $$;

-- ── Permisos ─────────────────────────────────────────────────────────────────
-- Un Lector no ve el uso ni los reportes, no toca la cuota y solo reporta a su nombre.
do $$ begin
  perform public.chat_iniciar('00000000-0000-4000-8000-0000000ca0b2', 10, 10);
  raise exception 'FALLA: un usuario pudo iniciar consultas';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.chat_finalizar(1, 'respondida');
  raise exception 'FALLA: un usuario pudo cerrar consultas';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.chat_uso (usuario_id) values ('00000000-0000-4000-8000-0000000ca0b2');
  raise exception 'FALLA: un usuario escribió en chat_uso';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into public.chat_reportes (usuario_id, pregunta) values ('00000000-0000-4000-8000-0000000ca0a1', 'x');
  raise exception 'FALLA: reportó a nombre de otro';
exception when insufficient_privilege then null; end $$;
insert into public.chat_reportes (pregunta, interpretacion)
  values ('PRBCHAT pregunta', '{"consulta":"no_entendida","filtros":{}}');
do $$ begin
  insert into public.chat_reportes (pregunta) values (repeat('x', 301));
  raise exception 'FALLA: aceptó un reporte demasiado largo';
exception when check_violation then null; end $$;
do $$ begin
  if exists (select 1 from public.chat_reportes) then raise exception 'FALLA: un Lector lee reportes'; end if;
end $$;

-- Un usuario inactivo no consulta ni reporta.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000ca0c3","role":"authenticated"}', true);
do $$
declare
  consulta text;
begin
  foreach consulta in array array[
    $q$select public.chat_equipos()$q$, $q$select public.chat_contratos()$q$,
    $q$select public.chat_entregas('entregas')$q$,
    $q$select public.chat_movimientos('{"tipo_movimiento":"alta"}')$q$,
    $q$insert into public.chat_reportes (pregunta) values ('x')$q$
  ] loop
    begin
      execute consulta;
    exception when insufficient_privilege then continue;
    end;
    raise exception 'FALLA: un usuario inactivo ejecutó %', consulta;
  end loop;
end $$;
reset role;

-- Sin sesión, nada.
do $$
declare
  f text;
begin
  foreach f in array array['chat_equipos(jsonb,text,int)', 'chat_contratos(jsonb,int)',
    'chat_entregas(text,date,date,int)', 'chat_movimientos(jsonb,int)', 'chat_iniciar(uuid,int,int)',
    'chat_finalizar(bigint,text,text,int,int,int)'] loop
    if has_function_privilege('anon', 'public.' || f, 'execute') then
      raise exception 'FALLA: anon puede ejecutar %', f;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.chat_uso', 'select')
     or has_table_privilege('anon', 'public.chat_reportes', 'select') then
    raise exception 'FALLA: anon lee tablas del chatbot';
  end if;
end $$;

-- ── Límite diario y uso ──────────────────────────────────────────────────────
delete from public.chat_uso;
insert into public.chat_uso (usuario_id, creado_en)
  values ('00000000-0000-4000-8000-0000000ca0b2', now() - interval '2 days');
set local role service_role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000ca0a1';
  b constant uuid := '00000000-0000-4000-8000-0000000ca0b2';
  v_id bigint;
begin
  v_id := (public.chat_iniciar(b, 2, 3) ->> 'id')::bigint;
  if v_id is null then raise exception 'FALLA: contó el uso de otro día'; end if;
  perform public.chat_iniciar(b, 2, 3);
  if public.chat_iniciar(b, 2, 3) <> '{"limite":"usuario"}' then
    raise exception 'FALLA: no aplicó el límite por usuario';
  end if;
  if not public.chat_iniciar(a, 2, 3) ? 'id' then raise exception 'FALLA: el límite de uno afectó a otro'; end if;
  if public.chat_iniciar(a, 2, 3) <> '{"limite":"global"}' then
    raise exception 'FALLA: no aplicó el límite global';
  end if;
  perform public.chat_finalizar(v_id, 'respondida', 'contar_equipos', 2100, 30, 1800);
  -- Cerrar dos veces no cambia lo registrado.
  perform public.chat_finalizar(v_id, 'error');
end $$;
reset role;

-- El Administrador lee el uso y los reportes, y puede borrar un reporte.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000ca0a1","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.chat_uso
       where resultado = 'respondida' and consulta = 'contar_equipos' and tokens_entrada = 2100) <> 1 then
    raise exception 'FALLA: el uso no quedó registrado';
  end if;
  if (select usuario_id from public.chat_reportes where pregunta = 'PRBCHAT pregunta')
     is distinct from '00000000-0000-4000-8000-0000000ca0b2'::uuid then
    raise exception 'FALLA: el reporte no guardó quién lo envió';
  end if;
  delete from public.chat_reportes where pregunta = 'PRBCHAT pregunta';
  if exists (select 1 from public.chat_reportes where pregunta = 'PRBCHAT pregunta') then
    raise exception 'FALLA: el Administrador no pudo borrar un reporte';
  end if;
end $$;
reset role;

select 'OK' as resultado;
rollback;
