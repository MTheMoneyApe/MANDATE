FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1
COPY requirements.txt .
RUN --mount=type=secret,id=pip_ca,required=false \
    if [ -f /run/secrets/pip_ca ]; then export PIP_CERT=/run/secrets/pip_ca; fi; \
    pip install --no-cache-dir -r requirements.txt && pip check \
    && useradd --system --uid 10001 quant
COPY --chown=quant:quant quant_engine ./quant_engine
COPY --chown=quant:quant data ./data
USER quant
CMD ["sh", "-c", "exec uvicorn quant_engine.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
