import {
  CONSUMIDOR_FINAL_IDENTIFICACION,
  isIdentificacionFormatoValido,
  normalizeIdentificacion,
} from '../services/clienteService';

export type TipoIdentificacionEc = 'CEDULA' | 'RUC' | 'PASAPORTE';

export interface TipoIdentificacionMeta {
  value: TipoIdentificacionEc;
  label: string;
  shortLabel: string;
  placeholder: string;
  helperText: string;
  maxLength: number;
  inputMode: 'numeric' | 'text';
}

export const TIPOS_IDENTIFICACION_EC: ReadonlyArray<TipoIdentificacionMeta> = [
  {
    value: 'CEDULA',
    label: 'Cédula',
    shortLabel: 'Cédula',
    placeholder: '0501234567',
    helperText: 'Cédula (10 dígitos)',
    maxLength: 20, // Permite pegar o buscar claves historicas como DEMOCLI001 sin truncar
    inputMode: 'text',
  },
  {
    value: 'RUC',
    label: 'RUC',
    shortLabel: 'RUC',
    placeholder: '0891234567001',
    helperText: 'RUC (13 dígitos)',
    maxLength: 20,
    inputMode: 'text',
  },
  {
    value: 'PASAPORTE',
    label: 'Pasaporte',
    shortLabel: 'Pasaporte',
    placeholder: 'A1234567',
    helperText: 'Pasaporte',
    maxLength: 20,
    inputMode: 'text',
  },
];

/**
 * Codigos provinciales oficiales del Ecuador (01..24 y 30 exterior).
 * Uso estrictamente informativo; no restringe ni autocompleta prefijos.
 */
const PROVINCIAS_ECUADOR: Readonly<Record<string, string>> = {
  '01': 'Azuay',
  '02': 'Bolívar',
  '03': 'Cañar',
  '04': 'Carchi',
  '05': 'Cotopaxi',
  '06': 'Chimborazo',
  '07': 'El Oro',
  '08': 'Esmeraldas',
  '09': 'Guayas',
  '10': 'Imbabura',
  '11': 'Loja',
  '12': 'Los Ríos',
  '13': 'Manabí',
  '14': 'Morona Santiago',
  '15': 'Napo',
  '16': 'Pastaza',
  '17': 'Pichincha',
  '18': 'Tungurahua',
  '19': 'Zamora Chinchipe',
  '20': 'Galápagos',
  '21': 'Sucumbíos',
  '22': 'Orellana',
  '23': 'Santo Domingo de los Tsáchilas',
  '24': 'Santa Elena',
  '30': 'Ecuatorianos en el exterior',
};

const CEDULA_FORMAT_REGEX = /^\d{10}$/;
const RUC_FORMAT_REGEX = /^\d{13}$/;

export function getTipoIdentificacionMeta(tipo: TipoIdentificacionEc): TipoIdentificacionMeta {
  return TIPOS_IDENTIFICACION_EC.find((t) => t.value === tipo) ?? TIPOS_IDENTIFICACION_EC[0];
}

/**
 * Devuelve el nombre informativo de provincia para los 2 primeros digitos si corresponde
 * a un codigo oficial de Ecuador (ej. 05 -> Cotopaxi, 08 -> Esmeraldas), o null.
 * Nunca exige un prefijo especifico ni valida identidad oficial.
 */
export function getProvinciaEcuadorPorPrefijo(normalized: string): string | null {
  if (normalized.length < 2 || !/^\d{2}/.test(normalized)) {
    return null;
  }
  return PROVINCIAS_ECUADOR[normalized.slice(0, 2)] ?? null;
}

/**
 * Normaliza la entrada manteniendo siempre string (preserva ceros iniciales)
 * sin forzar prefijos provinciales ni bloquear codigos alfanumericos historicos.
 */
export function normalizeIdentificacionInput(raw: string): string {
  return normalizeIdentificacion(raw);
}

/**
 * Determina si la entrada es elegible para consultar coincidencia exacta en backend.
 * Mantiene compatibilidad total con clientes historicos (ej. DEMOCLI001, DEMOPOS02)
 * independientemente del tipo seleccionado en el formulario.
 */
export function canLookupIdentificacionInBackend(raw: string): boolean {
  const normalized = normalizeIdentificacionInput(raw);
  if (!normalized || normalized === CONSUMIDOR_FINAL_IDENTIFICACION) {
    return false;
  }
  return isIdentificacionFormatoValido(normalized);
}

export interface IdentificacionNewClientFormatCheck {
  valid: boolean;
  error: string | null;
  provinciaInfo: string | null;
}

/**
 * Valida el formato segun el tipo seleccionado al registrar un cliente NUEVO.
 * - CEDULA: exactamente 10 digitos numericos (conserva ceros iniciales, cualquier provincia).
 * - RUC: exactamente 13 digitos numericos (no aplica formula de cedula a todos los RUC).
 * - PASAPORTE: alfanumerico/guion de 5 a 20 caracteres compatible con backend.
 * Nota: es validacion de formato local, nunca verificacion oficial de identidad.
 */
export function validateIdentificacionFormatoNuevoCliente(
  raw: string,
  tipo: TipoIdentificacionEc
): IdentificacionNewClientFormatCheck {
  const normalized = normalizeIdentificacionInput(raw);
  if (!normalized) {
    return {
      valid: false,
      error: 'Ingresa la identificación del cliente.',
      provinciaInfo: null,
    };
  }
  if (normalized === CONSUMIDOR_FINAL_IDENTIFICACION) {
    return {
      valid: false,
      error: `La identificación ${CONSUMIDOR_FINAL_IDENTIFICACION} está reservada para Consumidor Final.`,
      provinciaInfo: null,
    };
  }

  if (tipo === 'CEDULA') {
    if (!CEDULA_FORMAT_REGEX.test(normalized)) {
      return {
        valid: false,
        error:
          'Cédula inválida: ingresa 10 dígitos numéricos (o selecciona Pasaporte para códigos alfanuméricos).',
        provinciaInfo: null,
      };
    }
    return {
      valid: true,
      error: null,
      provinciaInfo: getProvinciaEcuadorPorPrefijo(normalized),
    };
  }

  if (tipo === 'RUC') {
    if (!RUC_FORMAT_REGEX.test(normalized)) {
      return {
        valid: false,
        error: 'RUC inválido: ingresa 13 dígitos numéricos.',
        provinciaInfo: null,
      };
    }
    return {
      valid: true,
      error: null,
      provinciaInfo: getProvinciaEcuadorPorPrefijo(normalized),
    };
  }

  if (!isIdentificacionFormatoValido(normalized)) {
    return {
      valid: false,
      error: 'Pasaporte inválido: ingresa entre 5 y 20 caracteres alfanuméricos o guiones sin espacios.',
      provinciaInfo: null,
    };
  }

  return {
    valid: true,
    error: null,
    provinciaInfo: null,
  };
}

