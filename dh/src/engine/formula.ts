// idiomas: no en este archivo
import type { Formula, RolledDie } from '../shared/types.ts';
import { RuleError } from './error.ts';

export type Vars = Record<string, number>;

export interface Rng {
  die(sides: number): number;
}

export function fixedRng(values: number[]): Rng {
  let index = 0;
  return {
    die(_sides: number): number {
      if (index >= values.length) throw new RuleError('El generador fijo se quedó sin valores');
      return values[index++]!;
    },
  };
}

export function webRng(): Rng {
  const buffer = new Uint32Array(1);
  const span = 0x1_0000_0000;
  return {
    die(sides: number): number {
      if (!Number.isInteger(sides) || sides < 1 || sides > span) {
        throw new RuleError('Un dado debe tener al menos una cara');
      }
      if (sides === 1) return 1;
      const limit = Math.floor(span / sides) * sides;
      let value = 0;
      do {
        globalThis.crypto.getRandomValues(buffer);
        value = buffer[0]!;
      } while (value >= limit);
      return (value % sides) + 1;
    },
  };
}

type Token =
  | { kind: 'num'; value: number; text: string }
  | { kind: 'var'; name: string }
  | { kind: 'ident'; text: string }
  | { kind: 'op'; text: '+' | '-' | '*' | '/' }
  | { kind: 'lp' }
  | { kind: 'rp' }
  | { kind: 'comma' };

interface Keep {
  mode: 'kh' | 'kl';
  n: number;
}

type Node =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: '+' | '-'; arg: Node }
  | { kind: 'binary'; op: '+' | '-' | '*' | '/'; left: Node; right: Node }
  | { kind: 'dice'; count: Node; sides: Node; keep?: Keep }
  | { kind: 'call'; name: 'max' | 'min'; args: [Node, Node] };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '@') {
      i++;
      let name = '';
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i]!)) {
        name += source[i]!;
        i++;
      }
      if (!name) throw new RuleError('Falta el nombre de la variable en la fórmula');
      tokens.push({ kind: 'var', name });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      const start = i;
      while (i < source.length && /[0-9]/.test(source[i]!)) i++;
      if (source[i] === '.') {
        i++;
        while (i < source.length && /[0-9]/.test(source[i]!)) i++;
      }
      const text = source.slice(start, i);
      const value = Number(text);
      if (!Number.isFinite(value)) throw new RuleError(`Número inválido en la fórmula: ${text}`);
      tokens.push({ kind: 'num', value, text });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < source.length && /[A-Za-z_]/.test(source[i]!)) i++;
      tokens.push({ kind: 'ident', text: source.slice(start, i).toLowerCase() });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ kind: 'op', text: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lp' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rp' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i++;
      continue;
    }
    throw new RuleError(`Carácter inesperado en la fórmula: ${ch}`);
  }
  return tokens;
}

function parseFormula(source: string): Node {
  const tokens = tokenize(source);
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const take = (): Token | undefined => tokens[pos++];

  function expect(kind: Token['kind']): Token {
    const token = take();
    if (!token || token.kind !== kind) throw new RuleError('La fórmula está incompleta');
    return token;
  }

  function parseAdd(): Node {
    let node = parseMul();
    for (;;) {
      const token = peek();
      if (token && token.kind === 'op' && (token.text === '+' || token.text === '-')) {
        pos++;
        node = { kind: 'binary', op: token.text, left: node, right: parseMul() };
      } else {
        break;
      }
    }
    return node;
  }

  function parseMul(): Node {
    let node = parseUnary();
    for (;;) {
      const token = peek();
      if (token && token.kind === 'op' && (token.text === '*' || token.text === '/')) {
        pos++;
        node = { kind: 'binary', op: token.text, left: node, right: parseUnary() };
      } else {
        break;
      }
    }
    return node;
  }

  function parseUnary(): Node {
    const token = peek();
    if (token && token.kind === 'op' && (token.text === '+' || token.text === '-')) {
      pos++;
      return { kind: 'unary', op: token.text, arg: parseUnary() };
    }
    return parseDice();
  }

  function parseSides(): Node {
    const token = peek();
    if (!token) throw new RuleError('Faltan las caras del dado');
    if (token.kind === 'num') {
      pos++;
      return { kind: 'num', value: token.value };
    }
    if (token.kind === 'var') {
      pos++;
      return { kind: 'var', name: token.name };
    }
    if (token.kind === 'lp') {
      pos++;
      const node = parseAdd();
      expect('rp');
      return node;
    }
    throw new RuleError('Caras de dado inválidas');
  }

  function parsePrimary(): Node {
    const token = peek();
    if (!token) throw new RuleError('La fórmula está incompleta');
    if (token.kind === 'num') {
      pos++;
      return { kind: 'num', value: token.value };
    }
    if (token.kind === 'var') {
      pos++;
      return { kind: 'var', name: token.name };
    }
    if (token.kind === 'lp') {
      pos++;
      const node = parseAdd();
      expect('rp');
      return node;
    }
    if (token.kind === 'ident' && (token.text === 'max' || token.text === 'min')) {
      pos++;
      expect('lp');
      const first = parseAdd();
      expect('comma');
      const second = parseAdd();
      expect('rp');
      return { kind: 'call', name: token.text, args: [first, second] };
    }
    throw new RuleError(`Texto inesperado en la fórmula: ${token.kind}`);
  }

  function parseDice(): Node {
    const token = peek();
    let node: Node;
    if (token && token.kind === 'ident' && token.text === 'd') {
      pos++;
      node = { kind: 'dice', count: { kind: 'num', value: 1 }, sides: parseSides() };
    } else {
      node = parsePrimary();
      const marker = peek();
      if (marker && marker.kind === 'ident' && marker.text === 'd') {
        pos++;
        node = { kind: 'dice', count: node, sides: parseSides() };
      }
    }
    if (node.kind === 'dice') {
      const suffix = peek();
      if (suffix && suffix.kind === 'ident' && (suffix.text === 'kh' || suffix.text === 'kl')) {
        pos++;
        const amount = peek();
        if (!amount || amount.kind !== 'num') throw new RuleError(`Falta la cantidad en ${suffix.text}`);
        pos++;
        const n = Math.trunc(amount.value);
        if (!Number.isFinite(n) || n < 1) throw new RuleError('kh/kl necesita al menos un dado');
        node = { ...node, keep: { mode: suffix.text, n } };
      }
    }
    return node;
  }

  const ast = parseAdd();
  if (pos < tokens.length) {
    const token = tokens[pos]!;
    throw new RuleError(`Sobra texto en la fórmula: ${token.kind}`);
  }
  return ast;
}

function resolveVar(name: string, vars: Vars): number {
  if (!Object.prototype.hasOwnProperty.call(vars, name)) {
    throw new RuleError(`Variable desconocida: @${name}`);
  }
  const value = vars[name];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RuleError(`Valor inválido para @${name}`);
  }
  return value;
}

function applyBinary(op: '+' | '-' | '*' | '/', left: number, right: number): number {
  switch (op) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      if (right === 0) throw new RuleError('No se puede dividir entre cero');
      return Math.ceil(left / right);
  }
}

function evalNode(node: Node, vars: Vars, diceValue: (dice: Extract<Node, { kind: 'dice' }>) => number): number {
  switch (node.kind) {
    case 'num':
      return node.value;
    case 'var':
      return resolveVar(node.name, vars);
    case 'unary': {
      const value = evalNode(node.arg, vars, diceValue);
      return node.op === '-' ? -value : value;
    }
    case 'binary':
      return applyBinary(node.op, evalNode(node.left, vars, diceValue), evalNode(node.right, vars, diceValue));
    case 'call': {
      const a = evalNode(node.args[0], vars, diceValue);
      const b = evalNode(node.args[1], vars, diceValue);
      return node.name === 'max' ? Math.max(a, b) : Math.min(a, b);
    }
    case 'dice':
      return diceValue(node);
  }
}

function resolveDice(node: Extract<Node, { kind: 'dice' }>, vars: Vars): { count: number; sides: number; keep?: Keep } {
  const noDice = (): number => {
    throw new RuleError('La fórmula contiene dados donde se esperaba un número');
  };
  const countRaw = evalNode(node.count, vars, noDice);
  const sidesRaw = evalNode(node.sides, vars, noDice);
  if (!Number.isFinite(countRaw) || !Number.isFinite(sidesRaw)) {
    throw new RuleError('Dados inválidos en la fórmula');
  }
  const sides = Math.trunc(sidesRaw);
  if (sides < 1) throw new RuleError('Un dado debe tener al menos una cara');
  const count = countRaw > 0 ? Math.trunc(countRaw) : 0;
  return { count: Math.max(0, count), sides, keep: node.keep };
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

function formatNode(node: Node, vars: Vars, parentPrecedence = 0): string {
  switch (node.kind) {
    case 'num':
      return formatNumber(node.value);
    case 'var':
      return formatNumber(resolveVar(node.name, vars));
    case 'dice': {
      const { count, sides, keep } = resolveDice(node, vars);
      if (count <= 0) return '0';
      const suffix = keep ? `${keep.mode}${keep.n}` : '';
      return `${count}d${sides}${suffix}`;
    }
    case 'unary': {
      const text = `${node.op === '-' ? '-' : '+'}${formatNode(node.arg, vars, 3)}`;
      return 3 < parentPrecedence ? `(${text})` : text;
    }
    case 'call':
      return `${node.name}(${formatNode(node.args[0], vars)}, ${formatNode(node.args[1], vars)})`;
    case 'binary': {
      const precedence = node.op === '+' || node.op === '-' ? 1 : 2;
      const left = formatNode(node.left, vars, precedence);
      const right = formatNode(
        node.right,
        vars,
        precedence + (node.op === '-' || node.op === '/' ? 1 : 0),
      );
      if (node.op === '+') {
        if (left === '0') return right;
        if (right === '0') return left;
      }
      if (node.op === '-' && right === '0') return left;
      const text = `${left} ${node.op} ${right}`;
      return precedence < parentPrecedence ? `(${text})` : text;
    }
  }
}

function parseNumberOnly(formula: Formula, vars: Vars): { ast: Node; value: number } {
  const ast = parseFormula(formula);
  const value = evalNode(ast, vars, () => {
    throw new RuleError('Se esperaba una fórmula sin dados');
  });
  return { ast, value };
}

export function evalNumber(formula: Formula, vars: Vars): number {
  return Math.ceil(parseNumberOnly(formula, vars).value);
}

export function describeFormula(formula: Formula, vars: Vars): string {
  const ast = parseFormula(formula);
  return formatNode(ast, vars);
}

export function maxDice(formula: Formula, vars: Vars): number {
  const ast = parseFormula(formula);
  const maxValue = evalNode(ast, vars, (dice) => {
    const { count, sides, keep } = resolveDice(dice, vars);
    if (count <= 0) return 0;
    const kept = keep ? Math.min(count, keep.n) : count;
    return kept * sides;
  });
  const flatValue = evalNode(ast, vars, () => 0);
  return Math.max(0, Math.ceil(maxValue - flatValue));
}

export function rollFormula(
  formula: Formula,
  vars: Vars,
  rng: Rng,
): { dice: RolledDie[]; flat: number; total: number; text: string } {
  const ast = parseFormula(formula);
  const rolled: RolledDie[] = [];
  const total = evalNode(ast, vars, (dice) => {
    const { count, sides, keep } = resolveDice(dice, vars);
    if (count <= 0) return 0;
    const values: number[] = [];
    for (let i = 0; i < count; i++) values.push(rng.die(sides));
    const keepSet = new Set<number>();
    if (keep) {
      const order = values.map((_, index) => index).sort((a, b) =>
        keep.mode === 'kh' ? values[b]! - values[a]! : values[a]! - values[b]!,
      );
      for (const index of order.slice(0, Math.min(count, keep.n))) keepSet.add(index);
    } else {
      for (let i = 0; i < count; i++) keepSet.add(i);
    }
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const value = values[i]!;
      const used = keepSet.has(i);
      if (used) {
        sum += value;
        rolled.push({ sides, value });
      } else {
        rolled.push({ sides, value, dropped: true });
      }
    }
    return sum;
  });
  const flat = Math.ceil(evalNode(ast, vars, () => 0));
  return {
    dice: rolled,
    flat,
    total: Math.ceil(total),
    text: formatNode(ast, vars),
  };
}
