import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { CatalogoPage } from '../CatalogoPage';
import { ApiError } from '../../services/apiClient';
import * as catalogoService from '../../services/catalogoService';
import type { CategoriaItem, ProductoItem, VarianteItem } from '../../types/catalogo';

vi.mock('../../services/catalogoService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/catalogoService')>();
  return {
    ...actual,
    listarCategorias: vi.fn(),
    listarProductos: vi.fn(),
    crearCategoria: vi.fn(),
    actualizarCategoria: vi.fn(),
    crearProducto: vi.fn(),
    actualizarProducto: vi.fn(),
    crearVariante: vi.fn(),
    actualizarVariante: vi.fn(),
  };
});

function buildInitialData(): { categorias: CategoriaItem[]; productos: ProductoItem[] } {
  const categorias: CategoriaItem[] = [
    { id: 1, nombre: 'Calzado', prefijoSku: 'CAL', activa: true },
  ];
  const variantes: VarianteItem[] = [
    {
      id: 1,
      productoId: 1,
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      sku: 'ZAP-NEG-39',
      atributo: 'Negro / Talla 39',
      precioMinorista: 25,
      precioMayorista: 21,
      productoCantidadMinimaMayorista: 3,
      stockFisico: 10,
      stockReservado: 0,
      stockDisponible: 10,
      activo: true,
    },
    {
      id: 3,
      productoId: 1,
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      sku: 'CAL-000001',
      atributo: 'Negro / Talla 41',
      precioMinorista: 25,
      precioMayorista: 21,
      productoCantidadMinimaMayorista: 3,
      stockFisico: 0,
      stockReservado: 0,
      stockDisponible: 0,
      activo: true,
    },
  ];
  const productos: ProductoItem[] = [
    {
      id: 1,
      categoriaId: 1,
      categoriaNombre: 'Calzado',
      categoriaPrefijoSku: 'CAL',
      nombre: 'Zapatos deportivos negros',
      descripcion: 'Suela antideslizante',
      activo: true,
      cantidadMinimaMayorista: 3,
      creadoEn: '2026-12-30T10:00:00-05:00',
      variantes,
    },
  ];
  return { categorias, productos };
}

describe('CatalogoPage + VariantesModal — interacción real y reglas de hooks (Fase 9D.2B.2)', () => {
  let categoriasState: CategoriaItem[];
  let productosState: ProductoItem[];
  let windowConfirmSpy: MockInstance<(message?: string) => boolean>;

  beforeEach(() => {
    const seed = buildInitialData();
    categoriasState = seed.categorias;
    productosState = seed.productos;

    vi.mocked(catalogoService.listarCategorias).mockImplementation(async () => [...categoriasState]);
    vi.mocked(catalogoService.listarProductos).mockImplementation(async () =>
      productosState.map((p) => ({ ...p, variantes: [...p.variantes] }))
    );

    windowConfirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => {
      throw new Error('window.confirm no debe invocarse en los flujos internos del catálogo');
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('reproduce el ciclo completo de Gestionar variantes sin Error #310, con modal de descarte y SKU automático', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/admin/catalogo']}>
        <CatalogoPage />
      </MemoryRouter>
    );

    // 1. Catálogo renderiza correctamente con el producto existente
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // 2 & 3. Abrir «Gestionar variantes» (transición producto=null -> producto definido, sin Error #310)
    await user.click(screen.getByRole('button', { name: 'Gestionar variantes' }));

    const variantesDialog = await screen.findByRole('dialog', {
      name: 'Zapatos deportivos negros',
    });
    expect(within(variantesDialog).getByText('Calzado · CAL')).toBeTruthy();
    expect(within(variantesDialog).getByText('ZAP-NEG-39')).toBeTruthy();
    expect(within(variantesDialog).getByText('CAL-000001')).toBeTruthy();

    // 4 & 5. Abrir «+ Nueva variante» y modificar campos (sin campo manual de SKU)
    await user.click(within(variantesDialog).getByRole('button', { name: '+ Nueva variante' }));
    expect(within(variantesDialog).getByText('SKU automático · CAL')).toBeTruthy();
    expect(within(variantesDialog).queryByLabelText(/SKU único/i)).toBeNull();

    const atributoInput = within(variantesDialog).getByLabelText(/Opción \/ presentación/i);
    const minoristaInput = within(variantesDialog).getByLabelText(/Precio minorista/i);
    const mayoristaInput = within(variantesDialog).getByLabelText(/Precio mayorista/i);

    await user.type(atributoInput, 'Negro / Talla 42');
    await user.type(minoristaInput, '26.00');
    await user.type(mayoristaInput, '22.00');

    // 6 & 7. Pulsar «Volver a variantes» -> abre modal personalizado de cambios sin guardar
    await user.click(within(variantesDialog).getByRole('button', { name: /Volver a variantes/i }));

    const discardDialog = await screen.findByRole('alertdialog');
    expect(within(discardDialog).getByText('¿Descartar los cambios?')).toBeTruthy();
    expect(
      within(discardDialog).getByText(
        'Tienes información sin guardar. Si sales, perderás esos cambios.'
      )
    ).toBeTruthy();

    // 8. Pulsar «Seguir editando» y verificar que los valores permanecen intactos
    await user.click(within(discardDialog).getByRole('button', { name: 'Seguir editando' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect((atributoInput as HTMLInputElement).value).toBe('Negro / Talla 42');
    expect((minoristaInput as HTMLInputElement).value).toBe('26.00');
    expect((mayoristaInput as HTMLInputElement).value).toBe('22.00');

    // 9. Pulsar «Volver a variantes» -> «Descartar cambios» y volver al listado
    await user.click(within(variantesDialog).getByRole('button', { name: /Volver a variantes/i }));
    const discardDialog2 = await screen.findByRole('alertdialog');
    await user.click(within(discardDialog2).getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(within(variantesDialog).getByText(/Variantes registradas \(2\)/i)).toBeTruthy();

    // 10. Cerrar modal sin cambios (sin advertencia) y volver a abrir «Gestionar variantes»
    await user.click(within(variantesDialog).getByRole('button', { name: 'Cerrar ventana de variantes' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Zapatos deportivos negros' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Gestionar variantes' }));
    const reopenedDialog = await screen.findByRole('dialog', {
      name: 'Zapatos deportivos negros',
    });

    // 11. Editar variante histórica existente (ZAP-NEG-39) -> SKU no editable
    const editButtons = within(reopenedDialog).getAllByRole('button', { name: 'Editar' });
    await user.click(editButtons[0]);
    expect(within(reopenedDialog).getByText('ZAP-NEG-39')).toBeTruthy();
    expect(within(reopenedDialog).getByText('SKU no editable')).toBeTruthy();

    const editMinorista = within(reopenedDialog).getByLabelText(/Precio minorista/i);
    await user.clear(editMinorista);
    await user.type(editMinorista, '27.50');

    // 12a. Pulsar Escape con cambios -> abre advertencia; segundo Escape cancela descarte conservando datos
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(await screen.findByRole('alertdialog')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect((editMinorista as HTMLInputElement).value).toBe('27.50');

    // 12b. Pulsar X -> «Descartar cambios» cierra el modal completo
    await user.click(
      within(reopenedDialog).getByRole('button', { name: 'Cerrar ventana de variantes' })
    );
    const closeDiscardDialog = await screen.findByRole('alertdialog');
    await user.click(within(closeDiscardDialog).getByRole('button', { name: 'Descartar cambios' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Zapatos deportivos negros' })).toBeNull();
    });

    // 13. Guardado exitoso de nueva variante: sin enviar `sku`, muestra código generado y cierra sin advertencia
    vi.mocked(catalogoService.crearVariante).mockImplementationOnce(async (_prodId, payload) => {
      expect('sku' in payload).toBe(false);
      const created: VarianteItem = {
        id: 4,
        productoId: 1,
        productoNombre: 'Zapatos deportivos negros',
        categoriaNombre: 'Calzado',
        sku: 'CAL-000002',
        atributo: payload.atributo ?? 'Estándar',
        precioMinorista: payload.precioMinorista,
        precioMayorista: payload.precioMayorista,
        productoCantidadMinimaMayorista: 3,
        stockFisico: 0,
        stockReservado: 0,
        stockDisponible: 0,
        activo: true,
      };
      productosState[0].variantes.push(created);
      return created;
    });

    await user.click(screen.getByRole('button', { name: 'Gestionar variantes' }));
    const saveDialog = await screen.findByRole('dialog', { name: 'Zapatos deportivos negros' });
    await user.click(within(saveDialog).getByRole('button', { name: '+ Nueva variante' }));
    await user.type(within(saveDialog).getByLabelText(/Opción \/ presentación/i), 'Negro / Talla 42');
    await user.type(within(saveDialog).getByLabelText(/Precio minorista/i), '25.00');
    await user.type(within(saveDialog).getByLabelText(/Precio mayorista/i), '21.00');
    await user.click(within(saveDialog).getByRole('button', { name: 'Guardar' }));

    expect(
      await within(saveDialog).findByText(
        'Variante guardada (Negro / Talla 42). Código generado: CAL-000002.'
      )
    ).toBeTruthy();

    // Cerrar inmediatamente tras guardar -> NO debe mostrar advertencia de descarte
    await user.click(within(saveDialog).getByRole('button', { name: 'Cerrar ventana de variantes' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Zapatos deportivos negros' })).toBeNull();

    // 14. Simular fallo de guardado -> conserva los valores ingresados en el formulario
    vi.mocked(catalogoService.crearVariante).mockRejectedValueOnce(
      new ApiError(500, 'Error temporal del servidor')
    );

    await user.click(screen.getByRole('button', { name: 'Gestionar variantes' }));
    const failDialog = await screen.findByRole('dialog', { name: 'Zapatos deportivos negros' });
    await user.click(within(failDialog).getByRole('button', { name: '+ Nueva variante' }));
    const failAtributo = within(failDialog).getByLabelText(/Opción \/ presentación/i);
    const failMin = within(failDialog).getByLabelText(/Precio minorista/i);
    const failMay = within(failDialog).getByLabelText(/Precio mayorista/i);
    await user.type(failAtributo, 'Negro / Talla 43');
    await user.type(failMin, '29.00');
    await user.type(failMay, '24.00');
    await user.click(within(failDialog).getByRole('button', { name: 'Guardar' }));

    expect(await within(failDialog).findByText('Error temporal del servidor')).toBeTruthy();
    expect((failAtributo as HTMLInputElement).value).toBe('Negro / Talla 43');
    expect((failMin as HTMLInputElement).value).toBe('29.00');
    expect((failMay as HTMLInputElement).value).toBe('24.00');

    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('protege cambios sin guardar al cambiar de pestaña en CatalogoPage usando el modal personalizado', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/admin/catalogo']}>
        <CatalogoPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // Escribir en Nuevo producto
    await user.type(screen.getByLabelText('Nombre del producto'), 'Botín de prueba');

    // Intentar cambiar a pestaña Categorías -> muestra modal personalizado
    await user.click(screen.getByRole('tab', { name: /Categorías/i }));
    const alert = await screen.findByRole('alertdialog');
    expect(within(alert).getByText('¿Descartar los cambios?')).toBeTruthy();

    // Seguir editando conserva el texto
    await user.click(within(alert).getByRole('button', { name: 'Seguir editando' }));
    expect((screen.getByLabelText('Nombre del producto') as HTMLInputElement).value).toBe(
      'Botín de prueba'
    );

    // Descartar cambios limpia y cambia a Categorías
    await user.click(screen.getByRole('tab', { name: /Categorías/i }));
    const alert2 = await screen.findByRole('alertdialog');
    await user.click(within(alert2).getByRole('button', { name: 'Descartar cambios' }));
    expect(await screen.findByText('Prefijo SKU')).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });
});

