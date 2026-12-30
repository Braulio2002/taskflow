# Diseño de TaskFlow en AWS (docs/aws.md, ADR 0014). Se valida en CI y nunca se aplica.
terraform {
  required_version = "= 1.17.3"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 6.75.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "= 3.9.1"
    }
  }

  # El estado guarda la clave de administración del broker: va cifrado, fuera del repositorio y con bloqueo.
  # El bucket se indica al iniciar, con -backend-config.
  backend "s3" {
    key          = "taskflow/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = { project = local.name, managed-by = "terraform" }
  }
}

data "aws_caller_identity" "current" {}

locals {
  name    = "taskflow"
  account = data.aws_caller_identity.current.account_id
}
