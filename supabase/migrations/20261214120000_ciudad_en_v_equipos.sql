-- Filtros de Inventario (docs/04 P-10): v_equipos expone la ciudad y el estado de la ubicación del equipo.
-- Solo agrega dos columnas al final; las demás conservan nombre, tipo y orden. Los equipos sin ubicación las
-- llevan vacías. «ubicacion_estado» es el estado de la república; «estado» sigue siendo el del equipo.
-- security_invoker: el RLS de cada tabla se aplica a quien consulta. «create or replace» conserva los permisos.

create or replace view public.v_equipos
with (security_invoker = true)
as
select
  e.id,
  e.categoria,
  e.subcategoria_id,
  sc.nombre as subcategoria,
  e.serie,
  e.numero_producto,
  e.marca,
  e.modelo,
  e.descripcion,
  e.empresa_id,
  em.clave as empresa_clave,
  em.razon_social as empresa_razon_social,
  e.contrato_id,
  ct.operacion as contrato_operacion,
  ct.fecha_vencimiento as contrato_vencimiento,
  e.ubicacion_id,
  ub.nombre as ubicacion,
  e.ubicacion_detalle,
  e.estado,
  e.apartado_para,
  e.motivo_desactivacion,
  e.notas,
  ae.asignacion_id,
  a.folio as asignacion_folio,
  a.fecha_entrega as asignacion_fecha,
  co.id as colaborador_id,
  co.nombre_completo as colaborador_nombre,
  e.creado_en,
  e.actualizado_en,
  e.condicion,
  e.observaciones_estado,
  public.normalizar_texto(concat_ws(' ', e.serie, e.marca, e.modelo, e.numero_producto,
    e.descripcion, ct.operacion, co.nombre_completo)) as busqueda,
  e.cpu,
  e.gpu,
  e.ram_gb,
  e.almacenamiento,
  e.sistema_operativo,
  coalesce(ed.creado_en, e.creado_en) as estado_desde,
  co.activo as colaborador_activo,
  e.estado_historico,
  ub.ciudad as ubicacion_ciudad,
  ub.estado_republica as ubicacion_estado
from public.equipos e
left join public.subcategorias sc on sc.id = e.subcategoria_id
left join public.empresas em on em.id = e.empresa_id
left join public.contratos ct on ct.id = e.contrato_id
left join public.ubicaciones ub on ub.id = e.ubicacion_id
left join public.asignacion_equipos ae on ae.equipo_id = e.id and ae.devolucion_id is null
left join public.asignaciones a on a.id = ae.asignacion_id
left join public.colaboradores co on co.id = a.colaborador_id
left join lateral (
  select m.creado_en
    from public.movimientos m
   where m.equipo_id = e.id
     and m.estado_nuevo = e.estado
     and m.estado_anterior is distinct from m.estado_nuevo
   order by m.creado_en desc, m.id desc
   limit 1
) ed on true;
