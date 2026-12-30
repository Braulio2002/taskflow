# Lo que comparten las tareas de ECS: qué imagen usa cada una, qué claves recibe y cómo se preparan.
locals {
  images = {
    for name, repository in aws_ecr_repository.main : name => "${repository.repository_url}@${var.image_digests[name]}"
  }

  # secrets: clave = archivo que la aplicación espera en /run/secrets. owner: el usuario de su imagen.
  tasks = {
    api = {
      images = ["api", "tools", "otel-collector"]
      owner  = "1000:1000"
      secrets = {
        postgres_api    = "postgres_password"
        rabbitmq_api    = "rabbitmq_password"
        jwt_signing_key = "jwt_signing_key"
      }
    }
    web = { images = ["web", "tools"], owner = "101:101", secrets = {} }
    worker = {
      images  = ["worker", "tools"]
      owner   = "10001:10001"
      secrets = { postgres_worker = "postgres_password", rabbitmq_worker = "rabbitmq_password" }
    }
    migrations = {
      images = ["tools"]
      owner  = "10002:10002"
      secrets = {
        postgres_admin      = "postgres_admin"
        postgres_migrations = "postgres_migrations"
        postgres_api        = "postgres_api"
        postgres_worker     = "postgres_worker"
      }
    }
    topology = { images = ["worker"], owner = "10001:10001", secrets = {} }
    dead-letters = {
      images  = ["worker", "tools"]
      owner   = "10001:10001"
      secrets = { rabbitmq_operator = "rabbitmq_password" }
    }
  }

  # Las que entran a la base reciben además los certificados de RDS, para comprobar con quién hablan.
  database_tasks = ["api", "worker", "migrations"]

  logs = {
    for task, group in aws_cloudwatch_log_group.task : task => {
      logDriver = "awslogs"
      options   = { awslogs-group = group.name, awslogs-region = var.region, awslogs-stream-prefix = task }
    }
  }

  # Todo contenedor de la aplicación: disco de solo lectura y sin capacidades, como en Compose. Fargate no admite
  # no-new-privileges ni un límite de procesos.
  hardened = {
    essential              = true
    readonlyRootFilesystem = true
    linuxParameters        = { capabilities = { drop = ["ALL"] } }
    stopTimeout            = 30
  }

  tmp_mount     = { sourceVolume = "tmp", containerPath = "/tmp", readOnly = false }
  secrets_mount = { sourceVolume = "secrets", containerPath = "/run/secrets", readOnly = true }
  after_init    = [{ containerName = "init", condition = "SUCCESS" }]

  # El contenedor de inicio escribe las claves en archivos y abre /tmp. Corre como root y termina antes de que
  # arranque la aplicación.
  init = {
    for task, spec in local.tasks : task => {
      name                   = "init"
      image                  = local.images["tools"]
      essential              = false
      user                   = "0:0"
      readonlyRootFilesystem = true
      entryPoint             = ["/bin/sh", "-c"]
      command                = [file("${path.module}/write-secrets.sh")]
      environment = concat(
        [
          { name = "OWNER", value = spec.owner },
          { name = "SECRET_FILES", value = join(" ", concat(
            [for secret, target in spec.secrets : "${secret}:${target}"],
            contains(local.database_tasks, task) ? ["rds_ca:rds-ca.pem"] : []
          )) },
        ],
        contains(local.database_tasks, task) ? [{ name = "rds_ca", value = var.rds_ca_bundle }] : []
      )
      secrets = [for secret in keys(spec.secrets) : { name = secret, valueFrom = local.secret_arns[secret] }]
      mountPoints = concat(
        [
          { sourceVolume = "tmp", containerPath = "/mnt/tmp", readOnly = false },
          { sourceVolume = "secrets", containerPath = "/run/secrets", readOnly = false },
        ],
        task == "worker" ? [{ sourceVolume = "reports", containerPath = "/mnt/reports", readOnly = false }] : []
      )
      logConfiguration = local.logs[task]
    }
  }
}
