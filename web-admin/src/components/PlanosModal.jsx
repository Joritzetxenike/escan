import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NIVELES,
  borrarPlano,
  describirCarpeta,
  listarCarpeta,
  subirPlano,
  urlPlano,
} from '../services/planosApi';

/* =======================================================
 * NAVEGADOR DE PLANOS POR CARPETAS
 * =======================================================
 *
 *   Planos › CARP › A01 › Z05
 *            sección  área  ubicación
 *
 * - Empieza en `inicio` (la ubicación, el área o la sección
 *   desde la que se abre) y enseña SOLO esa carpeta: primero
 *   sus subcarpetas y luego sus ficheros.
 * - La ruta de arriba sube a cualquier nivel.
 * - El primer fichero de la carpeta se abre solo. PDF → visor
 *   del navegador; imagen → ajustada, clic para tamaño real.
 * - En modo edición se sube A LA CARPETA ACTUAL (para subir la
 *   imagen de una ubicación, se abre desde su detalle) y se
 *   puede borrar.
 * ======================================================= */

const formatearTamano = (bytes) => {
  if (bytes == null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const VACIO = { carpetas: [], planos: [] };

export default function PlanosModal({ inicio = [], editMode, onCerrar }) {
  const [ruta, setRuta] = useState(inicio);
  const [contenido, setContenido] = useState(VACIO);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  const [seleccionado, setSeleccionado] = useState(null);
  const [url, setUrl] = useState(null);
  const [cargandoUrl, setCargandoUrl] = useState(false);
  const [errorUrl, setErrorUrl] = useState(null);

  const [fichero, setFichero] = useState(null);
  const [subiendo, setSubiendo] = useState(false);
  const [mensajeSubida, setMensajeSubida] = useState(null);
  const inputFichero = useRef(null);

  const claveRuta = ruta.join('/');

  /* ---------- Contenido de la carpeta actual ---------- */

  const cargar = useCallback(
    async (seleccionarRuta) => {
      const segmentos = claveRuta ? claveRuta.split('/') : [];

      setCargando(true);
      setError(null);

      try {
        const datos = await listarCarpeta(segmentos);
        setContenido(datos);
        setSeleccionado(
          datos.planos.find((p) => p.ruta === seleccionarRuta) ?? datos.planos[0] ?? null,
        );
      } catch (loadError) {
        setContenido(VACIO);
        setSeleccionado(null);
        setError(loadError.message || 'No se pudieron cargar los planos');
      } finally {
        setCargando(false);
      }
    },
    [claveRuta],
  );

  useEffect(() => {
    cargar();
  }, [cargar]);

  /* Al cambiar de carpeta se limpia lo que se estaba subiendo */
  useEffect(() => {
    setMensajeSubida(null);
    setFichero(null);
    if (inputFichero.current) inputFichero.current.value = '';
  }, [claveRuta]);

  /* ---------- URL firmada del plano seleccionado ---------- */

  useEffect(() => {
    let activo = true;

    setUrl(null);
    setErrorUrl(null);

    if (!seleccionado) {
      return undefined;
    }

    setCargandoUrl(true);

    urlPlano(seleccionado.ruta)
      .then((nueva) => {
        if (activo) setUrl(nueva);
      })
      .catch((urlError) => {
        if (activo) setErrorUrl(urlError.message || 'No se pudo abrir el plano');
      })
      .finally(() => {
        if (activo) setCargandoUrl(false);
      });

    return () => {
      activo = false;
    };
  }, [seleccionado]);

  /* ---------- Cerrar con Escape ---------- */

  useEffect(() => {
    const alPulsar = (event) => {
      if (event.key === 'Escape') onCerrar();
    };
    window.addEventListener('keydown', alPulsar);
    return () => window.removeEventListener('keydown', alPulsar);
  }, [onCerrar]);

  /* ---------- Acciones ---------- */

  const descargar = async () => {
    try {
      const enlace = document.createElement('a');
      enlace.href = await urlPlano(seleccionado.ruta, { descargar: true });
      enlace.rel = 'noopener';
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
    } catch (downloadError) {
      setErrorUrl(downloadError.message || 'No se pudo descargar el plano');
    }
  };

  const borrar = async () => {
    if (!window.confirm(`¿Borrar el plano «${seleccionado.nombre}»? No se puede deshacer.`)) {
      return;
    }

    try {
      await borrarPlano(seleccionado.ruta);
      await cargar();
    } catch (deleteError) {
      setErrorUrl(deleteError.message || 'No se pudo borrar el plano');
    }
  };

  const subir = async (event) => {
    event.preventDefault();
    if (!fichero) return;

    setSubiendo(true);
    setMensajeSubida(null);

    const datos = { segmentos: ruta, fichero };

    try {
      let resultado;

      try {
        resultado = await subirPlano(datos);
      } catch (uploadError) {
        if (!uploadError.duplicado) throw uploadError;

        if (!window.confirm(`${uploadError.message}. ¿Quieres sustituirlo?`)) {
          setMensajeSubida({ tipo: 'info', texto: 'Subida cancelada.' });
          return;
        }

        resultado = await subirPlano({ ...datos, sobrescribir: true });
      }

      setMensajeSubida({ tipo: 'ok', texto: `Plano «${resultado.nombre}» subido.` });
      setFichero(null);
      if (inputFichero.current) inputFichero.current.value = '';
      await cargar(resultado.ruta);
    } catch (uploadError) {
      setMensajeSubida({
        tipo: 'error',
        texto: uploadError.message || 'No se pudo subir el plano',
      });
    } finally {
      setSubiendo(false);
    }
  };

  const migas = [
    { nombre: 'Planos', segmentos: [] },
    ...ruta.map((nombre, i) => ({ nombre, segmentos: ruta.slice(0, i + 1) })),
  ];

  const vacia = !cargando && !error && contenido.carpetas.length === 0 && contenido.planos.length === 0;

  /* ---------- Render ---------- */

  return (
    <div
      className="planos-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCerrar();
      }}
    >
      <div
        className="planos-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="planos-titulo"
      >
        <header className="planos-header">
          <div>
            <nav className="planos-migas" aria-label="Ruta de carpetas">
              {migas.map((miga, i) => {
                const actual = i === migas.length - 1;
                return (
                  <span key={miga.segmentos.join('/') || 'raiz'}>
                    {i > 0 && <span className="planos-migas-sep">›</span>}
                    {actual ? (
                      <span className="planos-migas-actual">{miga.nombre}</span>
                    ) : (
                      <button type="button" className="link-button" onClick={() => setRuta(miga.segmentos)}>
                        {miga.nombre}
                      </button>
                    )}
                  </span>
                );
              })}
            </nav>
            <h2 id="planos-titulo">{describirCarpeta(ruta)}</h2>
          </div>
          <button className="button button-secondary" type="button" onClick={onCerrar}>
            Cerrar
          </button>
        </header>

        <div className="planos-body">
          <aside className="planos-lista">
            {cargando ? (
              <div className="state-message">Cargando…</div>
            ) : error ? (
              <div className="state-message state-error">
                {error}
                <button className="button button-secondary button-small" type="button" onClick={() => cargar()}>
                  Reintentar
                </button>
              </div>
            ) : (
              <>
                {contenido.carpetas.length > 0 && (
                  <div className="planos-grupo">
                    <h3>Carpetas</h3>
                    <ul>
                      {contenido.carpetas.map((carpeta) => (
                        <li key={carpeta.nombre}>
                          <button
                            type="button"
                            className="planos-item"
                            onClick={() => setRuta(carpeta.segmentos)}
                            aria-label={`Abrir carpeta ${carpeta.nombre}`}
                          >
                            <span className="planos-tipo planos-tipo-carpeta">
                              {NIVELES[carpeta.segmentos.length - 1]}
                            </span>
                            <span className="planos-nombre">{carpeta.nombre}</span>
                            <span className="planos-tamano">›</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {contenido.planos.length > 0 && (
                  <div className="planos-grupo">
                    <h3>Ficheros</h3>
                    <ul>
                      {contenido.planos.map((plano) => (
                        <li key={plano.ruta}>
                          <button
                            type="button"
                            className={`planos-item${
                              seleccionado?.ruta === plano.ruta ? ' planos-item-activo' : ''
                            }`}
                            onClick={() => setSeleccionado(plano)}
                          >
                            <span className="planos-tipo">{plano.tipo === 'pdf' ? 'PDF' : 'IMG'}</span>
                            <span className="planos-nombre">{plano.nombre}</span>
                            <span className="planos-tamano">{formatearTamano(plano.bytes)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {vacia && <p className="planos-vacio">Carpeta vacía.</p>}
              </>
            )}

            {editMode && ruta.length > 0 && (
              <form className="planos-subida" onSubmit={subir}>
                <h3>Subir a {describirCarpeta(ruta)}</h3>
                <input
                  ref={inputFichero}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                  aria-label="Fichero del plano"
                  onChange={(event) => {
                    setFichero(event.target.files?.[0] ?? null);
                    setMensajeSubida(null);
                  }}
                />
                <button className="button button-full" type="submit" disabled={!fichero || subiendo}>
                  {subiendo ? 'Subiendo…' : 'Subir'}
                </button>
                <small>PDF, PNG, JPG o WEBP · máx. 50 MB</small>
                {mensajeSubida && (
                  <div
                    className={`planos-mensaje planos-mensaje-${mensajeSubida.tipo}`}
                    role="status"
                  >
                    {mensajeSubida.texto}
                  </div>
                )}
              </form>
            )}

            {editMode && ruta.length === 0 && (
              <p className="planos-vacio">Entra en una sección para subir planos.</p>
            )}
          </aside>

          <section className="planos-visor">
            {seleccionado ? (
              <>
                <div className="planos-visor-barra">
                  <strong title={seleccionado.ruta}>{seleccionado.nombre}</strong>
                  <div className="planos-visor-acciones">
                    {url && (
                      <a className="button button-secondary button-small" href={url} target="_blank" rel="noopener noreferrer">
                        Abrir en pestaña nueva
                      </a>
                    )}
                    <button className="button button-secondary button-small" type="button" onClick={descargar}>
                      Descargar
                    </button>
                    {editMode && (
                      <button className="button button-danger button-small" type="button" onClick={borrar}>
                        Borrar
                      </button>
                    )}
                  </div>
                </div>

                {errorUrl && <div className="state-message state-error">{errorUrl}</div>}

                {cargandoUrl ? (
                  <div className="state-message">Abriendo plano…</div>
                ) : url && seleccionado.tipo === 'pdf' ? (
                  <iframe className="planos-pdf" src={url} title={`Plano ${seleccionado.nombre}`} />
                ) : url && seleccionado.tipo === 'imagen' ? (
                  <a className="planos-imagen" href={url} target="_blank" rel="noopener noreferrer" title="Ver a tamaño real">
                    <img src={url} alt={`Plano ${seleccionado.nombre}`} />
                  </a>
                ) : url ? (
                  <div className="state-message">
                    Este formato no se puede mostrar aquí. Usa «Descargar».
                  </div>
                ) : null}
              </>
            ) : !cargando && !error ? (
              <div className="state-message">
                {contenido.carpetas.length > 0
                  ? 'Esta carpeta no tiene ficheros propios. Entra en una de sus carpetas.'
                  : editMode && ruta.length > 0
                    ? 'No hay planos aquí. Puedes subir uno desde la izquierda.'
                    : 'No hay planos aquí. Para subir uno, entra en «Modificar datos».'}
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
