import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDiscardChangesModal } from '../components/ConfirmDiscardChangesModal';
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
import type { CategoriaItem, ProductoItem, VariantePayload } from '../types/catalogo';
import {
  formatAutoSkuBadge,
  formatProductoVarianteCreatedMessage,
  formatVarianteCreatedMessage,
  validateVarianteFormFields,
} from '../utils/catalogoSkuFlow';
import { parseCantidadMinimaMayorista } from '../utils/checkoutFlow';
import {
  classifyProduct,
  formatPriceRange,
  formatUsd,
} from '../utils/productPresentation';
import { formatMayoristaDesde } from '../utils/quantityFormat';
import {
  EMPTY_CATEGORIA_SNAPSHOT,
  EMPTY_PRODUCTO_SNAPSHOT,
  hasCategoriaFormChanges,
  hasProductoFormChanges,
  requestGuardedExit,
  type CategoriaFormDirtyState,
  type ProductoFormDirtyState,
} from '../utils/unsavedChanges';

type CatalogoTab = 'productos' | 'categorias';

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
        return err.message || 'Ya existe un registro con ese nombre o código.';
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
  const [catInitialSnapshot, setCatInitialSnapshot] =
    useState<CategoriaFormDirtyState>(EMPTY_CATEGORIA_SNAPSHOT);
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

  const [firstAtributo, setFirstAtributo] = useState('');
  const [firstPrecioMinorista, setFirstPrecioMinorista] = useState('');
  const [firstPrecioMayorista, setFirstPrecioMayorista] = useState('');
  const [prodInitialSnapshot, setProdInitialSnapshot] =
    useState<ProductoFormDirtyState>(EMPTY_PRODUCTO_SNAPSHOT);

  // Modal de confirmacion para descartar cambios sin guardar en formularios del catalogo
  const [isDiscardModalOpen, setIsDiscardModalOpen] = useState(false);
  const pendingDiscardActionRef = useRef<(() => void) | null>(null);

  // Si se creo el producto pero fallo su primera variante, guarda el ID creado para NO duplicarlo al reintentar
  const [pendingVariantProduct, setPendingVariantProduct] = useState<{
    id: number;
    nombre: string;
    categoriaPrefijoSku: string;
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

  const editingCategoria = useMemo(
    () =>
      editingCategoriaId !== null
        ? categorias.find((c) => c.id === editingCategoriaId) ?? null
        : null,
    [categorias, editingCategoriaId]
  );

  const selectedCategoriaPrefijo = useMemo(() => {
    if (pendingVariantProduct) {
      return pendingVariantProduct.categoriaPrefijoSku;
    }
    if (!prodCategoriaId) return null;
    const found = categorias.find((c) => String(c.id) === prodCategoriaId);
    return found?.prefijoSku ?? null;
  }, [categorias, pendingVariantProduct, prodCategoriaId]);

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

  const hasUnsavedCategoriaChanges = useMemo(
    () =>
      hasCategoriaFormChanges(
        {
          nombre: catNombre,
          activa: catActiva,
        },
        catInitialSnapshot
      ),
    [catNombre, catActiva, catInitialSnapshot]
  );

  const hasUnsavedProductoChanges = useMemo(
    () =>
      hasProductoFormChanges(
        {
          categoriaId: prodCategoriaId,
          nombre: prodNombre,
          descripcion: prodDescripcion,
          minimoMayorista: prodMinimoMayorista,
          activo: prodActivo,
          firstAtributo,
          firstPrecioMinorista,
          firstPrecioMayorista,
        },
        prodInitialSnapshot
      ),
    [
      prodCategoriaId,
      prodNombre,
      prodDescripcion,
      prodMinimoMayorista,
      prodActivo,
      firstAtributo,
      firstPrecioMinorista,
      firstPrecioMayorista,
      prodInitialSnapshot,
    ]
  );

  const guardCatalogExit = useCallback(
    (isDirty: boolean, isBusy: boolean, action: () => void) => {
      requestGuardedExit({
        isDirty,
        isBusy,
        hasPendingConfirmation: isDiscardModalOpen,
        onProceed: action,
        onPromptDiscard: () => {
          pendingDiscardActionRef.current = action;
          setIsDiscardModalOpen(true);
        },
      });
    },
    [isDiscardModalOpen]
  );

  const handleKeepEditingDiscardModal = useCallback(() => {
    pendingDiscardActionRef.current = null;
    setIsDiscardModalOpen(false);
  }, []);

  const handleConfirmDiscardModal = useCallback(() => {
    const action = pendingDiscardActionRef.current;
    pendingDiscardActionRef.current = null;
    setIsDiscardModalOpen(false);
    action?.();
  }, []);

  // --- Handlers Categorias ---
  const resetCategoriaForm = () => {
    setEditingCategoriaId(null);
    setCatNombre('');
    setCatActiva(true);
    setCatInitialSnapshot(EMPTY_CATEGORIA_SNAPSHOT);
    setCatError(null);
  };

  const applyEditCategoria = (cat: CategoriaItem) => {
    setEditingCategoriaId(cat.id);
    setCatNombre(cat.nombre);
    setCatActiva(cat.activa);
    setCatInitialSnapshot({ nombre: cat.nombre, activa: cat.activa });
    setCatError(null);
    setCatSuccess(null);
  };

  const startEditCategoria = (cat: CategoriaItem) => {
    if (editingCategoriaId === cat.id) return;
    guardCatalogExit(hasUnsavedCategoriaChanges, isSavingCat, () => applyEditCategoria(cat));
  };

  const requestCancelCategoriaForm = () => {
    guardCatalogExit(hasUnsavedCategoriaChanges, isSavingCat, resetCategoriaForm);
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
        setCatSuccess(
          `Categoría "${updated.nombre}" actualizada (prefijo ${updated.prefijoSku}).`
        );
      } else {
        const created = await crearCategoria({ nombre, activa: true });
        setCatSuccess(
          `Categoría "${created.nombre}" creada. Prefijo SKU: ${created.prefijoSku}.`
        );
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
    setFirstAtributo('');
    setFirstPrecioMinorista('');
    setFirstPrecioMayorista('');
    setProdInitialSnapshot(EMPTY_PRODUCTO_SNAPSHOT);
    setProdError(null);
    setProdPartialNotice(null);
  };

  const applyEditProducto = (prod: ProductoItem) => {
    const kind = classifyProduct(prod.variantes);
    const simpleVar = kind === 'simple' && prod.variantes[0] ? prod.variantes[0] : null;
    const snap: ProductoFormDirtyState = {
      categoriaId: String(prod.categoriaId),
      nombre: prod.nombre,
      descripcion: prod.descripcion ?? '',
      minimoMayorista:
        prod.cantidadMinimaMayorista !== null ? String(prod.cantidadMinimaMayorista) : '',
      activo: prod.activo,
      firstAtributo: simpleVar ? simpleVar.atributo : '',
      firstPrecioMinorista: simpleVar ? String(simpleVar.precioMinorista) : '',
      firstPrecioMayorista: simpleVar ? String(simpleVar.precioMayorista) : '',
    };

    setPendingVariantProduct(null);
    setProdPartialNotice(null);
    setEditingProductoId(prod.id);
    setProdCategoriaId(snap.categoriaId);
    setProdNombre(snap.nombre);
    setProdDescripcion(snap.descripcion);
    setProdMinimoMayorista(snap.minimoMayorista);
    setProdActivo(snap.activo);
    setFirstAtributo(snap.firstAtributo);
    setFirstPrecioMinorista(snap.firstPrecioMinorista);
    setFirstPrecioMayorista(snap.firstPrecioMayorista);
    setProdInitialSnapshot(snap);
    setProdError(null);
    setProdSuccess(null);
  };

  const startEditProducto = (prod: ProductoItem) => {
    if (editingProductoId === prod.id) return;
    guardCatalogExit(hasUnsavedProductoChanges, isSavingProd, () => applyEditProducto(prod));
  };

  const requestCancelProductoForm = () => {
    guardCatalogExit(hasUnsavedProductoChanges, isSavingProd, resetProductoForm);
  };

  const requestSwitchTab = (targetTab: CatalogoTab) => {
    if (targetTab === activeTab) return;
    if (activeTab === 'productos') {
      guardCatalogExit(hasUnsavedProductoChanges, isSavingProd, () => {
        resetProductoForm();
        setActiveTab(targetTab);
      });
      return;
    }
    guardCatalogExit(hasUnsavedCategoriaChanges, isSavingCat, () => {
      resetCategoriaForm();
      setActiveTab(targetTab);
    });
  };

  const validateFirstVariantFields = (): VariantePayload | null => {
    const result = validateVarianteFormFields(
      {
        atributo: firstAtributo,
        precioMinorista: firstPrecioMinorista,
        precioMayorista: firstPrecioMayorista,
      },
      true
    );
    if (result.error || !result.payload) {
      setProdError(result.error ?? 'Verifica los datos de precios y presentación.');
      return null;
    }
    return result.payload;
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
      let simpleVariantPayload: VariantePayload | null = null;

      if (isEditingSimple && editingSoleVariant) {
        const result = validateVarianteFormFields(
          {
            atributo: editingSoleVariant.atributo,
            precioMinorista: firstPrecioMinorista,
            precioMayorista: firstPrecioMayorista,
          },
          editingSoleVariant.activo
        );
        if (result.error || !result.payload) {
          setProdError(result.error ?? 'Verifica los precios ingresados.');
          return;
        }
        simpleVariantPayload = result.payload;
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
          const updatedVar = await actualizarVariante(
            editingSoleVariant.id,
            simpleVariantPayload
          );
          setProdSuccess(
            `Producto simple "${updatedProduct.nombre}" actualizado (${updatedVar.sku}).`
          );
          resetProductoForm();
          await cargarCatalogo();
        } catch (err) {
          if (handleUnauthorized(err)) {
            setIsSavingProd(false);
            return;
          }
          setProdError(
            `Se actualizaron los datos del producto, pero no se pudieron guardar los precios: ${formatCatalogError(err)}`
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
        const createdVar = await crearVariante(pendingVariantProduct.id, variantData);
        resetProductoForm();
        setProdSuccess(formatVarianteCreatedMessage(createdVar.sku, createdVar.atributo));
        await cargarCatalogo();
      } catch (err) {
        if (handleUnauthorized(err)) return;
        setProdError(formatCatalogError(err));
      } finally {
        setIsSavingProd(false);
      }
      return;
    }

    // MODO 3: Creacion completa de producto + primera variante (SKU generado en Spring Boot)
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
      const createdVar = await crearVariante(createdProduct.id, variantData);
      resetProductoForm();
      setProdSuccess(
        formatProductoVarianteCreatedMessage(createdProduct.nombre, createdVar.sku)
      );
      await cargarCatalogo();
    } catch (err) {
      if (handleUnauthorized(err)) {
        setIsSavingProd(false);
        return;
      }
      // Guardado parcial controlado: conservar el producto creado para NO duplicarlo al reintentar
      setPendingVariantProduct({
        id: createdProduct.id,
        nombre: createdProduct.nombre,
        categoriaPrefijoSku: createdProduct.categoriaPrefijoSku,
      });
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
          <h2>Catálogo y precios</h2>
        </div>
        <div className="tab-bar" role="tablist" aria-label="Secciones de catálogo">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'productos'}
            className={`tab-btn ${activeTab === 'productos' ? 'is-active' : ''}`}
            onClick={() => requestSwitchTab('productos')}
          >
            Productos ({productos.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'categorias'}
            className={`tab-btn ${activeTab === 'categorias' ? 'is-active' : ''}`}
            onClick={() => requestSwitchTab('categorias')}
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

              {editingCategoria && (
                <div className="sku-readonly-row">
                  <span className="sku-readonly-label">Prefijo SKU</span>
                  <code>{editingCategoria.prefijoSku}</code>
                  <span className="sku-readonly-hint">No editable</span>
                </div>
              )}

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
                      ? 'Guardar'
                      : 'Guardar categoría'}
                </button>
                {editingCategoriaId !== null && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={requestCancelCategoriaForm}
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
              <h2 id="lista-categorias-titulo">Categorías ({categorias.length})</h2>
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
                      <th>Prefijo SKU</th>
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
                          <code>{cat.prefijoSku}</code>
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
            {pendingVariantProduct !== null && (
              <p className="panel-description">
                Corrige precios o presentación para completar «{pendingVariantProduct.nombre}» sin
                duplicar el producto.
              </p>
            )}

            {categoriasActivas.length === 0 &&
              editingProductoId === null &&
              pendingVariantProduct === null && (
                <div className="alert alert-warning" role="status">
                  Primero debes registrar al menos una categoría activa.{' '}
                  <button
                    type="button"
                    className="inline-link-btn"
                    onClick={() => requestSwitchTab('categorias')}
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
                    onClick={requestCancelProductoForm}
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

                      <div className="sku-readonly-row">
                        <span className="sku-readonly-label">SKU</span>
                        <code>{editingSoleVariant.sku}</code>
                        <span className="sku-readonly-hint">SKU no editable</span>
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

                  <div className="sku-readonly-row" aria-live="polite">
                    <span className="pill pill-info">
                      {formatAutoSkuBadge(selectedCategoriaPrefijo)}
                    </span>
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
                    Stock inicial: <strong>0</strong>. Las entradas se registran en Inventario.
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
                    'Guardar'
                  ) : pendingVariantProduct !== null ? (
                    'Guardar variante'
                  ) : (
                    'Guardar producto'
                  )}
                </button>
                {editingProductoId !== null && (
                  <button
                    type="button"
                    className="btn btn-outline btn-full"
                    onClick={requestCancelProductoForm}
                    disabled={isSavingProd}
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="panel-card" aria-labelledby="lista-productos-titulo">
            <div className="panel-header-row">
              <h2 id="lista-productos-titulo">Productos ({productos.length})</h2>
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
                                  {formatMayoristaDesde(prod.cantidadMinimaMayorista)}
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

      <ConfirmDiscardChangesModal
        isOpen={isDiscardModalOpen}
        onKeepEditing={handleKeepEditingDiscardModal}
        onConfirmDiscard={handleConfirmDiscardModal}
      />
    </div>
  );
}
