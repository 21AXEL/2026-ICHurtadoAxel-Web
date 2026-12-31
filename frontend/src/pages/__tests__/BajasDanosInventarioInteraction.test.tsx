import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { BajasDanosInventarioPage } from '../BajasDanosInventarioPage';
import { ApiError } from '../../services/apiClient';
import * as inventarioService from '../../services/inventarioService';
import type { ExistenciaVarianteItem, MovimientoInventarioItem } from '../../types/inventario';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 3,
      username: 'inventario.prueba',
      nombreCompleto: 'Encargado Inventario',
      rol: 'ENCARGADO_INVENTARIO',
      activo: true,
    },
    isAuthenticated: true,
    isInitializing: false,
    isVerifying: false,
    sessionNotice: null,
    login: vi.fn(),
    refreshProfile: vi.fn(),
    logout: vi.fn(),
    clearSessionNotice: vi.fn(),
    hasRole: () => true,
  }),
}));

vi.mock('../../services/inventarioService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/inventarioService')>();
  return {
    ...actual,
    listarExistencias: vi.fn(),
    listarMovimientosInventario: vi.fn(),
    registrarBajaDanoInventario: vi.fn(),
  };
});

function buildInitialExistencias(): ExistenciaVarianteItem[] {
  return [
    {
      varianteId: 10,
      productoId: 1,
      productoNombre: 'Zapatos deportivos negros',
      categoriaId: 1,
      categoriaNombre: 'Calzado',
      sku: 'ZAP-NEG-39',
      atributo: 'Negro / Talla 39',
      precioMinorista: 25,
      precioMayorista: 21,
      stockFisico: 10,
      stockReservado: 3,
      stockDisponible: 7,
      varianteActiva: true,
      productoActivo: true,
    },
    {
      varianteId: 11,
      productoId: 2,
      productoNombre: 'Ventilador de mesa',
      categoriaId: 2,
      categoriaNombre: 'Hogar',
      sku: 'HOG-000001',
      atributo: 'Estándar',
      precioMinorista: 35,
      precioMayorista: 30,
      stockFisico: 3,
      stockReservado: 3,
      stockDisponible: 0,
      varianteActiva: true,
      productoActivo: true,
    },
  ];
}

function buildInitialMovimientos(): MovimientoInventarioItem[] {
  return [
    {
      movimientoId: 301,
      varianteId: 10,
      sku: 'ZAP-NEG-39',
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      atributo: 'Negro / Talla 39',
      tipoAjuste: 'BAJA_DANO',
      cantidadAjuste: -1,
      stockAnterior: 11,
      stockNuevo: 10,
      stockReservado: 3,
      stockDisponible: 7,
      motivo: 'Suela despegada en bodega',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-29T11:30:00-05:00',
    },
  ];
}

function renderBajasApp() {
  return render(
    <MemoryRouter initialEntries={['/inventario/bajas']}>
      <Routes>
        <Route path="/inventario/bajas" element={<BajasDanosInventarioPage />} />
        <Route path="/inventario/existencias" element={<div>Pantalla Existencias</div>} />
        <Route path="/login" element={<div>Pantalla Login</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('BajasDanosInventarioPage + RegistrarBajaDanoModal — diseño compacto y protección de reservas (Fase 9D.3E.3)', () => {
  let existenciasState: ExistenciaVarianteItem[];
  let movimientosState: MovimientoInventarioItem[];
  let windowConfirmSpy: MockInstance<(message?: string) => boolean>;

  beforeEach(() => {
    existenciasState = buildInitialExistencias();
    movimientosState = buildInitialMovimientos();

    vi.mocked(inventarioService.listarExistencias).mockImplementation(async () =>
      existenciasState.map((item) => ({ ...item }))
    );

    vi.mocked(inventarioService.listarMovimientosInventario).mockImplementation(async (params) => {
      return movimientosState
        .filter((m) => !params?.tipoAjuste || m.tipoAjuste === params.tipoAjuste)
        .filter((m) => !params?.varianteId || m.varianteId === params.varianteId)
        .filter(
          (m) =>
            !params?.q ||
            m.productoNombre.toLowerCase().includes(params.q.toLowerCase()) ||
            m.sku.toLowerCase().includes(params.q.toLowerCase()) ||
            m.motivo.toLowerCase().includes(params.q.toLowerCase())
        )
        .slice(0, params?.limite ?? 25)
        .map((m) => ({ ...m }));
    });

    windowConfirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => {
      throw new Error('window.confirm no debe invocarse en Bajas por daños');
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renderiza sin formulario lateral, deshabilita variantes sin disponible, cambia pestañas, filtra y abre el modal desde botón principal y desde fila', async () => {
    const user = userEvent.setup();
    renderBajasApp();

    // Vista sin formulario lateral permanente
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    expect(screen.queryByLabelText('Cantidad dañada a dar de baja')).toBeNull();

    // Variante sin disponible sigue visible pero su acción está deshabilitada como «Sin disponible»
    const ventRow = screen.getByText('Ventilador de mesa').closest('tr')!;
    const sinDispBtn = within(ventRow).getByRole('button', {
      name: 'Sin disponible',
    }) as HTMLButtonElement;
    expect(sinDispBtn.disabled).toBe(true);

    // Búsqueda y filtro por categoría
    await user.type(screen.getByLabelText('Buscar variantes para baja por daño'), 'HOG-000001');
    expect(screen.queryByText('Zapatos deportivos negros')).toBeNull();
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(screen.getByText('Zapatos deportivos negros')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '1');
    expect(screen.queryByText('Ventilador de mesa')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '');
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();

    // Cambio de pestañas Productos / Historial de bajas
    await user.click(screen.getByRole('tab', { name: 'Historial de bajas' }));
    expect(await screen.findByText('Suela despegada en bodega')).toBeTruthy();
    expect(screen.getByText('Encargado Inventario')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: 'Productos' }));
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // Apertura desde «+ Registrar baja» verificando buscador sin flex-basis artificial y SVG 16x16
    await user.click(screen.getByRole('button', { name: '+ Registrar baja' }));
    const generalDialog = await screen.findByRole('dialog', { name: 'Registrar baja por daño' });
    const searchInput = within(generalDialog).getByLabelText('Buscar variante');
    const searchWrap = searchInput.parentElement as HTMLElement;
    expect(searchWrap.classList.contains('inv-modal-search-wrap')).toBe(true);
    expect(searchWrap.classList.contains('emp-search-wrap')).toBe(false);
    const searchSvg = searchWrap.querySelector('svg');
    expect(searchSvg?.getAttribute('width')).toBe('16');
    expect(searchSvg?.getAttribute('height')).toBe('16');

    // Seleccionar variante sin stock disponible (todo reservado) bloquea el registro protegiendo reservas
    await user.selectOptions(within(generalDialog).getByLabelText('Producto / variante'), '11');
    expect(within(generalDialog).getByText(/Sin unidades disponibles para dar de baja/i)).toBeTruthy();
    expect(
      (within(generalDialog).getByRole('button', { name: 'Revisar baja' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    // Cambiar a variante con disponible, escribir datos y probar ConfirmDiscardChangesModal
    await user.selectOptions(within(generalDialog).getByLabelText('Producto / variante'), '10');
    await user.type(within(generalDialog).getByLabelText('Cantidad dañada a dar de baja'), '2');
    await user.click(within(generalDialog).getByRole('button', { name: 'Cancelar' }));
    const discardModal = await screen.findByRole('alertdialog');
    await user.click(within(discardModal).getByRole('button', { name: 'Seguir editando' }));
    expect(
      (within(generalDialog).getByLabelText('Cantidad dañada a dar de baja') as HTMLInputElement)
        .value
    ).toBe('2');

    await user.click(within(generalDialog).getByRole('button', { name: 'Cancelar' }));
    const discardModal2 = await screen.findByRole('alertdialog');
    await user.click(within(discardModal2).getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('dialog', { name: 'Registrar baja por daño' })).toBeNull();
    expect(inventarioService.registrarBajaDanoInventario).not.toHaveBeenCalled();

    // Apertura desde una fila (preselección automática)
    const zapRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    await user.click(within(zapRow).getByRole('button', { name: 'Registrar baja' }));
    const rowDialog = await screen.findByRole('dialog', { name: 'Registrar baja por daño' });
    expect(within(rowDialog).getByText('ZAP-NEG-39')).toBeTruthy();
    expect(within(rowDialog).queryByLabelText('Producto / variante')).toBeNull();
    await user.click(within(rowDialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: 'Registrar baja por daño' })).toBeNull();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('valida cantidad inválida, límite de disponible y motivo obligatorio; confirma en dos pasos con cambio de stock en servidor, bloquea doble envío y actualiza historial', async () => {
    const user = userEvent.setup();
    renderBajasApp();

    // ZAP-NEG-39: físico 10, reservado 3, disponible 7
    const zapRow = (await screen.findByText('Zapatos deportivos negros')).closest('tr')!;
    await user.click(within(zapRow).getByRole('button', { name: 'Registrar baja' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar baja por daño' });

    // Cantidad 0 y decimal rechazadas
    await user.type(within(dialog).getByLabelText('Cantidad dañada a dar de baja'), '0');
    await user.click(within(dialog).getByRole('button', { name: 'Revisar baja' }));
    expect(
      await within(dialog).findByText('Ingresa una cantidad entera mayor a 0.')
    ).toBeTruthy();

    await user.clear(within(dialog).getByLabelText('Cantidad dañada a dar de baja'));
    await user.type(within(dialog).getByLabelText('Cantidad dañada a dar de baja'), '1.5');
    await user.click(within(dialog).getByRole('button', { name: 'Revisar baja' }));
    expect(
      await within(dialog).findByText('Ingresa una cantidad entera mayor a 0.')
    ).toBeTruthy();

    // Cantidad superior al disponible (8 > 7, protegiendo las 3 unidades reservadas)
    await user.clear(within(dialog).getByLabelText('Cantidad dañada a dar de baja'));
    await user.type(within(dialog).getByLabelText('Cantidad dañada a dar de baja'), '8');
    expect(within(dialog).getByText(/supera las/i)).toBeTruthy();
    await user.type(
      within(dialog).getByLabelText('Motivo de la baja por daño'),
      'Humedad en bodega'
    );
    await user.click(within(dialog).getByRole('button', { name: 'Revisar baja' }));
    expect(
      await within(dialog).findByText(/supera el stock disponible actual \(7\)/i)
    ).toBeTruthy();

    // Motivo obligatorio
    await user.clear(within(dialog).getByLabelText('Cantidad dañada a dar de baja'));
    await user.type(within(dialog).getByLabelText('Cantidad dañada a dar de baja'), '2');
    // Vista previa exacta del ejemplo: Físico 10 -> 8, Disponible 7 -> 5, Res: 3
    expect(within(dialog).getByText('10 → 8')).toBeTruthy();
    expect(within(dialog).getByText('7 → 5')).toBeTruthy();
    await user.clear(within(dialog).getByLabelText('Motivo de la baja por daño'));
    await user.click(within(dialog).getByRole('button', { name: 'Revisar baja' }));
    expect(
      await within(dialog).findByText(
        'El motivo de la baja por daño es obligatorio (entre 3 y 250 caracteres).'
      )
    ).toBeTruthy();
    expect(inventarioService.registrarBajaDanoInventario).not.toHaveBeenCalled();

    // Cambio de stock en servidor antes de confirmar (físico 10 -> 9, disponible 7 -> 6, sigue permitiendo baja de 2)
    await user.type(
      within(dialog).getByLabelText('Motivo de la baja por daño'),
      'Costura rasgada durante revisión'
    );
    existenciasState[0] = {
      ...existenciasState[0],
      stockFisico: 9,
      stockDisponible: 6,
    };

    await user.click(within(dialog).getByRole('button', { name: 'Revisar baja' }));
    const confirmDialog = await screen.findByRole('dialog', {
      name: 'Confirmar baja por daño',
    });
    expect(
      within(confirmDialog).getByText(/El stock vigente cambió en el servidor antes de confirmar/i)
    ).toBeTruthy();
    expect(within(confirmDialog).getByText('9 → 7')).toBeTruthy();
    expect(within(confirmDialog).getByText('6 → 4')).toBeTruthy();
    expect(within(confirmDialog).getByText('Costura rasgada durante revisión')).toBeTruthy();
    expect(
      within(confirmDialog).getByText('Encargado Inventario (@inventario.prueba)')
    ).toBeTruthy();
    // Sin valoraciones monetarias ficticias
    expect(confirmDialog.textContent).not.toContain('$');
    expect(inventarioService.registrarBajaDanoInventario).not.toHaveBeenCalled();

    // Protección contra doble envío + éxito y actualización visual
    let resolvePost!: (val: MovimientoInventarioItem) => void;
    const pendingPost = new Promise<MovimientoInventarioItem>((resolve) => {
      resolvePost = resolve;
    });
    vi.mocked(inventarioService.registrarBajaDanoInventario).mockReturnValueOnce(pendingPost);

    const confirmBtn = within(confirmDialog).getByRole('button', { name: 'Confirmar baja' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(inventarioService.registrarBajaDanoInventario).toHaveBeenCalledTimes(1);
    expect(inventarioService.registrarBajaDanoInventario).toHaveBeenCalledWith({
      varianteId: 10,
      cantidad: 2,
      motivo: 'Costura rasgada durante revisión',
    });

    existenciasState[0] = {
      ...existenciasState[0],
      stockFisico: 7,
      stockDisponible: 4,
    };
    const bajaResult: MovimientoInventarioItem = {
      movimientoId: 302,
      varianteId: 10,
      sku: 'ZAP-NEG-39',
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      atributo: 'Negro / Talla 39',
      tipoAjuste: 'BAJA_DANO',
      cantidadAjuste: -2,
      stockAnterior: 9,
      stockNuevo: 7,
      stockReservado: 3,
      stockDisponible: 4,
      motivo: 'Costura rasgada durante revisión',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-31T18:15:00-05:00',
    };
    movimientosState.unshift(bajaResult);
    resolvePost(bajaResult);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByText(/Baja registrada \(#302\)/i)).toBeTruthy();

    const updatedZapRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    expect(within(updatedZapRow).getByText('7')).toBeTruthy();
    expect(within(updatedZapRow).getByText('4')).toBeTruthy();

    // Ir a historial desde el banner y verificar el registro nuevo
    await user.click(screen.getByRole('button', { name: 'Ver historial' }));
    expect(await screen.findByText('Costura rasgada durante revisión')).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('bloquea red ambigua sin reintentar, conserva datos ante error API, redirige en 401 y soporta apertura repetida sin errores de hooks', async () => {
    const user = userEvent.setup();
    renderBajasApp();

    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // Apertura y cierre repetidos desde ambos accesos sin errores de hooks de React
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole('button', { name: '+ Registrar baja' }));
      const d1 = await screen.findByRole('dialog', { name: 'Registrar baja por daño' });
      await user.click(within(d1).getByRole('button', { name: 'Cancelar' }));

      const row = screen.getByText('Zapatos deportivos negros').closest('tr')!;
      await user.click(within(row).getByRole('button', { name: 'Registrar baja' }));
      const d2 = await screen.findByRole('dialog', { name: 'Registrar baja por daño' });
      await user.click(within(d2).getByRole('button', { name: 'Cancelar' }));
    }

    // Error API determinístico (400) conserva datos al volver
    const zapRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    await user.click(within(zapRow).getByRole('button', { name: 'Registrar baja' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar baja por daño' });

    await user.type(within(dialog).getByLabelText('Cantidad dañada a dar de baja'), '1');
    await user.type(
      within(dialog).getByLabelText('Motivo de la baja por daño'),
      'Mancha permanente en tela'
    );
    await user.click(within(dialog).getByRole('button', { name: 'Revisar baja' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Confirmar baja por daño' });
    vi.mocked(inventarioService.registrarBajaDanoInventario).mockRejectedValueOnce(
      new ApiError(400, 'Stock disponible insuficiente en el servidor.')
    );
    await user.click(within(confirmDialog).getByRole('button', { name: 'Confirmar baja' }));
    expect(
      await within(confirmDialog).findByText('Stock disponible insuficiente en el servidor.')
    ).toBeTruthy();

    await user.click(within(confirmDialog).getByRole('button', { name: 'Volver' }));
    expect(
      (within(dialog).getByLabelText('Cantidad dañada a dar de baja') as HTMLInputElement).value
    ).toBe('1');
    expect(
      (within(dialog).getByLabelText('Motivo de la baja por daño') as HTMLTextAreaElement).value
    ).toBe('Mancha permanente en tela');

    // Error de red ambiguo (status 0) -> no reintenta automáticamente y ofrece Revisar historial
    await user.click(within(dialog).getByRole('button', { name: 'Revisar baja' }));
    const confirmDialog2 = await screen.findByRole('dialog', { name: 'Confirmar baja por daño' });
    vi.mocked(inventarioService.registrarBajaDanoInventario).mockRejectedValueOnce(
      new ApiError(0, 'Error de red')
    );
    await user.click(within(confirmDialog2).getByRole('button', { name: 'Confirmar baja' }));
    expect(
      await within(confirmDialog2).findByText(
        /El movimiento podría haberse registrado; no reintentes automáticamente/i
      )
    ).toBeTruthy();
    expect(within(confirmDialog2).queryByRole('button', { name: 'Confirmar baja' })).toBeNull();
    expect(inventarioService.registrarBajaDanoInventario).toHaveBeenCalledTimes(2);

    await user.click(within(confirmDialog2).getByRole('button', { name: 'Revisar historial' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Suela despegada en bodega')).toBeTruthy();

    // 401 -> redirige a /login
    await user.click(screen.getByRole('tab', { name: 'Productos' }));
    const zapRow2 = (await screen.findByText('Zapatos deportivos negros')).closest('tr')!;
    await user.click(within(zapRow2).getByRole('button', { name: 'Registrar baja' }));
    const d401 = await screen.findByRole('dialog', { name: 'Registrar baja por daño' });
    await user.type(within(d401).getByLabelText('Cantidad dañada a dar de baja'), '1');
    await user.type(
      within(d401).getByLabelText('Motivo de la baja por daño'),
      'Prueba redirección 401'
    );
    vi.mocked(inventarioService.listarExistencias).mockRejectedValueOnce(
      new ApiError(401, 'Sesión expirada')
    );
    await user.click(within(d401).getByRole('button', { name: 'Revisar baja' }));
    expect(await screen.findByText('Pantalla Login')).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });
});

