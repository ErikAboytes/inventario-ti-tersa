"""Etapa 4 · Migración del Excel (docs/03-analisis-y-migracion-de-datos.md).

Lee los dos Excel en modo solo lectura, aplica los mapeos de `mapeos/*.csv` y genera en `salida/`:

- equipos.csv, colaboradores.csv, asignaciones.csv: lo que se cargará, para revisarlo en Excel;
- incidencias.csv: cada caso que requiere una decisión humana, con su motivo;
- resumen.md: conteos para la conciliación;
- carga.sql: la carga completa en una sola transacción (se ejecuta con `supabase db query`).

La columna LogMeIn (usuarios y contraseñas en texto plano) nunca se lee, y las credenciales que se colaron en
otras columnas («u:admin p:…», «admin, tersa…») se quitan al leer cada celda.
`salida/` está en .gitignore: contiene datos personales.

Desde la v4 el consolidado trae, además de sus 12 columnas, especificaciones (medidas por LogMeIn o tomadas de la
Descripción), el modelo exacto según LogMeIn y la ciudad y estado de cada equipo. Si faltan (v2), se omiten.

Uso:
    python scripts/migracion/extraer.py [--consolidado RUTA] [--original RUTA] [--unificar CSV] [--personal XLSX...]
                                        [--generar-mapeos]
"""

from __future__ import annotations

import argparse
import collections
import csv
import datetime as dt
import difflib
import json
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import openpyxl

AQUI = Path(__file__).resolve().parent
MAPEOS = AQUI / "mapeos"
SALIDA = AQUI / "salida"

RECURSOS = Path.home() / "OneDrive/Documentos/ITT/Residencia/Recursos"
CONSOLIDADO = RECURSOS / "Inventario_consolidado_HP_TERSA_v4.xlsx"
ORIGINAL = Path.home() / "OneDrive/Desktop/Docs/INVENTARIO TERSA ACTUALIZADO 20-07-26.xlsx"
# Fuentes con nombres de personas: viven junto a los Excel, nunca en el repo (docs/03 §1.3).
UNIFICAR = RECURSOS / "colaboradores_unificar.csv"
# Listas de personal de RH: la primera manda cuando un número de empleado está en varias (la más reciente primero).
PERSONAL = [r for r in [RECURSOS / "Personal.csv"] if r.exists()] + sorted(RECURSOS.glob("PERSONAL *.xlsx"))

HOY = dt.date.today().isoformat()


# ── Texto ─────────────────────────────────────────────────────────────────────────────────────────


def limpio(valor) -> str:
    """Texto sin espacios sobrantes; None y celdas vacías → ''."""
    if valor is None:
        return ""
    return re.sub(r"\s+", " ", str(valor)).strip()


def clave(valor) -> str:
    """Igual que normalizar_texto() de la BD, pero en mayúsculas: «Martín  Muñoz» → «MARTIN MUNOZ»."""
    sin_acentos = unicodedata.normalize("NFD", limpio(valor))
    sin_acentos = "".join(c for c in sin_acentos if unicodedata.category(c) != "Mn")
    return sin_acentos.upper()


MINUSCULAS = {"de", "del", "la", "las", "los", "y", "e", "da", "van", "von"}


def nombre_propio(valor: str) -> str:
    """«JOSE CARLOS LOPEZ» → «Jose Carlos Lopez»; conserva acentos y ñ del original."""
    def mayuscula(s: str) -> str:
        # «(violeta» → «(Violeta»: la primera letra, aunque no sea el primer carácter.
        return re.sub(r"[^\W\d_]", lambda m: m.group(0).upper(), s, count=1)

    palabras = limpio(valor).lower().split(" ")
    return " ".join(
        p if (i and p in MINUSCULAS) else "-".join(mayuscula(s) for s in p.split("-"))
        for i, p in enumerate(palabras)
    )


def acentos(n: str) -> int:
    return sum(1 for c in n if ord(c) > 127)


# Credenciales de LogMeIn copiadas por error en Usuario, Puesto, Comentarios o Ubicación:
# «… u:admin p:xxxx», «… U:admin P:xxxx», «… admin, tersaNNN», «… admin,TersaNN».
CREDENCIAL = re.compile(r"\s*,?\s*(?:\b[uU]\s?:\s?\S+(?:\s+[pP]\s?:\s?\S+)?|\b[pP]\s?:\s?\S+|\badmin\s*,\s*\S+)")
credenciales_quitadas = 0


def sin_credenciales(valor):
    """Quita usuario y contraseña de un texto; deja el resto («RENAULT-Garantías Ensenada»)."""
    global credenciales_quitadas
    if not isinstance(valor, str):
        return valor
    sin, cuantas = CREDENCIAL.subn("", valor)
    if not cuantas:
        return valor  # el resto de las celdas no se toca (las descripciones son llave de mapeos/modelos.csv)
    credenciales_quitadas += 1
    return sin.strip(" ,")


# ── Lectura de Excel ──────────────────────────────────────────────────────────────────────────────


def hoja_como_dicts(ws) -> list[dict]:
    """Filas de una hoja como dicts con encabezados normalizados (clave()). Omite filas vacías."""
    filas = ws.iter_rows(values_only=True)
    encabezados = [clave(c) for c in next(filas)]
    resultado = []
    for n, fila in enumerate(filas, start=2):
        if not any(limpio(c) for c in fila):
            continue
        d = {e: sin_credenciales(v) for e, v in zip(encabezados, fila) if e and e != "LOGMEIN"}
        d["_fila"] = n
        resultado.append(d)
    return resultado


def leer_csv(nombre: str) -> list[dict]:
    ruta = MAPEOS / nombre
    if not ruta.exists():
        return []
    with ruta.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def escribir_csv(ruta: Path, filas: list[dict], columnas: list[str]):
    ruta.parent.mkdir(parents=True, exist_ok=True)
    # BOM: Excel abre los acentos bien.
    with ruta.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=columnas, extrasaction="ignore")
        w.writeheader()
        w.writerows(filas)


# ── Reglas de los mapeos (sugerencias para --generar-mapeos) ──────────────────────────────────────

PALABRAS_ACENTUADAS = {
    "CULIACAN": "Culiacán", "MAZATLAN": "Mazatlán", "OBREGON": "Obregón", "PERIFERICO": "Periférico",
    "TORREON": "Torreón", "LAZARO": "Lázaro", "CARDENAS": "Cárdenas", "CONSTITUCION": "Constitución",
    "JUAREZ": "Juárez", "BENITEZ": "Benítez", "LOPEZ": "López", "CUAUHTEMOC": "Cuauhtémoc",
    "RIO": "Río", "QUINTIN": "Quintín", "VIA": "Vía", "RAPIDA": "Rápida", "MEXICO": "México",
    "ALMACEN": "Almacén", "RECEPCION": "Recepción", "GARANTIAS": "Garantías", "LEON": "León",
    "JOSE": "José", "SJC": "SJC", "MRT": "MRT", "CEDIS": "CEDIS", "GDL": "GDL", "MXL": "MXL",
    "JAC": "JAC", "CGE": "CGE", "TJ": "TJ", "BIBB": "Bibb", "CAJON": "Cajón", "CARTON": "Cartón",
    "FUNDACION": "Fundación", "RECOLECCION": "Recolección", "DFAC": "DFAC", "PLNA": "PLNA",
}
# En nombres de lugar los artículos forman parte del nombre («La Mesa», «Los Cabos»).
MINUSCULAS_LUGAR = {"de", "del", "y"}


def titulo_lugar(texto: str) -> str:
    palabras = clave(texto).split(" ")
    return " ".join(
        PALABRAS_ACENTUADAS.get(p, p.lower() if (i and p.lower() in MINUSCULAS_LUGAR) else p.capitalize())
        for i, p in enumerate(palabras)
        if p
    )


def sugerir_ubicacion(original: str) -> dict:
    """Regla inicial de docs/03 §4. El resultado se revisa a mano en mapeos/ubicaciones.csv."""
    k = clave(original)
    sin = {"ubicacion": "", "tipo": "", "detalle": ""}
    if not k or k in {"NO LOCALIZADO", "PENDIENTE ENCONTRAR"} or k.startswith(("DONATIVO", "AGENCIA CGE")):
        return sin
    m = re.match(r"^(STOCK SIST(?:EMAS|\.)?|OFICINA SISTEMAS|SISTEMAS)\s*(.*)$", k)
    if m:
        detalle = m.group(2).strip(" .")
        detalle = re.sub(r"\bPRACT(ICANTE|IC|)\.?$", "PRACTICANTE", detalle)
        if m.group(1) == "OFICINA SISTEMAS":
            detalle = "OFICINA"
        return {"ubicacion": "Almacén Sistemas", "tipo": "almacen", "detalle": titulo_lugar(detalle) if detalle else ""}
    m = re.match(r"^INV\. (.+?) (CAJA\d+)$", k)
    if m:
        return {"ubicacion": f"Almacén {titulo_lugar(m.group(1))}", "tipo": "almacen", "detalle": m.group(2)}
    if k.startswith("INV. "):
        return {"ubicacion": f"Almacén {titulo_lugar(k[5:])}", "tipo": "almacen", "detalle": ""}
    if k in {"CORPORATIVO VIA RAPIDA", "CORPORATIVO", "TERSA CORPORATIVO"}:
        return {"ubicacion": "Corporativo Vía Rápida", "tipo": "corporativo", "detalle": ""}
    # «TERSA PERIFERICO-EN RESG.» → Tersa Periférico, detalle «En resguardo».
    detalle = ""
    m = re.match(r"^(.*?)\s*-\s*(EN RES.*|RESG\.?)$", k)
    if m:
        k, detalle = m.group(1), "En resguardo"
    if k == "TERSA":
        return sin  # sin sucursal; el texto original queda en la nota de importación
    k = re.sub(r"^TERSA24-\s*", "TERSA ", k)
    k = re.sub(r"^TERSA?\s*-?\s*(?=[A-Z])", "TERSA ", k)  # TERSATEPIC, TERS ABASOLO, TERSA-MOCHIS
    k = re.sub(r"^RENAUL\b", "RENAULT", k)
    k = re.sub(r"^RENAULT\s*-\s*", "RENAULT ", k)
    m = re.match(r"^RENAULT (OBREGON|HMO|TJ) (.+)$", k)
    if m:
        ciudad = {"HMO": "HERMOSILLO", "TJ": "TIJUANA"}.get(m.group(1), m.group(1))
        return {"ubicacion": titulo_lugar(f"RENAULT {ciudad}"), "tipo": "sucursal", "detalle": titulo_lugar(m.group(2))}
    if not k.startswith(("TERSA", "RENAULT", "PEUGEOT", "AGENCIA")):
        k = f"TERSA {k}"
    return {"ubicacion": titulo_lugar(k), "tipo": "sucursal", "detalle": detalle}


def sugerir_modelo(descripcion: str) -> dict:
    """Marca y modelo legibles a partir de la descripción libre del Excel (docs/03 §2)."""
    d = re.sub(r"\s\d+ INCH\b", "", clave(descripcion))  # «ProBook 440 14 inch G9» (nombre del BIOS)
    if re.fullmatch(r"[0-9A-Z]{7}", d) and re.search(r"\d", d) and re.search(r"[A-Z]", d):
        # 2F3X8LT, 476T2LT, 3Y0Q4AA: número de parte HP, no descripción.
        return {"marca": "HP", "modelo": "Por identificar", "numero_producto": d}
    if "IPAD" in d:
        modelo = "iPad Pro 11" if "PRO11" in d else "iPad Air 2" if "AIR 2" in d else "iPad"
        return {"marca": "Apple", "modelo": modelo, "numero_producto": ""}
    if "SURFACE" in d:
        return {"marca": "Microsoft", "modelo": "Surface Pro 4", "numero_producto": ""}
    marca = "HP"
    reglas = [
        (r"PRO\s?BOOK\s?(\d{3})\s?(G\d+)?", lambda m: f"ProBook {m.group(1)}" + (f" {m.group(2)}" if m.group(2) else "")),
        (r"(\d{3}) PROBOOK (G\d+)", lambda m: f"ProBook {m.group(1)} {m.group(2)}"),
        (r"PROBOOK (G\d+)", lambda m: f"ProBook {m.group(1)}"),
        (r"(250) PRODE[SK]+S? (G\d+)", lambda m: f"ProBook {m.group(1)} {m.group(2)}"),
        (r"ELITEBOOK X360(?: (\d{4})\s?(G\d+))?", lambda m: "EliteBook x360" + (f" {m.group(1)} {m.group(2)}" if m.group(1) else "")),
        (r"ELITEBOOK (\d{3}) (G\d+)", lambda m: f"EliteBook {m.group(1)} {m.group(2)}"),
        (r"ELITEBOOK (\d{3})", lambda m: f"EliteBook {m.group(1)}"),
        (r"ZBOOK FIREFLY", lambda m: "ZBook Firefly"),
        (r"PRODESK (\d{3}) (G\d+)", lambda m: f"ProDesk {m.group(1)} {m.group(2)}"),
        (r"PRODESK (\d{3})(G\d+)", lambda m: f"ProDesk {m.group(1)} {m.group(2)}"),
        (r"(\d{3}) (G\d+) PRODESK", lambda m: f"ProDesk {m.group(1)} {m.group(2)}"),
        (r"(\d{3}) PRODESK (?:DM |MINI )?(G\d+)", lambda m: f"ProDesk {m.group(1)} {m.group(2)}"),
        (r"(\d{3}) SFF (G\d+)", lambda m: f"ProDesk {m.group(1)} {m.group(2)}"),
        (r"PRO SFF (\d{3}) (G\d+)", lambda m: f"Pro SFF {m.group(1)} {m.group(2)}"),
        (r"(?:PROMO )?(\d{3}) (?:G\d+ )?PRODESK", lambda m: f"ProDesk {m.group(1)}"),
        (r"PRODESK (\d{3})", lambda m: f"ProDesk {m.group(1)}"),
        (r"\bZ2 G5 MINI", lambda m: "Z2 Mini G5"),
        (r"\bZ238", lambda m: "Z238"),
        (r"\b(Z2[34]N?F?) (G\d)", lambda m: f"{m.group(1).replace('N', 'n').replace('F', 'f')} {m.group(2)}"),
        (r"PRO\s?DISPLAY (P20[02])", lambda m: f"ProDisplay {m.group(1)}"),
        (r"MONITOR (P20[02])", lambda m: f"ProDisplay {m.group(1)}"),
        (r"\b(P24V|P24|P24A) ?(G\d)?", lambda m: m.group(1).replace("V", "v").replace("A", "a") + (f" {m.group(2)}" if m.group(2) else "")),
        (r"\b(V244H)", lambda m: "V244h"),
        (r"\b(N246V)", lambda m: "N246v"),
        (r"MONITOR LED 23\.8", lambda m: "Monitor LED 23.8"),
        (r"MONITOR LED 24", lambda m: "Monitor LED 24"),
        (r"COMPAQ (\d{4}) PRO SFF", lambda m: f"Compaq {m.group(1)} Pro SFF"),
        (r"^HP (\d{3}) (G\d+)\b", lambda m: f"{m.group(1)} {m.group(2)}"),  # «HP 250 G7 Notebook PC»
    ]
    for patron, modelo in reglas:
        m = re.search(patron, d)
        if m:
            return {"marca": marca, "modelo": modelo(m), "numero_producto": ""}
    return {"marca": marca, "modelo": titulo_lugar(descripcion)[:60], "numero_producto": ""}


# Palabras que indican un usuario genérico (puesto, área o equipo), no una persona (D8).
PALABRAS_GENERICAS = {
    "SERVIDOR", "VACANTE", "VENTAS", "VENTAS1", "VENTAS2", "ASESOR", "CONTABILIDAD", "GERENTE",
    "FACTURISTA", "ADMINISTRADOR", "ADMINISTRACION", "CAMION", "TIENDA", "CAJA", "CAJERO", "ALMACEN",
    "RECEPCION", "SISTEMAS", "CDN", "COMPRAS", "CREDITO", "COBRANZA", "NUEVO", "AUXILIAR", "JEFE",
    "SUPERVISOR", "COORDINADOR", "EJECUTIVO", "CONTADOR", "PRACTICANTE", "GARANTIAS", "TALLER",
    "REFACCIONES", "SERVICIO", "SERVICIOS", "MOSTRADOR", "INVENTARIOS", "NOMINAS", "MERCADOTECNIA",
    "ALMACENISTA", "DIRECTOR", "TERSA",
}
CONECTORES = {"DE", "DEL", "LA", "EL", "Y", "EN", "TIENE", "LO", "LOS", "LAS"}


def es_generico(usuario: str) -> bool:
    palabras = [p for p in re.split(r"[^A-Z0-9]+", clave(usuario)) if p]
    if not palabras:
        return False
    if palabras[0] in {"SERVIDOR", "VACANTE"} or palabras[0].isdigit():
        return True  # «02 - Ens Plaza Ventas02»: etiqueta de equipo, no persona
    resto = [p for p in palabras if p not in CONECTORES and not p.isdigit()]
    # «VENTAS3», «VENTTAS», «TI»: variantes de puesto o área que no son nombres.
    generica = lambda p: p in PALABRAS_GENERICAS or p == "TI" or re.fullmatch(r"VENT+AS?\d*", p)
    return bool(resto) and sum(bool(generica(p)) for p in resto) >= max(1, len(resto) - 1)


def no_es_colaborador(usuario: str) -> bool:
    """Textos de la columna Usuario que son notas, no personas ni puestos."""
    k = clave(usuario)
    return k.startswith(("DONATIVO", "NO ASIGNADA", "PENDIENTE")) or "RECOLECCION" in k


# Comentarios que describen el estado físico (docs/03 §2, fila Comentarios).
def condicion_de(comentario: str) -> str:
    k = clave(comentario)
    if not k:
        return ""
    if re.search(r"DANAD", k):
        return "danado"
    if re.search(r"DETALLE EN|FALTAN TECLAS|CHECAR TECLADO|NO TIENE DISCO|ALMACENAMIENTO FALTANTE|MUY LENTA|POCO LENTA", k):
        return "con_detalles"
    if re.match(r"^FUNCIONAL\b", k):
        return "buen_estado"
    return ""


PALABRAS_PUESTO = PALABRAS_GENERICAS | {
    "DIRECTOR", "CONTRALOR", "GENERALISTA", "RH", "FISCAL", "JURIDICO", "TESORERIA", "ZONA",
    "ALMACENISTA", "CHOFER", "VALUADOR", "VENDEDOR", "ASISTENTE", "ANALISTA", "ENLACE", "FINANCIERO",
    "DESARROLLO", "ORGANIZACIONAL", "RECLUTAMIENTO", "MANTENIMIENTO", "SEMINUEVOS", "CALIDAD",
    "COMERCIAL", "INMOBILIARIA", "ADMINISTRATIVO", "TI", "HYP", "COORD", "ABASTECIMIENTO", "JR",
}


def parece_puesto(comentario: str) -> bool:
    palabras = [p for p in re.split(r"[^A-Z0-9]+", clave(comentario)) if p]
    if not palabras or len(palabras) > 6 or any(c.isdigit() for c in clave(comentario)):
        return False
    resto = [p for p in palabras if p not in CONECTORES]
    return bool(resto) and resto[0] in PALABRAS_PUESTO


# ── Puestos (mapeos/puestos.csv) ─────────────────────────────────────────────────────────────────
# Regla inicial para --generar-mapeos y para puestos nuevos sin mapeo; el CSV se revisa a mano.
ABREVIATURAS_PUESTO = {
    "AUX": "AUXILIAR", "COORD": "COORDINADOR", "GNT": "GERENTE", "GTE": "GERENTE", "ADMIN": "ADMINISTRADOR",
    "GRAL": "GENERAL", "CYC": "CRÉDITO Y COBRANZA", "TIENRDA": "TIENDA", "TIEN": "TIENDA",
    "ADMINSTRADOR": "ADMINISTRADOR", "VOLUMN": "VOLUMEN", "DO": "DESARROLLO ORGANIZACIONAL",
}
ACENTOS_PUESTO = {
    "ALMACEN": "Almacén", "ADMINISTRACION": "Administración", "CAMION": "Camión", "CAMARAS": "Cámaras",
    "CAPITAN": "Capitán", "COMUNICACION": "Comunicación", "CREDITO": "Crédito", "DIRECCION": "Dirección",
    "DISENADOR": "Diseñador", "GARANTIAS": "Garantías", "GRAFICO": "Gráfico", "JURIDICO": "Jurídico",
    "LOGISTICA": "Logística", "NOMINA": "Nómina", "NOMINAS": "Nóminas", "RECEPCION": "Recepción",
    "TECNICO": "Técnico", "TESORERIA": "Tesorería", "VEHICULOS": "Vehículos", "CONTABILIDAD": "Contabilidad",
}
SIGLAS_PUESTO = {"RH", "CDN", "TMS", "TAP", "BYD", "JAC", "VW", "F&I", "CEDIS", "MRT", "TI", "SR", "JR"}
MINUSCULAS_PUESTO = {"de", "del", "y", "a", "la", "las", "los", "e"}
# Lugares que se pegaron al puesto; la ubicación ya se guarda aparte.
LUGARES_PUESTO = re.compile(
    r"\s*-?\s*\b(OTAY OFICINAS|LA PAZ ABASOLO|LA PAZ|SAN JOSE DEL CABO|AVENIDA MEXICO GDL|GDL|GUADALAJARA|MONTERREY|"
    r"MEXICALI|TIJUANA|TJ|ENSENADA|VALLARTA)$")


def sugerir_puesto(texto: str) -> str:
    """«GERENTE DE TIENRDA» → «Gerente de Tienda»; «Contador Monterrey» → «Contador». '' si no parece puesto."""
    original = limpio(texto)
    k = clave(texto).strip(" .-")
    if not k:
        return ""
    # Etiquetas de equipo copiadas de LogMeIn («23 - Contabilidad Lienzo CH MRobles», «… XRPPOS»): solo el área.
    if re.match(r"^\d+\s*-", k) or re.search(r"XRPPOS|SERVER|GRUPOTERSA", k):
        return "Contabilidad" if "CONTABILIDAD" in k else "Gerente" if re.search(r"\bGNT\b", k) else ""
    if re.search(r"\bSERVIDOR\b", k) and not re.search(r"ASESOR|VENTAS", k):
        return ""
    k = re.sub(r"[/\\]SERVIDOR\b", "", k)
    k = re.sub(r"^CORPO-", "", k).replace("ASISTENTE DIRECCION", "ASISTENTE DE DIRECCION")
    # Usuario de Windows al final («Asistente Direccion SORTIZ»): en mayúsculas tras palabras en minúsculas.
    partes = original.split()
    if len(partes) > 2 and re.fullmatch(r"[A-ZÑ]{4,}", partes[-1]) and any(re.search(r"[a-zñ]", p) for p in partes[:-1]) \
            and clave(partes[-1]) not in PALABRAS_PUESTO | {"SISTEMAS", "RH", "TMS", "TAP", "CDN", "BYD", "JAC"}:
        k = k.rsplit(" ", 1)[0]
    k = re.sub(r"\b([A-Z]+)\.", r"\1", k)
    palabras = [ABREVIATURAS_PUESTO.get(p, p) for p in k.split()]
    k = " ".join(palabras)
    for _ in range(2):
        k = LUGARES_PUESTO.sub("", k).strip(" -")
    k = re.sub(r"\s*\d+$", "", k)  # «ASESOR DE VENTAS 2», «ASESOR DE VENTAS2»
    k = re.sub(r"(?<=[A-Z])\d+$", "", k)

    def palabra(i: int, p: str) -> str:
        if p in SIGLAS_PUESTO:
            return {"SR": "Sr.", "JR": "Jr."}.get(p, p)
        if p == "HYP":
            return "HyP"
        if p in ACENTOS_PUESTO:
            return ACENTOS_PUESTO[p]
        bajo = p.lower()
        if i and bajo in MINUSCULAS_PUESTO:
            return bajo
        return "/".join(s.capitalize() for s in bajo.split("/"))

    return " ".join(palabra(i, p) for i, p in enumerate(k.split()))


# ── Modelo de datos de la salida ──────────────────────────────────────────────────────────────────


@dataclass
class Equipo:
    serie: str
    origen: str  # «Consolidado fila N» u «Otros equipos fila N»
    categoria: str
    subcategoria: str = ""
    marca: str = ""
    modelo: str = ""
    numero_producto: str = ""
    descripcion: str = ""
    operacion: str = ""
    ubicacion: str = ""
    ubicacion_detalle: str = ""
    estado: str = "pendiente"
    apartado_para: str = ""
    motivo_desactivacion: str = ""
    condicion: str = ""
    observaciones_estado: str = ""
    # Especificaciones (solo desktop y laptop: equipos_especificaciones_solo_computo).
    cpu: str = ""
    gpu: str = ""
    ram_gb: int | None = None
    almacenamiento: str = ""
    sistema_operativo: str = ""
    notas: list[str] = field(default_factory=list)
    nota_importacion: str = ""
    colaborador: str = ""  # clave del colaborador (asignación activa o histórica)
    folio: str = ""


@dataclass
class Colaborador:
    clave: str
    nombre: str
    tipo: str
    puestos: collections.Counter = field(default_factory=collections.Counter)
    empresas: collections.Counter = field(default_factory=collections.Counter)
    ubicaciones: collections.Counter = field(default_factory=collections.Counter)
    variantes: set = field(default_factory=set)
    # De la lista de personal de RH (cruzar_personal).
    numero_empleado: str = ""
    email: str = ""
    area: str = ""
    ubicacion_rh: str = ""  # mapeos/tiendas_rh.csv; manda sobre la de sus equipos
    activo: bool = True  # False si RH lo tiene en «Baja»

    @property
    def puesto(self) -> str:
        return self.puestos.most_common(1)[0][0] if self.puestos else ""

    @property
    def ubicacion_equipos(self) -> str:
        return self.ubicaciones.most_common(1)[0][0] if self.ubicaciones else ""

    @property
    def ubicacion(self) -> str:
        return self.ubicacion_rh or self.ubicacion_equipos


class Migracion:
    def __init__(self):
        self.incidencias: list[dict] = []
        self.equipos: list[Equipo] = []
        self.colaboradores: dict[str, Colaborador] = {}
        self.contratos: dict[str, dict] = {}
        self.ubicaciones: dict[str, dict] = {}  # las usadas, con los datos de catalogo_ubicaciones.csv
        self.catalogos_cargados = False
        # colaboradores_unificar.csv: texto del Excel → nombre oficial, y el puesto que se le queda.
        self.unificar: dict[str, str] = {}
        self.puesto_unificado: dict[str, str] = {}
        self.forzar_empleado: dict[str, str] = {}  # clave del nombre → número de empleado (casos dudosos)
        self.personal_completados = 0

    def cargar_unificar(self, ruta: Path | None):
        """Nombres del Excel que son la misma persona (revisados a mano; contiene nombres, por eso fuera del repo)."""
        if not ruta or not ruta.exists():
            print(f"Aviso: no existe {ruta}; los colaboradores no se unifican.")
            return
        with ruta.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                oficial = limpio(r.get("nombre_oficial"))
                variantes = r["nombre_en_excel"].split(" / ")
                numero = limpio(r.get("numero_empleado"))
                if numero:  # columna opcional: fija el empleado de la lista de RH cuando el cruce es dudoso
                    for n in [oficial, *variantes]:
                        if n:
                            self.forzar_empleado[clave(n)] = numero
                if not oficial:
                    continue  # vacío = se deja como está (p. ej. homónimo que es otra persona)
                for variante in variantes:
                    self.unificar[clave(variante)] = oficial
                if limpio(r.get("puesto_oficial")):
                    self.puesto_unificado[clave(oficial)] = limpio(r["puesto_oficial"])

    def cargar_catalogos(self):
        """Catálogos oficiales de mapeos/ (docs/03 §1.2): lo que no esté ahí sale como incidencia."""
        self.catalogo_ubicaciones = {
            r["nombre"]: {"tipo": r["tipo"], "ciudad": r["ciudad"], "estado": r["estado_republica"],
                          "unidad": r["unidad_negocio"]}
            for r in leer_csv("catalogo_ubicaciones.csv")
        }
        self.unidades = [r["nombre"] for r in leer_csv("catalogo_unidades.csv")]
        self.catalogo_modelos = {
            (clave(r["marca"]), clave(r["modelo"])): r["categoria"] for r in leer_csv("catalogo_modelos.csv")
        }
        self.puestos = {clave(r["original"]): r["puesto"] for r in leer_csv("puestos.csv")}
        self.tiendas_rh = {clave(r["tienda_rh"]): r for r in leer_csv("tiendas_rh.csv")}
        for t in self.tiendas_rh.values():
            if t["ubicacion"] and t["ubicacion"] not in self.catalogo_ubicaciones:
                self.incidencia("Ubicación fuera de catálogo", "", f"tiendas_rh.csv: «{t['tienda_rh']}» → «{t['ubicacion']}»")
        for nombre, u in self.catalogo_ubicaciones.items():
            if u["unidad"] and u["unidad"] not in self.unidades:
                self.incidencia("Unidad fuera de catálogo", "", f"«{nombre}» usa «{u['unidad']}», que no está en catalogo_unidades.csv")
        self.catalogos_cargados = True

    def incidencia(self, tipo: str, serie: str, detalle: str, origen: str = ""):
        self.incidencias.append({"tipo": tipo, "serie": serie, "detalle": detalle, "origen": origen})

    def puesto(self, texto: str, serie: str, origen: str) -> str:
        """Puesto oficial según mapeos/puestos.csv; si no está, la regla sugerir_puesto() y una incidencia."""
        if not limpio(texto):
            return ""
        k = clave(texto)
        if k in self.puestos:
            return self.puestos[k]
        sugerido = sugerir_puesto(texto)
        if sugerido:
            self.incidencia("Puesto sin mapeo", serie, f"Se carga como «{sugerido}»; agrégalo a mapeos/puestos.csv", origen)
        return sugerido

    def unidad_de(self, c: "Colaborador") -> str:
        """Unidad de negocio de la ubicación del colaborador (la de RH o, si no hay, la más frecuente de sus equipos)."""
        if not c.ubicacion:
            return ""
        u = self.ubicaciones.get(c.ubicacion) or getattr(self, "catalogo_ubicaciones", {}).get(c.ubicacion, {})
        return u.get("unidad", "")

    # ── Colaboradores ──
    def colaborador(self, usuario: str, ubicacion: str, operacion: str, puesto: str, serie: str = "", origen: str = "") -> str:
        oficial = self.unificar.get(clave(usuario))
        generico = not oficial and es_generico(usuario)
        nombre = oficial or limpio(usuario)
        if generico:
            # Ligado a la sucursal: «Servidor · Tersa Tecate» (D8).
            nombre = f"{nombre_propio(nombre)} · {ubicacion}" if ubicacion else nombre_propio(nombre)
        k = clave(nombre)
        c = self.colaboradores.get(k)
        if not c:
            c = self.colaboradores[k] = Colaborador(k, nombre_propio(nombre) if not generico else nombre, "generico" if generico else "persona")
        c.variantes.add(limpio(usuario))
        # El nombre con acentos gana a la versión sin ellos («MARTIN MUÑOZ» sobre «MARTIN MUNOZ»).
        if not generico and acentos(nombre) > acentos(c.nombre):
            c.nombre = nombre_propio(nombre)
        if puesto and not generico:
            oficial = self.puesto(puesto, serie, origen)  # mapeos/puestos.csv
            if oficial:
                c.puestos[oficial] += 1
        empresa = self.contratos.get(operacion, {}).get("empresa")
        if empresa:
            c.empresas[empresa] += 1
        if ubicacion:
            c.ubicaciones[ubicacion] += 1
        return k


def modelo_logmein(texto: str) -> str:
    """«HP ProDesk 400 G5 Desktop Mini» → «ProDesk 400 G5». '' si ninguna regla de sugerir_modelo lo reconoce."""
    if not texto:
        return ""
    modelo = sugerir_modelo(texto)["modelo"]
    return "" if modelo in ("Por identificar", titulo_lugar(texto)[:60]) else modelo


LIMITE_TEXTO = 100  # mismo límite que el formulario (src/features/equipos/esquema.ts)


def especificaciones_de(m: Migracion, e: Equipo, f: dict):
    """Columnas de especificaciones de la v4 (vacías en la v2). Solo se cargan en desktops y laptops."""
    valores = {
        "cpu": limpio(f.get("PROCESADOR")), "gpu": limpio(f.get("TARJETA GRAFICA")),
        "almacenamiento": limpio(f.get("ALMACENAMIENTO")), "sistema_operativo": limpio(f.get("SISTEMA OPERATIVO")),
    }
    ram = f.get("MEMORIA RAM (GB)")
    if not any(valores.values()) and ram in (None, ""):
        return
    if e.categoria not in ("desktop", "laptop"):
        m.incidencia("Especificaciones en no cómputo", e.serie, f"Categoría {e.categoria}: no se cargan", e.origen)
        return
    for campo, valor in valores.items():
        if len(valor) > LIMITE_TEXTO:
            m.incidencia("Especificación muy larga", e.serie, f"{campo} pasa de {LIMITE_TEXTO} caracteres; se recorta", e.origen)
            valor = valor[:LIMITE_TEXTO]
        setattr(e, campo, valor)
    if ram not in (None, ""):
        try:
            e.ram_gb = int(float(ram))
        except (TypeError, ValueError):
            e.ram_gb = None
        if e.ram_gb is None or not 1 <= e.ram_gb <= 4096:  # equipos_ram_gb_rango
            m.incidencia("RAM inválida", e.serie, f"«{ram}» no es un número de GB entre 1 y 4096; no se carga", e.origen)
            e.ram_gb = None


def validar_modelo(m: Migracion, e: Equipo, desde_bios: bool):
    """(marca, modelo) debe estar en catalogo_modelos.csv. Si el modelo es del BIOS y su categoría no coincide con
    el Tipo del Excel (una ProBook marcada Desktop), manda el modelo."""
    if e.modelo == "Por identificar":
        return
    categoria = m.catalogo_modelos.get((clave(e.marca), clave(e.modelo)))
    if categoria is None:
        m.incidencia("Modelo fuera de catálogo", e.serie, f"«{e.marca} {e.modelo}» no está en catalogo_modelos.csv", e.origen)
        return
    if categoria == e.categoria:
        return
    if desde_bios and {categoria, e.categoria} <= {"desktop", "laptop"}:
        e.categoria = categoria
    else:
        m.incidencia("Tipo distinto al modelo", e.serie,
                     f"El Excel dice {e.categoria} y «{e.modelo}» es {categoria}; se carga como {e.categoria}", e.origen)


def ubicacion_de(m: Migracion, mapa: dict, original: str, serie: str, origen: str) -> tuple[str, str]:
    k = clave(original)
    if k not in mapa:
        m.incidencia("Ubicación sin mapeo", serie, f"«{original}» no está en mapeos/ubicaciones.csv", origen)
        return "", ""
    u = mapa[k]
    if u["ubicacion"] and u["ubicacion"] not in m.ubicaciones:
        oficial = m.catalogo_ubicaciones.get(u["ubicacion"])
        if not oficial:
            m.incidencia("Ubicación fuera de catálogo", serie,
                         f"«{u['ubicacion']}» (de mapeos/ubicaciones.csv) no está en catalogo_ubicaciones.csv", origen)
            oficial = {"tipo": u["tipo"] or "sucursal", "ciudad": "", "estado": "", "unidad": ""}
        m.ubicaciones[u["ubicacion"]] = dict(oficial)
    return u["ubicacion"], u["detalle"]


def fecha_contrato(valor) -> str:
    if isinstance(valor, (dt.datetime, dt.date)):
        return valor.strftime("%Y-%m-%d")
    texto = limpio(valor)
    for formato in ("%d/%b/%Y", "%d-%b-%Y", "%d/%m/%Y"):
        try:
            return dt.datetime.strptime(texto, formato).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return ""


# ── Proceso principal ─────────────────────────────────────────────────────────────────────────────


def leer_original(m: Migracion, libro) -> tuple[dict, list[dict]]:
    for f in hoja_como_dicts(libro["CONTRATOS"]):
        op = clave(f.get("OPERACION"))
        if not op:
            continue
        estatus = clave(f.get("ESTATUS")).lower()
        m.contratos[op] = {
            "operacion": op,
            "empresa": clave(f.get("EMPRESA")),
            "numero": limpio(f.get("CONTRATO")),
            "descripcion": limpio(f.get("DESCRIPCION")),
            "vencimiento": fecha_contrato(f.get("FECHA VENCIMIENTO")),
            "estatus": estatus if estatus in {"vigente", "comprado", "pagado", "vencido"} else "",
        }
    # Puesto por serie (el consolidado lo mezcló con Comentarios).
    puestos = {}
    for hoja in ("TERSA", "RENAULT", "CONTROL"):
        for f in hoja_como_dicts(libro[hoja]):
            serie, puesto = clave(f.get("SERIE")), limpio(f.get("PUESTO"))
            if serie and puesto:
                puestos[serie] = puesto
    otros = next(ws for ws in libro.worksheets if clave(ws.title).startswith("OTROS EQUIPOS"))
    return puestos, hoja_como_dicts(otros)


def procesar(m: Migracion, consolidado: list[dict], puestos: dict, otros: list[dict]):
    if not m.catalogos_cargados:
        m.cargar_catalogos()
    modelos = {clave(r["descripcion"]): r for r in leer_csv("modelos.csv")}
    ubic = {clave(r["original"]): r for r in leer_csv("ubicaciones.csv")}
    estados = {clave(r["estatus"]): r for r in leer_csv("estados.csv")}
    vistas = set()

    for f in consolidado:
        origen = f"Consolidado fila {f['_fila']}"
        serie = clave(f.get("SERIE")).replace(" ", "")
        if serie in vistas:
            m.incidencia("Serie repetida", serie, "Aparece más de una vez en el consolidado; se omite la repetida", origen)
            continue
        vistas.add(serie)
        tipo = clave(f.get("TIPO")).lower()
        e = Equipo(serie=serie, origen=origen, categoria={"laptop": "laptop", "desktop": "desktop", "monitor": "monitor"}.get(tipo, "otro"))
        if e.categoria == "otro":
            e.subcategoria = "iPad/Tablet"
        if serie.startswith("ICR"):
            m.incidencia("Serie dudosa", serie, "Empieza con ICR; ¿es 1CR (monitores HP)? Se carga tal cual", origen)

        descripcion = limpio(f.get("DESCRIPCION"))
        e.descripcion = descripcion
        mod = modelos.get(clave(descripcion))
        # El modelo que reporta el BIOS (LogMeIn, desde la v4) manda sobre el que se deduce de la descripción.
        modelo_bios = modelo_logmein(limpio(f.get("MODELO EXACTO (LOGMEIN)")))
        if mod:
            e.marca, e.modelo, e.numero_producto = mod["marca"], mod["modelo"], mod["numero_producto"]
            if mod["modelo"] == "Por identificar" and not modelo_bios:
                m.incidencia("Modelo por identificar", serie, f"La descripción «{descripcion}» es un número de parte", origen)
        else:
            if not modelo_bios:
                m.incidencia("Descripción sin mapeo", serie, f"«{descripcion}» no está en mapeos/modelos.csv", origen)
            e.marca, e.modelo = "HP", "Por identificar"
        modelo_excel = e.modelo
        if modelo_bios:
            e.modelo = modelo_bios
        categoria_excel = e.categoria
        validar_modelo(m, e, desde_bios=bool(modelo_bios))
        especificaciones_de(m, e, f)

        e.operacion = clave(f.get("OPERACION"))
        if e.operacion and e.operacion not in m.contratos:
            m.incidencia("Operación sin contrato", serie, f"{e.operacion} no está en la hoja CONTRATOS", origen)
            e.operacion = ""

        ubic_original = limpio(f.get("UBICACION"))
        e.ubicacion, e.ubicacion_detalle = ubicacion_de(m, ubic, ubic_original, serie, origen)
        # Ciudad y estado los decide catalogo_ubicaciones.csv; si la fila de la v4 dice otra cosa, se avisa al final.
        lugar = (limpio(f.get("CIUDAD (SISTEMA)")), limpio(f.get("ESTADO DE LA REPUBLICA")))
        if e.ubicacion and any(lugar):
            u = m.ubicaciones[e.ubicacion]
            if (lugar[0] and clave(lugar[0]) != clave(u["ciudad"])) or (lugar[1] and clave(lugar[1]) != clave(u["estado"])):
                u.setdefault("difiere", collections.Counter())[lugar] += 1

        estatus = limpio(f.get("ESTATUS"))
        usuario = limpio(f.get("USUARIO"))
        comentario = limpio(f.get("COMENTARIOS"))
        folio = clave(f.get("C. RESPONSIVA")).replace(" ", "")
        ciudad = limpio(f.get("CIUDAD"))
        coincidencia = limpio(f.get("COINCIDENCIA TERSA"))
        texto_todo = clave(" ".join([estatus, usuario, ubic_original, comentario]))

        # Estado (docs/03 §3).
        regla = estados.get(clave(estatus))
        if not regla:
            m.incidencia("Estatus sin mapeo", serie, f"«{estatus}» no está en mapeos/estados.csv", origen)
            regla = {"estado": "pendiente", "motivo": ""}
        e.estado = regla["estado"]
        persona = usuario and not no_es_colaborador(usuario)
        if e.estado == "asignado" and not persona:
            e.estado = "pendiente"
            m.incidencia("Asignada sin usuario", serie, f"Estatus «{estatus}» sin usuario; se carga como Pendiente", origen)
        elif e.estado == "desactivado":
            e.motivo_desactivacion = regla["motivo"] or estatus.capitalize()
            if clave(estatus) == "VENDIDA" and comentario:
                e.motivo_desactivacion = f"Vendida · {comentario}"
        elif e.estado == "apartado":
            e.apartado_para = usuario or comentario or "Sin especificar"
            if not (usuario or comentario):
                m.incidencia("Apartado sin etiqueta", serie, "No dice para quién está apartado", origen)
        elif not estatus:
            donativo = re.search(r"DONATIVO[ \d-]*", texto_todo)
            if donativo:
                e.estado, e.motivo_desactivacion = "desactivado", donativo.group(0).strip().capitalize()
            else:
                m.incidencia("Estatus vacío", serie, "Sin estatus ni pista; se carga como Pendiente", origen)
        if e.estado == "no_localizado" and "DONATIVO" in texto_todo:
            m.incidencia("No localizado con donativo", serie, "Dice NO LOCALIZADO pero menciona un DONATIVO", origen)
        if coincidencia and clave(coincidencia) != "COINCIDENCIA UNICA":
            m.incidencia("Coincidencia no única", serie, f"Coincidencia Tersa: «{coincidencia}»", origen)

        # Colaborador: asignación activa (asignado) o histórica cerrada (con folio SIS).
        puesto = puestos.get(serie, "")
        if not puesto and persona and parece_puesto(comentario):
            puesto = comentario
        if persona and (e.estado == "asignado" or folio):
            e.colaborador = m.colaborador(usuario, e.ubicacion, e.operacion, puesto, serie, origen)
            e.folio = folio
        elif usuario and e.estado != "apartado":
            e.notas.append(f"Último usuario registrado en el Excel: {usuario}.")

        # Comentario: estado físico, puesto o nota (docs/03 §2).
        cond = condicion_de(comentario)
        if cond:
            e.condicion, e.observaciones_estado = cond, comentario
        elif comentario and not (puesto and clave(comentario) == clave(puesto)) and not (e.colaborador and parece_puesto(comentario)) \
                and comentario not in (e.apartado_para, e.motivo_desactivacion) and not e.motivo_desactivacion.endswith(comentario):
            e.notas.append(comentario)

        partes = [f"estatus «{estatus or '—'}»", f"usuario «{usuario or '—'}»", f"ubicación «{ubic_original or '—'}»"]
        if ciudad:
            partes.append(f"ciudad «{ciudad}»")
        if folio:
            partes.append(f"carta «{folio}»")
        if comentario:
            partes.append(f"comentario «{comentario}»")
        if coincidencia:
            partes.append(f"coincidencia «{coincidencia}»")
        if modelo_bios and modelo_bios != modelo_excel:
            partes.append(f"modelo «{modelo_excel}» corregido con LogMeIn")
        if e.categoria != categoria_excel:
            partes.append(f"tipo «{f.get('TIPO')}» corregido por el modelo")
        origen_spec = limpio(f.get("ORIGEN DE ESPECIFICACIONES"))
        if origen_spec and (e.cpu or e.ram_gb or e.almacenamiento):
            partes.append(f"especificaciones: {origen_spec}")
        e.nota_importacion = "Importado del Excel (" + origen.lower() + "): " + " · ".join(partes) + "."
        m.equipos.append(e)

    # ── Equipos fuera de contrato (docs/03 §6) ──
    por_serie = {e.serie: e for e in m.equipos}
    for f in otros:
        origen = f"Otros equipos fila {f['_fila']}"
        serie = clave(f.get("SERIE")).replace(" ", "")
        comentario = limpio(f.get("COMENTARIOS"))
        if serie in por_serie:
            if comentario and comentario not in por_serie[serie].notas:
                por_serie[serie].notas.append(comentario)
            continue
        if serie in ("N/A", "NA", ""):
            serie = ""
            m.incidencia("Sin serie", "", f"«{limpio(f.get('DESCRIPCION'))}» no tiene serie; la BD le asigna SINSERIE-NNNN", origen)
        elif len(serie) == 9 and serie.startswith("CN322142"):
            m.incidencia("Serie dudosa", serie, "Tiene 9 caracteres; las demás del lote son CNC322142x", origen)
        descripcion = limpio(f.get("DESCRIPCION"))
        e = Equipo(serie=serie, origen=origen, categoria="monitor", descripcion=descripcion,
                   numero_producto=limpio(f.get("PROD.")))
        mod = modelos.get(clave(descripcion))
        if mod:
            e.marca, e.modelo = mod["marca"], mod["modelo"]
        else:
            m.incidencia("Descripción sin mapeo", serie, f"«{descripcion}» no está en mapeos/modelos.csv", origen)
            e.marca, e.modelo = "Por identificar", "Por identificar"
        validar_modelo(m, e, desde_bios=False)
        ubic_original = limpio(f.get("UBICACION"))
        e.ubicacion, e.ubicacion_detalle = ubicacion_de(m, ubic, ubic_original, serie, origen)
        usuario = limpio(f.get("USUARIO"))
        if usuario and not no_es_colaborador(usuario):
            e.estado = "asignado"
            e.colaborador = m.colaborador(usuario, e.ubicacion, "", limpio(f.get("PUESTO")), serie, origen)
        elif e.ubicacion.startswith("Almacén"):
            e.estado = "stock"
        else:
            e.estado = "pendiente"
            m.incidencia("Fuera de contrato sin ubicación", serie, "Se carga como Pendiente", origen)
        if comentario:
            e.notas.append(comentario)
        e.notas.append("Equipo fuera de contrato (sin empresa asignada).")
        e.nota_importacion = f"Importado del Excel (hoja de equipos fuera de contrato, fila {f['_fila']}): ubicación «{ubic_original or '—'}» · usuario «{usuario or '—'}»."
        m.equipos.append(e)
        if serie:
            por_serie[serie] = e

    # La ciudad de cada ubicación la decide el catálogo; se avisa cuando el Excel dice otra en varios equipos.
    for nombre, u in sorted(m.ubicaciones.items()):
        difiere = u.get("difiere")
        if difiere:
            detalle = " / ".join(f"{c or '—'}, {s or '—'} ({n})" for (c, s), n in difiere.most_common())
            m.incidencia("Ciudad del Excel distinta al catálogo", "",
                         f"«{nombre}» es {u['ciudad'] or '—'}, {u['estado'] or '—'} en el catálogo; el Excel dice {detalle}", "")
    # El puesto que colaboradores_unificar.csv fija para una persona unificada manda sobre el más frecuente.
    for c in m.colaboradores.values():
        fijo = m.puesto_unificado.get(clave(c.nombre))
        if fijo:
            c.puestos = collections.Counter({fijo: 1})


# ── Lista de personal de RH (docs/03 §1.3) ────────────────────────────────────────────────────────

CONECTORES_NOMBRE = {"DE", "DEL", "LA", "LAS", "LOS", "Y"}
DOMINIOS_MAL_ESCRITOS = {"gurpotersa.com.mx": "grupotersa.com.mx"}


def correo_laboral(dominio: str) -> bool:
    """Solo se carga el correo de un dominio de la empresa (grupotersa.com.mx, peugeottersa.com.mx…); otro es personal."""
    return "tersa" in dominio


AREAS_ACENTOS = {"ADMINISTRACION": "Administración", "AUDITORIA": "Auditoría", "DIRECCION": "Dirección",
                 "FUNDACION": "Fundación", "JURIDICO": "Jurídico", "TESORERIA": "Tesorería", "IT": "IT",
                 "NOMINAS": "Nóminas", "CONTABILIDAD": "Contabilidad", "GENERAL": "General"}


def tokens_nombre(nombre: str) -> set[str]:
    return set(clave(nombre).replace("-", " ").replace(".", " ").split()) - CONECTORES_NOMBRE


def partes_nombre_rh(nombre: str) -> tuple[list[str], list[str], list[str]]:
    """«PEREZ DE LA CRUZ MARIA» → (["PEREZ"], ["DE", "LA", "CRUZ"], ["MARIA"]). RH escribe apellidos primero."""
    t = clave(nombre).split()
    if len(t) <= 2:
        return t[:1], [], t[1:]
    i = 1
    while i < len(t) - 1 and t[i] in CONECTORES_NOMBRE:
        i += 1
    if not t[i + 1:]:  # «PEREZ DE JUAN»: no alcanza para dos apellidos
        return t[:1], [], t[1:]
    return t[:1], t[1:i + 1], t[i + 1:]


# Columnas que se leen de las listas de RH, por nombre exacto. Nada más: CURP, RFC, fechas, correo personal, sexo y
# Validacion_portal (fecha de nacimiento codificada) nunca se leen aunque vengan en el archivo.
COLUMNAS_RH = {
    "numero": {"NOEMP", "NO. EMP."}, "nombre_rh": {"NOMBRECOMPLETO", "NOMBRE COMPLETO"},
    "email": {"CORREO", "CORREOELECTRONICO"}, "area": {"DEPARTAMENTO"}, "puesto": {"PUESTO"},
    "tienda": {"TIENDAAGENCIA"}, "estatus": {"ESTATUS_EMPLEADO"},
}


def leer_personal(rutas: list[Path]) -> list[dict]:
    """Listas de personal de RH (.csv o .xlsx). Si un número de empleado está en varias, manda la primera lista y las
    siguientes solo llenan lo que falte (p. ej. el Departamento de PERSONAL CONTROL)."""
    por_numero: dict[str, dict] = {}
    for ruta in rutas:
        if ruta.suffix.lower() == ".csv":
            with ruta.open(encoding="utf-8-sig", newline="") as f:
                filas = [{**r, "_fila": i} for i, r in enumerate(csv.DictReader(f), 2)]
        else:
            filas = hoja_como_dicts(openpyxl.load_workbook(ruta, read_only=True, data_only=True).worksheets[0])
        for f in filas:
            col = {clave(k): v for k, v in f.items() if k and k != "_fila"}
            p = {campo: next((limpio(col[k]) for k in nombres if k in col), "") for campo, nombres in COLUMNAS_RH.items()}
            if not p["nombre_rh"]:
                continue
            p["numero"] = p["numero"][:-2] if p["numero"].endswith(".0") else p["numero"]
            usuario, _, dominio = p["email"].lower().partition("@")
            p["email"] = f"{usuario}@{DOMINIOS_MAL_ESCRITOS.get(dominio, dominio)}" if dominio else ""
            p["archivo"], p["fila"] = ruta.name, f["_fila"]
            previo = por_numero.get(p["numero"] or f"{ruta.name}:{f['_fila']}")
            if previo:
                for campo, valor in p.items():
                    if valor and not previo.get(campo):
                        previo[campo] = valor
            else:
                por_numero[p["numero"] or f"{ruta.name}:{f['_fila']}"] = p
    return list(por_numero.values())


def puesto_sin_nivel(puesto: str) -> str:
    """«GERENTE DE TIENDA B» → «GERENTE DE TIENDA»; «ASESOR DE VENTAS CAMION JR B» → «ASESOR DE VENTAS CAMION»."""
    return re.sub(r"(\s+(A|B|C|JR\.?|SR\.?))+$", "", clave(puesto))


def nombre_oficial_rh(nombre_rh: str, conocidas: list[str]) -> str:
    """«PEREZ LOPEZ JUAN CARLOS» → «Juan Carlos Perez Lopez», con los acentos que ya tenga el inventario («Pérez»)."""
    paterno, materno, nombres = partes_nombre_rh(nombre_rh)
    acentuadas = {}
    for texto in conocidas:
        for p in limpio(texto).split():
            if acentos(p) > acentos(acentuadas.get(clave(p), "")):
                acentuadas[clave(p)] = p
    return nombre_propio(" ".join(acentuadas.get(p, p) for p in nombres + paterno + materno))


def area_de(departamento: str) -> str:
    return " ".join(AREAS_ACENTOS.get(p, p.capitalize()) for p in clave(departamento).split())


def cruzar_personal(m: Migracion, personal: list[dict]):
    """Completa número de empleado, correo laboral, área y nombre oficial de los colaboradores que están en la lista.
    Coincide si todas las palabras del nombre del inventario están en el de RH, incluido el apellido paterno y algún
    nombre de pila («Juan Perez» ↔ «PEREZ LOPEZ JUAN CARLOS»). Si hay más de una opción no se completa nada."""
    if not personal:
        return
    personas = [c for c in m.colaboradores.values() if c.tipo == "persona"]
    candidatos: dict[str, list[int]] = collections.defaultdict(list)  # clave del colaborador → índices de personal
    # Casos dudosos resueltos a mano en colaboradores_unificar.csv (columna numero_empleado).
    indice = {p["numero"]: i for i, p in enumerate(personal) if p["numero"]}
    forzados: dict[str, int] = {}
    for c in personas:
        numero = next((m.forzar_empleado[k] for k in [clave(c.nombre), *map(clave, c.variantes)] if k in m.forzar_empleado), "")
        if numero in indice:
            forzados[c.clave] = indice[numero]
        elif numero:
            m.incidencia("Empleado fijado que no está en la lista", "", f"«{c.nombre}»: el número {numero} no aparece en las listas de RH", "")
    for i, p in enumerate(personal):
        if i in forzados.values():
            continue
        paterno, _, nombres = partes_nombre_rh(p["nombre_rh"])
        tp = tokens_nombre(p["nombre_rh"])
        for c in personas:
            if c.clave in forzados:
                continue
            tc = tokens_nombre(c.nombre)
            if len(tc) >= 2 and tc <= tp and set(paterno) & tc and tokens_nombre(" ".join(nombres)) & tc:
                candidatos[c.clave].append(i)
    for k, i in forzados.items():
        candidatos[k] = [i]
    por_empleado = collections.defaultdict(list)
    for k, idx in candidatos.items():
        for i in idx:
            por_empleado[i].append(k)

    completados = 0
    m.tiendas_sin_mapeo = collections.Counter()
    for k, idx in sorted(candidatos.items()):
        c = m.colaboradores[k]
        if len(idx) > 1:
            m.incidencia("Colaborador con varios empleados", "", f"«{c.nombre}» coincide con: "
                         + "; ".join(personal[i]["nombre_rh"] for i in idx) + "; no se completa", "")
            continue
        p = personal[idx[0]]
        otros = por_empleado[idx[0]]
        if len(otros) > 1:
            if k == min(otros):  # una sola incidencia por empleado
                m.incidencia("Empleado con varios colaboradores", "", f"«{p['nombre_rh']}» ({p['archivo']}) coincide con: "
                             + "; ".join(m.colaboradores[o].nombre for o in sorted(otros))
                             + "; agrégalos a colaboradores_unificar.csv si son la misma persona", "")
            continue
        nuevo = nombre_oficial_rh(p["nombre_rh"], [c.nombre, *c.variantes])
        if clave(nuevo) != clave(c.nombre):
            m.incidencia("Nombre completado con lista de personal", "", f"«{c.nombre}» → «{nuevo}» (empleado {p['numero']})", "")
        c.nombre = nuevo
        c.numero_empleado = p["numero"]
        c.area = area_de(p["area"])
        # Puesto de nómina sin nivel (mapeos/puestos.csv); manda sobre el del inventario y el de colaboradores_unificar.
        puesto = m.puesto(puesto_sin_nivel(p["puesto"]), "", f"Lista de personal ({p['archivo']} fila {p['fila']})")
        if puesto:
            c.puestos = collections.Counter({puesto: 1})
        # Tienda o área de RH → ubicación oficial (mapeos/tiendas_rh.csv).
        if p["tienda"]:
            tienda = m.tiendas_rh.get(clave(p["tienda"]))
            if not tienda:
                m.tiendas_sin_mapeo[p["tienda"]] += 1
            else:
                c.area = c.area or tienda["area"]
                if tienda["ubicacion"]:
                    if c.ubicacion_equipos and c.ubicacion_equipos != tienda["ubicacion"]:
                        m.incidencia("Ubicación de RH distinta a la de sus equipos", "",
                                     f"«{c.nombre}»: RH dice {tienda['ubicacion']}; sus equipos están en {c.ubicacion_equipos}", "")
                    c.ubicacion_rh = tienda["ubicacion"]
        if clave(p["estatus"]) == "BAJA":
            c.activo = False
        dominio = p["email"].rpartition("@")[2]
        if p["email"] and correo_laboral(dominio):
            c.email = p["email"]
        elif p["email"]:
            m.incidencia("Correo personal no cargado", "", f"«{c.nombre}»: el correo de la lista no es laboral ({dominio})", "")
        completados += 1
    for tienda, n in sorted(m.tiendas_sin_mapeo.items()):
        m.incidencia("Tienda de RH sin mapeo", "", f"«{tienda}» ({n} colaboradores); agrégala a mapeos/tiendas_rh.csv", "")
    sin_equipo = [i for i in range(len(personal)) if i not in por_empleado and i not in forzados.values()]
    if sin_equipo:
        m.incidencia("Empleados sin colaborador en el inventario", "",
                     f"{len(sin_equipo)} de {len(personal)} personas de la lista no tienen equipos en el Excel; no se cargan", "")
    m.personal_completados = completados


def revisar_colaboradores(m: Migracion):
    """Homónimos posibles (docs/03 §8). No se fusionan solos: se reportan para decidir a mano
    (o se agregan a colaboradores_unificar.csv)."""
    personas = sorted((c for c in m.colaboradores.values() if c.tipo == "persona"), key=lambda c: c.clave)
    # Sin unidad de negocio (sin ubicación o en una externa): el asistente de entrega la pide.
    sin_unidad = sum(1 for c in personas if not m.unidad_de(c))
    if sin_unidad:
        m.incidencia("Colaboradores sin unidad de negocio", "",
                     f"{sin_unidad} personas sin ubicación o en una ubicación externa; se pide al registrar su entrega", "")
    # Dados de baja en RH que todavía tienen equipo: el panel los muestra como «colaborador de baja».
    asignados = collections.Counter(e.colaborador for e in m.equipos if e.colaborador and e.estado == "asignado")
    for c in personas:
        if not c.activo and asignados[c.clave]:
            m.incidencia("Colaborador dado de baja con equipo asignado", "",
                         f"«{c.nombre}» (empleado {c.numero_empleado}) tiene {asignados[c.clave]} equipo(s) asignado(s); recuperarlos o reasignarlos", "")
    for c in personas:
        if len(c.nombre.split()) < 2:
            m.incidencia("Colaborador con nombre incompleto", "", f"«{c.nombre}»: revisar si es una persona", "")
        if len({clave(v) for v in c.variantes}) > 1:
            m.incidencia("Colaborador unificado", "", f"Se unificaron: {' / '.join(sorted(c.variantes))} → «{c.nombre}»", "")
    nombres = collections.Counter(clave(c.nombre) for c in personas)
    for n, veces in nombres.items():
        if veces > 1:
            m.incidencia("Nombre repetido", "", f"{veces} colaboradores se llaman «{n}»", "")
    for i, a in enumerate(personas):
        pa = tokens_nombre(a.nombre)
        for b in personas[i + 1:]:
            if a.numero_empleado and b.numero_empleado:
                continue  # la lista de RH ya dice que son dos personas distintas
            pb = tokens_nombre(b.nombre)
            contenido = len(pa) >= 2 and len(pb) >= 2 and (pa <= pb or pb <= pa)  # incluye apellidos primero
            parecido = len(pa) == len(pb) and difflib.SequenceMatcher(None, clave(a.nombre), clave(b.nombre)).ratio() >= 0.9
            if contenido or parecido:
                m.incidencia("Posible mismo colaborador", "", f"«{a.nombre}» y «{b.nombre}»: ¿son la misma persona?", "")


def asignaciones_de(m: Migracion) -> list[dict]:
    """Agrupa por carta (SIS…) o, sin carta, por colaborador (HIST-0001…). docs/03 §5."""
    grupos: dict[str, dict] = {}
    hist = 0
    for e in m.equipos:
        if not e.colaborador:
            continue
        activa = e.estado == "asignado"
        if e.folio:
            g = grupos.get(e.folio)
            if g and g["colaborador"] != e.colaborador:
                m.incidencia("Carta con dos colaboradores", e.serie, f"La carta {e.folio} ya es de otro colaborador; este equipo va en una HIST", e.origen)
                g = None
                folio = None
            else:
                folio = e.folio
        else:
            folio = None
            g = None
        if folio is None:
            # Sin carta: una asignación activa por colaborador; las cerradas sin carta no se crean.
            if not activa:
                e.notas.append(f"Último usuario registrado en el Excel: {m.colaboradores[e.colaborador].nombre}.")
                continue
            folio = next((k for k, v in grupos.items() if k.startswith("HIST-") and v["colaborador"] == e.colaborador), None)
            if not folio:
                hist += 1
                folio = f"HIST-{hist:04d}"
        g = grupos.setdefault(folio, {"folio": folio, "colaborador": e.colaborador, "equipos": []})
        g["equipos"].append(e)
    return list(grupos.values())


# ── SQL de carga ──────────────────────────────────────────────────────────────────────────────────


def sql(valor) -> str:
    if valor is None or valor == "":
        return "null"
    if isinstance(valor, bool):
        return "true" if valor else "false"
    return "'" + str(valor).replace("'", "''") + "'"


def valores(filas: list[list]) -> str:
    return ",\n  ".join("(" + ", ".join(sql(v) for v in f) + ")" for f in filas)


DESTINO = {"stock": "stock", "mantenimiento": "mantenimiento", "no_localizado": "no_localizado", "desactivado": "desactivado"}


def generar_sql(m: Migracion, asignaciones: list[dict], conteos: dict) -> str:
    empresas = sorted({c["empresa"] for c in m.contratos.values() if c["empresa"]})
    usadas = {e.operacion for e in m.equipos if e.operacion}
    contratos = [m.contratos[o] for o in sorted(usadas)]
    colaboradores = sorted(m.colaboradores.values(), key=lambda c: c.clave)
    # Todo el catálogo oficial, más las ubicaciones usadas que no estén en él (ya reportadas como incidencia).
    ubicaciones = {**m.catalogo_ubicaciones, **m.ubicaciones}
    partes = [
        "-- Generado por scripts/migracion/extraer.py el " + dt.datetime.now().isoformat(timespec="seconds"),
        "-- Carga del inventario desde el Excel (docs/03). Una sola transacción: si algo falla, no se guarda nada.",
        "begin;",
        "select set_config('app.contexto', 'importacion', true);",
        "do $$ begin\n  if exists (select 1 from public.equipos) then\n"
        "    raise exception 'La base ya tiene equipos: la importación solo corre sobre un inventario vacío (ver reiniciar.sql).';\n"
        "  end if;\nend $$;",
        "\n-- Empresas (razón social provisional = clave, D3).",
        "insert into public.empresas (clave, razon_social) values\n  "
        + valores([[e, e] for e in empresas]) + "\non conflict (clave) do nothing;",
        "\n-- Contratos usados por algún equipo.",
        "insert into public.contratos (operacion, numero_contrato, empresa_id, descripcion, fecha_vencimiento, estatus)\n"
        "select v.operacion, v.numero, em.id, v.descripcion, v.vencimiento::date, v.estatus\nfrom (values\n  "
        + valores([[c["operacion"], c["numero"], c["empresa"], c["descripcion"], c["vencimiento"], c["estatus"]] for c in contratos])
        + "\n) v(operacion, numero, empresa, descripcion, vencimiento, estatus)\n"
        "join public.empresas em on em.clave = v.empresa\non conflict (operacion) do nothing;",
        "\n-- Ubicaciones oficiales (mapeos/catalogo_ubicaciones.csv, docs/03 §1.2).",
        "insert into public.ubicaciones (nombre, tipo, ciudad, estado_republica)\n"
        "select v.nombre, v.tipo, v.ciudad, v.estado from (values\n  "
        + valores([[n, u["tipo"], u["ciudad"], u["estado"]] for n, u in sorted(ubicaciones.items())])
        + "\n) v(nombre, tipo, ciudad, estado)\nwhere not exists (select 1 from public.ubicaciones u\n"
        "  where public.normalizar_texto(u.nombre) = public.normalizar_texto(v.nombre));",
        "\n-- Unidades de negocio oficiales (mapeos/catalogo_unidades.csv).",
        "insert into public.unidades_negocio (nombre)\nselect v.nombre from (values\n  "
        + valores([[u] for u in m.unidades]) + "\n) v(nombre)\nwhere not exists (select 1 from public.unidades_negocio u\n"
        "  where public.normalizar_texto(u.nombre) = public.normalizar_texto(v.nombre));",
        "\ninsert into public.subcategorias (nombre) select 'iPad/Tablet'\n"
        "where not exists (select 1 from public.subcategorias where public.normalizar_texto(nombre) = 'ipad/tablet');",
        "\n-- Colaboradores (personas y genéricos ligados a su sucursal, D8); la unidad es la de su ubicación.",
        "create temp table imp_colaboradores (id uuid default gen_random_uuid(), clave text primary key,\n"
        "  nombre text, puesto text, tipo text, empresa text, ubicacion text, unidad text,\n"
        "  numero_empleado text, email text, area text, activo boolean) on commit drop;",
        "insert into imp_colaboradores (clave, nombre, puesto, tipo, empresa, ubicacion, unidad, numero_empleado, email, area,\n"
        "  activo) values\n  "
        + valores([[c.clave, c.nombre, c.puesto, c.tipo,
                    (c.empresas.most_common(1)[0][0] if c.empresas else ""), c.ubicacion, m.unidad_de(c),
                    c.numero_empleado, c.email, c.area, c.activo]
                   for c in colaboradores]) + ";",
        "insert into public.colaboradores (id, nombre_completo, puesto, tipo, empresa_id, ubicacion_id, unidad_negocio_id,\n"
        "  numero_empleado, email, area, activo)\n"
        "select i.id, i.nombre, i.puesto, i.tipo, em.id, ub.id, un.id, i.numero_empleado, i.email, i.area, i.activo\n"
        "from imp_colaboradores i\n"
        "left join public.empresas em on em.clave = i.empresa\n"
        "left join public.ubicaciones ub on public.normalizar_texto(ub.nombre) = public.normalizar_texto(i.ubicacion)\n"
        "left join public.unidades_negocio un on public.normalizar_texto(un.nombre) = public.normalizar_texto(i.unidad);",
        "\n-- Equipos. La serie vacía la completa la BD con SINSERIE-NNNN; la empresa se toma del contrato.",
        "create temp table imp_equipos (id uuid default gen_random_uuid(), n int primary key, serie text, categoria text,\n"
        "  subcategoria text, marca text, modelo text, numero_producto text, descripcion text, operacion text,\n"
        "  ubicacion text, ubicacion_detalle text, estado text, apartado_para text, motivo text, condicion text,\n"
        "  observaciones text, cpu text, gpu text, ram_gb smallint, almacenamiento text, sistema_operativo text,\n"
        "  notas text, nota_importacion text) on commit drop;",
        "insert into imp_equipos (n, serie, categoria, subcategoria, marca, modelo, numero_producto, descripcion, operacion,\n"
        "  ubicacion, ubicacion_detalle, estado, apartado_para, motivo, condicion, observaciones, cpu, gpu, ram_gb,\n"
        "  almacenamiento, sistema_operativo, notas, nota_importacion) values\n  "
        + valores([[n, e.serie, e.categoria, e.subcategoria, e.marca, e.modelo, e.numero_producto, e.descripcion, e.operacion,
                    e.ubicacion, e.ubicacion_detalle, e.estado, e.apartado_para, e.motivo_desactivacion, e.condicion,
                    e.observaciones_estado, e.cpu, e.gpu, e.ram_gb, e.almacenamiento, e.sistema_operativo,
                    "\n".join(e.notas), e.nota_importacion] for n, e in enumerate(m.equipos, 1)]) + ";",
        # La marca de cada equipo debe existir en el catálogo de marcas (equipos_marca_fkey).
        "insert into public.marcas (nombre) select distinct btrim(marca) from imp_equipos\n"
        "where btrim(coalesce(marca, '')) <> '' on conflict do nothing;",
        "insert into public.equipos (id, serie, categoria, subcategoria_id, marca, modelo, numero_producto, descripcion,\n"
        "  contrato_id, ubicacion_id, ubicacion_detalle, estado, apartado_para, motivo_desactivacion, condicion,\n"
        "  observaciones_estado, cpu, gpu, ram_gb, almacenamiento, sistema_operativo, notas)\n"
        "select i.id, coalesce(i.serie, ''), i.categoria::public.categoria_equipo, sc.id, i.marca, i.modelo, i.numero_producto,\n"
        "  i.descripcion, ct.id, ub.id, i.ubicacion_detalle, i.estado::public.estado_equipo, i.apartado_para, i.motivo,\n"
        "  i.condicion::public.condicion_equipo, i.observaciones, i.cpu, i.gpu, i.ram_gb, i.almacenamiento,\n"
        "  i.sistema_operativo, i.notas\n"
        "from imp_equipos i\n"
        "left join public.subcategorias sc on public.normalizar_texto(sc.nombre) = public.normalizar_texto(i.subcategoria)\n"
        "left join public.contratos ct on ct.operacion = i.operacion\n"
        "left join public.ubicaciones ub on public.normalizar_texto(ub.nombre) = public.normalizar_texto(i.ubicacion)\n"
        "order by i.n;",
        "-- Los datos originales sin columna propia quedan en la nota del movimiento de importación.",
        "update public.movimientos m set nota = i.nota_importacion\n"
        "from imp_equipos i where m.equipo_id = i.id and m.tipo = 'importacion';",
    ]

    filas_asig, filas_renglon = [], []
    for a in asignaciones:
        c = m.colaboradores[a["colaborador"]]
        activa = any(e.estado == "asignado" for e in a["equipos"])
        ubicacion = next((e.ubicacion for e in a["equipos"] if e.ubicacion), "")
        unidad = ubicaciones.get(ubicacion, {}).get("unidad") or m.unidad_de(c)
        datos = {"nombre": c.nombre, "puesto": c.puesto or None, "numero_empleado": c.numero_empleado or None,
                 "unidad_negocio": unidad or None, "ubicacion": ubicacion or None}
        filas_asig.append([a["folio"], a["colaborador"], json.dumps(datos, ensure_ascii=False), not activa])
        for e in a["equipos"]:
            destino = "" if e.estado == "asignado" else DESTINO.get(e.estado, "stock")
            filas_renglon.append([a["folio"], m.equipos.index(e) + 1, destino])

    if filas_asig:
        partes += [
            "\n-- Asignaciones históricas (docs/03 §5): fecha real desconocida, sin datos de firma.",
            "create temp table imp_asignaciones (id uuid default gen_random_uuid(), folio text primary key,\n"
            "  colaborador text, datos jsonb, cerrada boolean) on commit drop;",
            "insert into imp_asignaciones (folio, colaborador, datos, cerrada) values\n  " + valores(filas_asig) + ";",
            "insert into public.asignaciones (id, folio, colaborador_id, fecha_entrega, datos_colaborador, observaciones,\n"
            "  es_historica, fecha_conocida, cerrada_en)\n"
            f"select a.id, a.folio, c.id, {sql(HOY)}::date, a.datos,\n"
            "  'Asignación importada del Excel; la fecha real de entrega se desconoce.', true, false,\n"
            "  case when a.cerrada then now() end\n"
            "from imp_asignaciones a join imp_colaboradores c on c.clave = a.colaborador;",
            "create temp table imp_renglones (folio text, n int, destino text) on commit drop;",
            "insert into imp_renglones (folio, n, destino) values\n  " + valores(filas_renglon) + ";",
            "-- Equipos ya devueltos de cartas históricas: una devolución histórica por carta.",
            "insert into public.devoluciones (folio, asignacion_id, fecha, observaciones, es_cierre_incidencia)\n"
            f"select 'DEV-' || a.folio, a.id, {sql(HOY)}::date,\n"
            "  'Devolución histórica importada del Excel; la fecha real se desconoce.',\n"
            "  bool_and(r.destino in ('no_localizado', 'desactivado'))\n"
            "from imp_asignaciones a join imp_renglones r on r.folio = a.folio\n"
            "where r.destino is not null group by a.folio, a.id;",
            "insert into public.asignacion_equipos (asignacion_id, equipo_id, devolucion_id, destino_devolucion)\n"
            "select a.id, e.id, d.id, r.destino::public.destino_devolucion\n"
            "from imp_renglones r\n"
            "join imp_asignaciones a on a.folio = r.folio\n"
            "join imp_equipos e on e.n = r.n\n"
            "left join public.devoluciones d on d.asignacion_id = a.id and r.destino is not null;",
        ]

    esperado = "\n".join(
        f"  if (select count(*) from public.{t}) <> {n} then raise exception 'Conciliación: {t} = %, se esperaban {n}', (select count(*) from public.{t}); end if;"
        for t, n in conteos.items()
    )
    partes += [
        "\n-- Conciliación (docs/03 §7): si un conteo no cuadra, se deshace todo.",
        "do $$ begin\n" + esperado + "\nend $$;",
        "commit;",
    ]
    return "\n".join(partes) + "\n"


# ── Mapeos iniciales ──────────────────────────────────────────────────────────────────────────────


def generar_mapeos(consolidado: list[dict], otros: list[dict]):
    """Escribe con las reglas iniciales los mapeos/*.csv que falten. Los existentes ya se revisaron a mano
    y no se tocan: para regenerar uno, bórralo primero."""
    MAPEOS.mkdir(exist_ok=True)
    descripciones = collections.Counter(limpio(f.get("DESCRIPCION")) for f in consolidado + otros)
    lugares = collections.Counter(limpio(f.get("UBICACION")) for f in consolidado + otros)
    if not (MAPEOS / "modelos.csv").exists():
        escribir_csv(
            MAPEOS / "modelos.csv",
            [{"descripcion": d, "equipos": n, **sugerir_modelo(d)} for d, n in sorted(descripciones.items())],
            ["descripcion", "equipos", "marca", "modelo", "numero_producto"],
        )
    if not (MAPEOS / "ubicaciones.csv").exists():
        escribir_csv(
            MAPEOS / "ubicaciones.csv",
            [{"original": u, "equipos": n, **sugerir_ubicacion(u)} for u, n in sorted(lugares.items())],
            ["original", "equipos", "ubicacion", "tipo", "detalle"],
        )
    print("Mapeos escritos en", MAPEOS)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--consolidado", type=Path, default=CONSOLIDADO)
    p.add_argument("--original", type=Path, default=ORIGINAL)
    p.add_argument("--generar-mapeos", action="store_true", help="reescribe mapeos/modelos.csv y ubicaciones.csv con las reglas")
    p.add_argument("--unificar", type=Path, default=UNIFICAR, help="CSV de colaboradores que son la misma persona")
    p.add_argument("--personal", type=Path, nargs="*", default=PERSONAL, help="listas de personal de RH (.xlsx)")
    args = p.parse_args()

    consolidado = hoja_como_dicts(openpyxl.load_workbook(args.consolidado, read_only=True, data_only=True)["Consolidado"])
    consolidado = [f for f in consolidado if clave(f.get("SERIE"))]
    m = Migracion()
    puestos, otros = leer_original(m, openpyxl.load_workbook(args.original, read_only=True, data_only=True))
    otros = [f for f in otros if clave(f.get("SERIE")) or clave(f.get("DESCRIPCION"))]

    if args.generar_mapeos:
        generar_mapeos(consolidado, otros)
        return

    m.cargar_unificar(args.unificar)
    personal = leer_personal(args.personal)
    procesar(m, consolidado, puestos, otros)
    cruzar_personal(m, personal)
    revisar_colaboradores(m)
    asignaciones = asignaciones_de(m)
    activas = [a for a in asignaciones if any(e.estado == "asignado" for e in a["equipos"])]

    conteos = {
        "equipos": len(m.equipos),
        "colaboradores": len(m.colaboradores),
        "asignaciones": len(asignaciones),
        "asignacion_equipos": sum(len(a["equipos"]) for a in asignaciones),
    }
    SALIDA.mkdir(exist_ok=True)
    (SALIDA / "carga.sql").write_text(generar_sql(m, asignaciones, conteos), encoding="utf-8")

    escribir_csv(
        SALIDA / "equipos.csv",
        [{**e.__dict__, "notas": " | ".join(e.notas), "colaborador": m.colaboradores[e.colaborador].nombre if e.colaborador else ""} for e in m.equipos],
        ["serie", "origen", "categoria", "subcategoria", "marca", "modelo", "numero_producto", "descripcion", "operacion",
         "ubicacion", "ubicacion_detalle", "estado", "apartado_para", "motivo_desactivacion", "condicion",
         "observaciones_estado", "cpu", "gpu", "ram_gb", "almacenamiento", "sistema_operativo", "colaborador", "folio", "notas"],
    )
    escribir_csv(
        SALIDA / "colaboradores.csv",
        [{"nombre": c.nombre, "tipo": c.tipo, "puesto": c.puesto, "numero_empleado": c.numero_empleado,
          "email": c.email, "area": c.area,
          "empresa": c.empresas.most_common(1)[0][0] if c.empresas else "",
          "ubicacion": c.ubicacion, "ubicacion_equipos": c.ubicacion_equipos, "unidad_negocio": m.unidad_de(c),
          "activo": "si" if c.activo else "no",
          "variantes": " / ".join(sorted(c.variantes))} for c in sorted(m.colaboradores.values(), key=lambda c: c.clave)],
        ["nombre", "tipo", "puesto", "numero_empleado", "email", "area", "activo", "empresa", "ubicacion", "ubicacion_equipos",
         "unidad_negocio", "variantes"],
    )
    escribir_csv(
        SALIDA / "asignaciones.csv",
        [{"folio": a["folio"], "colaborador": m.colaboradores[a["colaborador"]].nombre,
          "estado": "activa" if a in activas else "cerrada", "equipos": len(a["equipos"]),
          "series": " ".join(e.serie or "(sin serie)" for e in a["equipos"])} for a in asignaciones],
        ["folio", "colaborador", "estado", "equipos", "series"],
    )
    escribir_csv(SALIDA / "incidencias.csv", m.incidencias, ["tipo", "serie", "detalle", "origen"])

    def tabla(titulo, contador):
        filas = "\n".join(f"| {k or '(vacío)'} | {v:,} |" for k, v in sorted(contador.items(), key=lambda x: -x[1]))
        return f"### {titulo}\n\n| Valor | Equipos |\n|---|---|\n{filas}\n"

    empresa_de = lambda e: m.contratos.get(e.operacion, {}).get("empresa", "") or "Sin empresa"
    resumen = [
        f"# Resumen de la migración\n\nGenerado el {dt.datetime.now():%Y-%m-%d %H:%M}.\n",
        f"- Equipos: **{len(m.equipos):,}** (consolidado {sum(e.origen.startswith('Consolidado') for e in m.equipos):,} · fuera de contrato {sum(e.origen.startswith('Otros') for e in m.equipos):,})",
        f"- Colaboradores: **{len(m.colaboradores):,}** ({sum(c.tipo == 'persona' for c in m.colaboradores.values()):,} personas · {sum(c.tipo == 'generico' for c in m.colaboradores.values()):,} genéricos)",
        f"- Asignaciones históricas: **{len(asignaciones):,}** ({len(activas):,} activas · {len(asignaciones) - len(activas):,} cerradas)",
        f"- Ubicaciones: **{len(m.ubicaciones):,}** usadas de {len(m.catalogo_ubicaciones):,} en el catálogo · Contratos usados: **{len({e.operacion for e in m.equipos if e.operacion}):,}**",
        f"- Catálogos: **{len({c.puesto for c in m.colaboradores.values() if c.puesto}):,}** puestos distintos · "
        f"unidad de negocio en **{sum(1 for c in m.colaboradores.values() if m.unidad_de(c)):,}** de {len(m.colaboradores):,} colaboradores",
        f"- Especificaciones: **{sum(1 for e in m.equipos if e.cpu or e.ram_gb or e.almacenamiento):,}** equipos con procesador, RAM o almacenamiento · credenciales quitadas de **{credenciales_quitadas}** celdas",
        f"- Personal de RH: **{m.personal_completados:,}** colaboradores completados (número, correo, puesto, área y ubicación) de "
        f"{len(personal):,} personas en {len(args.personal)} lista(s) · **{sum(1 for c in m.colaboradores.values() if not c.activo):,}** "
        f"dados de baja (**{sum(1 for i in m.incidencias if i['tipo'] == 'Colaborador dado de baja con equipo asignado'):,}** con equipo) · "
        f"ubicación de RH en **{sum(1 for c in m.colaboradores.values() if c.ubicacion_rh):,}** · "
        f"**{len(m.unificar):,}** nombres del Excel unificados por colaboradores_unificar.csv",
        f"- Incidencias: **{len(m.incidencias):,}** (ver incidencias.csv)\n",
        tabla("Por estado", collections.Counter(e.estado for e in m.equipos)),
        tabla("Por categoría", collections.Counter(e.categoria for e in m.equipos)),
        tabla("Por empresa", collections.Counter(empresa_de(e) for e in m.equipos)),
        tabla("Por condición", collections.Counter(e.condicion or "sin revisar" for e in m.equipos)),
        tabla("Colaboradores por unidad de negocio", collections.Counter(m.unidad_de(c) or "Sin unidad" for c in m.colaboradores.values())),
        tabla("Incidencias por tipo", collections.Counter(i["tipo"] for i in m.incidencias)),
    ]
    (SALIDA / "resumen.md").write_text("\n".join(resumen), encoding="utf-8")
    print("\n".join(resumen[:9]))
    print("Salida en", SALIDA)


if __name__ == "__main__":
    sys.exit(main())
