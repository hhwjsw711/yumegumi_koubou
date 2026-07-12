#!/bin/bash
set -e

# このスクリプトは infra/ ディレクトリに配置されているため、
# 相対パスはすべて infra/ を起点とする

# スクリプトのディレクトリを取得 (どこから呼ばれても正しく動作する)
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

# Set target GCP project for yumegumi-koubou deployment
PROJECT_ID="yumegumi-koubou"
REGION="asia-northeast1"
# Ensure gcloud uses the correct project
gcloud config set project "$PROJECT_ID"
# Load local environment variables if .env exists (プロジェクトルートの .env を読む)
if [ -f "$ROOT_DIR/.env" ]; then
  export $(cat "$ROOT_DIR/.env" | sed 's/\r$//' | grep -v '^#' | xargs)
fi

echo "=== 1. Terraform によるベースインフラの適用 ==="
cd "$SCRIPT_DIR"
terraform init -upgrade
terraform apply -auto-approve -var="project_id=$PROJECT_ID" -var="gemini_api_key=$GEMINI_API_KEY"

# Terraform output からリソース情報を取得
API_URL=$(terraform output -raw api_url)
echo "API URL: $API_URL"

echo "=== 2. バックエンドAPIのデプロイ ==="
cd "$ROOT_DIR/backend"
gcloud run deploy yumegumi-api \
  --source . \
  --region $REGION \
  --project $PROJECT_ID \
  --quiet

echo "=== 3. バックエンドWorkerのデプロイ ==="
gcloud run deploy yumegumi-worker \
  --source . \
  --region $REGION \
  --project $PROJECT_ID \
  --command="uvicorn" \
  --args="main_agent:app,--host,0.0.0.0,--port,8080" \
  --quiet

cd "$ROOT_DIR"

echo "=== 4. API_BASE_URL の注入 ==="
gcloud run services update yumegumi-api \
  --region $REGION \
  --project $PROJECT_ID \
  --update-env-vars "API_BASE_URL=$API_URL" \
  --quiet

echo "=== デプロイ完了 ==="
echo "API URL: $API_URL"
