# Las tres tareas que quedan en marcha. CPU: la de Compose para el worker; dos copias de 0.5 suman el 1.0 de la API.
# La memoria es el mínimo que Fargate permite con esa CPU. La web usa el tamaño más chico que existe.
resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution["api"].arn
  task_role_arn            = aws_iam_role.task["api"].arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  volume {
    name = "secrets"
  }
  volume {
    name = "tmp"
  }

  container_definitions = jsonencode([
    local.init["api"],
    merge(local.hardened, {
      name         = "api"
      image        = local.images["api"]
      user         = "1000:1000"
      dependsOn    = local.after_init
      portMappings = [{ containerPort = 3000 }]
      mountPoints  = [local.secrets_mount, local.tmp_mount]
      environment = [
        { name = "TASKFLOW_PUBLIC_URL", value = var.public_url },
        { name = "DATABASE_HOST", value = aws_db_instance.main.address },
        { name = "PGSSLMODE", value = "verify-full" },
        { name = "NODE_EXTRA_CA_CERTS", value = "/run/secrets/rds-ca.pem" },
        { name = "RABBITMQ_HOST", value = local.broker_host },
        { name = "RABBITMQ_PORT", value = "5671" },
        # La leerá el adaptador de S3, que falta escribir.
        { name = "REPORTS_BUCKET", value = aws_s3_bucket.reports.bucket },
      ]
      # ECS reemplaza la tarea que falla aquí. Con la base caída no ayuda, así que no se mira /health/ready.
      healthCheck = {
        command     = ["CMD", "wget", "--quiet", "--spider", "http://127.0.0.1:3000/health/live"]
        interval    = 10
        timeout     = 5
        retries     = 3
        startPeriod = 30
      }
      logConfiguration = local.logs["api"]
    }),
    # Lee /metrics de su propia API y lo manda a CloudWatch. Si se cae, la API sigue.
    merge(local.hardened, {
      name              = "metrics"
      image             = local.images["otel-collector"]
      essential         = false
      memoryReservation = 128
      mountPoints       = [local.tmp_mount]
      environment = [{ name = "AOT_CONFIG_CONTENT", value = templatefile("${path.module}/collector.yaml", {
        region    = var.region
        log_group = aws_cloudwatch_log_group.metrics.name
      }) }]
      logConfiguration = local.logs["api"]
    }),
  ])
}

resource "aws_ecs_task_definition" "web" {
  family                   = "${local.name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution["web"].arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  volume {
    name = "secrets"
  }
  volume {
    name = "tmp"
  }

  container_definitions = jsonencode([
    local.init["web"],
    merge(local.hardened, {
      name         = "web"
      image        = local.images["web"]
      user         = "101:101"
      dependsOn    = local.after_init
      portMappings = [{ containerPort = 8080 }]
      mountPoints  = [local.tmp_mount]
      healthCheck = {
        command     = ["CMD", "wget", "--quiet", "--spider", "http://127.0.0.1:8081/"]
        interval    = 10
        timeout     = 5
        retries     = 3
        startPeriod = 10
      }
      logConfiguration = local.logs["web"]
    }),
  ])
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${local.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution["worker"].arn
  task_role_arn            = aws_iam_role.task["worker"].arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  volume {
    name = "secrets"
  }
  volume {
    name = "tmp"
  }
  # Provisional: con el adaptador de S3 desaparece. Hoy el worker no arranca sin una carpeta donde escribir.
  volume {
    name = "reports"
  }

  container_definitions = jsonencode([
    local.init["worker"],
    merge(local.hardened, {
      name      = "worker"
      image     = local.images["worker"]
      user      = "10001:10001"
      dependsOn = local.after_init
      mountPoints = [
        local.secrets_mount,
        local.tmp_mount,
        { sourceVolume = "reports", containerPath = "/reports", readOnly = false },
      ]
      environment = [
        { name = "DATABASE_HOST", value = aws_db_instance.main.address },
        { name = "PGSSLMODE", value = "verify-full" },
        { name = "PGSSLROOTCERT", value = "/run/secrets/rds-ca.pem" },
        { name = "RABBITMQ_HOST", value = local.broker_host },
        { name = "RABBITMQ_PORT", value = "5671" },
        { name = "REPORTS_BUCKET", value = aws_s3_bucket.reports.bucket },
      ]
      # Con la base caída, el worker conserva sus mensajes hasta 10 minutos y su comprobación falla. Son más de 10
      # minutos de fallos seguidos: si ECS lo reemplazara antes, cada mensaje gastaría un intento (ADR 0004).
      healthCheck = {
        command     = ["CMD", "python", "-m", "taskflow_worker.healthcheck"]
        interval    = 70
        timeout     = 5
        retries     = 10
        startPeriod = 30
      }
      logConfiguration = local.logs["worker"]
    }),
  ])
}
