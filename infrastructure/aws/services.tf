resource "aws_ecs_cluster" "main" {
  name = local.name
}

# Dos copias fijas, una por zona. Sin escalado automático: el rol de la API admite 40 conexiones, cada copia abre
# hasta 10 y durante un despliegue conviven cuatro.
# La API recibe primero un 10 % del tráfico. La web cambia de una vez, para no mezclar archivos de dos versiones.
locals {
  exposed_services = {
    api = { strategy = "CANARY", task = aws_ecs_task_definition.api.arn, port = 3000, alarms = local.background_alarms }
    web = { strategy = "BLUE_GREEN", task = aws_ecs_task_definition.web.arn, port = 8080, alarms = [] }
  }
  # Las tareas nuevas de la API leen las respuestas del worker desde que arrancan, no solo con el 10 %, y el balanceador
  # no ve si eso falla. Los eventos los publica una sola copia, la que tiene el turno: una nueva lo toma recién cuando
  # se apagan las viejas (ADR 0002). Hasta entonces, outbox-stuck dice si las que siguen dejaron de publicar.
  background_alarms = [
    aws_cloudwatch_metric_alarm.outbox.alarm_name,
    aws_cloudwatch_metric_alarm.dead_letters["api.results.dead"].alarm_name,
  ]
}

resource "aws_ecs_service" "exposed" {
  for_each = local.exposed_services

  name                              = each.key
  cluster                           = aws_ecs_cluster.main.id
  task_definition                   = each.value.task
  desired_count                     = 2
  launch_type                       = "FARGATE"
  health_check_grace_period_seconds = 30

  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.main[each.key].id]
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.main["${each.key}-blue"].arn
    container_name   = each.key
    container_port   = each.value.port

    advanced_configuration {
      alternate_target_group_arn = aws_lb_target_group.main["${each.key}-green"].arn
      production_listener_rule   = aws_lb_listener_rule.main[each.key].arn
      role_arn                   = aws_iam_role.deployment.arn
    }
  }

  deployment_configuration {
    strategy             = each.value.strategy
    bake_time_in_minutes = 10

    dynamic "canary_configuration" {
      for_each = each.value.strategy == "CANARY" ? [1] : []

      content {
        canary_percent              = 10
        canary_bake_time_in_minutes = 10
      }
    }
  }

  # Si una de estas alarmas suena durante el despliegue, ECS vuelve a la versión anterior.
  alarms {
    enable   = true
    rollback = true
    alarm_names = concat([
      aws_cloudwatch_metric_alarm.error_rate["deploy-errors"].alarm_name,
      aws_cloudwatch_metric_alarm.latency.alarm_name,
    ], each.value.alarms)
  }

  depends_on = [aws_iam_role_policy.execution, aws_iam_role_policy_attachment.deployment]
}

# No atiende peticiones: se reemplaza copia por copia. Una consume y la otra espera (ADR 0004).
resource "aws_ecs_service" "worker" {
  name            = "worker"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.worker.arn
  desired_count   = 2
  launch_type     = "FARGATE"

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.main["worker"].id]
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  alarms {
    enable      = true
    rollback    = true
    alarm_names = [aws_cloudwatch_metric_alarm.dead_letters["worker.events.dead"].alarm_name]
  }

  depends_on = [aws_iam_role_policy.execution]
}
