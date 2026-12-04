# Scam Shield server. Configure with environment variables (see .env.example):
#   docker build -t scam-shield .
#   docker run -p 8000:8000 -e ANTHROPIC_API_KEY=... -e API_TOKEN=... scam-shield
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY static ./static
RUN useradd --create-home scamshield
USER scamshield
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
