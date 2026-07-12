FROM python:3.11-slim

WORKDIR /app

# Install system dependencies if any needed
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

# Install python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY . .

# Set environment variables
ENV PYTHONUNBUFFERED=1

# By default, run the API server. 
# Cloud Run worker service should override the entrypoint/cmd to run main_agent.py
CMD uvicorn main_api:app --host 0.0.0.0 --port ${PORT:-8080}
