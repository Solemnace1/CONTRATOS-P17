FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
# Tesseract con español para leer PDF escaneados.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-spa \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN useradd --create-home --uid 10001 app
COPY pyproject.toml ./
COPY app ./app
RUN pip install .
COPY alembic.ini seed.py ./
COPY alembic ./alembic
COPY ejemplos ./ejemplos
RUN mkdir -p /app/data/contratos && chown -R app /app/data
USER app
EXPOSE 8000
# Migraciones al arrancar y después la API. Los contratos que quedaron a medias se retoman solos.
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
