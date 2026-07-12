import uuid
import logging
import time
import base64
import os
import re
from pathlib import Path
from urllib.parse import urlparse

import google.auth
from google.auth.transport.requests import Request
from google.cloud import storage
import requests

from utils import upload_to_gcs, get_firestore_db, BUCKET_NAME, PROJECT_ID
from utils.agent_workflows import (
    run_3d_generation_workflow,
    run_manual_generation_workflow,
)
from utils.metrics import MetricsTracker

logger = logging.getLogger(__name__)

CONCEPT_IMAGE_PROMPT_PATH = (
    Path(__file__).resolve().parent.parent
    / "config"
    / "prompts"
    / "adk"
    / "image-concept.txt"
)
OBJ_REFERENCE_FOUR_VIEW_PROMPT_PATH = (
    Path(__file__).resolve().parent.parent
    / "config"
    / "prompts"
    / "adk"
    / "image"
    / "image.txt"
)
DEFAULT_CONCEPT_IMAGE_PROMPT = """DIY家具、小物の完成イメージを、ユーザー確認用に1枚作成してください。

ルール：

- テキストのみが入力された場合は、テキストに従って自然な完成予想図を生成してください。
- 画像が入力された場合は、その画像にあるDIY家具、小物の雰囲気や構造を尊重してください。
- テキストと画像が入力された場合は、画像を元にテキストの変更点を反映してください。
- 背景は明るくシンプルにし、家具の全体像が分かる角度で表示してください。
- 人物、過度な装飾、ドラマチックな照明、構造を隠す濃い影は避けてください。
- 4ビューや分解図ではなく、ユーザーが完成イメージを確認しやすい自然な1枚にしてください。
"""
DEFAULT_OBJ_REFERENCE_FOUR_VIEW_PROMPT = """DIY家具、小物の3D再構築用に、きれいな参照画像を1枚作成してください。

ルール：

- テキストのみが入力された場合はテキストに従ってシンプルなDIY家具、小物を生成してください。
- 1枚の画像内に、同一家具の4ビューを作成してください。
- 4ビュー全体で、正面・側面・背面・天面・底面が確認できるようにしてください。
- 背景は無地で明るくし、すべてのビューで縮尺を統一してください。
- 人物、室内背景、ドラマチックな照明、構造を隠すような濃い影は避けてください。
- 部品検出エージェントが、個別の板材、支柱、パネル、ブラケット、金具、接続箇所を推定しやすい画像にしてください。
"""


def _load_prompt(path: Path, default_prompt: str) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except Exception as e:
        logger.warning(f"Failed to load prompt {path}: {e}")
        return default_prompt


def _get_vertex_access_token() -> str:
    credentials, _ = google.auth.default(
        scopes=["https://www.googleapis.com/auth/cloud-platform"]
    )
    credentials.refresh(Request())
    return credentials.token


def _get_vertex_project_id() -> str:
    project_id = (
        os.getenv("VERTEX_PROJECT_ID")
        or os.getenv("GOOGLE_CLOUD_PROJECT")
        or os.getenv("PROJECT_ID")
    )
    if not project_id:
        raise RuntimeError(
            "VERTEX_PROJECT_ID, GOOGLE_CLOUD_PROJECT, or PROJECT_ID is required"
        )
    return project_id


def _get_vertex_endpoint(location: str) -> str:
    if location == "global":
        return "https://aiplatform.googleapis.com"
    return f"https://{location}-aiplatform.googleapis.com"


class AgentTools:
    def __init__(self, session_id: str, task_id: str, metrics_tracker: MetricsTracker):
        self.session_id = session_id
        self.task_id = task_id
        self.metrics_tracker = metrics_tracker
        self.generated_image_urls: list[str] = []

    def get_generated_image_urls(self) -> list[str]:
        return list(dict.fromkeys(self.generated_image_urls))

    def _update_action(self, action: str):
        try:
            db = get_firestore_db()
            db.collection("TASKS").document(self.task_id).update({"message": action})
        except Exception as e:
            logger.warning(f"Failed to update message: {e}")

    def _download_image_bytes(self, url: str) -> tuple[bytes, str] | None:
        bucket_name = None
        blob_name = None

        if url.startswith("gs://"):
            bucket_name, _, blob_name = url[5:].partition("/")
        elif url.startswith("https://storage.googleapis.com/"):
            bucket_name, _, blob_name = url[
                len("https://storage.googleapis.com/") :
            ].partition("/")
        elif url.startswith("http://") or url.startswith("https://"):
            parsed_url = urlparse(url)
            marker = f"/api/v1/sessions/{self.session_id}/files/"
            if parsed_url.path.startswith(marker):
                bucket_name = BUCKET_NAME
                blob_name = f"{self.session_id}/{parsed_url.path[len(marker):]}"

        if bucket_name and blob_name:
            storage_client = storage.Client(project=PROJECT_ID)
            blob = storage_client.bucket(bucket_name).blob(blob_name)
            if not blob.exists():
                logger.warning("Image blob was not found: %s/%s", bucket_name, blob_name)
                return None
            content_type = blob.content_type
            if not content_type:
                content_type = (
                    "image/png" if blob_name.lower().endswith(".png") else "image/jpeg"
                )
            return blob.download_as_bytes(), content_type

        if url.startswith("http://") or url.startswith("https://"):
            resp = requests.get(url, timeout=10)
            if resp.status_code == 200:
                return resp.content, resp.headers.get("Content-Type", "image/jpeg")
            logger.warning("Failed to fetch image over HTTP: status=%s", resp.status_code)

        return None

    def _collect_recent_image_parts(self, limit: int = 1) -> list[dict]:
        try:
            db = get_firestore_db()
            msgs_ref = (
                db.collection("CHAT_MESSAGES")
                .where("session_id", "==", self.session_id)
                .get()
            )
            msgs = sorted(msgs_ref, key=lambda x: x.to_dict().get("timestamp", ""))
            urls = []
            for msg in msgs:
                data = msg.to_dict()
                urls.extend(data.get("image_urls", []) or [])
                urls.extend(
                    re.findall(
                        r"https://storage\.googleapis\.com/[^\s\)\]]+",
                        data.get("content", ""),
                    )
                )

            image_parts = []
            for url in list(dict.fromkeys(urls))[-limit:]:
                image_data = self._download_image_bytes(url)
                if not image_data:
                    continue
                image_bytes, mime_type = image_data
                image_parts.append(
                    {
                        "inlineData": {
                            "mimeType": mime_type,
                            "data": base64.b64encode(image_bytes).decode("ascii"),
                        }
                    }
                )
            return image_parts
        except Exception as e:
            logger.warning("Failed to collect recent image inputs: %s", e)
            return []

    def _generate_vertex_image(
        self,
        prompt: str,
        *,
        base_prompt: str,
        action: str,
        file_suffix: str,
        metric_name: str,
        include_recent_images: bool,
    ) -> str:
        logger.info("Vertex画像生成を呼び出します(%s): %s", metric_name, prompt)
        self._update_action(action)
        start_time = time.perf_counter()
        model_name = os.getenv("NANO_BANANA_PRO_MODEL", "gemini-3-pro-image-preview")
        location = os.getenv("VERTEX_LOCATION", "global")
        try:
            image_prompt = f"{base_prompt}\n\nUser instruction:\n{prompt}"
            request_parts = [{"text": image_prompt}]
            if include_recent_images:
                request_parts.extend(self._collect_recent_image_parts(limit=1))

            project_id = _get_vertex_project_id()
            url = (
                f"{_get_vertex_endpoint(location)}/v1/projects/{project_id}"
                f"/locations/{location}/publishers/google/models/{model_name}:generateContent"
            )
            response = requests.post(
                url,
                headers={
                    "Authorization": f"Bearer {_get_vertex_access_token()}",
                    "Content-Type": "application/json",
                },
                json={
                    "contents": [
                        {
                            "role": "user",
                            "parts": request_parts,
                        }
                    ],
                    "generationConfig": {
                        "temperature": 0.25,
                        "topP": 0.9,
                        "responseModalities": ["IMAGE", "TEXT"],
                        "imageConfig": {
                            "imageSize": "1K",
                            "aspectRatio": "1:1",
                        },
                    },
                },
                timeout=180,
            )
            payload = response.json()
            if not response.ok:
                message = payload.get("error", {}).get(
                    "message", "Vertex AI request failed"
                )
                raise RuntimeError(f"image_generation: {message}")

            parts = (
                payload.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            )
            image_part = next(
                (
                    part
                    for part in parts
                    if part.get("inlineData", {}).get("data")
                    or part.get("inline_data", {}).get("data")
                ),
                None,
            )
            inline_data = (
                image_part.get("inlineData")
                or image_part.get("inline_data")
                if image_part
                else None
            )
            if not inline_data or not inline_data.get("data"):
                finish_reason = payload.get("candidates", [{}])[0].get(
                    "finishReason", payload
                )
                raise RuntimeError(
                    f"image_generation: Vertex response image is empty: {finish_reason}"
                )

            duration = time.perf_counter() - start_time
            usage = payload.get("usageMetadata") or {}
            if usage:
                self.metrics_tracker.add_gemini_metric(
                    metric_name,
                    model_name,
                    duration,
                    int(usage.get("promptTokenCount") or 0),
                    int(usage.get("candidatesTokenCount") or 0),
                )
            else:
                self.metrics_tracker.add_custom_metric(metric_name, duration)

            mime_type = (
                inline_data.get("mimeType")
                or inline_data.get("mime_type")
                or "image/png"
            )
            image_bytes = base64.b64decode(inline_data["data"])
            image_id = uuid.uuid4().hex
            ext = "jpg" if mime_type == "image/jpeg" else "png"
            file_path = f"images/{image_id}_{file_suffix}.{ext}"
            uri = upload_to_gcs(self.session_id, file_path, image_bytes, mime_type)
            if uri:
                self.generated_image_urls.append(uri)
            if uri and uri.startswith("gs://"):
                http_url = uri.replace("gs://", "https://storage.googleapis.com/")
                self._update_action("thinking")
                return f"画像が生成されました: {http_url}"
            self._update_action("thinking")
            return f"画像が生成されました: {uri}"
        except Exception as e:
            logger.error(f"画像生成エラー({metric_name}): {e}")
            self._update_action("thinking")
            return "画像の生成に失敗しました。"
        self._update_action("thinking")
        return "画像データが見つかりませんでした。"

    def generate_image_with_nanobanana(self, prompt: str) -> str:
        """
        ユーザーと完成イメージをすり合わせるためのコンセプト画像を生成し、画像URLを返します。
        テキストのみの場合は新規生成し、直近に画像がある場合はその画像を参考にします。

        Args:
            prompt: 生成したい完成イメージや変更内容を、文脈を含めて具体的に書いた文字列
        Returns:
            生成された画像のURL
        """
        return self._generate_vertex_image(
            prompt,
            base_prompt=_load_prompt(
                CONCEPT_IMAGE_PROMPT_PATH, DEFAULT_CONCEPT_IMAGE_PROMPT
            ),
            action="generating_concept_image",
            file_suffix="concept",
            metric_name="generate_image_with_nanobanana",
            include_recent_images=True,
        )

    def generate_obj_reference_four_view(self, prompt: str) -> str:
        """
        ユーザーがコンセプト画像または入力画像にOKした後、OBJ生成に使いやすい4ビュー参照画像を生成し、画像URLを返します。
        3Dモデル生成の直前確認用です。ユーザーのOKなしにこのツールを呼び出さないでください。

        Args:
            prompt: 確定した家具の種類、形状、寸法、素材、構造、参照すべき画像内容を漏れなく含めた文字列
        Returns:
            生成された4ビュー参照画像のURL
        """
        return self._generate_vertex_image(
            prompt,
            base_prompt=_load_prompt(
                OBJ_REFERENCE_FOUR_VIEW_PROMPT_PATH,
                DEFAULT_OBJ_REFERENCE_FOUR_VIEW_PROMPT,
            ),
            action="generating_concept_image",
            file_suffix="four_view",
            metric_name="generate_obj_reference_four_view",
            include_recent_images=True,
        )

    def generate_3d_model(self, requirements: str) -> str:
        """
        ユーザーの要件が確定し、3Dモデルを作成する際に呼び出します。
        このツールは部品リストを抽出し、それに基づいて3Dモデル(OBJ)を生成し、保存します。

        Args:
            requirements: ユーザーが承認した確定要件を漏れなく列挙した文字列。家具種類、用途、外形寸法、素材、段数、扉・引き出し・脚・背板などの構成、必ず残すデザイン特徴、ユーザーが明示した変更点、コンセプト画像OK、4ビュー参照画像OK、寸法確認済みかを具体的に記述すること。絶対に「合意したデザイン」などの抽象的な要約にせず、架空の仕様や異なる家具の情報を捏造して含めないこと。
        Returns:
            処理結果のメッセージ（生成完了メッセージやエラー）
        """
        logger.info(f"3Dモデル生成ワークフローを開始します: {requirements}")
        self._update_action("generating_3d_model")
        start_time = time.perf_counter()
        result_msg = run_3d_generation_workflow(
            self.session_id, requirements, self.metrics_tracker
        )
        duration = time.perf_counter() - start_time
        self.metrics_tracker.add_custom_metric("generate_3d_model_workflow", duration)
        
        try:
            db = get_firestore_db()
            models_query = db.collection("FURNITURE_MODELS").where("session_id", "==", self.session_id).get()
            if models_query:
                latest_model = sorted(models_query, key=lambda d: d.to_dict().get("version_number", 0), reverse=True)[0]
                model_data = latest_model.to_dict()
                db.collection("TASKS").document(self.task_id).set({
                    "generated_data": {
                        "model_id": latest_model.id,
                        "version_number": model_data.get("version_number"),
                        "has_obj": model_data.get("has_obj", False),
                        "has_parts_list": model_data.get("has_parts_list", False),
                        "has_assembly_steps": model_data.get("has_assembly_steps", False),
                    }
                }, merge=True)
                logger.info(f"Updated TASKS/{self.task_id} with generated_data for model {latest_model.id}")
        except Exception as e:
            logger.error(f"Failed to update task with generated_data: {e}")

        self._update_action("thinking")
        return result_msg

    def generate_assembly_manual(self, **kwargs) -> str:
        """
        ユーザーが提示された3Dモデルに合意（確定）し、組み立て手順の作成を依頼した際に呼び出します。
        このツールは最新の3Dモデルデータから、必要な材料、ツール、および組み立て手順を生成し、保存します。

        Returns:
            処理結果のメッセージ（生成完了メッセージやエラー）
        """
        logger.info("組み立て手順生成ワークフローを開始します")
        self._update_action("generating_assembly_manual")
        start_time = time.perf_counter()
        result_msg = run_manual_generation_workflow(
            self.session_id, self.metrics_tracker
        )
        duration = time.perf_counter() - start_time
        self.metrics_tracker.add_custom_metric(
            "generate_assembly_manual_workflow", duration
        )

        try:
            db = get_firestore_db()
            models_query = db.collection("FURNITURE_MODELS").where("session_id", "==", self.session_id).get()
            if models_query:
                latest_model = sorted(models_query, key=lambda d: d.to_dict().get("version_number", 0), reverse=True)[0]
                model_data = latest_model.to_dict()
                db.collection("TASKS").document(self.task_id).set({
                    "generated_data": {
                        "model_id": latest_model.id,
                        "version_number": model_data.get("version_number"),
                        "has_obj": model_data.get("has_obj", False),
                        "has_parts_list": model_data.get("has_parts_list", False),
                        "has_assembly_steps": model_data.get("has_assembly_steps", False),
                    }
                }, merge=True)
                logger.info(f"Updated TASKS/{self.task_id} with generated_data for assembly manual: model {latest_model.id}")
        except Exception as e:
            logger.error(f"Failed to update task with generated_data for assembly manual: {e}")

        self._update_action("thinking")
        return result_msg
