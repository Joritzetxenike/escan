import planosService, {
  SIN_CONEXION,
  carpetaDe,
  listarCarpeta,
  segmentosDeUbicacion,
  tipoDePlano,
  urlPlano,
} from '../../src/services/planosService';
import supabase from '../../src/providers/supabase/supabaseClient';
import conectividadService from '../../src/services/conectividadService';

const mockBucket = {
  list: jest.fn(),
  createSignedUrl: jest.fn(),
};

jest.mock('../../src/providers/supabase/supabaseClient', () => ({
  __esModule: true,
  default: { storage: { from: jest.fn(() => mockBucket) } },
}));

jest.mock('../../src/services/conectividadService', () => ({
  __esModule: true,
  default: {
    estaOnline: jest.fn(),
    marcarConexion: jest.fn(),
    marcarSinConexion: jest.fn(),
  },
}));

const carpeta = (name) => ({ name, id: null, metadata: null });
const fichero = (name, mimetype, size) => ({ name, id: name, metadata: { mimetype, size } });

describe('planosService', () => {

  beforeEach(() => {
    jest.clearAllMocks();
    conectividadService.estaOnline.mockResolvedValue(true);
  });

  test('ruta de carpeta por niveles, sin poder salirse', () => {
    expect(carpetaDe([])).toBe('');
    expect(carpetaDe(['CARP'])).toBe('CARP');
    expect(carpetaDe(['CARP', 'A01', 'Z05'])).toBe('CARP/A01/Z05');
    expect(() => carpetaDe(['..'])).toThrow();
    expect(() => carpetaDe(['CARP', 'A01/Z05'])).toThrow();
    expect(() => carpetaDe(['a', 'b', 'c', 'd'])).toThrow();
  });

  test('segmentos a partir del código de ubicación', () => {
    expect(segmentosDeUbicacion('CARP-A01-Z05')).toEqual(['CARP', 'A01', 'Z05']);
    expect(segmentosDeUbicacion('CARP')).toEqual(['CARP']);
    expect(segmentosDeUbicacion(null)).toEqual([]);
  });

  test('tipo por mimetype o extensión', () => {
    expect(tipoDePlano('x', 'application/pdf')).toBe('pdf');
    expect(tipoDePlano('Captura.PNG')).toBe('imagen');
    expect(tipoDePlano('hoja.xlsx')).toBe('otro');
  });

  test('separa subcarpetas y ficheros de la carpeta', async () => {
    mockBucket.list.mockResolvedValue({
      data: [
        carpeta('A01'),
        carpeta('A02'),
        fichero('.emptyFolderPlaceholder', null, 0),
        fichero('148165.pdf', 'application/pdf', 108915),
        fichero('captura.png', 'image/png', 21480),
      ],
      error: null,
    });

    const { carpetas, planos } = await listarCarpeta(['CARP']);

    expect(supabase.storage.from).toHaveBeenCalledWith('planos');
    expect(mockBucket.list).toHaveBeenCalledWith('CARP', expect.objectContaining({ limit: 500 }));
    expect(carpetas).toEqual([
      { nombre: 'A01', segmentos: ['CARP', 'A01'] },
      { nombre: 'A02', segmentos: ['CARP', 'A02'] },
    ]);
    expect(planos).toEqual([
      { nombre: '148165.pdf', ruta: 'CARP/148165.pdf', tipo: 'pdf', bytes: 108915 },
      { nombre: 'captura.png', ruta: 'CARP/captura.png', tipo: 'imagen', bytes: 21480 },
    ]);
    expect(conectividadService.marcarConexion).toHaveBeenCalled();
  });

  test('en la raíz lista las secciones', async () => {
    mockBucket.list.mockResolvedValue({ data: [carpeta('CARP'), carpeta('LIN2')], error: null });

    const { carpetas } = await listarCarpeta([]);

    expect(mockBucket.list).toHaveBeenCalledWith('', expect.any(Object));
    expect(carpetas.map((c) => c.segmentos)).toEqual([['CARP'], ['LIN2']]);
  });

  test('en la carpeta de una ubicación no se baja más', async () => {
    mockBucket.list.mockResolvedValue({
      data: [carpeta('raro'), fichero('foto.jpg', 'image/jpeg', 10)],
      error: null,
    });

    const { carpetas, planos } = await listarCarpeta(['CARP', 'A01', 'Z05']);

    expect(carpetas).toEqual([]);
    expect(planos[0].ruta).toBe('CARP/A01/Z05/foto.jpg');
  });

  test('URL firmada de 1 hora', async () => {
    mockBucket.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://x/firmada' }, error: null });

    expect(await urlPlano('CARP/A01/Z05/foto.jpg')).toBe('https://x/firmada');
    expect(mockBucket.createSignedUrl).toHaveBeenCalledWith('CARP/A01/Z05/foto.jpg', 3600);
  });

  test('sin conexión no pide nada y avisa', async () => {
    conectividadService.estaOnline.mockResolvedValue(false);

    await expect(listarCarpeta(['CARP'])).rejects.toThrow(SIN_CONEXION);
    await expect(urlPlano('CARP/a.pdf')).rejects.toThrow(SIN_CONEXION);
    expect(mockBucket.list).not.toHaveBeenCalled();
    expect(mockBucket.createSignedUrl).not.toHaveBeenCalled();
  });

  test('un fallo de red marca la app sin conexión', async () => {
    mockBucket.list.mockRejectedValue(new TypeError('Network request failed'));

    await expect(listarCarpeta(['CARP'])).rejects.toThrow(SIN_CONEXION);
    expect(conectividadService.marcarSinConexion).toHaveBeenCalled();
  });

  test('un error que no es de red se propaga tal cual', async () => {
    mockBucket.list.mockResolvedValue({ data: null, error: new Error('Bucket not found') });

    await expect(listarCarpeta(['CARP'])).rejects.toThrow('Bucket not found');
    expect(conectividadService.marcarSinConexion).not.toHaveBeenCalled();
  });

  test('export por defecto expone las funciones', () => {
    expect(planosService.listarCarpeta).toBe(listarCarpeta);
    expect(planosService.urlPlano).toBe(urlPlano);
  });

});
