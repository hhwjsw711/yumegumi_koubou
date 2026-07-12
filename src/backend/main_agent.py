import asyncio
import datetime
import logging
import yaml
import os
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
import uvicorn
from dotenv import load_dotenv
from google.antigravity import Agent, LocalAgentConfig
from google.antigravity.hooks import policy
from google.antigravity.types import Image
from google.cloud import storage
import re
import requests
import time
from utils import (
    PROJECT_ID,
    get_firestore_db,
    download_conversation_from_gcs,
    upload_conversation_to_gcs,
)
from utils.agent_tools import AgentTools
from utils.metrics import MetricsTracker

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def download_image_bytes(url: str) -> tuple[bytes, str] | None:
    """Download GCS images with service account credentials, with HTTP fallback."""
    bucket_name = None
    blob_name = None

    if url.startswith("gs://"):
        bucket_name, _, blob_name = url[5:].partition("/")
    elif url.startswith("https://storage.googleapis.com/"):
        bucket_name, _, blob_name = url[
            len("https://storage.googleapis.com/") :
        ].partition("/")

    if bucket_name and blob_name:
        storage_client = storage.Client(project=PROJECT_ID)
        blob = storage_client.bucket(bucket_name).blob(blob_name)
        if not blob.exists():
            logger.warning(
                "Image blob was not found in GCS: %s/%s", bucket_name, blob_name
            )
            return None

        content_type = blob.content_type
        if not content_type:
            content_type = (
                "image/png" if blob_name.lower().endswith(".png") else "image/jpeg"
            )
        return blob.download_as_bytes(), content_type

    if url.startswith("http://") or url.startswith("https://"):
        resp = requests.get(url, timeout=5)
        if resp.status_code == 200:
            return resp.content, resp.headers.get("Content-Type", "image/jpeg")
        logger.warning("Failed to fetch image over HTTP: status=%s", resp.status_code)

    return None


def create_antigravity_image(image_bytes: bytes, mime_type: str) -> Image:
    """Create an Antigravity Image using the current SDK schema."""
    try:
        return Image(data=image_bytes, mime_type=mime_type)
    except Exception as data_error:
        try:
            return Image(image_bytes=image_bytes, mime_type=mime_type)
        except Exception:
            raise data_error


def extract_image_urls_from_text(text: str) -> list[str]:
    if not text:
        return []
    urls = re.findall(
        r"(?:gs://[^\s\)\]]+|https://storage\.googleapis\.com/[^\s\)\]]+|https?://[^\s\)\]]+/api/v1/sessions/[^\s\)\]]+/files/[^\s\)\]]+)",
        text,
    )
    return [url.rstrip("。,.、") for url in urls]


def canonical_image_url_key(url: str) -> str:
    if url.startswith("https://storage.googleapis.com/"):
        return f"gs://{url[len('https://storage.googleapis.com/'):]}"
    marker = "/api/v1/sessions/"
    if marker in url and "/files/" in url:
        return url[url.index(marker) :]
    return url


def unique_urls(urls: list[str]) -> list[str]:
    seen = set()
    unique = []
    for url in urls:
        if not url:
            continue
        key = canonical_image_url_key(url)
        if key in seen:
            continue
        seen.add(key)
        unique.append(url)
    return unique


async def run_orchestrator(
    session_id: str, task_id: str, content: str, image_urls: list[str]
):
    """
    バックグラウンドで実行されるエージェント処理
    """
    db = get_firestore_db()
    total_start_time = time.perf_counter()
    metrics_tracker = MetricsTracker()

    try:
        task_ref = db.collection("TASKS").document(task_id)
        task_doc = task_ref.get()
        if task_doc.exists and task_doc.to_dict().get("status") == "completed":
            logger.info(f"Task {task_id} already completed; skipping duplicate worker execution.")
            return

        # 1. TASKS テーブルを processing に更新
        task_ref.set(
            {
                "session_id": session_id,
                "status": "processing",
                "message": "thinking",
                "user_message_id": f"user_{task_id}",
                "model_message_id": f"model_{task_id}",
                "created_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            },
            merge=True,
        )

        # 2. CHAT_MESSAGES にユーザーメッセージを保存
        user_message_id = f"user_{task_id}"
        db.collection("CHAT_MESSAGES").document(user_message_id).set(
            {
                "session_id": session_id,
                "role": "user",
                "content": content,
                "image_urls": image_urls,
                "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            }
        )

        # 3. Antigravity Agent の実行
        config_path = os.path.join(os.path.dirname(__file__), "config", "agent.yaml")
        with open(config_path, "r", encoding="utf-8") as f:
            full_config = yaml.safe_load(f)
            orch_config = full_config.get("agents", {}).get("orchestrator", {})

        tools_instance = AgentTools(session_id, task_id, metrics_tracker)

        session_dir = os.path.join(os.path.dirname(__file__), "data", "sessions")
        os.makedirs(session_dir, exist_ok=True)

        session_ref = db.collection("SESSIONS").document(session_id)
        session_doc = session_ref.get()
        conversation_id = None
        if session_doc.exists:
            conversation_id = session_doc.to_dict().get("conversation_id")
            if conversation_id:
                local_conv_path = os.path.join(session_dir, f"{conversation_id}.db")
                download_conversation_from_gcs(conversation_id, local_conv_path)

        agent_args = {
            "system_instructions": orch_config.get("instruction", ""),
            "tools": [
                tools_instance.generate_image_with_nanobanana,
                tools_instance.generate_obj_reference_four_view,
                tools_instance.generate_3d_model,
                tools_instance.generate_assembly_manual,
            ],
            "policies": [
                policy.allow("generate_image_with_nanobanana"),
                policy.allow("generate_obj_reference_four_view"),
                policy.allow("generate_3d_model"),
                policy.allow("generate_assembly_manual"),
                policy.deny_all(),
            ],
            "model": orch_config.get("model", "gemini-3.5-flash"),
            "save_dir": session_dir,
        }
        if conversation_id:
            agent_args["conversation_id"] = conversation_id

        # 過去の画像を読み込む
        chat_input = []
        try:
            past_msgs_ref = (
                db.collection("CHAT_MESSAGES")
                .where("session_id", "==", session_id)
                .get()
            )
            past_msgs = sorted(
                past_msgs_ref, key=lambda x: x.to_dict().get("timestamp", "")
            )
            past_urls = []
            for msg in past_msgs:
                d = msg.to_dict()
                if d.get("role") == "model":
                    urls = d.get("image_urls", []) or []
                    urls.extend(extract_image_urls_from_text(d.get("content", "")))
                    past_urls.extend(urls)

            # 直近の2枚までを対象にする
            past_urls = unique_urls(past_urls)[-2:]

            for u in past_urls:
                image_data = download_image_bytes(u)
                if image_data:
                    image_bytes, mime_type = image_data
                    chat_input.append(create_antigravity_image(image_bytes, mime_type))
            if past_urls:
                chat_input.insert(
                    0,
                    "【システムからの補足】これは過去にあなたが生成した画像です。必要に応じてこれを視覚的に参照し、ユーザーの修正要望（例：背もたれを長くする等）を具体的なテキストプロンプトに反映させてください。",
                )
        except Exception as e:
            logger.error(f"Failed to load past images: {e}")

        chat_input.append(content)

        # 渡された image_urls (ユーザーがアップロードした画像) を取得して追加する
        for u in image_urls:
            try:
                image_data = download_image_bytes(u)
                if image_data:
                    image_bytes, mime_type = image_data
                    chat_input.append(create_antigravity_image(image_bytes, mime_type))
            except Exception as e:
                logger.error(f"Failed to fetch uploaded image {u}: {e}")

        config = LocalAgentConfig(**agent_args)
        logger.info("Starting Antigravity Agent...")
        async with Agent(config) as agent:
            agent_start_time = time.perf_counter()
            
            # model output errorが発生した場合は最大2回リトライ
            max_retries = 2
            agent_reply = None
            for attempt in range(max_retries + 1):
                try:
                    response = await agent.chat(chat_input)
                    agent_reply = await response.text()
                    break
                except Exception as chat_err:
                    err_msg = str(chat_err)
                    if "model output" in err_msg and attempt < max_retries:
                        logger.warning(f"model output error (attempt {attempt+1}), retrying: {chat_err}")
                        await asyncio.sleep(2)
                        continue
                    raise
            
            if not conversation_id and agent.conversation_id:
                conversation_id = agent.conversation_id
                session_ref.set({"conversation_id": conversation_id}, merge=True)
                logger.info(f"Saved new conversation_id to session: {conversation_id}")

            agent_duration = time.perf_counter() - agent_start_time
            metrics_tracker.add_custom_metric("orchestrator_agent", agent_duration)

            # 画像生成ツールが保存したURLを正本にし、本文中URLは補助として拾う。
            model_image_urls = unique_urls(
                tools_instance.get_generated_image_urls()
                + extract_image_urls_from_text(agent_reply)
            )

        # Agentが終了し状態が保存された後、最新の状態をGCSに同期する
        if conversation_id:
            local_conv_path = os.path.join(session_dir, f"{conversation_id}.db")
            upload_conversation_to_gcs(conversation_id, local_conv_path)

        # 4. CHAT_MESSAGES にモデルの回答を保存
        model_message_id = f"model_{task_id}"
        db.collection("CHAT_MESSAGES").document(model_message_id).set(
            {
                "session_id": session_id,
                "role": "model",
                "content": agent_reply,
                "image_urls": model_image_urls,
                "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            }
        )

        # 5. TASKS テーブルを completed に更新
        total_duration = time.perf_counter() - total_start_time
        metrics_summary = metrics_tracker.get_summary()
        metrics_summary["total_processing_time_sec"] = round(total_duration, 2)

        db.collection("TASKS").document(task_id).set(
            {
                "status": "completed",
                "message": "Agent execution completed",
                "message_id": model_message_id,
                "user_message_id": user_message_id,
                "model_message_id": model_message_id,
                "metrics": metrics_summary,
                "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            },
            merge=True,
        )

        logger.info(f"Task {task_id} completed successfully.")

    except Exception as e:
        logger.error(f"Error in agent task {task_id}: {e}")
        try:
            db.collection("TASKS").document(task_id).set(
                {
                    "status": "failed",
                    "message": str(e),
                    "error_code": "AGENT_ERROR",
                    "updated_at": datetime.datetime.now(
                        datetime.timezone.utc
                    ).isoformat(),
                },
                merge=True,
            )
        except Exception as inner_e:
            logger.error(f"Failed to update task status to failed: {inner_e}")


app = FastAPI(title="yumegumi Agent Worker")


@app.post("/internal/process_task")
async def process_task(request: Request):
    """
    Cloud Tasks またはローカルAPIからの非同期呼び出しを受け付けるワーカーエンドポイント。
    """
    try:
        payload = await request.json()
        session_id = payload.get("session_id")
        task_id = payload.get("task_id")
        content = payload.get("content")
        image_urls = payload.get("image_urls", [])

        if not all([session_id, task_id, content]):
            return JSONResponse(
                status_code=400, content={"error": "Missing required fields"}
            )

        logger.info(f"Starting agent processing for task {task_id}")

        # バックグラウンドで実行せず、Cloud Run WorkerとしてHTTPリクエスト内で完了させる
        await run_orchestrator(
            session_id=session_id,
            task_id=task_id,
            content=content,
            image_urls=image_urls,
        )

        return {"status": "success"}

    except Exception as e:
        logger.error(f"Error in process_task: {e}")
        return JSONResponse(status_code=500, content={"error": str(e)})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8001))
    uvicorn.run("main_agent:app", host="0.0.0.0", port=port, reload=True)
