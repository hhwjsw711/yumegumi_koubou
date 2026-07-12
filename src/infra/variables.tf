variable "project_id" {
  description = "The GCP project ID"
  type        = string
}

variable "region" {
  description = "The GCP region for the Firestore database (e.g., asia-northeast1)"
  type        = string
  default     = "asia-northeast1"
}

variable "gemini_api_key" {
  description = "Gemini API Key for Agent model calls"
  type        = string
  sensitive   = true
}
