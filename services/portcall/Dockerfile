# Build from the repository root: docker build -f services/portcall/Dockerfile .
FROM python:3.11-slim

WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORTCALL_MIGRATIONS_DIR=/app/db/migrations \
    PORTCALL_SAMPLE_FEED=/app/data/sample/demo_feed.nmea

COPY services/portcall/pyproject.toml services/portcall/
COPY services/portcall/portcall services/portcall/portcall
RUN pip install ./services/portcall

COPY db/migrations db/migrations
COPY data/sample data/sample

RUN useradd --system --uid 10001 portcall
USER portcall

EXPOSE 8090
CMD ["uvicorn", "portcall.api.main:app", "--host", "0.0.0.0", "--port", "8090"]
