import type { ReactNode } from 'react';
import AuthForm from '@/app/AuthForm';
import { ChangePasswordForm } from '@/app/ChangePasswordForm';
import { NOMBRE_JUEGO } from '../../shared/ruta.ts';
import { BosquePintado } from '../kit/BosquePintado.tsx';
import { refrescaMe } from '../store/me.ts';
import './Entrar.css';

function EntrarPagina({ children }: { children: ReactNode }) {
  return (
    <div className="entrar">
      <BosquePintado variante="alto" />
      <header className="entrar__cabecera">
        <h1 tabIndex={-1}>{NOMBRE_JUEGO}</h1>
      </header>
      <section className="entrar__panel motor">{children}</section>
    </div>
  );
}

export function CambiarPassword() {
  return (
    <EntrarPagina>
      <h2 className="entrar__titulo">Elige una contraseña nueva</h2>
      <p className="entrar__frase">
        Un administrador restableció tu contraseña. Escribe la temporal que te dieron y elige una nueva.
      </p>
      <ChangePasswordForm
        submitLabel="Establecer contraseña nueva"
        onChanged={() => void refrescaMe()}
      />
    </EntrarPagina>
  );
}

export default function Entrar() {
  return (
    <EntrarPagina>
      <p className="entrar__frase">Es la misma cuenta que en 5e.</p>
      <AuthForm onAuthed={() => void refrescaMe()} />
    </EntrarPagina>
  );
}
