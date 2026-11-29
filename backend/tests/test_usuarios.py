API = "/api/v1"


async def test_gestion_de_usuarios(abogado, mundo):
    r = await abogado.post(f"{API}/usuarios", json={"nombre_completo": "Nueva", "correo": "nueva@x.mx",
                                                    "contrasena": "Muy-Segura-2026", "rol": "asistente"})
    assert r.status_code == 201
    dup = await abogado.post(f"{API}/usuarios", json={"nombre_completo": "Nueva", "correo": "NUEVA@x.mx",
                                                      "contrasena": "Muy-Segura-2026", "rol": "asistente"})
    assert dup.status_code == 409
    debil = await abogado.post(f"{API}/usuarios", json={"nombre_completo": "N", "correo": "n2@x.mx",
                                                        "contrasena": "aaaaaaaaaaaa", "rol": "asistente"})
    assert debil.json()["codigo"] == "contrasena_debil"
    uid = r.json()["id"]
    assert (await abogado.patch(f"{API}/usuarios/{uid}", json={"activo": False})).json()["activo"] is False
    yo = (await abogado.get(f"{API}/auth/me")).json()["id"]
    assert (await abogado.patch(f"{API}/usuarios/{yo}", json={"activo": False})).status_code == 400
    assert len((await abogado.get(f"{API}/usuarios")).json()) == 3


async def test_usuario_desactivado_pierde_acceso(abogado, asistente, mundo):
    await abogado.patch(f"{API}/usuarios/{mundo.asistente.id}", json={"activo": False})
    assert (await asistente.get(f"{API}/contratos")).status_code == 401
