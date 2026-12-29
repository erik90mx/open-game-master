import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { CampaignCard } from '../../shared/types.ts';
import {
  ApiError,
  getCampaigns,
  patchCampaign,
} from '../api.ts';
import { Enlace, go } from '../router.ts';
import { GameIcon } from '@/components/ui/GameIcon';
import { MesasInicio } from './MesasInicio.tsx';
import { borrarPartida } from '../store/dejar.ts';
import { useMe } from '../store/me.ts';
import {
  Boton,
  Campo,
  BosquePintado,
  Cargando,
  Dado,
  Hoja,
  SelectorJuego,
  avisar,
} from '../kit/index.ts';
import { codigoValido, limpiarCodigo } from '../textos.ts';
import { NOMBRE_JUEGO } from '../../shared/ruta.ts';
import './Inicio.css';

function mensajeDeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudo completar la acción. Revisa tu red e inténtalo de nuevo.';
}

type GlifoInicio = 'ui-new' | 'ui-key' | 'tab-party' | 'tab-reference';

interface TablonAccionProps {
  glifo: GlifoInicio;
  children: string;
  principal?: boolean;
  to?: string;
  onClick?: () => void;
}

function TablonAccion({ glifo, children, principal = false, to, onClick }: TablonAccionProps) {
  const icono = <GameIcon icon={{ kind: 'glyph', key: glifo }} size="" className="inicio__glifo" />;
  if (to) {
    return (
      <Enlace to={to} className={`boton ${principal ? 'boton--principal' : 'boton--secundario'} inicio__accion`}>
        {icono}
        <span>{children}</span>
      </Enlace>
    );
  }
  return (
    <Boton
      variante={principal ? 'principal' : 'secundario'}
      icono={icono}
      className="inicio__accion"
      onClick={onClick}
    >
      {children}
    </Boton>
  );
}

function TablonesInicio({ vacio = false, onUnirme, canCreate }: { vacio?: boolean; onUnirme: () => void; canCreate: boolean }) {
  return (
    <section className="inicio__acciones" aria-label="Acciones">
      {canCreate && (
        <TablonAccion to="/nueva" glifo="ui-new" principal={vacio}>
          {vacio ? 'Crear mi primera partida' : 'Nueva partida'}
        </TablonAccion>
      )}
      <TablonAccion glifo="ui-key" onClick={onUnirme} principal={vacio && !canCreate}>
        Unirme con un código
      </TablonAccion>
      <TablonAccion to="/personajes" glifo="tab-party">
        Mis personajes
      </TablonAccion>
      <TablonAccion to="/reglas" glifo="tab-reference">
        Libro de reglas
      </TablonAccion>
    </section>
  );
}

export default function Inicio() {
  const me = useMe();
  const canCreate = me?.canCreate !== false;
  const [campaigns, setCampaigns] = useState<CampaignCard[] | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [unirmeAbierto, setUnirmeAbierto] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [errorCodigo, setErrorCodigo] = useState<string | undefined>(undefined);

  const [renombrando, setRenombrando] = useState<CampaignCard | null>(null);
  const [tituloNuevo, setTituloNuevo] = useState('');
  const [errorTitulo, setErrorTitulo] = useState<string | undefined>(undefined);
  const [guardandoTitulo, setGuardandoTitulo] = useState(false);

  const [borrandoId, setBorrandoId] = useState<string | null>(null);
  const borrandoRef = useRef(false);

  useEffect(() => {
    let vivo = true;
    getCampaigns()
      .then((lista) => {
        if (vivo) setCampaigns(lista);
      })
      .catch((error: unknown) => {
        if (vivo) setErrorCarga(mensajeDeError(error));
      });
    return () => {
      vivo = false;
    };
  }, [recarga]);

  const abrirUnirme = (): void => {
    setCodigo('');
    setErrorCodigo(undefined);
    setUnirmeAbierto(true);
  };

  const enviarUnirme = (evento: FormEvent<HTMLFormElement>): void => {
    evento.preventDefault();
    const limpio = limpiarCodigo(codigo);
    if (!codigoValido(limpio)) {
      setErrorCodigo('El código tiene 6 letras, sin números ni espacios.');
      return;
    }
    setUnirmeAbierto(false);
    go(`/unirme/${limpio}`);
  };

  const abrirRenombrar = (card: CampaignCard): void => {
    setRenombrando(card);
    setTituloNuevo(card.title);
    setErrorTitulo(undefined);
  };

  const guardarTitulo = async (evento: FormEvent<HTMLFormElement>): Promise<void> => {
    evento.preventDefault();
    if (!renombrando || guardandoTitulo) return;
    const limpio = tituloNuevo.trim();
    if (!limpio) {
      setErrorTitulo('Escribe un título para la partida.');
      return;
    }
    setGuardandoTitulo(true);
    try {
      const vista = await patchCampaign(renombrando.id, { title: limpio });
      setCampaigns((previos) =>
        previos ? previos.map((card) => (card.id === renombrando.id ? { ...card, title: vista.title } : card)) : previos,
      );
      avisar('Título cambiado.', { tono: 'exito' });
      setRenombrando(null);
    } catch (error) {
      setErrorTitulo(mensajeDeError(error));
    } finally {
      setGuardandoTitulo(false);
    }
  };

  const borrar = async (card: CampaignCard): Promise<void> => {
    if (borrandoId || borrandoRef.current) return;
    borrandoRef.current = true;
    try {
      const hecho = await borrarPartida(
        { id: card.id, title: card.title, status: card.status },
        () => setBorrandoId(card.id),
      );
      if (!hecho) return;
      setCampaigns((previos) => (previos ? previos.filter((item) => item.id !== card.id) : previos));
    } finally {
      borrandoRef.current = false;
      setBorrandoId(null);
    }
  };

  return (
    <div className="inicio">
      <BosquePintado variante="alto" />
      <div className="inicio__arriba">
        <SelectorJuego className="inicio__selector" />
      </div>
      <header className="inicio__nombre">
        <h1 tabIndex={-1}>{NOMBRE_JUEGO}</h1>
      </header>

      {errorCarga && campaigns === null ? (
        <section className="inicio__estado" role="alert">
          <p>{errorCarga}</p>
          <Boton
            variante="secundario"
            onClick={() => {
              setErrorCarga(null);
              setRecarga((valor) => valor + 1);
            }}
          >
            Reintentar
          </Boton>
        </section>
      ) : campaigns === null ? (
        <Cargando texto="Cargando tus partidas…" />
      ) : campaigns.length === 0 ? (
        <>
          <section className="inicio__vacio" aria-labelledby="inicio-vacio-titulo">
            <div className="inicio__dados" aria-hidden="true">
              <Dado tono="esperanza" valor={null} tam={96} />
              <Dado tono="miedo" valor={null} tam={96} />
            </div>
            <h2 id="inicio-vacio-titulo" className="inicio__vacio-titulo">
              Todavía no hay partidas
            </h2>
            <p className="inicio__vacio-texto">
              Tira un dado de Esperanza y otro de Miedo. Tú cuentas qué haces y el DJ responde.
            </p>
          </section>
          <TablonesInicio vacio onUnirme={abrirUnirme} canCreate={canCreate} />
        </>
      ) : (
        <>
          <MesasInicio
            cards={campaigns}
            userId={me?.id ?? ''}
            canCreate={canCreate}
            deletingId={borrandoId}
            onRename={abrirRenombrar}
            onDelete={borrar}
          />
          <TablonesInicio onUnirme={abrirUnirme} canCreate={canCreate} />
        </>
      )}

      <Hoja
        abierto={unirmeAbierto}
        onCerrar={() => setUnirmeAbierto(false)}
        titulo="Unirme con un código"
        pie={
          <div className="inicio__hoja-pie">
            <Boton
              variante="principal"
              type="submit"
              form="inicio-form-unirme"
              disabled={!codigoValido(codigo)}
            >
              Unirme
            </Boton>
            <Boton variante="discreto" onClick={() => setUnirmeAbierto(false)}>
              Cancelar
            </Boton>
          </div>
        }
      >
        <form id="inicio-form-unirme" className="inicio__formulario" onSubmit={enviarUnirme} noValidate>
          <Campo
            id="inicio-codigo"
            etiqueta="Código para invitar"
            ayuda="Son 6 letras, sin números. No importan las mayúsculas: las ponemos por ti."
            valor={codigo}
            onChange={(evento) => {
              setCodigo(limpiarCodigo(evento.target.value));
              setErrorCodigo(undefined);
            }}
            error={errorCodigo}
            maxLength={6}
            placeholder="ABCDEF"
            autoComplete="off"
          />
        </form>
      </Hoja>

      <Hoja
        abierto={renombrando !== null}
        onCerrar={() => {
          if (!guardandoTitulo) setRenombrando(null);
        }}
        titulo="Cambiar título"
        pie={
          <div className="inicio__hoja-pie">
            <Boton
              variante="principal"
              type="submit"
              form="inicio-form-titulo"
              busy={guardandoTitulo ? 'Guardando…' : false}
            >
              Guardar
            </Boton>
            <Boton variante="discreto" onClick={() => setRenombrando(null)} disabled={guardandoTitulo}>
              Cancelar
            </Boton>
          </div>
        }
      >
        {renombrando ? (
          <form id="inicio-form-titulo" className="inicio__formulario" onSubmit={guardarTitulo} noValidate>
            <Campo
              id="inicio-titulo"
              etiqueta="Título de la partida"
              valor={tituloNuevo}
              onChange={(evento) => {
                setTituloNuevo(evento.target.value);
                setErrorTitulo(undefined);
              }}
              error={errorTitulo}
              maxLength={60}
              contador
              required
            />
          </form>
        ) : null}
      </Hoja>

    </div>
  );
}
