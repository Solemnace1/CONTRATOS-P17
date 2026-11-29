import io
import zipfile
from types import SimpleNamespace

from app.analisis import ia
from app.config import get_settings
from tests.conftest import subir

API = "/api/v1"


class _ClaudeFalso:
    """Imita a AsyncAnthropic: responde con un bloque tool_use según la herramienta pedida."""

    def __init__(self, fallar=False):
        self.fallar = fallar
        self.llamadas = []
        self.messages = SimpleNamespace(create=self._create)

    async def _create(self, **kw):
        self.llamadas.append(kw)
        if self.fallar:
            raise RuntimeError("503 overloaded")
        contenido = kw["messages"][0]["content"]
        assert "@" not in contenido  # nunca se mandan correos a la IA
        if kw["tool_choice"]["name"] == "registrar_analisis":
            n = contenido.count("\n[") + (1 if contenido.split("Cláusulas:\n\n", 1)[1].startswith("[") else 0)
            datos = {"clausulas": [
                {"numero": i, "tipo": "otra", "resumen": f"Resumen IA {i}", "riesgo": "alto" if i == 2 else "ninguno",
                 "explicacion_riesgo": "Riesgo detectado por IA" if i == 2 else None,
                 "cita": "esto no está en el texto" if i == 2 else None}
                for i in range(1, n + 1)]}
        else:
            ids = [line.split('"id": "')[1].split('"')[0] for line in contenido.split("{")[1:] if '"id": "' in line]
            datos = {"reglas": [{"id": i, "resultado": "cumple", "evidencia": "Cláusula tercera: depósito", "clausula_numero": 3} for i in ids]}
        return SimpleNamespace(content=[SimpleNamespace(type="tool_use", input=datos)])


async def test_analisis_con_claude(asistente, mundo, monkeypatch):
    falso = _ClaudeFalso()
    s = get_settings()
    monkeypatch.setattr(s, "ia_proveedor", "claude")
    monkeypatch.setattr(s, "anthropic_api_key", "sk-prueba")
    monkeypatch.setattr(ia, "_cliente", lambda: falso)
    c = (await subir(asistente, datos=None)).json()
    d = (await asistente.get(f"{API}/contratos/{c['id']}")).json()
    assert d["analizado_con"] == s.ia_modelo
    x2 = d["clausulas"][1]
    assert x2["resumen"] == "Resumen IA 2" and x2["riesgo"] == "alto"
    assert x2["cita_riesgo"] != "esto no está en el texto"  # una cita inventada se descarta
    garantia = next(r for r in d["reglas"] if r["nombre"] == "Garantía de cumplimiento")
    assert garantia["resultado"] == "cumple" and garantia["clausula_id"] == d["clausulas"][2]["id"]
    assert falso.llamadas[0]["model"] == s.ia_modelo


async def test_si_la_ia_falla_usa_reglas(asistente, mundo, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "ia_proveedor", "claude")
    monkeypatch.setattr(s, "anthropic_api_key", "sk-prueba")
    monkeypatch.setattr(ia, "_cliente", lambda: _ClaudeFalso(fallar=True))
    c = (await subir(asistente)).json()
    d = (await asistente.get(f"{API}/contratos/{c['id']}")).json()
    assert d["etapa"] == "listo" and d["analizado_con"] == "reglas (respaldo)"
    assert d["riesgos"]["alto"] == 3


async def test_sin_llave_es_error_de_ia(monkeypatch):
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    try:
        ia._cliente()
        raise AssertionError("debió fallar")
    except ia.ErrorIA:
        pass


async def test_reglas_crud_y_reevaluacion(abogado, asistente, mundo):
    c = (await subir(asistente, "confidencialidad", "Paso del Norte")).json()
    assert (await asistente.post(f"{API}/reglas", json={"nombre": "X", "descripcion": "Y"})).status_code == 403
    malo = await abogado.post(f"{API}/reglas", json={"nombre": "X", "descripcion": "Y", "verificacion": {"tipo": "otro"}})
    assert malo.status_code == 422
    r = await abogado.post(f"{API}/reglas", json={"nombre": "Pide no contratación", "descripcion": "Debe prohibir contratar personal",
                                                   "verificacion": {"tipo": "requiere_texto", "patron": "no podra contratar"}})
    assert r.status_code == 201
    regla = r.json()
    d = (await abogado.get(f"{API}/contratos/{c['id']}")).json()
    assert {x["nombre"]: x["resultado"] for x in d["reglas"]}["Pide no contratación"] == "cumple"
    r = await abogado.put(f"{API}/reglas/{regla['id']}", json={**{k: regla[k] for k in ("nombre", "descripcion", "verificacion")},
                                                                "activa": False, "version": 1})
    assert r.json()["activa"] is False
    d = (await abogado.get(f"{API}/contratos/{c['id']}")).json()
    assert "Pide no contratación" not in {x["nombre"] for x in d["reglas"]}
    assert len((await asistente.get(f"{API}/reglas")).json()) == 7
    assert (await abogado.delete(f"{API}/reglas/{regla['id']}")).status_code == 204
    assert len((await asistente.get(f"{API}/reglas")).json()) == 6


async def test_busqueda_literal_y_semantica(asistente, ajeno, mundo):
    await subir(asistente)
    await subir(asistente, "servicios", "Distribuidora Norteña")
    r = (await asistente.get(f"{API}/buscar", params={"q": "renovara automaticamente"})).json()
    assert r[0]["puntaje"] == 1.0 and r[0]["clausula_titulo"] == "Renovación" and "automáticamente" in r[0]["fragmento"]
    sem = (await asistente.get(f"{API}/buscar", params={"q": "intereses por pago tardío de la renta"})).json()
    assert any(x["clausula_titulo"] == "Intereses moratorios" for x in sem[:5])
    assert (await ajeno.get(f"{API}/buscar", params={"q": "renovara automaticamente"})).json() == []


async def test_dashboard(asistente, mundo):
    await subir(asistente)
    res = (await asistente.get(f"{API}/dashboard/resumen")).json()
    assert res["contratos_pendientes"] == 1 and res["riesgos_altos_semana"] == 3 and res["clausulas_por_revisar"] == 5
    act = (await asistente.get(f"{API}/dashboard/actividad")).json()
    assert {a["accion"] for a in act} >= {"subir", "analizar"}


async def test_derechos_arco_del_cliente(abogado, asistente, mundo):
    c = (await subir(asistente)).json()
    await subir(asistente, "laboral", "Otro Cliente")
    assert len((await asistente.get(f"{API}/clientes")).json()) == 2
    assert (await asistente.get(f"{API}/clientes/Café La Nogalera/exportar")).status_code == 403
    r = await abogado.get(f"{API}/clientes/café la nogalera/exportar")
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        nombres = z.namelist()
        assert any(n.endswith("datos.json") for n in nombres) and any(n.endswith(".pdf") for n in nombres)
    assert (await abogado.delete(f"{API}/clientes/Café La Nogalera", params={"confirmacion": "otro"})).status_code == 422
    assert (await abogado.delete(f"{API}/clientes/Café La Nogalera", params={"confirmacion": "café la nogalera"})).status_code == 204
    assert (await abogado.get(f"{API}/contratos/{c['id']}")).status_code == 404
    assert (await abogado.get(f"{API}/clientes/Café La Nogalera/exportar")).status_code == 404
    assert (await abogado.get(f"{API}/contratos")).json()["total"] == 1


async def test_auth_basico(anonimo, abogado, mundo):
    assert (await anonimo.get(f"{API}/contratos")).status_code == 401
    me = (await abogado.get(f"{API}/auth/me")).json()
    assert me["rol"] == "abogado"
    salud = (await anonimo.get(f"{API}/salud")).json()
    assert salud["estado"] == "ok" and salud["ia"] == "reglas"
