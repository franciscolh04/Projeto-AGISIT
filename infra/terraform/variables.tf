variable "project_id" {
  description = "GCP Project ID"
  type        = string
}

variable "region" {
  description = "GCP region"
  type        = string
  default     = "europe-west1"
}

variable "zone" {
  description = "GCP zone"
  type        = string
  default     = "europe-west1-b"
}

variable "os_image" {
  description = "OS image for the instances"
  type        = string
  default     = "ubuntu-2004-focal-v20240830"
}

variable "ssh_user" {
  description = "SSH username"
  type        = string
  default     = "ubuntu"
}

variable "GCP_MACHINE_TYPE" {
    default = "e2-standard-2"
}