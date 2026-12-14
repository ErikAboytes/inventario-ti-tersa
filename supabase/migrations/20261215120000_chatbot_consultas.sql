-- Chatbot, etapa 3 (docs/08-chatbot.md): consultas de solo lectura, registro de uso y reportes.
--
-- Las cuatro consultas son security invoker: el RLS se aplica a quien pregunta. Reciben los filtros ya resueltos
-- (id de catálogo, no texto libre) en un jsonb y rechazan las claves que no conocen: ignorar un filtro daría una
-- cifra distinta de la que se pidió. No hay SQL dinámico.

-- ── Apoyo ─────────────────────────────────────────────────────────────────────────────────────────

create function privado.chat_validar_filtros(p_filtros jsonb, p_permitidos text[])
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ajena text;
begin
  if not privado.es_usuario_activo() then
    raise exception 'Tu cuenta no tiene acceso.' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_filtros) is distinct from 'object' then
    raise exception 'Los filtros deben ser un objeto.' using errcode = 'invalid_parameter_value';
  end if;
  select k into v_ajena from jsonb_object_keys(p_filtros) k where k <> all (p_permitidos) limit 1;
  if v_ajena is not null then
    raise exception 'Filtro desconocido: %', v_ajena using errcode = 'invalid_parameter_value';
  end if;
end;
$$;
revoke all on function privado.chat_validar_filtros(jsonb, text[]) from public, anon;
grant execute on function privado.chat_validar_filtros(jsonb, text[]) to authenticated;

-- ── Equipos: contar, agrupar y listar ─────────────────────────────────────────────────────────────
-- Sin «estados» no cuenta los desactivados, igual que el panel. Devuelve:
--   total        equipos que cumplen todos los filtros
--   grupos       [{valor, nombre, total}] si se pidió agrupar; valor null = sin ese dato
--   grupos_total cuántos grupos hay (la lista se corta en p_limite)
--   equipos      primeros p_limite, si no se agrupa
--   sin_dato     cuántos cumplen los demás filtros pero no tienen el dato por el que se preguntó, para avisar que
--                la cifra puede quedarse corta. Solo trae las claves que aplican.
create function public.chat_equipos(
  p_filtros jsonb default '{}'::jsonb,
  p_agrupar text default null,
  p_limite int default 10
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limite int := least(greatest(coalesce(p_limite, 10), 0), 50);
  v_hoy date := privado.hoy();
  v_categorias public.categoria_equipo[];
  v_estados public.estado_equipo[];
  v_condiciones text[];
  v_marca text := p_filtros ->> 'marca';
  v_subcategoria uuid := (p_filtros ->> 'subcategoria_id')::uuid;
  v_empresa uuid := (p_filtros ->> 'empresa_id')::uuid;
  v_sin_empresa boolean := coalesce((p_filtros ->> 'sin_empresa')::boolean, false);
  v_contrato uuid := (p_filtros ->> 'contrato_id')::uuid;
  v_ubicacion uuid := (p_filtros ->> 'ubicacion_id')::uuid;
  v_ciudad text := p_filtros ->> 'ciudad';
  v_estado_republica text := p_filtros ->> 'estado_republica';
  v_situacion text := p_filtros ->> 'situacion_contrato';
  v_dias_por_vencer int := coalesce((p_filtros ->> 'dias_por_vencer')::int, 90);
  v_ram_min int := (p_filtros ->> 'ram_min')::int;
  v_dias_en_estado int := (p_filtros ->> 'dias_en_estado')::int;
  v_asignado_a_baja boolean := coalesce((p_filtros ->> 'asignado_a_baja')::boolean, false);
  v_historico boolean := (p_filtros ->> 'historico')::boolean;
  v_resultado jsonb;
begin
  perform privado.chat_validar_filtros(p_filtros, array[
    'categorias', 'subcategoria_id', 'marca', 'estados', 'condiciones', 'ubicacion_id', 'ciudad',
    'estado_republica', 'empresa_id', 'sin_empresa', 'contrato_id', 'situacion_contrato', 'dias_por_vencer',
    'ram_min', 'dias_en_estado', 'asignado_a_baja', 'historico']);
  if p_agrupar is not null and p_agrupar not in
     ('estado', 'categoria', 'marca', 'empresa', 'ubicacion', 'ciudad', 'condicion', 'contrato') then
    raise exception 'No se puede agrupar por: %', p_agrupar using errcode = 'invalid_parameter_value';
  end if;
  if v_situacion not in ('vencido', 'por_vencer', 'sin_fecha') then
    raise exception 'Situación de contrato no válida: %', v_situacion using errcode = 'invalid_parameter_value';
  end if;

  if p_filtros ? 'categorias' then
    v_categorias := array(select jsonb_array_elements_text(p_filtros -> 'categorias'))::public.categoria_equipo[];
  end if;
  if p_filtros ? 'estados' then
    v_estados := array(select jsonb_array_elements_text(p_filtros -> 'estados'))::public.estado_equipo[];
  end if;
  if p_filtros ? 'condiciones' then
    v_condiciones := array(select jsonb_array_elements_text(p_filtros -> 'condiciones'));
    if not v_condiciones <@ array['buen_estado', 'con_detalles', 'danado', 'sin_revisar'] then
      raise exception 'Condición no válida.' using errcode = 'invalid_parameter_value';
    end if;
  end if;

  with
  -- Filtros sobre datos que todos los equipos tienen, o cuya ausencia significa «no».
  base as materialized (
    select v.id, v.serie, v.categoria, v.subcategoria, v.marca, v.modelo, v.estado, v.condicion, v.ram_gb,
           v.empresa_id, v.empresa_clave, v.contrato_id, v.contrato_operacion, v.contrato_vencimiento,
           v.ubicacion_id, v.ubicacion, v.ubicacion_ciudad, v.colaborador_id, v.colaborador_nombre,
           v.apartado_para, v.estado_desde, v.estado_historico,
           -- Filtros sobre datos que pueden faltar: null = no se sabe.
           (v_ram_min is null or v.ram_gb >= v_ram_min) as ok_ram,
           (v_condiciones is null or coalesce(v.condicion::text, 'sin_revisar') = any (v_condiciones)) as ok_condicion,
           ((v_ubicacion is null or v.ubicacion_id = v_ubicacion)
             and (v_ciudad is null or v.ubicacion_ciudad = v_ciudad)
             and (v_estado_republica is null or v.ubicacion_estado = v_estado_republica)) as ok_lugar,
           -- Mismo corte que metricas_panel().
           (v_dias_en_estado is null or v.estado_desde < now() - make_interval(days => v_dias_en_estado)) as ok_dias
      from public.v_equipos v
     where (case when v_estados is null then v.estado <> 'desactivado' else v.estado = any (v_estados) end)
       and (v_categorias is null or v.categoria = any (v_categorias))
       and (v_subcategoria is null or v.subcategoria_id = v_subcategoria)
       and (v_marca is null or v.marca = v_marca)
       and (v_empresa is null or v.empresa_id = v_empresa)
       and (not v_sin_empresa or v.empresa_id is null)
       and (v_contrato is null or v.contrato_id = v_contrato)
       and (v_situacion is null or case v_situacion
              when 'vencido' then v.contrato_vencimiento < v_hoy
              when 'por_vencer' then v.contrato_vencimiento between v_hoy and v_hoy + v_dias_por_vencer
              else v.contrato_id is not null and v.contrato_vencimiento is null end)
       and (not v_asignado_a_baja or v.colaborador_activo = false)
       and (v_historico is null or v.estado_historico = v_historico)
  ),
  hallados as (
    select * from base where ok_ram and ok_condicion and ok_lugar and ok_dias
  ),
  grupos as (
    select g.valor, g.nombre, count(*)::int as total
      from hallados h
      cross join lateral (
        select case p_agrupar
                 when 'estado' then h.estado::text
                 when 'categoria' then h.categoria::text
                 when 'marca' then h.marca
                 when 'empresa' then h.empresa_id::text
                 when 'ubicacion' then h.ubicacion_id::text
                 when 'ciudad' then h.ubicacion_ciudad
                 when 'condicion' then h.condicion::text
                 when 'contrato' then h.contrato_id::text end as valor,
               case p_agrupar
                 when 'estado' then h.estado::text
                 when 'categoria' then h.categoria::text
                 when 'marca' then h.marca
                 when 'empresa' then h.empresa_clave
                 when 'ubicacion' then h.ubicacion
                 when 'ciudad' then h.ubicacion_ciudad
                 when 'condicion' then h.condicion::text
                 when 'contrato' then h.contrato_operacion end as nombre
      ) g
     where p_agrupar is not null
     group by g.valor, g.nombre
  )
  select jsonb_build_object(
      'total', (select count(*) from hallados),
      'sin_dato', (
        select jsonb_strip_nulls(jsonb_build_object(
          -- La RAM solo se espera en equipos de cómputo.
          'ram', case when v_ram_min is not null then count(*) filter (
            where ram_gb is null and categoria in ('laptop', 'desktop')
              and ok_condicion and ok_lugar and ok_dias) end,
          'condicion', case when v_condiciones is not null and not 'sin_revisar' = any (v_condiciones)
            then count(*) filter (where condicion is null and ok_ram and ok_lugar and ok_dias) end,
          'ubicacion', case when coalesce(v_ubicacion::text, v_ciudad, v_estado_republica) is not null
            then count(*) filter (where ok_lugar is null and ok_ram and ok_condicion and ok_dias) end,
          -- El estado vino del Excel: la fecha que se conoce es la de la carga, no la del cambio.
          'antiguedad', case when v_dias_en_estado is not null then count(*) filter (
            where not ok_dias and estado_historico and ok_ram and ok_condicion and ok_lugar) end
        )) from base)
    )
    || case when p_agrupar is not null then jsonb_build_object(
      'grupos_total', (select count(*) from grupos),
      'grupos', coalesce((
        select jsonb_agg(to_jsonb(x) order by x.valor is null, x.total desc, x.nombre)
          from (select * from grupos order by valor is null, total desc, nombre limit v_limite) x), '[]'::jsonb))
    else jsonb_build_object(
      'equipos', coalesce((
        select jsonb_agg(to_jsonb(x) order by x.serie, x.id)
          from (select h.id, h.serie, h.categoria, h.subcategoria, h.marca, h.modelo, h.estado, h.condicion,
                       h.ram_gb, h.empresa_clave, h.ubicacion, h.ubicacion_ciudad, h.colaborador_id,
                       h.colaborador_nombre, h.apartado_para, h.estado_desde, h.contrato_operacion,
                       h.contrato_vencimiento
                  from hallados h order by h.serie, h.id limit v_limite) x), '[]'::jsonb))
    end
  into v_resultado;
  return v_resultado;
end;
$$;

-- ── Contratos ─────────────────────────────────────────────────────────────────────────────────────
-- «equipos» de cada contrato no incluye los desactivados.
create function public.chat_contratos(p_filtros jsonb default '{}'::jsonb, p_limite int default 10)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_hoy date := privado.hoy();
  v_empresa uuid := (p_filtros ->> 'empresa_id')::uuid;
  v_contrato uuid := (p_filtros ->> 'contrato_id')::uuid;
  v_situacion text := p_filtros ->> 'situacion_contrato';
  v_dias int := coalesce((p_filtros ->> 'dias_por_vencer')::int, 90);
  v_resultado jsonb;
begin
  perform privado.chat_validar_filtros(p_filtros,
    array['empresa_id', 'contrato_id', 'situacion_contrato', 'dias_por_vencer']);
  if v_situacion not in ('vencido', 'por_vencer', 'sin_fecha') then
    raise exception 'Situación de contrato no válida: %', v_situacion using errcode = 'invalid_parameter_value';
  end if;

  with hallados as (
    select c.id, c.operacion, em.clave as empresa_clave, c.fecha_vencimiento, c.estatus
      from public.contratos c
      join public.empresas em on em.id = c.empresa_id
     where (v_empresa is null or c.empresa_id = v_empresa)
       and (v_contrato is null or c.id = v_contrato)
       and (v_situacion is null or case v_situacion
              when 'vencido' then c.fecha_vencimiento < v_hoy
              when 'por_vencer' then c.fecha_vencimiento between v_hoy and v_hoy + v_dias
              else c.fecha_vencimiento is null end)
  )
  select jsonb_build_object(
    'total', (select count(*) from hallados),
    'sin_dato', case when v_situacion in ('vencido', 'por_vencer') then jsonb_build_object(
      'vencimiento', (select count(*) from public.contratos c
                       where c.fecha_vencimiento is null
                         and (v_empresa is null or c.empresa_id = v_empresa)
                         and (v_contrato is null or c.id = v_contrato)))
      else '{}'::jsonb end,
    'contratos', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.fecha_vencimiento nulls last, x.operacion)
        from (select h.*, (select count(*)::int from public.equipos e
                            where e.contrato_id = h.id and e.estado <> 'desactivado') as equipos
                from hallados h order by h.fecha_vencimiento nulls last, h.operacion
               limit least(greatest(coalesce(p_limite, 10), 0), 50)) x), '[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end;
$$;

-- ── Entregas y devoluciones ───────────────────────────────────────────────────────────────────────
-- Fechas en días, ambas inclusive; null = sin límite. Las entregas importadas sin fecha real no se cuentan
-- (su fecha es la de la carga) y se informan en sin_dato. Un cierre por extravío o baja no es una devolución.
create function public.chat_entregas(
  p_tipo text,
  p_desde date default null,
  p_hasta date default null,
  p_limite int default 10
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_resultado jsonb;
begin
  perform privado.chat_validar_filtros('{}'::jsonb, '{}');
  if p_tipo is null or p_tipo not in ('entregas', 'devoluciones') then
    raise exception 'Tipo no válido: %', p_tipo using errcode = 'invalid_parameter_value';
  end if;

  with hallados as (
    select a.id, a.folio, a.fecha_entrega as fecha, a.id as asignacion_id, a.colaborador_id,
           (select count(*)::int from public.asignacion_equipos ae where ae.asignacion_id = a.id) as equipos
      from public.asignaciones a
     where p_tipo = 'entregas' and a.fecha_conocida
       and (p_desde is null or a.fecha_entrega >= p_desde)
       and (p_hasta is null or a.fecha_entrega <= p_hasta)
    union all
    select d.id, d.folio, d.fecha, d.asignacion_id, a.colaborador_id,
           (select count(*)::int from public.asignacion_equipos ae where ae.devolucion_id = d.id)
      from public.devoluciones d
      join public.asignaciones a on a.id = d.asignacion_id
     where p_tipo = 'devoluciones' and not d.es_cierre_incidencia
       and (p_desde is null or d.fecha >= p_desde)
       and (p_hasta is null or d.fecha <= p_hasta)
  )
  select jsonb_build_object(
    'total', (select count(*) from hallados),
    'equipos', (select coalesce(sum(equipos), 0)::int from hallados),
    'sin_dato', case when p_tipo = 'entregas' then jsonb_build_object(
      'fecha', (select count(*) from public.asignaciones where not fecha_conocida))
      else '{}'::jsonb end,
    'documentos', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.fecha desc, x.folio desc)
        from (select h.id, h.folio, h.fecha, h.asignacion_id, co.nombre_completo as colaborador_nombre, h.equipos
                from hallados h
                join public.colaboradores co on co.id = h.colaborador_id
               order by h.fecha desc, h.folio desc
               limit least(greatest(coalesce(p_limite, 10), 0), 50)) x), '[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end;
$$;

-- ── Movimientos: altas y cambios de estado ────────────────────────────────────────────────────────
-- Filtros: tipo_movimiento (obligatorio), estado_nuevo, desde y hasta (días de Tijuana, inclusive).
-- Un cambio de estado cuenta venga de donde venga (a mano, entrega, devolución o cierre). La importación del
-- Excel no es un alta: los equipos importados en el periodo se informan en sin_dato.
create function public.chat_movimientos(p_filtros jsonb, p_limite int default 10)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz constant text := 'America/Tijuana';
  v_tipo text := p_filtros ->> 'tipo_movimiento';
  v_estado public.estado_equipo := (p_filtros ->> 'estado_nuevo')::public.estado_equipo;
  v_desde timestamptz := (p_filtros ->> 'desde')::date::timestamp at time zone v_tz;
  v_hasta timestamptz := ((p_filtros ->> 'hasta')::date + 1)::timestamp at time zone v_tz;
  v_resultado jsonb;
begin
  perform privado.chat_validar_filtros(p_filtros, array['tipo_movimiento', 'estado_nuevo', 'desde', 'hasta']);
  if v_tipo is null or v_tipo not in ('alta', 'cambio_estado') then
    raise exception 'Tipo de movimiento no válido: %', v_tipo using errcode = 'invalid_parameter_value';
  end if;
  if v_tipo = 'alta' and v_estado is not null then
    raise exception 'Un alta no cambia de estado.' using errcode = 'invalid_parameter_value';
  end if;

  with en_periodo as (
    select m.id, m.equipo_id, m.tipo, m.estado_anterior, m.estado_nuevo, m.creado_en
      from public.movimientos m
     where (v_desde is null or m.creado_en >= v_desde)
       and (v_hasta is null or m.creado_en < v_hasta)
  ),
  hallados as (
    select * from en_periodo m
     where case v_tipo
             when 'alta' then m.tipo = 'alta'
             else m.estado_anterior is not null and m.estado_nuevo <> m.estado_anterior
                  and (v_estado is null or m.estado_nuevo = v_estado) end
  )
  select jsonb_build_object(
    'total', (select count(*) from hallados),
    'equipos', (select count(distinct equipo_id) from hallados),
    'sin_dato', case when v_tipo = 'alta' then jsonb_build_object(
      'importados', (select count(distinct equipo_id) from en_periodo where tipo = 'importacion'))
      else '{}'::jsonb end,
    'movimientos', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.creado_en desc, x.id desc)
        from (select h.id, h.creado_en, h.estado_anterior, h.estado_nuevo, h.equipo_id, e.serie, e.categoria,
                     e.marca, e.modelo
                from hallados h
                join public.equipos e on e.id = h.equipo_id
               order by h.creado_en desc, h.id desc
               limit least(greatest(coalesce(p_limite, 10), 0), 50)) x), '[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end;
$$;

revoke all on function public.chat_equipos(jsonb, text, int) from public, anon;
revoke all on function public.chat_contratos(jsonb, int) from public, anon;
revoke all on function public.chat_entregas(text, date, date, int) from public, anon;
revoke all on function public.chat_movimientos(jsonb, int) from public, anon;
grant execute on function public.chat_equipos(jsonb, text, int) to authenticated;
grant execute on function public.chat_contratos(jsonb, int) to authenticated;
grant execute on function public.chat_entregas(text, date, date, int) to authenticated;
grant execute on function public.chat_movimientos(jsonb, int) to authenticated;

-- ── Uso ───────────────────────────────────────────────────────────────────────────────────────────
-- Una fila por pregunta enviada a la IA: sirve para el límite diario y para evaluar el piloto. Nunca guarda el
-- texto de la pregunta. resultado null = la función se interrumpió antes de terminar.
create table public.chat_uso (
  id bigint generated always as identity primary key,
  usuario_id uuid references public.perfiles (id) on delete set null,
  creado_en timestamptz not null default now(),
  consulta text check (char_length(consulta) <= 40),
  resultado text check (resultado in ('respondida', 'con_opciones', 'sin_consulta', 'no_entendida',
    'limite_minuto', 'limite_dia', 'caido', 'configuracion', 'error')),
  tokens_entrada int check (tokens_entrada >= 0),
  tokens_salida int check (tokens_salida >= 0),
  milisegundos int check (milisegundos >= 0)
);
comment on table public.chat_uso is
  'Preguntas del chatbot enviadas a la IA, sin su texto. Solo la escriben chat_iniciar y chat_finalizar.';
create index chat_uso_creado_idx on public.chat_uso (creado_en desc);
create index chat_uso_usuario_idx on public.chat_uso (usuario_id, creado_en desc);

alter table public.chat_uso enable row level security;
revoke all on public.chat_uso from anon, authenticated;
grant select on public.chat_uso to authenticated;
create policy chat_uso_select on public.chat_uso for select to authenticated
  using ((select privado.es_admin()));

-- Aparta una pregunta de la cuota del día. Devuelve {"id": n}, o {"limite": "usuario" | "global"} si ya no hay.
-- El día es el de Tijuana, que coincide con el del Pacífico con el que Google reinicia la cuota.
create function public.chat_iniciar(p_usuario uuid, p_limite_usuario int, p_limite_global int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inicio timestamptz := privado.hoy()::timestamp at time zone 'America/Tijuana';
  v_global int;
  v_usuario int;
  v_id bigint;
begin
  if p_usuario is null or p_limite_usuario is null or p_limite_global is null then
    raise exception 'Faltan datos para iniciar la consulta.' using errcode = 'invalid_parameter_value';
  end if;
  -- De una en una: dos preguntas simultáneas no pueden tomar el último lugar.
  perform pg_advisory_xact_lock(hashtext('chat_iniciar'));
  select count(*), count(*) filter (where usuario_id = p_usuario) into v_global, v_usuario
    from public.chat_uso where creado_en >= v_inicio;
  if v_usuario >= p_limite_usuario then
    return jsonb_build_object('limite', 'usuario');
  elsif v_global >= p_limite_global then
    return jsonb_build_object('limite', 'global');
  end if;
  insert into public.chat_uso (usuario_id) values (p_usuario) returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;

create function public.chat_finalizar(
  p_id bigint,
  p_resultado text,
  p_consulta text default null,
  p_tokens_entrada int default null,
  p_tokens_salida int default null,
  p_milisegundos int default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.chat_uso
     set resultado = p_resultado, consulta = p_consulta, tokens_entrada = p_tokens_entrada,
         tokens_salida = p_tokens_salida, milisegundos = p_milisegundos
   where id = p_id and resultado is null;
$$;

-- Solo la Edge Function, con la llave de servicio: un usuario no puede saltarse ni gastar la cuota de otro.
revoke all on function public.chat_iniciar(uuid, int, int) from public, anon, authenticated;
revoke all on function public.chat_finalizar(bigint, text, text, int, int, int) from public, anon, authenticated;
grant execute on function public.chat_iniciar(uuid, int, int) to service_role;
grant execute on function public.chat_finalizar(bigint, text, text, int, int, int) to service_role;

-- ── Reportes ──────────────────────────────────────────────────────────────────────────────────────
-- Preguntas que el usuario decide enviar con «Reportar esta pregunta». Es el único lugar que guarda su texto.
create table public.chat_reportes (
  id bigint generated always as identity primary key,
  usuario_id uuid default auth.uid() references public.perfiles (id) on delete set null,
  creado_en timestamptz not null default now(),
  pregunta text not null check (btrim(pregunta) <> '' and char_length(pregunta) <= 300),
  -- Lo que entendió el sistema: {"consulta": …, "filtros": …}
  interpretacion jsonb check (jsonb_typeof(interpretacion) = 'object' and char_length(interpretacion::text) <= 2000)
);
comment on table public.chat_reportes is
  'Preguntas del chatbot que un usuario reportó. Las leen y borran los Administradores.';
create index chat_reportes_usuario_idx on public.chat_reportes (usuario_id);

alter table public.chat_reportes enable row level security;
revoke all on public.chat_reportes from anon, authenticated;
grant select, delete on public.chat_reportes to authenticated;
-- usuario_id y creado_en los pone la base.
grant insert (pregunta, interpretacion) on public.chat_reportes to authenticated;
create policy chat_reportes_insert on public.chat_reportes for insert to authenticated
  with check ((select privado.es_usuario_activo()) and usuario_id = (select auth.uid()));
create policy chat_reportes_select on public.chat_reportes for select to authenticated
  using ((select privado.es_admin()));
create policy chat_reportes_delete on public.chat_reportes for delete to authenticated
  using ((select privado.es_admin()));
