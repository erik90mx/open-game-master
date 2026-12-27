#!/usr/bin/env python3
"""Copia las voces españolas del catálogo y escribe VOCES.md."""

import argparse
import json
import os
import re
import shutil
import sys
import tempfile
import unicodedata

NOMBRE_VALIDO = re.compile(r"e[fm]_[a-z0-9]+")
EXTENSION = ".safetensors"


def falla(mensaje):
    print(f"error: {mensaje}", file=sys.stderr)
    raise SystemExit(1)


def sin_acentos(texto):
    return "".join(
        letra
        for letra in unicodedata.normalize("NFKD", texto)
        if not unicodedata.combining(letra)
    )


def nombre_destino(nombre, genero):
    base = re.sub(r"[^a-z0-9]", "", sin_acentos(nombre).lower())
    if not base:
        falla(f"el nombre {nombre!r} queda vacío al limpiarlo")
    prefijo = {"female": "ef", "male": "em"}.get(genero)
    if prefijo is None:
        falla(f"género desconocido {genero!r} en la voz {nombre!r}")
    return prefijo + "_" + base + EXTENSION


def leer_catalogo(carpeta):
    if not os.path.isdir(carpeta):
        falla(f"no existe la carpeta del catálogo: {carpeta}")
    listado = os.path.join(carpeta, "voices.jsonl")
    if not os.path.isfile(listado):
        falla(f"no existe {listado}")

    voces = []
    with open(listado, encoding="utf-8") as archivo:
        for numero, linea in enumerate(archivo, 1):
            if not linea.strip():
                continue
            try:
                datos = json.loads(linea)
            except json.JSONDecodeError as error:
                falla(f"{listado}:{numero}: JSON inválido: {error}")
            if not isinstance(datos, dict):
                falla(f"{listado}:{numero}: se esperaba un objeto JSON")
            if datos.get("language") != "es":
                continue
            for campo in ("filename", "name", "locale", "gender"):
                if not datos.get(campo):
                    falla(f"{listado}:{numero}: falta {campo}")
            if datos["gender"] not in ("female", "male"):
                falla(f"{listado}:{numero}: género inválido {datos['gender']!r}")
            origen = os.path.join(carpeta, datos["filename"])
            if not os.path.isfile(origen):
                falla(f"falta el archivo de la voz {datos['name']!r}: {origen}")
            voces.append(
                {
                    "origen": origen,
                    "destino": nombre_destino(datos["name"], datos["gender"]),
                    "locale": datos["locale"],
                    "descripcion": datos.get("description", ""),
                    "etiqueta": f"catálogo «{datos['name']}»",
                }
            )
    return voces


def leer_voz(texto):
    if "=" not in texto:
        falla(f"--voz espera nombre=archivo, no {texto!r}")
    nombre, archivo = texto.split("=", 1)
    if not NOMBRE_VALIDO.fullmatch(nombre):
        falla(
            f"nombre inválido {nombre!r}: debe cumplir ^e[fm]_[a-z0-9]+$ "
            "(por ejemplo em_propia)"
        )
    archivo = os.path.expanduser(archivo)
    if not os.path.isfile(archivo):
        falla(f"falta el archivo de la voz {nombre!r}: {archivo}")
    return {
        "origen": archivo,
        "destino": nombre + EXTENSION,
        "locale": "propia",
        "descripcion": "Voz propia del usuario.",
        "etiqueta": f"voz propia {nombre!r}",
    }


def escribir_temporal(destino, volcar):
    carpeta = os.path.dirname(destino) or "."
    descriptor, temporal = tempfile.mkstemp(prefix=".prepara-", dir=carpeta)
    try:
        with os.fdopen(descriptor, "wb") as salida:
            volcar(salida)
            salida.flush()
            os.fsync(salida.fileno())
        os.chmod(temporal, 0o644)
        os.replace(temporal, destino)
    except BaseException:
        try:
            os.unlink(temporal)
        except FileNotFoundError:
            pass
        raise


def copiar(origen, destino):
    def volcar(salida):
        with open(origen, "rb") as entrada:
            shutil.copyfileobj(entrada, salida)

    escribir_temporal(destino, volcar)


def escribir_voces(destino, voces):
    filas = []
    for voz in sorted(voces, key=lambda v: v["destino"]):
        nombre = voz["destino"][: -len(EXTENSION)]
        locale = voz["locale"].replace("|", r"\|")
        descripcion = " ".join(voz["descripcion"].split()).replace("|", r"\|")
        filas.append(f"| {nombre} | {locale} | {descripcion} |")

    texto = "\n".join(
        [
            "# Voces en español",
            "",
            "Generado por `prepara.py`. El nombre es el que se usa en el juego.",
            "",
            "| nombre | de dónde es | cómo suena |",
            "| --- | --- | --- |",
            *filas,
            "",
        ]
    )
    escribir_temporal(destino, lambda salida: salida.write(texto.encode("utf-8")))


def main():
    analizador = argparse.ArgumentParser(
        description="Prepara las voces españolas para el servicio de voz local."
    )
    analizador.add_argument("catalogo", help="carpeta gradium/phonon-voices")
    analizador.add_argument("destino", help="carpeta donde dejar las voces")
    analizador.add_argument(
        "--voz",
        action="append",
        default=[],
        metavar="NOMBRE=ARCHIVO",
        help="añade una voz propia (repetible)",
    )
    opciones = analizador.parse_args()

    catalogo = os.path.abspath(os.path.expanduser(opciones.catalogo))
    destino = os.path.abspath(os.path.expanduser(opciones.destino))
    voces = leer_catalogo(catalogo)
    voces.extend(leer_voz(texto) for texto in opciones.voz)

    if os.path.exists(destino) and not os.path.isdir(destino):
        falla(f"el destino no es una carpeta: {destino}")

    vistos = {}
    for voz in voces:
        anterior = vistos.get(voz["destino"])
        if anterior:
            falla(
                f"dos voces quedan con el mismo nombre {voz['destino']}: "
                f"{anterior['etiqueta']} y {voz['etiqueta']}"
            )
        vistos[voz["destino"]] = voz

    os.makedirs(destino, exist_ok=True)

    for voz in voces:
        copiar(voz["origen"], os.path.join(destino, voz["destino"]))
    escribir_voces(os.path.join(destino, "VOCES.md"), voces)

    print(f"{len(voces)} voces en {destino}")


if __name__ == "__main__":
    main()
