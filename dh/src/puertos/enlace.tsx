// Sustituto de next/link: lo que existe en DH cambia de pantalla aquí mismo; lo demás es un enlace normal.
import { Enlace, type EnlaceProps } from '../web/router.ts';
import { aDh } from './rutas.ts';

type Props = Omit<EnlaceProps, 'to'> & { href: string; prefetch?: boolean; scroll?: boolean };

export default function Link({ href, replace, prefetch: _prefetch, scroll: _scroll, ...props }: Props) {
  const ruta = aDh(href);
  return ruta === null ? <a href={href} {...props} /> : <Enlace to={ruta} replace={replace} {...props} />;
}
