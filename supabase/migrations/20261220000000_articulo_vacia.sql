/* =======================================================
 * ARTÍCULO ESPECIAL «VACIA»
 * =======================================================
 *
 * Una ubicación sin ningún artículo no generaba CSV y no se
 * podía terminar ni exportar. El operario mete el código
 * VACIA: la app lo guarda con cantidad 0 sin pedir cantidad y
 * la ubicación sigue el flujo normal (Terminar → Exportar).
 *
 * Tiene que existir en el maestro por la FK
 * conteo.item → maestroArticulo.item y para que la copia local
 * del móvil lo dé por válido. Después de aplicar esta
 * migración hay que volver a publicar el maestro
 * (`npm run publicar:maestro`).
 *
 * `scripts/importArticulos.js --borrar-sobrantes` nunca lo
 * borra aunque no venga en el CSV.
 * ======================================================= */

insert into public."maestroArticulo" (item, dsca, tipo, unit)
values ('VACIA', 'UBICACION VACIA', 'MRP', 'U')
on conflict (item) do nothing;
