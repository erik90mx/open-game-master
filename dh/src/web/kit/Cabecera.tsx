import { lazy, Suspense, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { AccountMenu, AppHomeButton } from '@/components/AccountMenu';
import { AppBrand } from '@/components/AppBrand';
import { CommunityIcons } from '@/components/CommunityLinks';
import { D20Mark } from '@/components/D20Mark';
import { DeletionBanner } from '@/components/DeletionBanner';
import { NotificationBell } from '@/components/NotificationBell';
import { Tooltip } from '@/components/ui/Tooltip';
import type { User } from '../../shared/types.ts';
import { cierraSesionLocal, useMe } from '../store/me.ts';
import './Cabecera.css';

const HowToPlayDialog = lazy(() =>
  import('@/components/HowToPlayDialog').then((modulo) => ({ default: modulo.HowToPlayDialog })),
);

/** La persona de DH como la espera el menú de cuenta del motor. */
export const deCuenta = (user: User) => ({
  username: user.name,
  avatar: user.avatar ? { url: user.avatar } : null,
  isAdmin: user.isAdmin,
  deletionDueAt: user.deletionDueAt,
});

/** El travesaño: la cabecera de Open Game Master, igual en todas las pantallas. */
export function Cabecera() {
  const me = useMe();
  const [ayudaAbierta, setAyudaAbierta] = useState(false);
  const [ayudaVista, setAyudaVista] = useState(false);
  const sabe = me !== undefined;

  const abrirAyuda = (): void => {
    setAyudaVista(true);
    setAyudaAbierta(true);
  };

  return (
    <>
      <header className="motor cabecera">
        <AppBrand className="cabecera__marca">
          <D20Mark className="cabecera__d20" />
          <span className="cabecera__nombre">Open Game Master</span>
        </AppBrand>
        {sabe ? (
          <div className="cabecera__cuenta">
            {me ? (
              <>
                <div className="cabecera__comunidad">
                  <CommunityIcons />
                </div>
                <AppHomeButton />
                <div className="cabecera__campana">
                  <NotificationBell />
                </div>
              </>
            ) : null}
            <Tooltip content="Qué es esta aplicación y cómo funciona una mesa" side="bottom">
              <button
                type="button"
                className="cabecera__jugar"
                aria-label="Cómo jugar"
                onClick={abrirAyuda}
              >
                <ScrollText size={20} strokeWidth={1.75} aria-hidden="true" />
                <span className="cabecera__jugar-texto">Cómo jugar</span>
              </button>
            </Tooltip>
            {me ? (
              <>
                <span className="cabecera__cuenta-nombre" aria-hidden="true">
                  {me.name}
                </span>
                <AccountMenu user={deCuenta(me)} onLogout={cierraSesionLocal} />
              </>
            ) : null}
          </div>
        ) : null}
      </header>
      {me?.deletionDueAt ? (
        <div className="motor cabecera__aviso">
          <DeletionBanner dueAt={me.deletionDueAt} />
        </div>
      ) : null}
      {ayudaVista ? (
        <Suspense fallback={null}>
          <HowToPlayDialog open={ayudaAbierta} onOpenChange={setAyudaAbierta} />
        </Suspense>
      ) : null}
    </>
  );
}
