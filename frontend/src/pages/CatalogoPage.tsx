import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { VariantesModal } from '../components/VariantesModal';
import { useProductosLive } from '../hooks/useProductosLive';
import { ApiError } from '../services/apiClient';
import {
  actualizarCategoria,
  actualizarProducto,
  actualizarVariante,
  crearCategoria,
  crearProducto,
  crearVariante,
  listarCategorias,
} from '../services/catalogoService';
import type { CategoriaItem, ProductoItem } from '../types/catalogo';
import { parseCantidadMinimaMayorista } from '../utils/checkoutFlow';
import {
  classifyProduct,
  formatPriceRange,
  formatUsd,
} from '../utils/productPresentation';

type CatalogoTab = 'productos' | 'categorias';

const SKU_PATTERN = /^[a-zA-Z0-9._/-]+$/;

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

function formatCatalogError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return err.message || 'Verifica los datos ingresados en el formulario.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return 'No tienes permisos de Gerente / Dueño para modificar el catálogo.';
      case 404:
        return err.message || 'El registro solicitado no existe o fue eliminado.';
      case 409:
        return err.message || 'Ya existe un registro con ese nombre o SKU.';
      default:
        return err.message || 'No se pudo completar la operación.';
    }
  }
  return 'No se pudo completar la operación. Intenta nuevamente.';
}

export function CatalogoPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<CatalogoTab>('productos');

  // Categorias cargadas desde PostgreSQL
  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [isCategoriasLoading, setIsCategoriasLoading] = useState(true);
  const [categoriasError, setCategoriasError] = useState<string | null>(null);
  const catSeqRef = useRef(0);
  const catAbortRef = useRef<AbortController | null>(null);

  // Filtros de productos
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoriaId, setFilterCategoriaId] = useState<string>('');
  const [soloActivos, setSoloActivos] = useState(false);

  // Productos y variantes con actualizacion automatica en vivo (~5 s visible + foco)
  const {
    productos,
    isInitialLoading: isProductsInitialLoading,
    isRefreshing: isProductsRefreshing,
    error: productosError,
    lastUpdatedAt,
    refreshNow: refreshProductos,
  } = useProductosLive({
    categoriaId: filterCategoriaId ? Number(filterCategoriaId) : undefined,
    soloActivos,
    q: searchQuery,
  });

  const loadError = productosError || categoriasError;
  const isRefreshingCatalog = isProductsRefreshing || isCategoriasLoading;

  // Formulario de categorias
  const [editingCategoriaId, setEditingCategoriaId] = useState<number | null>(null);
  const [catNombre, setCatNombre] = useState('');
  const [catActiva, setCatActiva] = useState(true);
  const [isSavingCat, setIsSavingCat] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [catSuccess, setCatSuccess] = useState<string | null>(null);

  // Formulario de productos (+ primera variante en creacion)
  const [editingProductoId, setEditingProductoId] = useState<number | null>(null);
  const [prodCategoriaId, setProdCategoriaId] = useState<string>('');
  const [prodNombre, setProdNombre] = useState('');
  const [prodDescripcion, setProdDescripcion] = useState('');
  const [prodMinimoMayorista, setProdMinimoMayorista] = useState('');
  const [prodActivo, setProdActivo] = useState(true);

  const [firstSku, setFirstSku] = useState('');
  const [firstAtributo, setFirstAtributo] = useState('');
  const [firstPrecioMinorista, setFirstPrecioMinorista] = useState('');
  const [firstPrecioMayorista, setFirstPrecioMayorista] = useState('');

  // Si se creo el producto pero fallo su primera variante, guarda el ID creado para NO duplicarlo al reintentar
  const [pendingVariantProduct, setPendingVariantProduct] = useState<{
    id: number;
    nombre: string;
  } | null>(null);

  const [isSavingProd, setIsSavingProd] = useState(false);
  const [prodError, setProdError] = useState<string | null>(null);
  const [prodPartialNotice, setProdPartialNotice] = useState<string | null>(null);
  const [prodSuccess, setProdSuccess] = useState<string | null>(null);

  // Modal de gestion de variantes
  const [modalProductoId, setModalProductoId] = useState<number | null>(null);
  const [modalOpenCreate, setModalOpenCreate] = useState(false);

  const handleUnauthorized = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return true;
      }
      return false;
    },
    [navigate]
  );

  const cargarCategorias = useCallback(async () => {
    catAbortRef.current?.abort();
    const controller = new AbortController();
    catAbortRef.current = controller;
    const seq = ++catSeqRef.current;

    setIsCategoriasLoading(true);
    try {
      const cats = await listarCategorias(false, controller.signal);
      if (seq !== catSeqRef.current) return;
      setCategorias(cats);
      setCategoriasError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq !== catSeqRef.current) return;
      if (handleUnauthorized(err)) return;
      setCategoriasError(formatCatalogError(err));
    } finally {
      if (seq === catSeqRef.current) {
        setIsCategoriasLoading(false);
      }
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    void cargarCategorias();
    return () => {
      catAbortRef.current?.abort();
    };
  }, [cargarCategorias]);

  const cargarCatalogo = useCallback(async () => {
    await Promise.all([cargarCategorias(), refreshProductos()]);
  }, [cargarCategorias, refreshProductos]);

  const categoriasActivas = useMemo(
    () => categorias.filter((c) => c.activa),
    [categorias]
  );

  const modalProducto = useMemo(
    () => productos.find((p) => p.id === modalProductoId) ?? null,
    [productos, modalProductoId]
  );

  const editingProducto = useMemo(
    () =>
      editingProductoId !== null
        ? productos.find((p) => p.id === editingProductoId) ?? null
        : null,
    [editingProductoId, productos]
  );

  const editingKind = useMemo(
    () => (editingProducto ? classifyProduct(editingProducto.variantes) : null),
    [editingProducto]
  );

  const editingSoleVariant =
    editingProducto && editingProducto.variantes.length === 1
      ? editingProducto.variantes[0]
      : null;

  const openVariantesModal = (productoId: number, openCreate = false) => {
    setModalOpenCreate(openCreate);
    setModalProductoId(productoId);
  };

  const closeVariantesModal = useCallback(() => {
    setModalProductoId(null);
    setModalOpenCreate(false);
  }, []);

  // --- Handlers Categorias ---
  const resetCategoriaForm = () => {
    setEditingCategoriaId(null);
    setCatNombre('');
    setCatActiva(true);
    setCatError(null);
  };

  const startEditCategoria = (cat: CategoriaItem) => {
    setEditingCategoriaId(cat.id);
    setCatNombre(cat.nombre);
    setCatActiva(cat.activa);
    setCatError(null);
    setCatSuccess(null);
  };

  const handleCategoriaSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingCat) return;
    setCatError(null);
    setCatSuccess(null);

    const nombre = catNombre.trim();
    if (nombre.length < 2 || nombre.length > 80) {
      setCatError('El nombre de la categoría debe tener entre 2 y 80 caracteres.');
      return;
    }

    setIsSavingCat(true);
    try {
      if (editingCategoriaId !== null) {
        const updated = await actualizarCategoria(editingCategoriaId, {
          nombre,
          activa: catActiva,
        });
        setCatSuccess(`Categoría "${updated.nombre}" actualizada correctamente.`);
      } else {
        const created = await crearCategoria({ nombre, activa: true });
        setCatSuccess(`Categoría "${created.nombre}" creada correctamente.`);
      }
      resetCategoriaForm();
      await cargarCatalogo();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setCatError(formatCatalogError(err));
    } finally {
      setIsSavingCat(false);
    }
  };

  // --- Handlers Productos (+ primera variante) ---
  const resetProductoForm = () => {
    setEditingProductoId(null);
    setPendingVariantProduct(null);
    setProdCategoriaId('');
    setProdNombre('');
    setProdDescripcion('');
    setProdMinimoMayorista('');
    setProdActivo(true);
    setFirstSku('');
    setFirstAtributo('');
    setFirstPrecioMinorista('');
    setFirstPrecioMayorista('');
    setProdError(null);
    setProdPartialNotice(null);
  };

  const startEditProducto = (prod: ProductoItem) => {
    const kind = classifyProduct(prod.variantes);
    setPendingVariantProduct(null);
    setProdPartialNotice(null);
    setEditingProductoId(prod.id);
    setProdCategoriaId(String(prod.categoriaId));
    setProdNombre(prod.nombre);
    setProdDescripcion(prod.descripcion ?? '');
    setProdMinimoMayorista(
      prod.cantidadMinimaMayorista !== null ? String(prod.cantidadMinimaMayorista) : ''
    );
    setProdActivo(prod.activo);

    if (kind === 'simple' && prod.variantes[0]) {
      const simpleVar = prod.variantes[0];
      setFirstSku(simpleVar.sku);
      setFirstAtributo(simpleVar.atributo);
      setFirstPrecioMinorista(String(simpleVar.precioMinorista));
      setFirstPrecioMayorista(String(simpleVar.precioMayorista));
    } else {
      setFirstSku('');
      setFirstAtributo('');
      setFirstPrecioMinorista('');
      setFirstPrecioMayorista('');
    }
    setProdError(null);
    setProdSuccess(null);
  };

  const validateFirstVariantFields = (): {
    sku: string;
    atributo?: string;
    precioMinorista: number;
    precioMayorista: number;
  } | null => {
    const sku = firstSku.trim();
    if (sku.length < 2 || sku.length > 60 || !SKU_PATTERN.test(sku)) {
      setProdError(
        'El SKU de la primera variante es obligatorio (2 a 60 caracteres: letras, números, punto, guion, guion bajo o barra).'
      );
      return null;
    }

    const minorista = Number(firstPrecioMinorista);
    const mayorista = Number(firstPrecioMayorista);
    if (!Number.isFinite(minorista) || minorista <= 0) {
      setProdError('El precio minorista debe ser un monto mayor a 0.');
      return null;
    }
    if (!Number.isFinite(mayorista) || mayorista <= 0) {
      setProdError('El precio mayorista debe ser un monto mayor a 0.');
      return null;
    }
    if (Number(mayorista.toFixed(2)) > Number(minorista.toFixed(2))) {
      setProdError('El precio mayorista no puede ser superior al precio minorista.');
      return null;
    }

    const atributo = firstAtributo.trim();
    if (atributo.length > 120) {
      setProdError('El atributo de la variante no puede superar 120 caracteres.');
      return null;
    }

    return {
      sku,
      atributo: atributo || undefined,
      precioMinorista: Number(minorista.toFixed(2)),
      precioMayorista: Number(mayorista.toFixed(2)),
    };
  };

  const handleProductoSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingProd) return;

    setProdError(null);
    setProdSuccess(null);

    // MODO 1: Edicion de producto existente
    // Si es producto simple (1 variante Estandar), actualiza producto + precios/SKU directamente.
    // Si tiene 0, 1 no estandar o multiples variantes, actualiza solo datos base sin afectar variantes.
    if (editingProductoId !== null) {
      if (!prodCategoriaId) {
        setProdError('Selecciona una categoría para el producto.');
        return;
      }
      const nombre = prodNombre.trim();
      if (nombre.length < 2 || nombre.length > 150) {
        setProdError('El nombre del producto debe tener entre 2 y 150 caracteres.');
        return;
      }

      const parsedMinimo = parseCantidadMinimaMayorista(prodMinimoMayorista);
      if (parsedMinimo.error) {
        setProdError(parsedMinimo.error);
        return;
      }

      const isEditingSimple = editingKind === 'simple' && editingSoleVariant !== null;
      let simpleVariantPayload: {
        sku: string;
        atributo: string;
        precioMinorista: number;
        precioMayorista: number;
        activo: boolean;
      } | null = null;

      if (isEditingSimple && editingSoleVariant) {
        const sku = firstSku.trim();
        if (sku.length < 2 || sku.length > 60 || !SKU_PATTERN.test(sku)) {
          setProdError(
            'El SKU es obligatorio (2 a 60 caracteres: letras, números, punto, guion, guion bajo o barra).'
          );
          return;
        }
        const minorista = Number(firstPrecioMinorista);
        const mayorista = Number(firstPrecioMayorista);
        if (!Number.isFinite(minorista) || minorista <= 0) {
          setProdError('El precio minorista debe ser un monto mayor a 0.');
          return;
        }
        if (!Number.isFinite(mayorista) || mayorista <= 0) {
          setProdError('El precio mayorista debe ser un monto mayor a 0.');
          return;
        }
        if (Number(mayorista.toFixed(2)) > Number(minorista.toFixed(2))) {
          setProdError('El precio mayorista no puede ser superior al precio minorista.');
          return;
        }
        simpleVariantPayload = {
          sku,
          atributo: editingSoleVariant.atributo,
          precioMinorista: Number(minorista.toFixed(2)),
          precioMayorista: Number(mayorista.toFixed(2)),
          activo: editingSoleVariant.activo,
        };
      }

      setIsSavingProd(true);
      let updatedProduct: ProductoItem | null = null;
      try {
        updatedProduct = await actualizarProducto(editingProductoId, {
          categoriaId: Number(prodCategoriaId),
          nombre,
          descripcion: prodDescripcion.trim() ? prodDescripcion.trim() : null,
          activo: prodActivo,
          cantidadMinimaMayorista: parsedMinimo.value,
        });
      } catch (err) {
        if (handleUnauthorized(err)) return;
        setProdError(formatCatalogError(err));
        setIsSavingProd(false);
        return;
      }

      if (isEditingSimple && editingSoleVariant && simpleVariantPayload) {
        try {
          await actualizarVariante(editingSoleVariant.id, simpleVariantPayload);
          setProdSuccess(
            `Producto simple "${updatedProduct.nombre}" y sus precios actualizados correctamente (stock sin cambios).`
          );
          resetProductoForm();
          await cargarCatalogo();
        } catch (err) {
          if (handleUnauthorized(err)) {
            setIsSavingProd(false);
            return;
          }
          setProdError(
            `Se actualizaron los datos del producto, pero no se pudo guardar el SKU o los precios: ${formatCatalogError(err)}`
          );
          await cargarCatalogo();
        } finally {
          setIsSavingProd(false);
        }
        return;
      }

      try {
        setProdSuccess(`Producto "${updatedProduct.nombre}" actualizado correctamente.`);
        resetProductoForm();
        await cargarCatalogo();
      } finally {
        setIsSavingProd(false);
      }
      return;
    }

    // MODO 2: Reintento tras guardado parcial (producto ya creado -> SOLO crear su primera variante sin duplicar producto)
    if (pendingVariantProduct !== null) {
      const variantData = validateFirstVariantFields();
      if (!variantData) return;

      setIsSavingProd(true);
      try {
        const createdVar = await crearVariante(pendingVariantProduct.id, {
          ...variantData,
          activo: true,
        });
        const productName = pendingVariantProduct.nombre;
        resetProductoForm();
        setProdSuccess(
          `Primera variante ${createdVar.sku} (${createdVar.atributo}) registrada para "${productName}" con stock inicial en 0.`
        );
        await cargarCatalogo();
      } catch (err) {
        if (handleUnauthorized(err)) return;
        setProdError(formatCatalogError(err));
      } finally {
        setIsSavingProd(false);
      }
      return;
    }

    // MODO 3: Creacion completa de producto + primera variante
    if (!prodCategoriaId) {
      setProdError('Selecciona una categoría para el producto.');
      return;
    }
    const nombre = prodNombre.trim();
    if (nombre.length < 2 || nombre.length > 150) {
      setProdError('El nombre del producto debe tener entre 2 y 150 caracteres.');
      return;
    }

    const parsedMinimo = parseCantidadMinimaMayorista(prodMinimoMayorista);
    if (parsedMinimo.error) {
      setProdError(parsedMinimo.error);
      return;
    }

    const variantData = validateFirstVariantFields();
    if (!variantData) return;

    setIsSavingProd(true);
    let createdProduct: ProductoItem | null = null;
    try {
      createdProduct = await crearProducto({
        categoriaId: Number(prodCategoriaId),
        nombre,
        descripcion: prodDescripcion.trim() ? prodDescripcion.trim() : null,
        activo: true,
        cantidadMinimaMayorista: parsedMinimo.value,
      });
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setProdError(formatCatalogError(err));
      setIsSavingProd(false);
      return;
    }

    try {
      const createdVar = await crearVariante(createdProduct.id, {
        ...variantData,
        activo: true,
      });
      resetProductoForm();
      setProdSuccess(
        `Producto "${createdProduct.nombre}" y su primera variante ${createdVar.sku} (${createdVar.atributo}) registrados con stock inicial en 0.`
      );
      await cargarCatalogo();
    } catch (err) {
      if (handleUnauthorized(err)) {
        setIsSavingProd(false);
        return;
      }
      // Guardado parcial controlado: conservar el producto creado para NO duplicarlo al reintentar
      setPendingVariantProduct({ id: createdProduct.id, nombre: createdProduct.nombre });
      setProdPartialNotice(
        `El producto "${createdProduct.nombre}" ya fue guardado en el catálogo, pero no se pudo registrar su primera variante.`
      );
      setProdError(formatCatalogError(err));
      await cargarCatalogo();
    } finally {
      setIsSavingProd(false);
    }
  };

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-admin">Administración comercial</span>
          <h2>Catálogo y precios</h2>
          <p className="welcome-subtitle">
            Registra categorías, productos simples o con opciones comerciales y sus precios
            minoristas y mayoristas. El stock se consulta aquí en modo solo lectura.
          </p>
        </div>
        <div className="tab-bar" role="tablist" aria-label="Secciones de catálogo">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'productos'}
            className={`tab-btn ${activeTab === 'productos' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('productos')}
          >
            Productos y variantes ({productos.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'categorias'}
            className={`tab-btn ${activeTab === 'categorias' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('categorias')}
          >
            Categorías ({categorias.length})
          </button>
        </div>
      </div>

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      {activeTab === 'categorias' ? (
        <div className="empleados-grid">
          <section className="panel-card" aria-labelledby="form-categoria-titulo">
            <h2 id="form-categoria-titulo">
              {editingCategoriaId !== null ? 'Editar categoría' : 'Nueva categoría'}
            </h2>
            <p className="panel-description">
              Organiza el catálogo de la tienda por líneas de producto (ej. Electrodomésticos,
              Calzado, Hogar, Accesorios, Juguetes).
            </p>

            {catError && (
              <div className="alert alert-error" role="alert">
                {catError}
              </div>
            )}
            {catSuccess && (
              <div className="alert alert-success" role="status">
                {catSuccess}
              </div>
            )}

            <form onSubmit={handleCategoriaSubmit} className="login-form" noValidate>
              <div className="field-group">
                <label htmlFor="cat-nombre">Nombre de la categoría</label>
                <input
                  id="cat-nombre"
                  type="text"
                  placeholder="Ej. Electrodomésticos, Calzado, Hogar"
                  value={catNombre}
                  onChange={(e) => setCatNombre(e.target.value)}
                  disabled={isSavingCat}
                  maxLength={80}
                  required
                />
              </div>

              {editingCategoriaId !== null && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={catActiva}
                    onChange={(e) => setCatActiva(e.target.checked)}
                    disabled={isSavingCat}
                  />
                  <span>Categoría activa</span>
                </label>
              )}

              <div className="action-row">
                <button type="submit" className="btn btn-primary" disabled={isSavingCat}>
                  {isSavingCat
                    ? 'Guardando...'
                    : editingCategoriaId !== null
                      ? 'Guardar cambios'
                      : 'Crear categoría'}
                </button>
                {editingCategoriaId !== null && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={resetCategoriaForm}
                    disabled={isSavingCat}
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="panel-card" aria-labelledby="lista-categorias-titulo">
            <div className="panel-header-row">
              <div>
                <h2 id="lista-categorias-titulo">Categorías registradas</h2>
                <p className="panel-description">
                  {categorias.length}{' '}
                  {categorias.length === 1 ? 'categoría registrada' : 'categorías registradas'}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void cargarCatalogo()}
                disabled={isRefreshingCatalog}
              >
                {isRefreshingCatalog ? 'Actualizando...' : 'Actualizar'}
              </button>
            </div>

            {isCategoriasLoading && categorias.length === 0 ? (
              <p className="empty-state">Cargando categorías...</p>
            ) : categorias.length === 0 ? (
              <p className="empty-state">
                Todavía no hay categorías registradas. Crea la primera para comenzar a cargar
                productos.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      <th>Estado</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categorias.map((cat) => (
                      <tr key={cat.id}>
                        <td>
                          <strong>{cat.nombre}</strong>
                        </td>
                        <td>
                          <span className={`pill ${cat.activa ? 'pill-success' : 'pill-muted'}`}>
                            {cat.activa ? 'Activa' : 'Inactiva'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => startEditCategoria(cat)}
                          >
                            Editar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="empleados-grid">
          <section className="panel-card" aria-labelledby="form-producto-titulo">
            <h2 id="form-producto-titulo">
              {editingProductoId !== null
                ? 'Editar producto'
                : pendingVariantProduct !== null
                  ? 'Completar primera variante'
                  : 'Nuevo producto'}
            </h2>
            <p className="panel-description">
              {editingProductoId !== null
                ? editingKind === 'simple'
                  ? 'Edita los datos del producto simple junto con su SKU y precios minorista y mayorista.'
                  : 'Actualiza los datos base del producto. Las opciones comerciales se administran individualmente en Gestionar variantes.'
                : pendingVariantProduct !== null
                  ? `Corrige el SKU o precios para completar la primera variante de "${pendingVariantProduct.nombre}" sin duplicar el producto.`
                  : 'Registra el producto con su SKU y precios. Déjalo sin atributo para artículos simples o indica una presentación inicial.'}
            </p>

            {categoriasActivas.length === 0 &&
              editingProductoId === null &&
              pendingVariantProduct === null && (
                <div className="alert alert-warning" role="status">
                  Primero debes registrar al menos una categoría activa.{' '}
                  <button
                    type="button"
                    className="inline-link-btn"
                    onClick={() => setActiveTab('categorias')}
                  >
                    Ir a Categorías
                  </button>
                </div>
              )}

            {prodPartialNotice && pendingVariantProduct && (
              <div className="alert alert-warning" role="status">
                <strong>Guardado parcial:</strong> {prodPartialNotice}{' '}
                <div className="partial-actions">
                  <button
                    type="button"
                    className="inline-link-btn"
                    onClick={() => {
                      const targetId = pendingVariantProduct.id;
                      resetProductoForm();
                      openVariantesModal(targetId);
                    }}
                  >
                    Abrir en Gestionar variantes
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    className="inline-link-btn"
                    onClick={resetProductoForm}
                  >
                    Registrar otro producto
                  </button>
                </div>
              </div>
            )}

            {prodError && (
              <div className="alert alert-error" role="alert">
                {prodError}
              </div>
            )}
            {prodSuccess && (
              <div className="alert alert-success" role="status">
                {prodSuccess}
              </div>
            )}

            <form onSubmit={handleProductoSubmit} className="login-form" noValidate>
              <div className="field-group">
                <label htmlFor="prod-categoria">Categoría</label>
                <select
                  id="prod-categoria"
                  className="select-input"
                  value={prodCategoriaId}
                  onChange={(e) => setProdCategoriaId(e.target.value)}
                  disabled={isSavingProd || pendingVariantProduct !== null}
                  required
                >
                  <option value="">Selecciona una categoría</option>
                  {categorias.map((cat) => (
                    <option
                      key={cat.id}
                      value={cat.id}
                      disabled={!cat.activa && String(cat.id) !== prodCategoriaId}
                    >
                      {cat.nombre}
                      {!cat.activa ? ' (Inactiva)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="prod-nombre">Nombre del producto</label>
                <input
                  id="prod-nombre"
                  type="text"
                  placeholder="Ej. Ventilador de pedestal, Zapato urbano, Licuadora..."
                  value={prodNombre}
                  onChange={(e) => setProdNombre(e.target.value)}
                  disabled={isSavingProd || pendingVariantProduct !== null}
                  maxLength={150}
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="prod-descripcion">Descripción (opcional)</label>
                <textarea
                  id="prod-descripcion"
                  className="textarea-input"
                  rows={2}
                  placeholder="Detalles breves del artículo..."
                  value={prodDescripcion}
                  onChange={(e) => setProdDescripcion(e.target.value)}
                  disabled={isSavingProd || pendingVariantProduct !== null}
                  maxLength={2000}
                />
              </div>

              <div className="field-group">
                <label htmlFor="prod-minimo-mayorista">
                  Cantidad mínima para precio mayorista (opcional)
                </label>
                <input
                  id="prod-minimo-mayorista"
                  type="text"
                  inputMode="numeric"
                  placeholder="Vacío = solo minorista (ej. 3, 6, 12)"
                  value={prodMinimoMayorista}
                  onChange={(e) => setProdMinimoMayorista(e.target.value)}
                  disabled={isSavingProd || pendingVariantProduct !== null}
                  maxLength={6}
                  autoComplete="off"
                />
                <span className="field-hint">
                  Se suman todas las tallas, colores o variantes del mismo producto. Déjalo vacío
                  para aplicar solo precio minorista (mínimo permitido: 2).
                </span>
              </div>

              {editingProductoId !== null ? (
                <>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={prodActivo}
                      onChange={(e) => setProdActivo(e.target.checked)}
                      disabled={isSavingProd}
                    />
                    <span>Producto activo</span>
                  </label>

                  {editingKind === 'simple' && editingSoleVariant && (
                    <fieldset className="form-subsection">
                      <legend>Precios y SKU (producto simple)</legend>

                      <div className="field-group">
                        <label htmlFor="first-var-sku">SKU único</label>
                        <input
                          id="first-var-sku"
                          type="text"
                          placeholder="Ej. VENT-16-BLA o JUG-001"
                          value={firstSku}
                          onChange={(e) => setFirstSku(e.target.value)}
                          disabled={isSavingProd}
                          maxLength={60}
                          required
                        />
                      </div>

                      <div className="price-row">
                        <div className="field-group">
                          <label htmlFor="first-var-minorista">Precio minorista (USD)</label>
                          <input
                            id="first-var-minorista"
                            type="number"
                            step="0.01"
                            min="0.01"
                            placeholder="0.00"
                            value={firstPrecioMinorista}
                            onChange={(e) => setFirstPrecioMinorista(e.target.value)}
                            disabled={isSavingProd}
                            required
                          />
                        </div>

                        <div className="field-group">
                          <label htmlFor="first-var-mayorista">Precio mayorista (USD)</label>
                          <input
                            id="first-var-mayorista"
                            type="number"
                            step="0.01"
                            min="0.01"
                            placeholder="0.00"
                            value={firstPrecioMayorista}
                            onChange={(e) => setFirstPrecioMayorista(e.target.value)}
                            disabled={isSavingProd}
                            required
                          />
                        </div>
                      </div>

                      <div className="readonly-stock-note">
                        Existencias (solo lectura): Físico{' '}
                        <strong>{editingSoleVariant.stockFisico}</strong> · Reservado{' '}
                        <strong>{editingSoleVariant.stockReservado}</strong> · Disponible{' '}
                        <strong>{editingSoleVariant.stockDisponible}</strong>.
                      </div>
                    </fieldset>
                  )}

                  {editingKind === 'unica_opcion' && editingSoleVariant && (
                    <div className="variant-summary-card">
                      <div className="variant-summary-top">
                        <strong>Opción única: {editingSoleVariant.atributo}</strong>
                        <code>{editingSoleVariant.sku}</code>
                      </div>
                      <p className="variant-summary-meta">
                        Minorista: <strong>{formatUsd(editingSoleVariant.precioMinorista)}</strong>{' '}
                        · Mayorista: <strong>{formatUsd(editingSoleVariant.precioMayorista)}</strong>{' '}
                        · Disponible: <strong>{editingSoleVariant.stockDisponible}</strong>
                      </p>
                      <button
                        type="button"
                        className="inline-link-btn"
                        onClick={() => openVariantesModal(editingProductoId, false)}
                      >
                        Editar precios de esta opción o agregar más variantes
                      </button>
                    </div>
                  )}

                  {editingKind === 'multiple' && editingProducto && (
                    <div className="variant-summary-card">
                      <p className="variant-summary-meta">
                        Este producto tiene{' '}
                        <strong>{editingProducto.variantes.length} opciones comerciales</strong>.
                        Edita cada variante de forma individual para no modificar otras opciones
                        accidentalmente.
                      </p>
                      <button
                        type="button"
                        className="inline-link-btn"
                        onClick={() => openVariantesModal(editingProductoId, false)}
                      >
                        Gestionar opciones y precios
                      </button>
                    </div>
                  )}

                  {editingKind === 'sin_variantes' && (
                    <div className="alert alert-warning" role="status">
                      <strong>Sin precio configurado.</strong> Este producto no tiene variantes y
                      aún no está listo para vender.{' '}
                      <button
                        type="button"
                        className="inline-link-btn"
                        onClick={() => openVariantesModal(editingProductoId, true)}
                      >
                        Agregar primera variante
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <fieldset className="form-subsection">
                  <legend>Precio y presentación inicial</legend>

                  <div className="field-group">
                    <label htmlFor="first-var-sku">SKU único</label>
                    <input
                      id="first-var-sku"
                      type="text"
                      placeholder="Ej. VENT-16-BLA, ZAP-39-NEG o JUG-001"
                      value={firstSku}
                      onChange={(e) => setFirstSku(e.target.value)}
                      disabled={isSavingProd}
                      maxLength={60}
                      required
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="first-var-atributo">
                      Opción / presentación (opcional para producto simple)
                    </label>
                    <input
                      id="first-var-atributo"
                      type="text"
                      placeholder="Opcional: ej. 16 pulgadas, Negro / Talla 39, 500 ml..."
                      value={firstAtributo}
                      onChange={(e) => setFirstAtributo(e.target.value)}
                      disabled={isSavingProd}
                      maxLength={120}
                    />
                    <span className="field-hint">
                      Déjalo vacío para artículos simples (presentación «Estándar»). Podrás añadir
                      más opciones después.
                    </span>
                  </div>

                  <div className="price-row">
                    <div className="field-group">
                      <label htmlFor="first-var-minorista">Precio minorista (USD)</label>
                      <input
                        id="first-var-minorista"
                        type="number"
                        step="0.01"
                        min="0.01"
                        placeholder="0.00"
                        value={firstPrecioMinorista}
                        onChange={(e) => setFirstPrecioMinorista(e.target.value)}
                        disabled={isSavingProd}
                        required
                      />
                    </div>

                    <div className="field-group">
                      <label htmlFor="first-var-mayorista">Precio mayorista (USD)</label>
                      <input
                        id="first-var-mayorista"
                        type="number"
                        step="0.01"
                        min="0.01"
                        placeholder="0.00"
                        value={firstPrecioMayorista}
                        onChange={(e) => setFirstPrecioMayorista(e.target.value)}
                        disabled={isSavingProd}
                        required
                      />
                    </div>
                  </div>

                  <div className="readonly-stock-note">
                    El stock inicial siempre inicia en <strong>0</strong>. Las entradas se registran
                    en el módulo de Inventario.
                  </div>
                </fieldset>
              )}

              <div className="action-row">
                <button
                  type="submit"
                  className="btn btn-primary btn-full"
                  disabled={
                    isSavingProd ||
                    (categoriasActivas.length === 0 &&
                      editingProductoId === null &&
                      pendingVariantProduct === null)
                  }
                >
                  {isSavingProd ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span>Guardando...</span>
                    </>
                  ) : editingProductoId !== null ? (
                    'Guardar cambios'
                  ) : pendingVariantProduct !== null ? (
                    'Completar primera variante'
                  ) : (
                    'Crear producto y primera variante'
                  )}
                </button>
                {editingProductoId !== null && (
                  <button
                    type="button"
                    className="btn btn-outline btn-full"
                    onClick={resetProductoForm}
                    disabled={isSavingProd}
                  >
                    Cancelar edición
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="panel-card" aria-labelledby="lista-productos-titulo">
            <div className="panel-header-row">
              <div>
                <h2 id="lista-productos-titulo">Productos registrados</h2>
                <p className="panel-description">
                  Los productos simples muestran sus precios directamente; en artículos con varias
                  opciones utiliza <strong>Gestionar variantes</strong> para editar cada una.
                </p>
              </div>
              <div className="live-status-bar">
                <span
                  className="live-indicator"
                  title="Se actualiza automáticamente cada 5 segundos mientras la pestaña está visible y al volver a ella"
                >
                  <span
                    className={`live-dot ${isProductsRefreshing ? 'is-syncing' : ''}`}
                    aria-hidden="true"
                  />
                  <span>En vivo · {formatTime(lastUpdatedAt)}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void cargarCatalogo()}
                  disabled={isRefreshingCatalog}
                >
                  {isRefreshingCatalog ? 'Actualizando...' : 'Actualizar'}
                </button>
              </div>
            </div>

            <div className="filter-bar">
              <input
                type="search"
                className="filter-input"
                placeholder="Buscar por nombre o descripción..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Buscar productos"
              />
              <select
                className="select-input filter-select"
                value={filterCategoriaId}
                onChange={(e) => setFilterCategoriaId(e.target.value)}
                aria-label="Filtrar por categoría"
              >
                <option value="">Todas las categorías</option>
                {categorias.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.nombre}
                  </option>
                ))}
              </select>
              <label className="checkbox-row filter-check">
                <input
                  type="checkbox"
                  checked={soloActivos}
                  onChange={(e) => setSoloActivos(e.target.checked)}
                />
                <span>Solo activos</span>
              </label>
            </div>

            {isProductsInitialLoading && productos.length === 0 ? (
              <p className="empty-state">Cargando productos...</p>
            ) : productos.length === 0 ? (
              <p className="empty-state">
                No se encontraron productos con los filtros actuales.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Producto</th>
                      <th>Categoría</th>
                      <th>Presentación y precios</th>
                      <th>Disponible</th>
                      <th>Estado</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productos.map((prod) => {
                      const kind = classifyProduct(prod.variantes);
                      const soleVar = prod.variantes.length === 1 ? prod.variantes[0] : null;
                      const totalDisponible = prod.variantes.reduce(
                        (sum, v) => sum + v.stockDisponible,
                        0
                      );

                      return (
                        <tr
                          key={prod.id}
                          className={editingProductoId === prod.id ? 'row-selected' : ''}
                        >
                          <td>
                            <strong>{prod.nombre}</strong>
                            {prod.descripcion && (
                              <div className="cell-subtext">{prod.descripcion}</div>
                            )}
                            <div style={{ marginTop: '0.25rem' }}>
                              {prod.cantidadMinimaMayorista !== null ? (
                                <span className="pill pill-info">
                                  Mayorista desde {prod.cantidadMinimaMayorista} u.
                                </span>
                              ) : (
                                <span className="pill pill-muted">Solo minorista</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <span className="pill pill-muted">{prod.categoriaNombre}</span>
                          </td>
                          <td>
                            {kind === 'sin_variantes' ? (
                              <div className="price-cell-stack">
                                <span className="pill pill-warning">Sin precio configurado</span>
                                <span className="cell-subtext">No listo para vender</span>
                              </div>
                            ) : kind === 'simple' && soleVar ? (
                              <div className="price-cell-stack">
                                <div className="price-inline-pair">
                                  <strong>Min: {formatUsd(soleVar.precioMinorista)}</strong>
                                  <span>May: {formatUsd(soleVar.precioMayorista)}</span>
                                </div>
                                <div className="cell-subtext">
                                  Producto simple · <code>{soleVar.sku}</code>
                                </div>
                              </div>
                            ) : kind === 'unica_opcion' && soleVar ? (
                              <div className="price-cell-stack">
                                <div className="price-inline-pair">
                                  <strong>Min: {formatUsd(soleVar.precioMinorista)}</strong>
                                  <span>May: {formatUsd(soleVar.precioMayorista)}</span>
                                </div>
                                <div className="cell-subtext">
                                  <strong>{soleVar.atributo}</strong> · <code>{soleVar.sku}</code>
                                </div>
                              </div>
                            ) : (
                              <div className="price-cell-stack">
                                <span className="pill pill-info">
                                  {prod.variantes.length} opciones
                                </span>
                                <div className="cell-subtext">
                                  Min:{' '}
                                  {formatPriceRange(
                                    prod.variantes.map((v) => v.precioMinorista)
                                  )}{' '}
                                  · May:{' '}
                                  {formatPriceRange(
                                    prod.variantes.map((v) => v.precioMayorista)
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                          <td>
                            {kind === 'sin_variantes' ? (
                              <span
                                className="stock-readonly stock-empty"
                                title="Sin variantes registradas"
                              >
                                —
                              </span>
                            ) : soleVar ? (
                              <span
                                className={`stock-readonly ${
                                  soleVar.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                                }`}
                                title={`Físico: ${soleVar.stockFisico} · Reservado: ${soleVar.stockReservado}`}
                              >
                                {soleVar.stockDisponible}
                              </span>
                            ) : (
                              <span
                                className={`stock-readonly ${
                                  totalDisponible > 0 ? 'stock-available' : 'stock-empty'
                                }`}
                                title="Stock disponible total entre todas las opciones"
                              >
                                {totalDisponible}
                              </span>
                            )}
                          </td>
                          <td>
                            <span className={`pill ${prod.activo ? 'pill-success' : 'pill-muted'}`}>
                              {prod.activo ? 'Activo' : 'Inactivo'}
                            </span>
                          </td>
                          <td>
                            <div className="table-actions">
                              {kind === 'sin_variantes' ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => openVariantesModal(prod.id, true)}
                                  >
                                    Agregar primera variante
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    onClick={() => startEditProducto(prod)}
                                  >
                                    Editar
                                  </button>
                                </>
                              ) : kind === 'simple' ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => startEditProducto(prod)}
                                  >
                                    Editar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    onClick={() => openVariantesModal(prod.id, false)}
                                  >
                                    Agregar opciones
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => openVariantesModal(prod.id, false)}
                                  >
                                    Gestionar variantes
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    onClick={() => startEditProducto(prod)}
                                  >
                                    Editar
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      <VariantesModal
        producto={modalProducto}
        openCreateOnOpen={modalOpenCreate}
        onClose={closeVariantesModal}
        onVarianteSaved={async () => {
          await cargarCatalogo();
        }}
      />
    </div>
  );
}
