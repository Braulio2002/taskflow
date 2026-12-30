# RabbitMQ 4.3 administrado. Un solo nodo: sin cola, la API sigue atendiendo y el evento espera en su base (ADR 0014).
resource "aws_mq_configuration" "main" {
  name           = local.name
  engine_type    = "RabbitMQ"
  engine_version = "4.3"

  # Amazon MQ admite 512 KiB por mensaje. Una parte de la copia completa puede pesar más (ADR 0003): 1 MiB, como en local.
  data = "max_message_size = 1048576\n"
}

# Amazon MQ no tiene un argumento de solo escritura: esta es la única clave que queda en el estado.
resource "random_password" "broker_admin" {
  length  = 48
  special = false
}

resource "aws_mq_broker" "main" {
  broker_name        = local.name
  engine_type        = "RabbitMQ"
  engine_version     = "4.3"
  host_instance_type = var.mq_instance_type
  deployment_mode    = "SINGLE_INSTANCE"

  publicly_accessible        = false
  subnet_ids                 = [aws_subnet.private[0].id]
  security_groups            = [aws_security_group.main["broker"].id]
  auto_minor_version_upgrade = true

  configuration {
    id       = aws_mq_configuration.main.id
    revision = aws_mq_configuration.main.latest_revision
  }

  # Solo sirve para cargar la topología y para operar. Los servicios entran con sus propios usuarios.
  user {
    username = local.broker_admin
    password = random_password.broker_admin.result
  }

  logs {
    general = true
  }

  maintenance_window_start_time {
    day_of_week = "SUNDAY"
    time_of_day = "08:00"
    time_zone   = "UTC"
  }
}

locals {
  broker_admin = "taskflow_admin"
  broker_url   = aws_mq_broker.main.instances[0].console_url
  broker_host  = regex("^https://([^/:]+)", local.broker_url)[0]
}
