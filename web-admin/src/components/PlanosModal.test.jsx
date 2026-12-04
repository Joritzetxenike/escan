import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import PlanosModal from './PlanosModal';
import { borrarPlano, listarCarpeta, subirPlano, urlPlano } from '../services/planosApi';

vi.mock('../services/planosApi', async () => {
  const real = await vi.importActual('../services/planosApi');
  return {
    NIVELES: real.NIVELES,
    describirCarpeta: real.describirCarpeta,
    listarCarpeta: vi.fn(),
    urlPlano: vi.fn(),
    subirPlano: vi.fn(),
    borrarPlano: vi.fn(),
  };
});

const ARBOL = {
  '': { carpetas: ['LIN2'], planos: [] },
  LIN2: {
    carpetas: ['A01'],
    planos: [{ nombre: 'general.pdf', ruta: 'LIN2/general.pdf', tipo: 'pdf', bytes: 2048 }],
  },
  'LIN2/A01': { carpetas: ['Z05'], planos: [] },
  'LIN2/A01/Z05': {
    carpetas: [],
    planos: [{ nombre: 'foto.png', ruta: 'LIN2/A01/Z05/foto.png', tipo: 'imagen', bytes: 10 }],
  },
};

const listarDesdeArbol = async (segmentos) => {
  const nodo = ARBOL[segmentos.join('/')] ?? { carpetas: [], planos: [] };
  return {
    carpetas: nodo.carpetas.map((nombre) => ({ nombre, segmentos: [...segmentos, nombre] })),
    planos: nodo.planos,
  };
};

describe('PlanosModal (navegador de carpetas)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listarCarpeta.mockImplementation(listarDesdeArbol);
    urlPlano.mockImplementation(async (ruta) => `https://firmada/${ruta}`);
  });

  test('empieza en la carpeta de la ubicación y abre su primera imagen', async () => {
    render(<PlanosModal inicio={['LIN2', 'A01', 'Z05']} editMode={false} onCerrar={vi.fn()} />);

    expect(await screen.findByRole('heading', { name: 'Ubicación LIN2-A01-Z05' })).toBeInTheDocument();
    expect(listarCarpeta).toHaveBeenCalledWith(['LIN2', 'A01', 'Z05']);

    const img = await screen.findByAltText('Plano foto.png');
    expect(img).toHaveAttribute('src', 'https://firmada/LIN2/A01/Z05/foto.png');
    expect(screen.queryByText('general.pdf')).not.toBeInTheDocument();
  });

  test('la ruta sube de nivel y las carpetas bajan', async () => {
    render(<PlanosModal inicio={['LIN2', 'A01', 'Z05']} editMode={false} onCerrar={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Ubicación LIN2-A01-Z05' });

    fireEvent.click(screen.getByRole('button', { name: 'LIN2' }));
    expect(await screen.findByRole('heading', { name: 'Sección LIN2' })).toBeInTheDocument();

    const visor = await screen.findByTitle('Plano general.pdf');
    expect(visor.tagName).toBe('IFRAME');

    fireEvent.click(screen.getByRole('button', { name: 'Abrir carpeta A01' }));
    expect(await screen.findByRole('heading', { name: 'Área LIN2-A01' })).toBeInTheDocument();
    expect(await screen.findByText(/no tiene ficheros propios/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Planos' }));
    expect(await screen.findByRole('heading', { name: 'Todas las secciones' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir carpeta LIN2' })).toBeInTheDocument();
  });

  test('en modo edición sube a la carpeta actual', async () => {
    subirPlano.mockResolvedValue({ ruta: 'LIN2/A01/Z05/nueva.png', nombre: 'nueva.png' });

    render(<PlanosModal inicio={['LIN2', 'A01', 'Z05']} editMode onCerrar={vi.fn()} />);
    expect(await screen.findByText('Subir a Ubicación LIN2-A01-Z05')).toBeInTheDocument();

    const fichero = new File(['x'], 'nueva.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Fichero del plano'), { target: { files: [fichero] } });
    fireEvent.click(screen.getByRole('button', { name: 'Subir' }));

    await waitFor(() =>
      expect(subirPlano).toHaveBeenCalledWith({ segmentos: ['LIN2', 'A01', 'Z05'], fichero }),
    );
    expect(await screen.findByText('Plano «nueva.png» subido.')).toBeInTheDocument();
  });

  test('en una ubicación sin carpeta se puede subir igualmente', async () => {
    render(<PlanosModal inicio={['LIN2', 'A01', 'Z99']} editMode onCerrar={vi.fn()} />);

    expect(await screen.findByText('Carpeta vacía.')).toBeInTheDocument();
    expect(screen.getByText('Subir a Ubicación LIN2-A01-Z99')).toBeInTheDocument();
  });

  test('en la raíz no se sube y en consulta no hay subida ni borrado', async () => {
    const { unmount } = render(<PlanosModal inicio={[]} editMode onCerrar={vi.fn()} />);
    expect(await screen.findByText('Entra en una sección para subir planos.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Fichero del plano')).not.toBeInTheDocument();
    unmount();

    render(<PlanosModal inicio={['LIN2']} editMode={false} onCerrar={vi.fn()} />);
    await screen.findByTitle('Plano general.pdf');
    expect(screen.queryByLabelText('Fichero del plano')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Borrar' })).not.toBeInTheDocument();
  });

  test('si ya existe, pregunta y sobrescribe solo si se acepta', async () => {
    const duplicado = Object.assign(new Error('Ya existe un plano llamado «general.pdf»'), {
      duplicado: true,
    });
    subirPlano
      .mockRejectedValueOnce(duplicado)
      .mockResolvedValueOnce({ ruta: 'LIN2/general.pdf', nombre: 'general.pdf' });
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<PlanosModal inicio={['LIN2']} editMode onCerrar={vi.fn()} />);
    await screen.findByTitle('Plano general.pdf');

    const fichero = new File(['%PDF'], 'general.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Fichero del plano'), { target: { files: [fichero] } });
    fireEvent.click(screen.getByRole('button', { name: 'Subir' }));

    await waitFor(() => expect(subirPlano).toHaveBeenCalledTimes(2));
    expect(confirmar).toHaveBeenCalled();
    expect(subirPlano).toHaveBeenLastCalledWith(expect.objectContaining({ sobrescribir: true }));
    confirmar.mockRestore();
  });

  test('borrar pide confirmación', async () => {
    borrarPlano.mockResolvedValue(true);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<PlanosModal inicio={['LIN2']} editMode onCerrar={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }));

    expect(confirmar).toHaveBeenCalled();
    expect(borrarPlano).not.toHaveBeenCalled();

    confirmar.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    await waitFor(() => expect(borrarPlano).toHaveBeenCalledWith('LIN2/general.pdf'));
    confirmar.mockRestore();
  });

  test('se cierra con el botón y con Escape', async () => {
    const onCerrar = vi.fn();
    render(<PlanosModal inicio={['LIN2']} editMode={false} onCerrar={onCerrar} />);
    await screen.findByRole('heading', { name: 'Sección LIN2' });

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onCerrar).toHaveBeenCalledTimes(2);
  });

  test('muestra el error de carga con reintento', async () => {
    listarCarpeta.mockRejectedValueOnce(new Error('sin permiso'));

    render(<PlanosModal inicio={['LIN2']} editMode={false} onCerrar={vi.fn()} />);

    expect(await screen.findByText(/sin permiso/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTitle('Plano general.pdf')).toBeInTheDocument();
  });
});
