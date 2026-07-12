output "api_url" {
  description = "yumegumi API の Cloud Run URL"
  value       = google_cloud_run_v2_service.api_service.uri
}

output "worker_url" {
  description = "yumegumi Worker の Cloud Run URL"
  value       = google_cloud_run_v2_service.worker_service.uri
}

output "bucket_name" {
  description = "GCS バケット名"
  value       = google_storage_bucket.yumegumi_bucket.name
}

output "backend_sa_email" {
  description = "バックエンドサービスアカウントのメールアドレス"
  value       = google_service_account.backend_sa.email
}
