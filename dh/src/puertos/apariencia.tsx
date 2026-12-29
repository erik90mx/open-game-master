// En DH no hay temas que elegir: el panel de apariencia deja solo tamaño, letra y movimiento.
export function AppearancePicker(_props: { layout?: 'grid' | 'panel' }) {
  return (
    <p className="appearance-note apariencia__frase">
      Cada juego tiene su propio tema. Esto se guarda en este aparato y vale para los dos.
    </p>
  );
}
