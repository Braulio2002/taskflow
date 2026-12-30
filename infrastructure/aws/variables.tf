variable "region" {
  description = "Región de AWS. Los costos de docs/aws.md son de us-east-1."
  type        = string
  default     = "us-east-1"

  validation {
    condition     = can(regex("^[a-z]{2}-[a-z]+-[0-9]$", var.region))
    error_message = "region must look like us-east-1."
  }
}

variable "availability_zones" {
  description = "Las dos zonas de disponibilidad de la red."
  type        = list(string)
  default     = ["us-east-1a", "us-east-1b"]

  validation {
    condition     = length(distinct(var.availability_zones)) == 2
    error_message = "availability_zones must list two different zones."
  }
}

variable "public_url" {
  description = "Dirección con la que se abre TaskFlow, con https. Su dominio apunta al balanceador."
  type        = string

  validation {
    condition     = can(regex("^https://[^/]+$", var.public_url))
    error_message = "public_url must be an https origin, without a path."
  }
}

variable "certificate_arn" {
  description = "Certificado de ACM para el dominio de public_url."
  type        = string

  validation {
    condition     = can(regex("^arn:aws:acm:", var.certificate_arn))
    error_message = "certificate_arn must be an ACM certificate ARN."
  }
}

variable "image_digests" {
  description = "Digest de cada imagen ya publicada en ECR. Se despliega por digest, nunca por etiqueta."
  type        = map(string)

  validation {
    condition = (
      length(setsubtract(["api", "web", "worker", "tools", "otel-collector"], keys(var.image_digests))) == 0 &&
      alltrue([for digest in values(var.image_digests) : can(regex("^sha256:[0-9a-f]{64}$", digest))])
    )
    error_message = "image_digests needs a sha256 digest for api, web, worker, tools and otel-collector."
  }
}

variable "rds_ca_bundle" {
  description = "Certificados de RDS de la región, en PEM (truststore.pki.rds.amazonaws.com). Son públicos."
  type        = string

  validation {
    condition     = startswith(trimspace(var.rds_ca_bundle), "-----BEGIN CERTIFICATE-----")
    error_message = "rds_ca_bundle must be a PEM certificate bundle."
  }
}

variable "alarm_email" {
  description = "Correo que recibe las alarmas."
  type        = string

  validation {
    condition     = can(regex("^[^@ ]+@[^@ ]+$", var.alarm_email))
    error_message = "alarm_email must be an email address."
  }
}

variable "db_instance_class" {
  description = "Tamaño de la base de datos."
  type        = string
  default     = "db.t4g.micro"

  validation {
    condition     = startswith(var.db_instance_class, "db.")
    error_message = "db_instance_class must start with db."
  }
}

variable "mq_instance_type" {
  description = "Tamaño del broker. Amazon MQ ofrece RabbitMQ 4 solo en mq.m7g."
  type        = string
  default     = "mq.m7g.medium"

  validation {
    condition     = startswith(var.mq_instance_type, "mq.m7g.")
    error_message = "RabbitMQ 4 needs an mq.m7g instance type."
  }
}

variable "secrets_version" {
  description = "Súbelo para generar claves nuevas. No basta con aplicar: los pasos están en docs/aws.md."
  type        = number
  default     = 1

  validation {
    condition     = var.secrets_version >= 1
    error_message = "secrets_version starts at 1."
  }
}

variable "log_retention_days" {
  description = "Días que se guardan los registros."
  type        = number
  default     = 30

  validation {
    condition     = contains([7, 14, 30, 60, 90], var.log_retention_days)
    error_message = "log_retention_days must be 7, 14, 30, 60 or 90."
  }
}
