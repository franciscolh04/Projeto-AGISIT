# AGISIT Chat Application - Group 06

A cloud-native real-time chat application deployed on Kubernetes with distributed microservices architecture, horizontal pod autoscaling, and comprehensive monitoring.

![Architecture Overview](readme_imgs/architecture-overview.png)

## Video Demonstration

**Watch the full system demonstration:** [YouTube Link](https://youtu.be/rE44SKyNc8A)
---

## Overview

### Project Description

This project implements a **cloud-native, enterprise-grade real-time chat application** that demonstrates the practical application of modern DevOps principles and cloud infrastructure management. The system is designed from the ground up with scalability, resilience, and observability as core requirements, deployed on Google Cloud Platform (GCP) using Kubernetes orchestration.

The application provides a complete messaging platform supporting both direct messages (DM) and group conversations, with real-time notifications delivered via WebSocket connections. Users authenticate through Keycloak, an industry-standard identity and access management solution, ensuring secure OAuth2/OIDC flows. The entire infrastructure is provisioned and managed using Infrastructure as Code (IaC) tools, making the deployment fully reproducible and version-controlled.

### Solution Architecture & Design

#### **Microservices Backend Architecture**

The backend follows a **microservices pattern** with three independent, loosely-coupled services, each responsible for a specific domain:

1. **User-Sync Service** (Python/FastAPI)
   - Manages user profile synchronization from Keycloak identity provider
   - Stores user metadata (username, email, avatar) in dedicated PostgreSQL database
   - Provides REST API endpoints for user creation, retrieval, and batch operations
   - Automatically triggered on first login to create user profiles

2. **Chat Service** (Python/FastAPI)
   - Handles all chat-related operations: creation, message persistence, and history retrieval
   - Supports both 1-on-1 direct messages and multi-participant group chats
   - Manages chat membership and message read receipts
   - Integrates with User-Sync Service to validate participants before chat creation

3. **Notification Service** (Python/FastAPI + WebSocket)
   - Maintains persistent WebSocket connections for real-time event delivery
   - Broadcasts new message notifications to all active participants instantly

Each microservice is **containerized using Docker**, enabling consistent deployment across environments. Services communicate via HTTP/REST APIs within the Kubernetes cluster network, leveraging service discovery through DNS.

#### **Distributed Database Architecture**

A critical architectural decision was adopting the **database-per-microservice pattern**, moving away from a traditional monolithic database approach:

- **users-postgres**: Dedicated PostgreSQL 15 instance co-located with User-Sync Service on Worker 4
  - Database: `users_db` with `user` table storing Keycloak-synchronized profiles
  - Isolation: User data changes don't impact chat operations

- **chat-postgres**: Dedicated PostgreSQL 15 instance co-located with Chat Service on Worker 2
  - Database: `chat_db` with tables for `chat`, `chat_member`, `message`, `message_status`
  - Isolation: Message volume growth doesn't affect user service performance

**Benefits of this architecture**:
- ✅ **Service Isolation**: Database failure in one service doesn't cascade to others
- ✅ **Independent Scaling**: Each database can be scaled based on its service's specific load patterns
- ✅ **Technology Flexibility**: Services can choose different database technologies if needed
- ✅ **Reduced Latency**: Co-location on the same worker node minimizes network hops
- ✅ **Clear Ownership**: Each team/service owns its data schema and migrations

#### **Frontend Application**

The client-side application is built with **React 18 + TypeScript**, leveraging modern frontend practices:

- **Vite**: Fast development server and optimized production builds
- **Zustand**: Lightweight state management for chat messages and user data
- **Axios**: HTTP client with Keycloak token injection interceptors
- **Native WebSocket API**: Real-time connection to Notification Service
- **Responsive Design**: Mobile-friendly UI with CSS Grid/Flexbox

The frontend is served as a **Single Page Application (SPA)**, containerized in Docker and deployed to Kubernetes Worker 5. Environment variables (API endpoints, Keycloak URL) are dynamically injected at build time based on the master node's external IP.

#### **Authentication & Authorization**

**Keycloak 24.0.1** provides enterprise-grade security:

- **OAuth2/OIDC Protocol**: Industry-standard authentication flow with PKCE
- **JWT Tokens**: Stateless authentication with 5-minute access token validity
- **Refresh Tokens**: 30-minute validity for seamless session renewal
- **Centralized Identity**: Single source of truth for user credentials
- **Pre-configured Realm**: `agisit` realm with `frontend` public client

Backend services validate JWT tokens by extracting the `sub` claim (Keycloak User ID) and verifying the signature.

#### **Kubernetes Orchestration**

The application runs on a **6-node Kubernetes cluster** (1 master + 5 workers) provisioned on GCP:

- **Control Plane** (Master Node): Hosts `kube-apiserver`, `etcd`, `kube-scheduler`, `kube-controller-manager`
- **Worker Nodes**: Run application pods with specific node assignments using `nodeSelector`

**Network Architecture**:
- **Calico CNI**: Provides pod-to-pod networking with network policies
- **NGINX Ingress Controller**: Unified API gateway running on master node
  - HTTPS (port 30424): TLS termination with self-signed certificates
  - HTTP (port 31227): Redirects to HTTPS for security
  - Path-based routing: `/auth` → Keycloak, `/api/*` → Backend services, `/` → Frontend

**Pod Distribution Strategy**:
```
Worker 1: Keycloak (authentication layer)
Worker 2: Chat Service + chat-postgres (message handling)
Worker 3: Notification Service (WebSocket server)
Worker 4: User-Sync Service + users-postgres (user management)
Worker 5: Frontend (React SPA)
```

**Both Prometheus and Grafana distribution in the workers is done by the k8s cluster, when these services are deployed.**

This distribution ensures **fault isolation** (service failures don't cascade) and **resource optimization** (CPU-intensive services on dedicated nodes).

#### **Horizontal Pod Autoscaling (HPA)**

All services (with exception to prometheus and grafana) implement **dynamic scaling** based on CPU utilization:

- **Trigger Threshold**: 60% average CPU utilization
- **Scaling Range**: 1 to 5 replicas per service
- **Scale-Up Behavior**: Immediate doubling of pods (100% increase every 15 seconds)
- **Scale-Down Behavior**: Gradual reduction (10% decrease every 60 seconds with 60s stabilization window)

This aggressive scale-up + conservative scale-down approach ensures:
- **Rapid response to load spikes** (e.g., viral message threads)
- **Stable service during traffic fluctuations** (prevents pod thrashing)
- **Cost optimization** (scales down when demand decreases)

The HPA integrates with Kubernetes **Metrics Server**, which scrapes cAdvisor metrics from kubelet to calculate pod CPU usage.

#### **Observability & Monitoring**

**Prometheus + Grafana** stack provides comprehensive system insights:

**Prometheus v2.48.0**:
- Scrapes metrics from backend services (`/metrics` endpoints with `prometheus_client` library)
- Collects container metrics from Kubernetes API Server (cAdvisor integration)
- Stores time-series data with 15-day retention
- Exposes PromQL query interface for custom dashboards

**Grafana Monitoring Dashboard**

The system includes a pre-configured **Grafana dashboard** ("AGISIT Overview") with 5 monitoring panels:

1. **HTTP Requests Rate by Service** - Timeseries showing requests/second for each microservice
2. **Total Requests by Service** - Gauge displaying cumulative request count
3. **CPU Usage by Pod** - Timeseries with HPA threshold line at 60%
4. **Memory Usage by Pod** - Timeseries showing memory consumption per pod
5. **Request Latency (p50 & p95)** - Full-width panel 

**Access**: `https://<MASTER_IP>:<NGINX-HTTPS-PORT>/grafana` (admin/admin)

**Custom Metrics Instrumentation**:
```python
# Backend services expose:
http_requests_total            # Counter by service, endpoint, status
http_request_duration_seconds  # Histogram for latency percentiles
inprogress_requests            # Gauge for concurrent requests
```

#### **Infrastructure as Code (IaC)**

**Terraform** provisions all GCP infrastructure:
- 6 Compute Engine instances (e2-medium, Ubuntu 22.04)
- Firewall rules for Kubernetes (6443, 10250), Calico (179), NodePorts (30000-32767)
- SSH key distribution for Ansible automation
- External IP assignment

**Ansible** orchestrates deployment in 7 sequential playbooks:
1. **00-ansible-gcp-configure-nodes.yml**: Disable swap, load kernel modules, install prerequisites
2. **01-ansible-k8s-install.yml**: Install containerd, kubeadm, kubelet, kubectl
3. **02-ansible-create-cluster.yml**: Initialize master with Calico CNI (`kubeadm init`)
4. **03-ansible-workers-join.yml**: Join workers to cluster using bootstrap token
5. **04-ansible-deploy-ingress.yml**: Deploy NGINX Ingress with dynamic TLS certificate generation
6. **05-ansible-cloud-build-deployment.yml**: Build Docker images, push to Artifact Registry, deploy services
7. **06-ansible-scaling.yml**: Deploy HPA

#### **Security Implementation**

**Transport Layer Security (TLS)**:
- Self-signed X.509 certificates generated dynamically with master node's external IP
- NGINX Ingress terminates TLS (HTTPS on port 30424)
- Internal cluster communication uses HTTP (trusted private network)
- Certificate validity: 365 days

**Network Security**:
- GCP firewall rules restrict ingress to necessary ports only
- Kubernetes Network Policies can be added for pod-to-pod segmentation
- Services exposed via ClusterIP (internal) or NodePort (external via Ingress)

**Authentication Flow**:
```
1. User clicks "Login" → Redirect to Keycloak
2. Keycloak validates credentials → Issues JWT access token + refresh token
3. Frontend stores tokens in memory → Includes in Authorization header for API calls
4. Backend validates JWT signature → Extracts user_id from "sub" claim
5. Backend authorizes request → Returns data
```

### Key Features

✅ **Real-time Messaging**: WebSocket-based instant notifications 
✅ **User Authentication**: OAuth2/OIDC via Keycloak with JWT token validation  
✅ **Direct & Group Chats**: Support for 1-on-1 and multi-user conversations  
✅ **Horizontal Autoscaling**: CPU-based HPA scaling from 1 to 5 replicas per service  
✅ **Distributed Databases**: PostgreSQL instances co-located with microservices for isolation  
✅ **TLS Security**: HTTPS with NGINX Ingress and self-signed certificates  
✅ **Comprehensive Monitoring**: Prometheus metrics + Grafana dashboards with custom KPIs  
✅ **Infrastructure as Code**: Fully automated deployment with Terraform/Ansible (15-minute setup)  
✅ **Fault Tolerance**: Service isolation prevents cascading failures  
✅ **Production-Ready**: Resource limits, health checks, rolling updates, persistent storage  

---

## Architecture

### System Components

```
┌─────────────────────────────────────────────────────────────┐
│                        Client Browser                       │
│                    (React + TypeScript)                     │
└────────────────────┬────────────────────────────────────────┘
                     │ HTTPS (TLS)
                     ▼
┌─────────────────────────────────────────────────────────────┐
│                    NGINX Ingress Controller                 │
│               (Master Node - 35.233.25.152)                 │
│            HTTPS: 30424  |  HTTP: 31227                     │
└─────────┬───────────────────┬──────────────┬────────────────┘
          │                   │              │
          ▼                   ▼              ▼
     ┌──────────┐        ┌──────────┐   ┌──────────┐
     │ Frontend │        │ Keycloak │   │Prometheus│
     │ (React)  │        │  (Auth)  │   │ Grafana  │
     │ Worker 5 │        │ Worker 1 │   │          │
     └──────────┘        └──────────┘   └──────────┘
          │
          ▼
┌─────────────────────────────────────────────────────────────┐
│                    Backend Microservices                    │
├────────────────┬────────────────────┬───────────────────────┤
│  User-Sync     │   Chat Service     │ Notification Service  │
│  Service       │                    │                       │
│  (Worker 4)    │   (Worker 2)       │   (Worker 3)          │
│  Port: 8000    │   Port: 8001       │   Port: 8002          │
│      ↓         │        ↓           │   (WebSocket)         │
│ ┌──────────┐   │  ┌──────────┐      │                       │
│ │users-    │   │  │chat-     │      │                       │
│ │postgres  │   │  │postgres  │      │                       │
│ │users_db  │   │  │chat_db   │      │                       │
│ └──────────┘   │  └──────────┘      │                       │
└────────────────┴────────────────────┴───────────────────────┘
```
---

## Prerequisites

Before starting, ensure you have the following installed and configured:

### Required Tools

| Tool | Version | Installation Command (macOS) |
|------|---------|------------------------------|
| **Terraform** | ≥ 1.5.0 | `brew install terraform` |
| **Ansible** | ≥ 2.15 | `brew install ansible` |
| **gcloud CLI** | Latest | `brew install google-cloud-sdk` |
| **kubectl** | ≥ 1.28 | `brew install kubectl` |
| **Docker** | ≥ 24.0 | [Docker Desktop](https://www.docker.com/products/docker-desktop/) |
| **Git** | Latest | `brew install git` |

### 🐳 Local Setup (Docker Compose)

For local development and testing without deploying to GCP, you can run the entire application stack using Docker Compose.

#### Configuration Steps

1. **Navigate to Docker directory**:
   ```bash
   cd infra/docker
   ```

2. **Configure Backend Services (User-Sync, Chat, Notification)**:
   
   Each backend service has a `.dockerignore` file that prevents the `.env` file from being copied into the Docker image. You need to comment this line to allow local environment variables:
   
   ```bash
   # Edit each service's .dockerignore
   # Comment out the .env line:
   
   # backend/user_sync/.dockerignore
   # backend/chat_service/.dockerignore
   # backend/notification_service/.dockerignore
   
   # Change from:
   .env
   
   # To:
   # .env
   ```

3. **Configure Frontend Environment Variables**:
   
   Edit `frontend/.env` to switch from cloud URLs to local Docker URLs:
   
   ```bash
   # Comment out cloud/Kubernetes variables (add # at the start):
   # VITE_KEYCLOAK_URL=https://35.241.187.149:31340/auth
   # VITE_KEYCLOAK_REALM=agisit
   # VITE_KEYCLOAK_CLIENT_ID=frontend
   # VITE_API_URL=https://35.241.187.149:31340/api/user
   # VITE_CHAT_API_URL=https://35.241.187.149:31340/api/chat
   # VITE_NOTIFICATION_API_URL=https://35.241.187.149:31340/api/notification
   
   # Uncomment local Docker variables (remove # at the start):
   VITE_KEYCLOAK_URL=http://localhost:8080/auth
   VITE_KEYCLOAK_REALM=agisit
   VITE_KEYCLOAK_CLIENT_ID=frontend
   VITE_API_URL=http://localhost:8000
   VITE_CHAT_API_URL=http://localhost:8001
   VITE_NOTIFICATION_API_URL=http://localhost:8002
   ```

4. **Start all services with Docker Compose**:
   ```bash
   docker-compose up -d
   ```
   
   This command will:
   - Build Docker images for all services
   - Start PostgreSQL databases (users-db, chat-db)
   - Start Keycloak authentication service
   - Start backend microservices (user-sync, chat, notification)
   - Start frontend React application
   
   **Expected output**: 9 containers running

5. **Verify all containers are running**:
   ```bash
   docker-compose ps
   ```
   

6. **Access the application**:
   - **Frontend**: http://localhost:5173
   - **Keycloak Admin**: http://localhost:8080/auth/admin (admin/admin)

#### Stopping the Local Environment

```bash
# Stop all containers (keeps data)
docker-compose stop

# Stop and remove containers (keeps images and volumes)
docker-compose down

# Stop and remove everything including volumes (fresh start)
docker-compose down -v
```

---

### ☁️ GCP Setup

This section guides you through setting up your Google Cloud Platform (GCP) project manually via the console. This only needs to be done once.

#### 1. Access GCP Console & Create Project

**Go to the GCP Console**: Open your browser and navigate to https://console.cloud.google.com/. Make sure you are logged in with the appropriate Google account (e.g., your @tecnico.ulisboa.pt account if using educational credits).

**Select or Create Project**:
- Click the project dropdown menu near the top left of the console (it might show an existing project name or "Select a project").
- In the window that opens, click "NEW PROJECT".

**Configure Your Project**:
- **Project Name**: Enter a descriptive name, we recommend: `agisit-project-g06-2025`.
- **Project ID**: By default, GCP generates an ID like `agisit-group-6-123456`. Click the "EDIT" link below the Project Name. Change the Project ID to match the ID you will use in subsequent commands, for example: `agisit-project-g06-2025`.
  
  > **Note**: Project IDs must be globally unique, lowercase, start with a letter, and contain only letters, numbers, or hyphens.

- **Billing Account**: Ensure the correct billing account is selected (especially if using educational credits).
- **Organization/Location**: Select if applicable (you must have the option `tecnico.ulisboa.pt`).
- Click "CREATE" and wait for the project to be provisioned (this might take a minute).

#### 2. Configure Local gcloud CLI

Make sure you have the Google Cloud SDK installed locally (if you don't, install it with the command we mentioned above). Then, configure your local environment to use the new project:

```bash
# Set your newly created project ID as the default for gcloud commands
gcloud config set project agisit-project-g06-2025  # <-- Replace with your chosen Project ID if different

# Log in to get Application Default Credentials (needed for Terraform/Ansible)
gcloud auth application-default login

# Log in with your user account (for general gcloud commands)
gcloud auth login
```

#### 3. Enable Required APIs

Enable the necessary APIs for Compute Engine (VMs) and Artifact Registry (Docker images):

```bash
gcloud services enable compute.googleapis.com
gcloud services enable artifactregistry.googleapis.com
```

#### 4. Create Artifact Registry Repository

Create a Docker repository in Artifact Registry to store your container images:

```bash
gcloud artifacts repositories create agisit-repo \
  --repository-format=docker \
  --location=europe-west1 \
  --description="AGISIT Docker images"
```

#### 5. Authenticate Docker
```bash
gcloud auth configure-docker europe-west1-docker.pkg.dev
```

#### 6. Create Service Account for Kubernetes

You must execute these steps manually using the gcloud command line on your local computer before running the `05-ansible-cloud-build-deployment.yml` playbook.

**Create the Service Account**: This account will be used by Kubernetes to authenticate with Artifact Registry.

```bash
gcloud iam service-accounts create agisit-pull \
    --display-name="AGISIT GKE Pull Account"
```

**Grant Permissions to the Service Account**: We need to allow this account to read (pull) images from Artifact Registry.

```bash
gcloud projects add-iam-policy-binding agisit-project-g06-2025 \
    --member="serviceAccount:agisit-pull@agisit-project-g06-2025.iam.gserviceaccount.com" \
    --role="roles/artifactregistry.reader" 
```

> **Note**: Verify that the project name and account name are correct

---

## Installation Guide

### Step 1: Clone Repository

1. **Clone our group's repository and navigate to the root folder of the project**
   ```bash
   git clone https://gitlab.rnl.tecnico.ulisboa.pt/agisit/agisit25-g6.git
   cd agisit25-g6
   ```

### Step 2: Configure Terraform

1. **Navigate to Terraform directory**:
   ```bash
   cd infra/terraform
   ```

2. **Generate SSH keys and Service Account key** (if not exists):
   ```bash
   mkdir -p ssh-keys
   ssh-keygen -t rsa -b 4096 -f ssh-keys/agisit-key -N ""
   ```

   **Create and Download the JSON Key File**: This is a crucial step that generates a .json file.
   
   Execute the command to create the key inside the `ssh-keys/` directory:

   ```bash
   gcloud iam service-accounts keys create ssh-keys/agisit-project-g06-2025.json \
       --iam-account="agisit-pull@agisit-project-g06-2025.iam.gserviceaccount.com"
   ```

3. **Initialize Terraform**:
   ```bash
   terraform init
   ```

4. **Review infrastructure plan**:
   ```bash
   terraform plan
   ```
   
   Review the output to ensure all resources will be created correctly.

5. **Apply Terraform configuration**:
   ```bash
   terraform apply
   ```
   
   Type `yes` when prompted to confirm resource creation.
   
   **Expected output**: 6 VMs created (1 master + 5 workers) with external IPs assigned.

### Step 3: Deploy Kubernetes Cluster

1. **Update Ansible hosts file with actual IP addresses**:
   
   After Terraform creates the VMs, you need to manually update the `gcphosts` file with the actual external IP addresses that were assigned to your instances. You can edit the file using `vim`, `nano`, or any text editor such as `VS Code`.
   
   ```bash
   # Edit the gcphosts file
   vim gcphosts
   ```
   
   Update each `ansible_host` entry with the corresponding external IP from the Terraform output:
   
   ```ini
   master    ansible_host=35.205.143.69 ansible_user=ubuntu ansible_connection=ssh ansible_ssh_private_key_file=ssh-keys/agisit-key
   worker1        ansible_host=35.195.165.66 ansible_user=ubuntu ansible_connection=ssh ansible_ssh_private_key_file=ssh-keys/agisit-key
   worker2        ansible_host=35.240.69.112 ansible_user=ubuntu ansible_connection=ssh ansible_ssh_private_key_file=ssh-keys/agisit-key
   worker3        ansible_host=35.241.180.80 ansible_user=ubuntu ansible_connection=ssh ansible_ssh_private_key_file=ssh-keys/agisit-key
   worker4        ansible_host=35.187.2.22 ansible_user=ubuntu ansible_connection=ssh ansible_ssh_private_key_file=ssh-keys/agisit-key
   worker5        ansible_host=34.52.137.188 ansible_user=ubuntu ansible_connection=ssh ansible_ssh_private_key_file=ssh-keys/agisit-key
   ```
   
   > **Important**: Replace the IP addresses shown above with the actual external IPs assigned to your VMs by Terraform. You can get these IPs from the Terraform output at the end of Step 2.

2. **Run initial Ansible playbooks** (00 to 04):
   ```bash
   # Configure nodes
   ansible-playbook 00-ansible-gcp-configure-nodes.yml
   
   # Install Kubernetes
   ansible-playbook 01-ansible-k8s-install.yml
   
   # Create cluster
   ansible-playbook 02-ansible-create-cluster.yml
   
   # Join workers
   ansible-playbook 03-ansible-workers-join.yml
   
   # Deploy NGINX Ingress
   ansible-playbook 04-ansible-start-deployment.yml
   ```

3. **Configure IP and Port variables**:
   
   **IMPORTANT**: Before proceeding, read the configuration guide:
   ```bash
   cat 04.05-MANUAL-CONFIG-IP-PORT.md
   ```
   
   Follow the instructions to update environment variables with your master node's IP and HTTPS port:
   - Update frontend `.env` file
   - Update Kubernetes deployment manifests
   - Update any hardcoded IP addresses

   After this, you must guarantee your docker daemon is running, in order to proceed to the next step.

### Step 4: Deploy Application and Monitoring

1. **Build and deploy application services**:
   ```bash
   ansible-playbook 05-ansible-cloud-build-deployment.yml
   ```
   
   This playbook will:
   - Build Docker images for all services (frontend + 3 backend services)
   - Push images to Google Artifact Registry
   - Deploy services to Kubernetes cluster
   - Deploy distributed databases (users-postgres, chat-postgres)

2. **Deploy monitoring stack**:
   ```bash
   ansible-playbook 06-ansible-deploy-monitoring.yml
   ```
   
   This playbook will:
   - Deploy Prometheus for metrics collection
   - Deploy Grafana with pre-configured dashboards
   - Configure scraping endpoints for all services

### Step 5: Verify Deployment

1. **Check all pods are running**:
   ```bash
   ssh -i ssh-keys/agisit-key ubuntu@$(terraform output -raw master_external_ip)
   sudo kubectl get pods -n agisit -o wide
   ```

2. **Get access URLs**:
   ```bash
   MASTER_IP=$(terraform output -raw master_external_ip)
   echo "Application: https://$MASTER_IP:30424/"
   echo "Grafana: https://$MASTER_IP:30424/grafana"
   ```

---

## Application Gallery

This section showcases the user interface and key features of the AGISIT Chat Application in action.

### 🔐 Authentication & User Management

#### Login Screen
**Keycloak OAuth2 authentication with PKCE flow**

![Initial Screen](readme_imgs/initial-screen.png)

![Login Screen](readme_imgs/login-screen.png)

*Users authenticate through Keycloak's secure OAuth2/OIDC login page*

---

#### User Registration
**New user account creation**

![User Registration](readme_imgs/user-registration.png)

*Keycloak registration form for creating new accounts*

---

### 💬 Chat Interface

#### Main Dashboard
**Overview of all active chats and conversations**

![Main Dashboard](readme_imgs/main-dashboard.png)

*Central hub showing list of direct messages and group chats with latest message previews*

---

#### Direct Message (1-on-1 Chat)
**Private conversation between two users**

![Direct Message Creation](readme_imgs/dm-creation.png)

![Direct Message](readme_imgs/direct-message.png)

*Real-time messaging with instant delivery and read receipts*

---

#### Group Chat
**Multi-participant conversation**

![Group Message Creation](readme_imgs/group-creation.png)

![Group Chat](readme_imgs/group-chat.png)

*Group conversation with multiple members, showing participant avatars and message history*

---

#### Real-time Notifications
**WebSocket-based instant message notifications**

![Real-time Notifications](readme_imgs/notifications.png)

*Toast notifications appearing instantly when new messages arrive via WebSocket*

---

### 👤 User Profile

#### Profile Management
**User profile page with Keycloak-synchronized data**

![User Profile](readme_imgs/user-profile.png)

*Display of user information (username, email, avatar) synchronized from Keycloak*

---

### 📊 Monitoring & Observability

#### Grafana Dashboard
**Real-time system metrics and performance monitoring**

![Grafana Overview](readme_imgs/grafana-dashboard.png)

*AGISIT Overview dashboard showing HTTP request rates, CPU usage, memory consumption, and request latency across all microservices*
