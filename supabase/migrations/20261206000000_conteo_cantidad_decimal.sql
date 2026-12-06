/* =======================================================
 * CANTIDADES CON DECIMALES
 * =======================================================
 *
 * Hay artículos que se cuentan por peso o por medida (unidades
 * K, M, M2, L…): 2,5 kilos, 0,75 metros. Hasta ahora no se
 * podían guardar:
 *
 *   - `conteo.cant` era `smallint` (entero, máximo 32767);
 *   - `guardar_movimiento(p_cantidad smallint)` rechazaba 2.5 al
 *     convertirlo, así que con conexión daba error y sin conexión
 *     la operación se quedaba atascada en la cola.
 *
 * Ahora: `numeric(12,2)`, hasta 2 decimales y hasta
 * 9.999.999.999,99. Las cantidades enteras ya guardadas se
 * conservan tal cual (5 → 5.00).
 *
 * La app decide CUÁNDO se admiten decimales (solo si la unidad
 * del artículo no es U); la BD solo los permite.
 *
 * `guardar_movimiento` se borra y se vuelve a crear con el nuevo
 * tipo: si quedaran las dos firmas (smallint y numeric), PostgREST
 * no sabría cuál llamar. El cuerpo es el de
 * 20261117000000_rpc_guardar_movimiento_v2.sql, sin cambios.
 *
 * Aplicar ANTES de publicar la OTA que envía decimales.
 * ======================================================= */

alter table public."conteo"
  alter column cant type numeric(12,2);

drop function if exists public.guardar_movimiento(
  character varying, character varying, smallint, character varying
);

create or replace function public.guardar_movimiento(
  p_ubicacion character varying,
  p_articulo character varying,
  p_cantidad numeric(12,2),
  p_matricula character varying default null
)
returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_seccion text;
  v_area text;
  v_subzona text;
  v_stat text;
begin
  -- Parsear seccion-area-subzona
  v_seccion := split_part(p_ubicacion, '-', 1);
  v_area    := split_part(p_ubicacion, '-', 2);
  v_subzona := split_part(p_ubicacion, '-', 3);

  -- Serializar por sección (mismo orden de bloqueo que el web-admin)
  perform 1
     from public."maestroSeccion"
    where seccion = v_seccion
      for update;

  -- La ubicación debe existir y no estar terminada
  select stat::text
    into v_stat
    from public."maestroUbicacion"
   where seccion = v_seccion
     and area = v_area
     and subzona = v_subzona
     for update;

  if not found then
    raise exception using
      errcode = 'P0002',
      message = format('Ubicación no encontrada: %s', p_ubicacion);
  end if;

  if v_stat = 'Fin' then
    raise exception using
      errcode = 'P0001',
      message = format('La ubicación %s está terminada y no admite más movimientos', p_ubicacion),
      hint = 'UBICACION_TERMINADA';
  end if;

  -- 1. Upsert en conteo (PK compuesta ubicacion,item)
  insert into public."conteo" (ubicacion, item, cant, matricula, updated_at)
  values (p_ubicacion, p_articulo, p_cantidad, p_matricula, now())
  on conflict (ubicacion, item) do update
    set cant = excluded.cant,
        matricula = coalesce(excluded.matricula, public."conteo".matricula),
        updated_at = now();

  -- 2. Ubicacion => Proceso (literal sin tipo: se adapta al enum)
  update public."maestroUbicacion"
     set stat = 'Proceso'
   where seccion = v_seccion
     and area = v_area
     and subzona = v_subzona;

  -- 3. Area => Proceso
  update public."maestroArea"
     set stat = 'Proceso'
   where seccion = v_seccion
     and area = v_area;

  -- 4. Seccion => Proceso
  update public."maestroSeccion"
     set stat = 'Proceso'
   where seccion = v_seccion;

  return jsonb_build_object(
    'ubicacion', p_ubicacion,
    'articulo', p_articulo,
    'cantidad', p_cantidad,
    'matricula', p_matricula,
    'stat', 'Proceso'
  );
end;
$$;

comment on function public.guardar_movimiento(character varying, character varying, numeric, character varying)
  is 'Upsert transaccional en conteo (cantidad con hasta 2 decimales) + Proceso en ubicacion/area/seccion. Rechaza ubicaciones inexistentes o en Fin';

grant execute on function public.guardar_movimiento(character varying, character varying, numeric, character varying) to anon, authenticated;
