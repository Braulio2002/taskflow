# Cada tarea baja solo sus imágenes, lee solo sus claves y escribe solo en su registro.
locals {
  ecs_tasks_trust = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  # La carga de la topología no usa el contenedor de inicio: recibe sus claves como variables.
  execution_secrets = {
    for task, spec in local.tasks : task => (
      task == "topology"
      ? ["rabbitmq_admin", "rabbitmq_api", "rabbitmq_worker", "rabbitmq_operator"]
      : keys(spec.secrets)
    )
  }

  # Lo que hace cada servicio por su cuenta. La web y las tareas puntuales no llaman a AWS.
  task_permissions = {
    api = [
      { Effect = "Allow", Action = ["s3:GetObject"], Resource = "${aws_s3_bucket.reports.arn}/*" },
      # Sin este permiso, S3 contesta 403 por un archivo que ya no existe, igual que por un permiso mal puesto.
      { Effect = "Allow", Action = ["s3:ListBucket"], Resource = aws_s3_bucket.reports.arn },
      { Effect = "Allow", Action = ["kms:Decrypt"], Resource = aws_kms_key.main.arn },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:DescribeLogStreams", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.metrics.arn}:*"
      },
    ]
    worker = [
      { Effect = "Allow", Action = ["s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.reports.arn}/*" },
      { Effect = "Allow", Action = ["kms:GenerateDataKey"], Resource = aws_kms_key.main.arn },
    ]
  }
}

resource "aws_iam_role" "execution" {
  for_each = local.tasks

  name               = "${local.name}-${each.key}-execution"
  assume_role_policy = local.ecs_tasks_trust
}

resource "aws_iam_role_policy" "execution" {
  for_each = local.tasks

  name = "start-the-task"
  role = aws_iam_role.execution[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [
        # Pedir la credencial de ECR no admite un recurso.
        { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
        {
          Effect   = "Allow"
          Action   = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
          Resource = [for image in each.value.images : aws_ecr_repository.main[image].arn]
        },
        {
          Effect   = "Allow"
          Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
          Resource = "${aws_cloudwatch_log_group.task[each.key].arn}:*"
        },
      ],
      length(local.execution_secrets[each.key]) == 0 ? [] : [
        {
          Effect = "Allow"
          Action = ["secretsmanager:GetSecretValue"]
          # El ARN de la clave de RDS dice al final qué campo se lee. El permiso es sobre el secreto entero.
          Resource = [
            for secret in local.execution_secrets[each.key] : trimsuffix(local.secret_arns[secret], ":password::")
          ]
        },
        { Effect = "Allow", Action = ["kms:Decrypt"], Resource = [aws_kms_key.main.arn] },
      ]
    )
  })
}

resource "aws_iam_role" "task" {
  for_each = local.task_permissions

  name               = "${local.name}-${each.key}"
  assume_role_policy = local.ecs_tasks_trust
}

resource "aws_iam_role_policy" "task" {
  for_each = local.task_permissions

  name   = "what-the-service-does"
  role   = aws_iam_role.task[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = each.value })
}

# Con este rol, ECS mueve el tráfico entre los dos grupos del balanceador.
resource "aws_iam_role" "deployment" {
  name = "${local.name}-deployment"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "deployment" {
  role       = aws_iam_role.deployment.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonECSInfrastructureRolePolicyForLoadBalancers"
}
