-- Pruebas de los filtros de Inventario: v_equipos expone la ciudad y el estado de la ubicación al final,
-- conserva las demás columnas y sigue respetando el RLS de quien consulta.
-- Transacción con ROLLBACK: no deja datos. Cada fallo lanza «FALLA: …»; si todo pasa devuelve 'OK'.
begin;

-- Las marcas que usan estas pruebas: en una base recién creada el catálogo está vacío.
insert into public.marcas (nombre) values ('HP'), ('Apple') on conflict do nothing;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000f1a1', 'lector.filtros@ejemplo.test'),
  ('00000000-0000-4000-8000-00000000f1b2', 'inactivo.filtros@ejemplo.test');
update public.perfiles set activo = true, nombre = 'Lector Filtros'
 where id = '00000000-0000-4000-8000-00000000f1a1';
update public.perfiles set activo = false, nombre = 'Inactivo Filtros'
 where id = '00000000-0000-4000-8000-00000000f1b2';

insert into public.ubicaciones (id, nombre, ciudad, estado_republica) values
  ('00000000-0000-4000-8000-0000000f1c01', 'PRBFIL Sucursal', 'PRBFIL Ciudad', 'PRBFIL Estado'),
  ('00000000-0000-4000-8000-0000000f1c02', 'PRBFIL Sin ciudad', null, null);

insert into public.equipos (id, categoria, serie, marca, modelo, estado, ubicacion_id, ram_gb) values
  ('00000000-0000-4000-8000-0000000f1e01', 'laptop', 'PRBFIL-1', 'HP', 'Uno', 'stock',
   '00000000-0000-4000-8000-0000000f1c01', 16),
  ('00000000-0000-4000-8000-0000000f1e02', 'desktop', 'PRBFIL-2', 'HP', 'Dos', 'stock',
   '00000000-0000-4000-8000-0000000f1c01', 8),
  ('00000000-0000-4000-8000-0000000f1e03', 'laptop', 'PRBFIL-3', 'Apple', 'Tres', 'stock',
   '00000000-0000-4000-8000-0000000f1c02', null),
  ('00000000-0000-4000-8000-0000000f1e04', 'monitor', 'PRBFIL-4', 'HP', 'Cuatro', 'stock', null, null);

-- ── Definición de la vista ───────────────────────────────────────────────────
do $$
declare
  columnas text[];
begin
  select array_agg(column_name::text order by ordinal_position) into columnas
    from information_schema.columns
   where table_schema = 'public' and table_name = 'v_equipos';
  if columnas[1:42] is distinct from array[
    'id', 'categoria', 'subcategoria_id', 'subcategoria', 'serie', 'numero_producto', 'marca', 'modelo',
    'descripcion', 'empresa_id', 'empresa_clave', 'empresa_razon_social', 'contrato_id', 'contrato_operacion',
    'contrato_vencimiento', 'ubicacion_id', 'ubicacion', 'ubicacion_detalle', 'estado', 'apartado_para',
    'motivo_desactivacion', 'notas', 'asignacion_id', 'asignacion_folio', 'asignacion_fecha',
    'colaborador_id', 'colaborador_nombre', 'creado_en', 'actualizado_en', 'condicion',
    'observaciones_estado', 'busqueda', 'cpu', 'gpu', 'ram_gb', 'almacenamiento', 'sistema_operativo',
    'estado_desde', 'colaborador_activo', 'estado_historico', 'ubicacion_ciudad', 'ubicacion_estado'
  ] then
    raise exception 'FALLA: cambiaron las columnas de v_equipos o su orden: %', columnas;
  end if;
  if not exists (select 1 from pg_class where oid = 'public.v_equipos'::regclass
                  and 'security_invoker=true' = any (reloptions)) then
    raise exception 'FALLA: v_equipos perdió security_invoker';
  end if;
end $$;

-- ── Un Lector filtra con las columnas nuevas ─────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000f1a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  series text[];
begin
  select array_agg(serie order by serie) into series
    from public.v_equipos where ubicacion_ciudad = 'PRBFIL Ciudad';
  if series is distinct from array['PRBFIL-1', 'PRBFIL-2'] then
    raise exception 'FALLA: el filtro por ciudad devolvió %', series;
  end if;
  if (select ubicacion_estado from public.v_equipos where serie = 'PRBFIL-1') is distinct from 'PRBFIL Estado' then
    raise exception 'FALLA: v_equipos no expone el estado de la ubicación';
  end if;

  -- Sin ubicación, o con una ubicación sin ciudad, el equipo sigue en la lista.
  if (select count(*) from public.v_equipos
       where serie in ('PRBFIL-3', 'PRBFIL-4') and ubicacion_ciudad is null and ubicacion_estado is null) <> 2 then
    raise exception 'FALLA: se perdieron equipos sin ubicación o sin ciudad';
  end if;

  -- La combinación que arma la pantalla: categorías, marca, ciudad y RAM mínima (inclusiva).
  select array_agg(serie order by serie) into series
    from public.v_equipos
   where categoria in ('laptop', 'desktop') and marca = 'HP' and ubicacion_ciudad = 'PRBFIL Ciudad'
     and ram_gb >= 16;
  if series is distinct from array['PRBFIL-1'] then
    raise exception 'FALLA: los filtros combinados devolvieron %', series;
  end if;
end $$;
reset role;

-- ── Un usuario inactivo no ve nada ───────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000f1b2","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if exists (select 1 from public.v_equipos where serie like 'PRBFIL-%') then
    raise exception 'FALLA: un usuario inactivo ve equipos';
  end if;
end $$;
reset role;

select 'OK' as resultado;
rollback;
