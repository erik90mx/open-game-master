import type { Context } from 'hono';
import type { ZodType } from 'zod';
import { ZodError } from 'zod';

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function issueMessage(issue: { code?: string; path?: PropertyKey[]; message?: string }): string {
  const field = (issue.path ?? []).map(String).filter(Boolean).join('.');
  const where = field ? `El campo "${field}"` : 'La petición';
  if (issue.message && /[áéíóúñ¿¡]/i.test(issue.message)) {
    return field ? `${where}: ${issue.message}` : issue.message;
  }
  switch (issue.code) {
    case 'invalid_type':
      return `${where} falta o tiene un tipo inválido.`;
    case 'too_big':
      return `${where} es demasiado largo.`;
    case 'too_small':
      return `${where} es demasiado corto.`;
    case 'invalid_format':
    case 'invalid_value':
      return `${where} tiene un formato inválido.`;
    default:
      return issue.message && /[áéíóúñ¿¡]/i.test(issue.message)
        ? `${where}: ${issue.message}`
        : `${where} no es válido.`;
  }
}

export function zodErrorMessage(error: ZodError): string {
  const first = error.issues[0];
  return first ? issueMessage(first) : 'La petición no es válida.';
}

export async function readJson<T>(c: Context, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new HttpError(400, 'El cuerpo de la petición no es JSON válido.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, zodErrorMessage(parsed.error));
  return parsed.data;
}
