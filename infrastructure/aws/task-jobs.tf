# Tareas de una sola ejecución: se lanzan con "aws ecs run-task" y terminan (docs/aws.md).

# Antes de cada despliegue.
resource "aws_ecs_task_definition" "migrations" {
  family                   = "${local.name}-migrations"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution["migrations"].arn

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
    local.init["migrations"],
    merge(local.hardened, {
      name        = "migrations"
      image       = local.images["tools"]
      user        = "10002:10002"
      dependsOn   = local.after_init
      command     = ["/tools/migrate.sh"]
      mountPoints = [local.secrets_mount, local.tmp_mount]
      # migrate.sh todavía tiene fijos el nombre del servidor y la conexión sin TLS: falta que lea estas variables.
      environment = [
        { name = "DATABASE_HOST", value = aws_db_instance.main.address },
        { name = "PGSSLMODE", value = "verify-full" },
        { name = "PGSSLROOTCERT", value = "/run/secrets/rds-ca.pem" },
      ]
      logConfiguration = local.logs["migrations"]
    }),
  ])
}

# Al crear el broker, y cada vez que cambien las colas o sus claves. No escribe nada en disco.
resource "aws_ecs_task_definition" "topology" {
  family                   = "${local.name}-topology"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution["topology"].arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([
    merge(local.hardened, {
      name    = "topology"
      image   = local.images["worker"]
      user    = "10001:10001"
      command = ["python", "-c", file("${path.module}/load_topology.py")]
      environment = [
        { name = "BROKER_URL", value = local.broker_url },
        { name = "ADMIN_USER", value = local.broker_admin },
        { name = "DEFINITIONS", value = file("${path.module}/../rabbitmq/definitions.template.json") },
      ]
      secrets = [
        for user in ["admin", "api", "worker", "operator"] :
        { name = "${upper(user)}_PASSWORD", valueFrom = local.secret_arns["rabbitmq_${user}"] }
      ]
      logConfiguration = local.logs["topology"]
    }),
  ])
}

# Muestra los mensajes que nadie pudo procesar, sin sacarlos de su cola.
resource "aws_ecs_task_definition" "dead_letters" {
  family                   = "${local.name}-dead-letters"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution["dead-letters"].arn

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
    local.init["dead-letters"],
    merge(local.hardened, {
      name        = "dead-letters"
      image       = local.images["worker"]
      user        = "10001:10001"
      dependsOn   = local.after_init
      command     = ["python", "-m", "taskflow_worker.dead_letters"]
      mountPoints = [local.secrets_mount, local.tmp_mount]
      environment = [
        { name = "RABBITMQ_HOST", value = local.broker_host },
        { name = "RABBITMQ_PORT", value = "5671" },
        { name = "RABBITMQ_USER", value = "taskflow_operator" },
      ]
      logConfiguration = local.logs["dead-letters"]
    }),
  ])
}
