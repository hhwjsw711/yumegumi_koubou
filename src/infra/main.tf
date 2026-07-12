terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# 必要なAPIの有効化
resource "google_project_service" "firestore" {
  project            = var.project_id
  service            = "firestore.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "cloudtasks" {
  project            = var.project_id
  service            = "cloudtasks.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "cloudrun" {
  project            = var.project_id
  service            = "run.googleapis.com"
  disable_on_destroy = false
}

# Firestore データベースの作成 (Native mode)
resource "google_firestore_database" "default" {
  project     = var.project_id
  name        = "(default)"
  location_id = var.region
  type        = "FIRESTORE_NATIVE"

  depends_on = [
    google_project_service.firestore
  ]
}

# Cloud Storage バケットの作成
resource "google_storage_bucket" "yumegumi_bucket" {
  name          = "yumegumi-koubou-bucket"
  location      = var.region
  force_destroy = true

  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
}

# サービスアカウント
resource "google_service_account" "backend_sa" {
  account_id   = "yumegumi-backend-sa"
  display_name = "yumegumi Backend Service Account"
}

# プロジェクト情報の動的取得 (プロジェクト番号用)
data "google_project" "project" {
  project_id = var.project_id
}

# 必要な権限付与
resource "google_project_iam_member" "firestore_user" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.backend_sa.email}"
}

resource "google_project_iam_member" "storage_admin" {
  project = var.project_id
  role    = "roles/storage.objectAdmin"
  member  = "serviceAccount:${google_service_account.backend_sa.email}"
}

resource "google_project_iam_member" "tasks_enqueuer" {
  project = var.project_id
  role    = "roles/cloudtasks.enqueuer"
  member  = "serviceAccount:${google_service_account.backend_sa.email}"
}

# サービスアカウントが自身をOIDCトークンとして代行できるようにする設定 (Cloud Tasks実行用)
resource "google_service_account_iam_member" "backend_sa_self_user" {
  service_account_id = google_service_account.backend_sa.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.backend_sa.email}"
}

# デフォルトのCompute Engineサービスアカウントに対するCloud Buildビルド用権限
resource "google_project_iam_member" "compute_sa_storage_admin" {
  project = var.project_id
  role    = "roles/storage.admin"
  member  = "serviceAccount:${data.google_project.project.number}-compute@developer.gserviceaccount.com"
}

resource "google_project_iam_member" "compute_sa_artifact_admin" {
  project = var.project_id
  role    = "roles/artifactregistry.admin"
  member  = "serviceAccount:${data.google_project.project.number}-compute@developer.gserviceaccount.com"
}

# (run.invokerはworker_serviceに対する個別付与へ移動)

# Cloud Tasks Queue
resource "google_cloud_tasks_queue" "agent_tasks" {
  name     = "agent-tasks"
  location = var.region

  depends_on = [google_project_service.cloudtasks]
}

# API Service
resource "google_cloud_run_v2_service" "api_service" {
  name     = "yumegumi-api"
  location = var.region

  depends_on = [google_project_service.cloudrun]

  template {
    service_account = google_service_account.backend_sa.email
    containers {
      image = "us-docker.pkg.dev/cloudrun/container/hello" # ダミーイメージ。CI/CDで上書き

      env {
        name  = "PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "BUCKET_NAME"
        value = google_storage_bucket.yumegumi_bucket.name
      }
      env {
        name  = "TASK_QUEUE_NAME"
        value = google_cloud_tasks_queue.agent_tasks.name
      }
      env {
        name  = "WORKER_URL"
        value = "${google_cloud_run_v2_service.worker_service.uri}/internal/process_task"
      }
      env {
        name  = "SERVICE_ACCOUNT_EMAIL"
        value = google_service_account.backend_sa.email
      }
      env {
        name  = "ENV"
        value = "production"
      }
      env {
        name  = "GEMINI_API_KEY"
        value = var.gemini_api_key
      }
    }
  }

  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
      template[0].containers[0].command,
      template[0].containers[0].args
    ]
  }
}

# Worker Service
resource "google_cloud_run_v2_service" "worker_service" {
  name     = "yumegumi-worker"
  location = var.region

  depends_on = [google_project_service.cloudrun]

  template {
    service_account = google_service_account.backend_sa.email
    containers {
      image = "us-docker.pkg.dev/cloudrun/container/hello" # ダミーイメージ。CI/CDで上書き

      env {
        name  = "PROJECT_ID"
        value = var.project_id
      }
      env {
        name  = "BUCKET_NAME"
        value = google_storage_bucket.yumegumi_bucket.name
      }
      env {
        name  = "GEMINI_API_KEY"
        value = var.gemini_api_key
      }
    }
  }

  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
      template[0].containers[0].command,
      template[0].containers[0].args
    ]
  }
}

# GCSバケットへのbackend SAのアクセス権限 (バケットレベルで明示的に付与)
resource "google_storage_bucket_iam_member" "backend_sa_bucket_admin" {
  bucket = google_storage_bucket.yumegumi_bucket.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.backend_sa.email}"
}

# 公開APIへの未認証アクセス許可
resource "google_cloud_run_v2_service_iam_member" "api_public_access" {
  location = google_cloud_run_v2_service.api_service.location
  project  = google_cloud_run_v2_service.api_service.project
  name     = google_cloud_run_v2_service.api_service.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# Workerへの呼び出し権限（APIのService Accountのみに許可）
resource "google_cloud_run_v2_service_iam_member" "worker_invoker" {
  location = google_cloud_run_v2_service.worker_service.location
  project  = google_cloud_run_v2_service.worker_service.project
  name     = google_cloud_run_v2_service.worker_service.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.backend_sa.email}"
}
