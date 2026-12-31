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
    { id: 2, nombre: 'Hogar', prefijoSku: 'HOG', activa: true },
  ];
  const variantesZapato: VarianteItem[] = [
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
  const varianteSimple: VarianteItem = {
    id: 2,
    productoId: 2,
    productoNombre: 'Ventilador de mesa',
    categoriaNombre: 'Hogar',
    sku: 'HOG-000001',
    atributo: 'Estándar',
    precioMinorista: 35,
    precioMayorista: 30,
    productoCantidadMinimaMayorista: null,
    stockFisico: 4,
    stockReservado: 0,
    stockDisponible: 4,
    activo: true,
  };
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
      variantes: variantesZapato,
    },
    {
      id: 2,
      categoriaId: 2,
      categoriaNombre: 'Hogar',
      categoriaPrefijoSku: 'HOG',
      nombre: 'Ventilador de mesa',
      descripcion: '3 velocidades',
      activo: true,
      cantidadMinimaMayorista: null,
      creadoEn: '2026-12-30T11:00:00-05:00',
      variantes: [varianteSimple],
    },
  ];
  return { categorias, productos };
}

describe('CatalogoPage + VariantesModal — catálogo compacto, modales y reglas de hooks (Fases 9D.2B.2 y 9D.3D.1)', () => {
  let categoriasState: CategoriaItem[];
  let productosState: ProductoItem[];
  let windowConfirmSpy: MockInstance<(message?: string) => boolean>;

  beforeEach(() => {
    const seed = buildInitialData();
    categoriasState = seed.categorias;
    productosState = seed.productos;

    vi.mocked(catalogoService.listarCategorias).mockImplementation(async () => [...categoriasState]);
    vi.mocked(catalogoService.listarProductos).mockImplementation(async (params) => {
      return productosState
        .filter((p) => !params?.categoriaId || p.categoriaId === params.categoriaId)
        .filter((p) => !params?.soloActivos || p.activo)
        .filter(
          (p) =>
            !params?.q ||
            p.nombre.toLowerCase().includes(params.q.toLowerCase()) ||
            (p.descripcion ?? '').toLowerCase().includes(params.q.toLowerCase())
        )
        .map((p) => ({ ...p, variantes: [...p.variantes] }));
    });

    windowConfirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => {
      throw new Error('window.confirm no debe invocarse en los flujos internos del catálogo');
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('muestra tabla amplia sin formulario permanente, permite crear/editar producto en modal, recuperar guardado parcial y filtrar', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/admin/catalogo']}>
        <CatalogoPage />
      </MemoryRouter>
    );

    // 1. Tabla amplia visible sin formulario permanente en pantalla
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    expect(screen.queryByLabelText('Nombre del producto')).toBeNull();

    // 2. Filtros y búsqueda existentes siguen funcionando
    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '2');
    await waitFor(() => {
      expect(screen.queryByText('Zapatos deportivos negros')).toBeNull();
    });
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '');
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // 3. Abrir «+ Nuevo producto» y cerrar sin cambios (sin modal de descarte)
    await user.click(screen.getByRole('button', { name: '+ Nuevo producto' }));
    const createDialog = await screen.findByRole('dialog', { name: 'Nuevo producto' });
    await user.click(within(createDialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Nuevo producto' })).toBeNull();

    // 4. Abrir «+ Nuevo producto», escribir cambios, probar modal de descarte y luego crear sin enviar SKU
    await user.click(screen.getByRole('button', { name: '+ Nuevo producto' }));
    const prodDialog = await screen.findByRole('dialog', { name: 'Nuevo producto' });
    await user.selectOptions(within(prodDialog).getByLabelText('Categoría'), '1');
    expect(within(prodDialog).getByText('SKU automático · CAL')).toBeTruthy();
    expect(within(prodDialog).queryByLabelText(/SKU único/i)).toBeNull();

    await user.type(within(prodDialog).getByLabelText('Nombre del producto'), 'Botín urbano');
    await user.type(within(prodDialog).getByLabelText(/Precio minorista/i), '40.00');
    await user.type(within(prodDialog).getByLabelText(/Precio mayorista/i), '34.00');

    // Cancelar con cambios -> muestra modal profesional y «Seguir editando» conserva datos
    await user.click(within(prodDialog).getByRole('button', { name: 'Cancelar' }));
    const discardModal = await screen.findByRole('alertdialog');
    expect(within(discardModal).getByText('¿Descartar los cambios?')).toBeTruthy();
    await user.click(within(discardModal).getByRole('button', { name: 'Seguir editando' }));
    expect(
      (within(prodDialog).getByLabelText('Nombre del producto') as HTMLInputElement).value
    ).toBe('Botín urbano');

    // 5. Recuperación ante guardado parcial: crearProducto triunfa, crearVariante falla 1ra vez y triunfa en reintento sin duplicar producto
    vi.mocked(catalogoService.crearProducto).mockImplementationOnce(async (payload) => {
      const created: ProductoItem = {
        id: 10,
        categoriaId: payload.categoriaId,
        categoriaNombre: 'Calzado',
        categoriaPrefijoSku: 'CAL',
        nombre: payload.nombre,
        descripcion: payload.descripcion ?? null,
        activo: true,
        cantidadMinimaMayorista: payload.cantidadMinimaMayorista ?? null,
        creadoEn: '2026-12-31T12:00:00-05:00',
        variantes: [],
      };
      productosState.push(created);
      return created;
    });

    vi.mocked(catalogoService.crearVariante)
      .mockRejectedValueOnce(new ApiError(500, 'Fallo temporal creando variante'))
      .mockImplementationOnce(async (_productId, payload) => {
        expect('sku' in payload).toBe(false);
        const created: VarianteItem = {
          id: 50,
          productoId: 10,
          productoNombre: 'Botín urbano',
          categoriaNombre: 'Calzado',
          sku: 'CAL-000002',
          atributo: payload.atributo ?? 'Estándar',
          precioMinorista: payload.precioMinorista,
          precioMayorista: payload.precioMayorista,
          productoCantidadMinimaMayorista: null,
          stockFisico: 0,
          stockReservado: 0,
          stockDisponible: 0,
          activo: true,
        };
        const target = productosState.find((p) => p.id === 10);
        target?.variantes.push(created);
        return created;
      });

    await user.click(within(prodDialog).getByRole('button', { name: 'Guardar producto' }));
    expect(await within(prodDialog).findByText('Fallo temporal creando variante')).toBeTruthy();
    expect(within(prodDialog).getByText(/Guardado parcial:/i)).toBeTruthy();

    // Intentar cancelar durante guardado parcial -> aviso honesto del estado parcial
    await user.click(within(prodDialog).getByRole('button', { name: 'Cancelar' }));
    const partialDiscard = await screen.findByRole('alertdialog');
    expect(within(partialDiscard).getByText('¿Salir sin completar la variante?')).toBeTruthy();
    await user.click(within(partialDiscard).getByRole('button', { name: 'Seguir completando' }));

    // Reintentar guarda SOLO la variante sin duplicar el producto
    await user.click(within(prodDialog).getByRole('button', { name: 'Guardar variante' }));
    expect(catalogoService.crearProducto).toHaveBeenCalledTimes(1);
    expect(catalogoService.crearVariante).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Completar primera variante' })).toBeNull();
    });
    expect(
      await screen.findByText('Variante guardada (Estándar). Código generado: CAL-000002.')
    ).toBeTruthy();

    // 6. Editar producto simple en modal (SKU no editable y sin enviar sku)
    vi.mocked(catalogoService.actualizarProducto).mockResolvedValueOnce({
      ...productosState[1],
      nombre: 'Ventilador de mesa Pro',
    });
    vi.mocked(catalogoService.actualizarVariante).mockImplementationOnce(async (_id, payload) => {
      expect('sku' in payload).toBe(false);
      return { ...productosState[1].variantes[0], precioMinorista: payload.precioMinorista };
    });

    const editButtons = screen.getAllByRole('button', { name: 'Editar' });
    await user.click(editButtons[1]);
    const editDialog = await screen.findByRole('dialog', { name: 'Editar producto' });
    expect(within(editDialog).getByText('HOG-000001')).toBeTruthy();
    expect(within(editDialog).getByText('SKU no editable')).toBeTruthy();

    const nameInput = within(editDialog).getByLabelText('Nombre del producto');
    await user.clear(nameInput);
    await user.type(nameInput, 'Ventilador de mesa Pro');
    await user.click(within(editDialog).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar producto' })).toBeNull();
    });
    expect(
      await screen.findByText('Producto simple "Ventilador de mesa Pro" actualizado (HOG-000001).')
    ).toBeTruthy();

    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('reproduce el ciclo completo de Gestionar variantes sin Error #310 y sin modales anidados', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/admin/catalogo']}>
        <CatalogoPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // Abrir Editar producto (múltiples presentaciones) y saltar a Gestionar variantes cerrando el modal de producto primero
    const editButtons = screen.getAllByRole('button', { name: 'Editar' });
    await user.click(editButtons[0]);
    const editDialog = await screen.findByRole('dialog', { name: 'Editar producto' });
    await user.click(
      within(editDialog).getByRole('button', { name: 'Gestionar variantes y precios' })
    );

    // El modal de producto se cerró antes de abrir VariantesModal (sin modales anidados)
    expect(screen.queryByRole('dialog', { name: 'Editar producto' })).toBeNull();
    const variantesDialog = await screen.findByRole('dialog', {
      name: 'Zapatos deportivos negros',
    });
    expect(within(variantesDialog).getByText('Calzado · CAL')).toBeTruthy();
    expect(within(variantesDialog).getByText('ZAP-NEG-39')).toBeTruthy();
    expect(within(variantesDialog).getByText('CAL-000001')).toBeTruthy();

    // Abrir Nueva variante, escribir y probar Volver -> modal de descarte -> Seguir editando -> Descartar
    await user.click(within(variantesDialog).getByRole('button', { name: '+ Nueva variante' }));
    const atributoInput = within(variantesDialog).getByLabelText(/Opción \/ presentación/i);
    await user.type(atributoInput, 'Negro / Talla 42');
    await user.click(within(variantesDialog).getByRole('button', { name: /Volver a variantes/i }));

    const discard1 = await screen.findByRole('alertdialog');
    await user.click(within(discard1).getByRole('button', { name: 'Seguir editando' }));
    expect((atributoInput as HTMLInputElement).value).toBe('Negro / Talla 42');

    await user.click(within(variantesDialog).getByRole('button', { name: /Volver a variantes/i }));
    const discard2 = await screen.findByRole('alertdialog');
    await user.click(within(discard2).getByRole('button', { name: 'Descartar cambios' }));
    expect(within(variantesDialog).getByText(/Variantes registradas \(2\)/i)).toBeTruthy();

    // Cerrar y volver a abrir Gestionar variantes varias veces sin errores de hooks
    await user.click(
      within(variantesDialog).getByRole('button', { name: 'Cerrar ventana de variantes' })
    );
    expect(screen.queryByRole('dialog', { name: 'Zapatos deportivos negros' })).toBeNull();

    const gestionarBtns = screen.getAllByRole('button', { name: 'Gestionar variantes' });
    await user.click(gestionarBtns[0]);
    const reopened = await screen.findByRole('dialog', { name: 'Zapatos deportivos negros' });

    // Editar variante histórica y probar Escape
    await user.click(within(reopened).getAllByRole('button', { name: 'Editar' })[0]);
    expect(within(reopened).getByText('SKU no editable')).toBeTruthy();
    const editMin = within(reopened).getByLabelText(/Precio minorista/i);
    await user.clear(editMin);
    await user.type(editMin, '27.50');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect((editMin as HTMLInputElement).value).toBe('27.50');

    // Guardar edición exitosamente -> no aparece aviso al cerrar
    vi.mocked(catalogoService.actualizarVariante).mockResolvedValueOnce({
      ...productosState[0].variantes[0],
      precioMinorista: 27.5,
    });
    await user.click(within(reopened).getByRole('button', { name: 'Guardar' }));
    expect(
      await within(reopened).findByText('Variante ZAP-NEG-39 actualizada correctamente.')
    ).toBeTruthy();
    await user.click(
      within(reopened).getByRole('button', { name: 'Cerrar ventana de variantes' })
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('cambia a pestaña Categorías con tabla completa y permite crear y editar categoría en modal compacto', async () => {
    const user = userEvent.setup();

    vi.mocked(catalogoService.crearCategoria).mockImplementationOnce(async (payload) => {
      const created: CategoriaItem = {
        id: 3,
        nombre: payload.nombre,
        prefijoSku: 'MAQ',
        activa: true,
      };
      categoriasState.push(created);
      return created;
    });
    vi.mocked(catalogoService.actualizarCategoria).mockImplementationOnce(async (id, payload) => {
      const target = categoriasState.find((c) => c.id === id)!;
      target.nombre = payload.nombre;
      return { ...target };
    });

    render(
      <MemoryRouter initialEntries={['/admin/catalogo']}>
        <CatalogoPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: /Categorías/i }));
    expect(await screen.findByRole('heading', { name: 'Categorías (2)' })).toBeTruthy();
    // Sin formulario permanente en la pestaña Categorías
    expect(screen.queryByLabelText('Nombre de la categoría')).toBeNull();

    // Crear nueva categoría desde modal
    await user.click(screen.getByRole('button', { name: '+ Nueva categoría' }));
    const catDialog = await screen.findByRole('dialog', { name: 'Nueva categoría' });
    expect(within(catDialog).getByText('Prefijo SKU automático')).toBeTruthy();
    await user.type(within(catDialog).getByLabelText('Nombre de la categoría'), 'Maquillaje');
    await user.click(within(catDialog).getByRole('button', { name: 'Guardar categoría' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Nueva categoría' })).toBeNull();
    });
    expect(
      await screen.findByText('Categoría "Maquillaje" creada. Prefijo SKU: MAQ.')
    ).toBeTruthy();

    // Editar categoría existente: prefijo SKU en solo lectura (No editable)
    await user.click(screen.getAllByRole('button', { name: 'Editar' })[0]);
    const editCatDialog = await screen.findByRole('dialog', { name: 'Editar categoría' });
    expect(within(editCatDialog).getByText('CAL')).toBeTruthy();
    expect(within(editCatDialog).getByText('No editable')).toBeTruthy();

    const catNameInput = within(editCatDialog).getByLabelText('Nombre de la categoría');
    await user.clear(catNameInput);
    await user.type(catNameInput, 'Calzado Urbano');
    await user.click(within(editCatDialog).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar categoría' })).toBeNull();
    });
    expect(
      await screen.findByText('Categoría "Calzado Urbano" actualizada (prefijo CAL).')
    ).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });
});
