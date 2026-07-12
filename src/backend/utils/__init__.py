import logging
from google.cloud import storage
from google.cloud import firestore

import os

logger = logging.getLogger(__name__)

BUCKET_NAME = os.environ.get("BUCKET_NAME")
PROJECT_ID = os.environ.get("PROJECT_ID")


def get_firestore_db():
    return firestore.Client(project=PROJECT_ID)


def upload_to_gcs(
    session_id: str, file_path: str, file_bytes: bytes, content_type: str
) -> str:
    """Uploads a file to GCS under the session directory and returns the gs:// URI."""
    try:
        storage_client = storage.Client(project=PROJECT_ID)
        bucket = storage_client.bucket(BUCKET_NAME)

        blob_name = f"{session_id}/{file_path}"
        blob = bucket.blob(blob_name)

        blob.upload_from_string(file_bytes, content_type=content_type)
        logger.info(f"Uploaded file to GCS: gs://{BUCKET_NAME}/{blob_name}")
        return f"gs://{BUCKET_NAME}/{blob_name}"
    except Exception as e:
        logger.error(f"Failed to upload to GCS: {e}")
        return None


def download_conversation_from_gcs(conversation_id: str, local_path: str):
    """GCSから会話状態ファイル(.db)をローカルへダウンロード"""
    try:
        storage_client = storage.Client(project=PROJECT_ID)
        bucket = storage_client.bucket(BUCKET_NAME)
        blob_name = f"sessions/{conversation_id}.db"
        blob = bucket.blob(blob_name)
        
        if blob.exists():
            os.makedirs(os.path.dirname(local_path), exist_ok=True)
            blob.download_to_filename(local_path)
            logger.info(f"Downloaded conversation DB for {conversation_id} to {local_path}")
        else:
            logger.info(f"No conversation DB found on GCS for {conversation_id}")
    except Exception as e:
        logger.error(f"Failed to download conversation from GCS: {e}")


def upload_conversation_to_gcs(conversation_id: str, local_path: str):
    """ローカルの会話状態ファイル(.db)をGCSへアップロード"""
    if not os.path.exists(local_path):
        logger.warning(f"Local session DB {local_path} does not exist. Skipping GCS upload.")
        return
    try:
        storage_client = storage.Client(project=PROJECT_ID)
        bucket = storage_client.bucket(BUCKET_NAME)
        blob_name = f"sessions/{conversation_id}.db"
        blob = bucket.blob(blob_name)
        blob.upload_from_filename(local_path)
        logger.info(f"Uploaded conversation DB for {conversation_id} from {local_path}")
    except Exception as e:
        logger.error(f"Failed to upload conversation to GCS: {e}")
