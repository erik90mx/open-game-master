// Resuelve a dónde va una llamada al modelo con los ajustes comunes del servidor.
import { configuredDefaultStorySettings } from '@/lib/runtime-defaults';
import { customBackendIsPaid, utilityEndpoint } from '@/lib/model-client';
import { variableComun } from '../puertos/ajustes.ts';
import { LlmError } from './llm.ts';
export type PapelDestino = 'story' | 'utility';
export interface Destino {
  proveedor: 'custom' | 'local';
  baseUrl: string;
  model: string;
  apiKey: string;
  esfuerzo: string | undefined;
  pagado: boolean;
}
export const SIN_MODELO =
  'El servidor no tiene modelo de texto. Un administrador lo elige en Panel, Modelo de texto.';
export const HARNESS_NO_USADO =
  'El servidor narra con un programa agente, que esta mesa no usa. Un administrador elige otro modelo en Panel, Modelo de texto.';
export const PAGO_SOLO_ADMINS =
  'En este servidor la IA de pago es para mesas de un administrador.';
function normalizarBase(url: string): string {
  return url.trim().replace(/\/+$/, '');
}
function esfuerzoDe(baseUrl: string, model: string): string | undefined {
  const base = variableComun('OPENAI_COMPAT_BASE_URL');
  if (!base || normalizarBase(baseUrl) !== normalizarBase(base)) return undefined;
  const familia = model.split(':')[0];
  if (!familia || familia !== variableComun('OPENAI_COMPAT_MODEL').split(':')[0]) return undefined;
  return variableComun('OGM_ESFUERZO').trim() || undefined;
}

export function destino(papel: PapelDestino): Destino {
  const ajustes = configuredDefaultStorySettings();
  const utilityModel = (ajustes.utilityModel ?? '').trim();
  const usaAuxiliar = papel === 'utility' && (utilityModel !== '' || ajustes.utilityProvider === 'local');
  const proveedorCrudo = usaAuxiliar
    ? ajustes.utilityProvider === 'local'
      ? 'local'
      : ajustes.utilityProvider
    : ajustes.textProvider;
  if (proveedorCrudo === 'none') throw new LlmError(SIN_MODELO, { retry: false });
  if (proveedorCrudo === 'harness') throw new LlmError(HARNESS_NO_USADO, { retry: false });
  if (proveedorCrudo === 'local') {
    const model = usaAuxiliar ? utilityModel || ajustes.localTextModel : ajustes.localTextModel;
    return { proveedor: 'local', baseUrl: '', model, apiKey: '', esfuerzo: undefined, pagado: false };
  }
  const baseUrl = usaAuxiliar ? utilityEndpoint(ajustes).baseUrl : ajustes.customBaseUrl;
  const model = usaAuxiliar ? utilityModel : ajustes.customModel;
  return {
    proveedor: 'custom',
    baseUrl,
    model,
    apiKey: '',
    esfuerzo: esfuerzoDe(baseUrl, model),
    pagado: customBackendIsPaid(baseUrl, ''),
  };
}
