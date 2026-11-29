"""Límite de intentos por IP con ventana deslizante en memoria.

Suficiente para una instancia. Con varias réplicas debe moverse a Redis.
"""

import time
from collections import defaultdict, deque


class Limitador:
    def __init__(self, maximo: int, ventana_s: int = 60):
        self.maximo = maximo
        self.ventana = ventana_s
        self._eventos: dict[str, deque[float]] = defaultdict(deque)

    def permitir(self, clave: str) -> bool:
        ahora = time.monotonic()
        q = self._eventos[clave]
        while q and ahora - q[0] > self.ventana:
            q.popleft()
        if len(q) >= self.maximo:
            return False
        q.append(ahora)
        return True

    def reiniciar(self) -> None:
        self._eventos.clear()
