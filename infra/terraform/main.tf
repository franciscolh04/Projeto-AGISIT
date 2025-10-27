terraform {
  required_version = ">= 1.0"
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
  zone    = var.zone
}

resource "google_compute_firewall" "cluster_rules" {
  name    = "cluster"
  network = "default"

  allow {
    protocol = "tcp"
    ports = ["80", "443", 
      "6443", "179", # Kubernetes API and Calico BGP
      "3000", "5000", "5001", "5002", "5432", "8080", "10250", "30000-32767" # Application services
    ]
  }

  # ref: https://docs.tigera.io/calico/latest/getting-started/kubernetes/requirements
  allow {
    protocol = "ipip" # protocol 4 for calico IP-in-IP encapsulation
  }

  source_ranges = ["0.0.0.0/0"]
  target_tags = ["cluster"]
}

###########  Web Servers   #############
# This method creates as many identical instances as the "count" index value
resource "google_compute_instance" "worker" {
    count = 5
    name = "worker${count.index+1}"
    machine_type = var.GCP_MACHINE_TYPE
    zone = var.zone

    boot_disk {
        initialize_params {
        # image list can be found at:
        # https://console.cloud.google.com/compute/images
        image = var.os_image
        }
    }

    network_interface {
        network = "default"
        access_config {
        }
    }

    metadata = {
      ssh-keys = "ubuntu:${file("${path.module}/ssh-keys/agisit-key.pub")}"
    }
  tags = ["cluster", "worker"]
}


###########  Master   #############
resource "google_compute_instance" "master" {
    name = "master"
    machine_type = var.GCP_MACHINE_TYPE
    zone = var.zone

    boot_disk {
        initialize_params {
        # image list can be found at:
        # https://console.cloud.google.com/compute/images
        image = var.os_image
        }
    }

    network_interface {
        network = "default"
        access_config {
        }
    }

    metadata = {
      ssh-keys = "ubuntu:${file("${path.module}/ssh-keys/agisit-key.pub")}"
    }

  tags = ["cluster", "master"]
}