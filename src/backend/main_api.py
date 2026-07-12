import os
import uuid
import datetime
from dotenv import load_dotenv
from fastapi import FastAPI, status, Form, File, UploadFile, Header, HTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from typing import List, Optional
from fastapi.middleware.cors import CORSMiddleware
import logging
import uvicorn
from utils import get_firestore_db, upload_to_gcs, BUCKET_NAME, PROJECT_ID
import io
import json
import httpx
import asyncio
from google.cloud import tasks_v2, storage

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="yumegumi API")

logger.info(f"Startup: PROJECT_ID={PROJECT_ID}, BUCKET_NAME={BUCKET_NAME} (CI/CD Automated Deployment Test - v2)")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def proxy_gcs_urls(text_or_list, session_id: str):
    prefix_gs = f"gs://{BUCKET_NAME}/{session_id}/"
    prefix_http = f"https://storage.googleapis.com/{BUCKET_NAME}/{session_id}/"
    api_base = os.getenv("API_BASE_URL", "http://localhost:8000").rstrip("/")
    absolute_proxy_prefix = f"{api_base}/api/v1/sessions/{session_id}/files/"

    if isinstance(text_or_list, list):
        ret = []
        for url in text_or_list:
            if url.startswith(prefix_gs):
                ret.append(url.replace(prefix_gs, absolute_proxy_prefix))
            elif url.startswith(prefix_http):
                ret.append(url.replace(prefix_http, absolute_proxy_prefix))
            else:
                ret.append(url)
        return ret
    elif isinstance(text_or_list, str):
        text = text_or_list
        text = text.replace(prefix_gs, absolute_proxy_prefix)
        text = text.replace(prefix_http, absolute_proxy_prefix)
        return text
    return text_or_list


def get_db():
    return get_firestore_db()


@app.post("/api/v1/sessions", status_code=status.HTTP_201_CREATED)
def create_session():
    """F-001: セッション作成"""
    session_id = str(uuid.uuid4())
    created_at = datetime.datetime.now(datetime.timezone.utc).isoformat()

    try:
        db = get_db()
        db.collection("SESSIONS").document(session_id).set({"created_at": created_at})
        logger.info(f"Successfully created session in Firestore: {session_id}")
    except Exception as e:
        logger.error(f"Firestore error: {e}")
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "サーバー内部で予期せぬエラーが発生しました。"
                }
            }
        )

    return {"session_id": session_id, "created_at": created_at}


@app.post(
    "/api/v1/sessions/{session_id}/messages", status_code=status.HTTP_202_ACCEPTED
)
async def send_message(
    session_id: str,
    content: str = Form(...),
    files: Optional[List[UploadFile]] = File(None),
):
    """F-002: チャットメッセージ送信"""
    task_id = f"task_{uuid.uuid4().hex}"

    image_urls = []
    if files:

        for f in files:
            data = await f.read()
            ext = f.filename.split(".")[-1] if "." in f.filename else "png"
            image_id = uuid.uuid4().hex
            file_path = f"images/{image_id}.{ext}"
            uri = upload_to_gcs(session_id, file_path, data, f.content_type)
            if uri:
                image_urls.append(uri)

    payload = {
        "session_id": session_id,
        "task_id": task_id,
        "content": content,
        "image_urls": image_urls,
    }

    project = PROJECT_ID
    location = os.getenv("GCP_REGION", "asia-northeast1")
    queue = os.getenv("TASK_QUEUE_NAME", "agent-tasks")
    worker_url = os.getenv("WORKER_URL", "http://localhost:8001/internal/process_task")

    try:
        if os.getenv("ENV") != "local" and project:
            client = tasks_v2.CloudTasksClient()
            parent = client.queue_path(project, location, queue)
            task = {
                "http_request": {
                    "http_method": tasks_v2.HttpMethod.POST,
                    "url": worker_url,
                    "headers": {"Content-type": "application/json"},
                    "body": json.dumps(payload).encode(),
                }
            }
            service_account_email = os.getenv("SERVICE_ACCOUNT_EMAIL")
            if service_account_email:
                task["http_request"]["oidc_token"] = {
                    "service_account_email": service_account_email
                }
            client.create_task(request={"parent": parent, "task": task})
            logger.info(f"Task enqueued to Cloud Tasks: {task_id}")
        else:
            raise Exception("Local environment fallback")
    except Exception as e:
        logger.info(f"Using local async HTTP fallback for task {task_id} ({e})")

        async def call_worker():
            try:
                async with httpx.AsyncClient() as client:
                    await client.post(worker_url, json=payload, timeout=10.0)
            except Exception as inner_e:
                logger.error(f"Failed to call worker: {inner_e}")

        asyncio.create_task(call_worker())

    return {"task_id": task_id, "status": "processing"}


@app.get("/api/v1/sessions/{session_id}/tasks/{task_id}")
async def get_task_status(session_id: str, task_id: str):
    """F-003: タスク状態確認"""
    db = get_firestore_db()
    task_doc = db.collection("TASKS").document(task_id).get()

    if not task_doc.exists:

        return JSONResponse(
            status_code=404,
            content={
                "error": {
                    "code": "TASK_NOT_FOUND",
                    "message": "指定されたタスクが見つかりません。",
                }
            },
        )

    task_data = task_doc.to_dict()
    status_val = task_data.get("status")

    response_data = {
        "task_id": task_id,
        "status": status_val,
        "message": task_data.get("message", ""),
    }

    if status_val == "completed":
        message_id = task_data.get("message_id")
        result = {}
        if message_id:
            msg_doc = db.collection("CHAT_MESSAGES").document(message_id).get()
            if msg_doc.exists:
                msg_data = msg_doc.to_dict()
                result["message_id"] = message_id
                result["response"] = {
                    "role": msg_data.get("role"),
                    "content": proxy_gcs_urls(msg_data.get("content", ""), session_id),
                    "image_urls": proxy_gcs_urls(
                        msg_data.get("image_urls", []), session_id
                    ),
                    "timestamp": msg_data.get("timestamp"),
                }

        if "generated_data" in task_data:
            result["generated_data"] = task_data["generated_data"]

        if result:
            response_data["result"] = result

    elif status_val == "failed":
        response_data["result"] = {
            "error_code": task_data.get("error_code", "UNKNOWN_ERROR"),
            "error_message": task_data.get("message", "エラーが発生しました"),
        }

    return response_data


@app.get("/api/v1/sessions/{session_id}/messages")
async def get_messages(session_id: str):
    """F-004: チャット履歴取得"""
    db = get_firestore_db()

    session_doc = db.collection("SESSIONS").document(session_id).get()
    if not session_doc.exists:

        return JSONResponse(
            status_code=404,
            content={
                "error": {
                    "code": "SESSION_NOT_FOUND",
                    "message": "指定されたセッションが見つかりません。",
                }
            },
        )

    messages_query = (
        db.collection("CHAT_MESSAGES").where("session_id", "==", session_id).get()
    )

    messages = []
    for doc in messages_query:
        data = doc.to_dict()
        messages.append(
            {
                "message_id": doc.id,
                "role": data.get("role"),
                "content": proxy_gcs_urls(data.get("content", ""), session_id),
                "image_urls": proxy_gcs_urls(data.get("image_urls", []), session_id),
                "timestamp": data.get("timestamp"),
            }
        )

    messages.sort(key=lambda x: x["timestamp"] if x["timestamp"] else "")

    return {"messages": messages}


@app.get("/api/v1/sessions/{session_id}/models")
async def get_models(
    session_id: str, x_session_id: Optional[str] = Header(None, alias="X-Session-ID")
):
    """F-005: モデル履歴取得"""
    actual_session_id = x_session_id or session_id
    db = get_firestore_db()

    session_doc = db.collection("SESSIONS").document(actual_session_id).get()
    if not session_doc.exists:

        return JSONResponse(
            status_code=404,
            content={
                "error": {
                    "code": "SESSION_NOT_FOUND",
                    "message": "指定されたセッションが見つかりません。",
                }
            },
        )

    models_query = (
        db.collection("FURNITURE_MODELS")
        .where("session_id", "==", actual_session_id)
        .get()
    )

    models = []
    for doc in models_query:
        data = doc.to_dict()
        models.append(
            {
                "model_id": doc.id,
                "version_number": data.get("version_number"),
                "has_obj": data.get("has_obj", False),
                "has_parts_list": data.get("has_parts_list", False),
                "has_assembly_steps": data.get("has_assembly_steps", False),
                "updated_at": data.get("updated_at"),
            }
        )

    models.sort(key=lambda x: x["version_number"])

    return {"models": models}


@app.get("/api/v1/sessions/{session_id}/models/{version_number}/parts")
async def get_parts_list(
    session_id: str,
    version_number: int,
    x_session_id: Optional[str] = Header(None, alias="X-Session-ID"),
):
    """F-006: 部品リスト取得"""
    actual_session_id = x_session_id or session_id

    try:
        storage_client = storage.Client(project=PROJECT_ID)
        bucket = storage_client.bucket(BUCKET_NAME)
        blob_name = f"{actual_session_id}/{version_number}/parts_list.json"
        blob = bucket.blob(blob_name)

        if not blob.exists():

            return JSONResponse(
                status_code=404,
                content={
                    "error": {
                        "code": "RESOURCE_NOT_FOUND",
                        "message": "要求されたデータは未生成か存在しません。",
                    }
                },
            )

        file_bytes = blob.download_as_bytes()
        data = json.loads(file_bytes.decode("utf-8"))
        if isinstance(data, list):
            return {"parts": data}
        return data
    except Exception as e:
        logger.error(f"Error serving parts list: {e}")
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "サーバー内部で予期せぬエラーが発生しました。"
                }
            }
        )


@app.get("/api/v1/sessions/{session_id}/models/{version_number}/model")
async def get_3d_model(
    session_id: str,
    version_number: int,
    x_session_id: Optional[str] = Header(None, alias="X-Session-ID"),
):
    """F-007: 3Dモデルデータ取得"""
    actual_session_id = x_session_id or session_id

    try:
        storage_client = storage.Client(project=PROJECT_ID)
        bucket = storage_client.bucket(BUCKET_NAME)
        blob_name = f"{actual_session_id}/{version_number}/model.obj"
        blob = bucket.blob(blob_name)

        if not blob.exists():

            return JSONResponse(
                status_code=404,
                content={
                    "error": {
                        "code": "RESOURCE_NOT_FOUND",
                        "message": "要求されたデータは未生成か存在しません。",
                    }
                },
            )

        file_bytes = blob.download_as_bytes()
        return StreamingResponse(io.BytesIO(file_bytes), media_type="text/plain")
    except Exception as e:
        logger.error(f"Error serving 3d model: {e}")
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "サーバー内部で予期せぬエラーが発生しました。"
                }
            }
        )


@app.get("/api/v1/sessions/{session_id}/models/{version_number}/assembly")
async def get_assembly_steps(
    session_id: str,
    version_number: int,
    x_session_id: Optional[str] = Header(None, alias="X-Session-ID"),
):
    """F-008: 組み立て手順取得"""
    actual_session_id = x_session_id or session_id

    try:
        storage_client = storage.Client(project=PROJECT_ID)
        bucket = storage_client.bucket(BUCKET_NAME)
        blob_name = f"{actual_session_id}/{version_number}/assembly_steps.json"
        blob = bucket.blob(blob_name)

        if not blob.exists():

            return JSONResponse(
                status_code=404,
                content={
                    "error": {
                        "code": "RESOURCE_NOT_FOUND",
                        "message": "要求されたデータは未生成か存在しません。",
                    }
                },
            )

        file_bytes = blob.download_as_bytes()
        return json.loads(file_bytes.decode("utf-8"))
    except Exception as e:
        logger.error(f"Error serving assembly steps: {e}")
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "サーバー内部で予期せぬエラーが発生しました。"
                }
            }
        )


@app.get("/api/v1/sessions/{session_id}/files/{file_path:path}")
async def get_session_file(session_id: str, file_path: str):
    """F-005: セッション内ファイル取得 (GCSプロキシ)"""

    try:
        storage_client = storage.Client(project=PROJECT_ID)
        bucket = storage_client.bucket(BUCKET_NAME)
        blob_name = f"{session_id}/{file_path}"
        blob = bucket.blob(blob_name)

        if not blob.exists():

            raise HTTPException(status_code=404, detail="File not found")

        content_type = blob.content_type or "application/octet-stream"
        file_bytes = blob.download_as_bytes()

        return StreamingResponse(io.BytesIO(file_bytes), media_type=content_type)
    except Exception as e:
        logger.error(f"Error serving file {file_path}: {e}")
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "サーバー内部で予期せぬエラーが発生しました。"
                }
            }
        )


if __name__ == "__main__":
    uvicorn.run("main_api:app", host="0.0.0.0", port=8000, reload=True)
