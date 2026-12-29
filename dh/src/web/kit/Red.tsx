import { Component } from 'react';
import type { ReactNode } from 'react';
import { Boton } from './Boton.tsx';
import { go } from '../router.ts';
import './Red.css';

export interface RedProps {
  children: ReactNode;
  tipo?: 'pagina' | 'zona' | 'mensaje';
  resetKeys?: readonly unknown[];
}

interface EstadoRed {
  error: Error | null;
  resetKeys?: readonly unknown[];
}

function cambiaronClaves(
  anteriores: readonly unknown[] | undefined,
  siguientes: readonly unknown[] | undefined,
): boolean {
  if (!anteriores || !siguientes) return anteriores !== siguientes;
  if (anteriores.length !== siguientes.length) return true;
  return anteriores.some((valor, indice) => !Object.is(valor, siguientes[indice]));
}

/** Límite de errores de React: un fallo se queda en su zona y el resto sigue vivo. */
export class Red extends Component<RedProps, EstadoRed> {
  state: EstadoRed = { error: null };

  static getDerivedStateFromError(error: Error): Partial<EstadoRed> {
    return { error };
  }

  static getDerivedStateFromProps(props: RedProps, state: EstadoRed): Partial<EstadoRed> | null {
    if (!state.error) {
      if (state.resetKeys === undefined || cambiaronClaves(state.resetKeys, props.resetKeys)) {
        return { resetKeys: props.resetKeys };
      }
      return null;
    }
    if (cambiaronClaves(state.resetKeys, props.resetKeys)) {
      return { error: null, resetKeys: props.resetKeys };
    }
    return null;
  }

  private recargar = (): void => {
    if (typeof window !== 'undefined' && window.location && typeof window.location.reload === 'function') {
      window.location.reload();
      return;
    }
    this.setState({ error: null });
  };

  private irAlInicio = (): void => {
    this.setState({ error: null });
    go('/');
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const tipo = this.props.tipo ?? 'pagina';
    if (tipo === 'mensaje') {
      return (
        <p role="status" className="red__mensaje">
          No se pudo mostrar este momento.
        </p>
      );
    }
    return (
      <section role="alert" className={`red${tipo === 'zona' ? ' red--zona' : ''}`}>
        <p className="red__texto">Algo falló en esta pantalla.</p>
        <div className="red__acciones">
          <Boton variante="secundario" onClick={this.recargar}>
            Recargar
          </Boton>
          <Boton variante="discreto" onClick={this.irAlInicio}>
            Ir al inicio
          </Boton>
        </div>
      </section>
    );
  }
}

export default Red;
