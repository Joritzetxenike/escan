import { beforeEach, describe, expect, test, vi } from 'vitest';
import { getSupabase } from '../lib/supabase';
import {
  borrarPlano,
  carpetaDe,
  describirCarpeta,
  limpiarNombre,
  listarCarpeta,
  subirPlano,
  tipoDePlano,
  urlPlano,
} from './planosApi';

vi.mock('../lib/supabase', () => ({
  getSupabase: vi.fn(),
}));

const carpeta = (name) => ({ name, id: null, metadata: null });

describe('planosApi', () => {
  let bucket;

  beforeEach(() => {
    bucket = {
      list: vi.fn(),
      createSignedUrl: vi.fn(),
      upload: vi.fn(),
      remove: vi.fn(),
    };
    getSupabase.mockReturnValue({
      storage: { from: vi.fn(() => bucket) },
    });
  });

  test('ruta de carpeta por niveles, sin poder salirse', () => {
    expect(carpetaDe([])).toBe('');
    expect(carpetaDe(['LIN2', 'A01', 'Z05'])).toBe('LIN2/A01/Z05');
    expect(() => carpetaDe(['..'])).toThrow();
    expect(() => carpetaDe(['LIN2', 'A01/../x'])).toThrow();
    expect(() => carpetaDe(['a', 'b', 'c', 'd'])).toThrow();
  });

  test('describe cada nivel', () => {
    expect(describirCarpeta([])).toBe('Todas las secciones');
    expect(describirCarpeta(['LIN2'])).toBe('Sección LIN2');
    expect(describirCarpeta(['LIN2', 'A01'])).toBe('Área LIN2-A01');
    expect(describirCarpeta(['LIN2', 'A01', 'Z05'])).toBe('Ubicación LIN2-A01-Z05');
  });

  test('deduce el tipo por mimetype o por extensión', () => {
    expect(tipoDePlano('x.bin', 'application/pdf')).toBe('pdf');
    expect(tipoDePlano('Plano.PDF')).toBe('pdf');
    expect(tipoDePlano('foto.jpeg')).toBe('imagen');
    expect(tipoDePlano('hoja.xlsx')).toBe('otro');
  });

  test('limpia el nombre: sin tildes y sin caracteres raros', () => {
    expect(limpiarNombre('Plano sección Ñ #1.pdf')).toBe('Plano seccion N _1.pdf');
    expect(limpiarNombre('  ..oculto.png ')).toBe('oculto.png');
  });

  test('separa subcarpetas y ficheros de la carpeta', async () => {
    bucket.list.mockResolvedValue({
      data: [
        carpeta('A01'),
        { name: '.emptyFolderPlaceholder', id: '1', metadata: {} },
        {
          name: 'general.pdf',
          id: '2',
          updated_at: '2026-11-18T10:00:00Z',
          metadata: { size: 2048, mimetype: 'application/pdf' },
        },
      ],
      error: null,
    });

    const { carpetas, planos } = await listarCarpeta(['LIN2']);

    expect(bucket.list).toHaveBeenCalledWith('LIN2', expect.objectContaining({ limit: 500 }));
    expect(carpetas).toEqual([{ nombre: 'A01', segmentos: ['LIN2', 'A01'] }]);
    expect(planos).toEqual([
      {
        nombre: 'general.pdf',
        ruta: 'LIN2/general.pdf',
        tipo: 'pdf',
        bytes: 2048,
        actualizado: '2026-11-18T10:00:00Z',
      },
    ]);
  });

  test('en la carpeta de una ubicación no hay subcarpetas', async () => {
    bucket.list.mockResolvedValue({ data: [carpeta('raro')], error: null });

    const { carpetas } = await listarCarpeta(['LIN2', 'A01', 'Z05']);

    expect(carpetas).toEqual([]);
  });

  test('propaga el error al listar', async () => {
    bucket.list.mockResolvedValue({ data: null, error: new Error('sin permiso') });
    await expect(listarCarpeta(['LIN2'])).rejects.toThrow('sin permiso');
  });

  test('URL firmada para ver y para descargar', async () => {
    bucket.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://x/firmada' }, error: null });

    expect(await urlPlano('LIN2/general.pdf')).toBe('https://x/firmada');
    expect(bucket.createSignedUrl).toHaveBeenLastCalledWith('LIN2/general.pdf', 3600, undefined);

    await urlPlano('LIN2/general.pdf', { descargar: true });
    expect(bucket.createSignedUrl).toHaveBeenLastCalledWith('LIN2/general.pdf', 3600, {
      download: 'general.pdf',
    });
  });

  test('sube a la carpeta de la ubicación con el nombre limpio', async () => {
    bucket.upload.mockResolvedValue({ data: {}, error: null });
    const fichero = { name: 'Foto ubicación.jpg', type: 'image/jpeg', size: 1000 };

    const res = await subirPlano({ segmentos: ['LIN2', 'A01', 'Z05'], fichero });

    expect(res).toEqual({ ruta: 'LIN2/A01/Z05/Foto ubicacion.jpg', nombre: 'Foto ubicacion.jpg' });
    expect(bucket.upload).toHaveBeenCalledWith('LIN2/A01/Z05/Foto ubicacion.jpg', fichero, {
      upsert: false,
      contentType: 'image/jpeg',
      cacheControl: '60',
    });
  });

  test('no se sube a la raíz', async () => {
    await expect(
      subirPlano({ segmentos: [], fichero: { name: 'a.pdf', type: 'application/pdf', size: 1 } }),
    ).rejects.toThrow('Entra en una sección');
    expect(bucket.upload).not.toHaveBeenCalled();
  });

  test('un nombre repetido devuelve un error marcado como duplicado', async () => {
    bucket.upload.mockResolvedValue({
      data: null,
      error: { statusCode: '409', message: 'The resource already exists' },
    });

    await expect(
      subirPlano({ segmentos: ['LIN2'], fichero: { name: 'a.pdf', type: 'application/pdf', size: 1 } }),
    ).rejects.toMatchObject({ duplicado: true });
  });

  test('sobrescribir usa upsert', async () => {
    bucket.upload.mockResolvedValue({ data: {}, error: null });

    await subirPlano({
      segmentos: ['LIN2'],
      fichero: { name: 'a.pdf', type: 'application/pdf', size: 1 },
      sobrescribir: true,
    });

    expect(bucket.upload.mock.calls[0][2].upsert).toBe(true);
  });

  test('rechaza formatos no admitidos y ficheros de más de 50 MB', async () => {
    await expect(
      subirPlano({ segmentos: ['LIN2'], fichero: { name: 'a.xlsx', type: 'application/vnd.ms-excel', size: 1 } }),
    ).rejects.toThrow('Formato no admitido');

    await expect(
      subirPlano({ segmentos: ['LIN2'], fichero: { name: 'a.pdf', type: 'application/pdf', size: 60 * 1024 * 1024 } }),
    ).rejects.toThrow('50 MB');

    expect(bucket.upload).not.toHaveBeenCalled();
  });

  test('borra por ruta', async () => {
    bucket.remove.mockResolvedValue({ data: [], error: null });
    await borrarPlano('LIN2/a.pdf');
    expect(bucket.remove).toHaveBeenCalledWith(['LIN2/a.pdf']);
  });
});
