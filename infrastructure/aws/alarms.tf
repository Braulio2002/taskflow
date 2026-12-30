# Qué hacer ante cada una está en docs/aws.md.
locals {
  # Peticiones con error sobre el total. El objetivo es 99.5 % sin error. La de despliegue mira de minuto en minuto:
  # con el 10 % del tráfico, una versión rota ya sube la tasa total.
  error_rates = {
    availability-fast = { period = 300, periods = 3, threshold = 0.072 }
    availability-slow = { period = 3600, periods = 6, threshold = 0.03 }
    deploy-errors     = { period = 60, periods = 2, threshold = 0.02 }
  }
}

resource "aws_cloudwatch_metric_alarm" "error_rate" {
  for_each = local.error_rates

  alarm_name          = "${local.name}-${each.key}"
  comparison_operator = "GreaterThanThreshold"
  threshold           = each.value.threshold
  evaluation_periods  = each.value.periods
  treat_missing_data  = "notBreaching"
  # ECS lee el estado de la de despliegue, que fuera de uno no pide hacer nada: esa no envía correo.
  alarm_actions = each.key == "deploy-errors" ? [] : [aws_sns_topic.alarms.arn]

  # RequestCount no cuenta lo que el balanceador rechaza por no tener a quién enviarlo, que son los 503. Por eso van
  # aparte en el divisor: con el servicio caído, 0 atendidas y 50 rechazadas tienen que dar 100 %, no 0. Sin tráfico no
  # hay dato, porque CloudWatch descarta las divisiones entre cero.
  metric_query {
    id          = "rate"
    expression  = "(FILL(balancer, 0) + FILL(target, 0)) / (FILL(requests, 0) + FILL(rejected, 0))"
    return_data = true
  }

  dynamic "metric_query" {
    for_each = {
      requests = "RequestCount"
      rejected = "HTTPCode_ELB_503_Count"
      balancer = "HTTPCode_ELB_5XX_Count"
      target   = "HTTPCode_Target_5XX_Count"
    }

    content {
      id = metric_query.key
      metric {
        namespace   = "AWS/ApplicationELB"
        metric_name = metric_query.value
        dimensions  = { LoadBalancer = aws_lb.main.arn_suffix }
        period      = each.value.period
        stat        = "Sum"
      }
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "latency" {
  alarm_name          = "${local.name}-latency"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "TargetResponseTime"
  dimensions          = { LoadBalancer = aws_lb.main.arn_suffix }
  extended_statistic  = "p95"
  comparison_operator = "GreaterThanThreshold"
  # Son todas las respuestas, también las lecturas y los archivos de la web. NFR-02, que es solo de lo que se escribe,
  # lo mide k6.
  threshold          = 0.3
  period             = 60
  evaluation_periods = 5
  treat_missing_data = "notBreaching"
  alarm_actions      = [aws_sns_topic.alarms.arn]
}

# El objetivo es 99 % de los reportes listos en 30 s. La API cuenta los de la última hora.
resource "aws_cloudwatch_metric_alarm" "reports" {
  alarm_name          = "${local.name}-reports-late-or-failed"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0.01
  evaluation_periods  = 3
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]

  metric_query {
    id          = "rate"
    expression  = "IF(ready + failed > 0, failed / (ready + failed), 0)"
    return_data = true
  }

  dynamic "metric_query" {
    for_each = toset(["ready", "failed"])

    content {
      id = metric_query.key
      metric {
        namespace   = "TaskFlow"
        metric_name = "taskflow_recent_reports"
        dimensions  = { outcome = metric_query.key }
        period      = 300
        stat        = "Maximum"
      }
    }
  }
}

# Un evento que lleva un minuto sin salir: la cola no responde. Sin datos también suena: nadie está mirando.
resource "aws_cloudwatch_metric_alarm" "outbox" {
  alarm_name          = "${local.name}-outbox-stuck"
  namespace           = "TaskFlow"
  metric_name         = "taskflow_outbox_oldest_pending_event_seconds"
  statistic           = "Maximum"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 60
  period              = 60
  evaluation_periods  = 3
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

# La API no envía esta métrica si no puede leer las colas. Tres minutos sin datos también suenan.
resource "aws_cloudwatch_metric_alarm" "dead_letters" {
  for_each = toset(["worker.events.dead", "api.results.dead"])

  alarm_name          = "${local.name}-${each.key}"
  namespace           = "TaskFlow"
  metric_name         = "taskflow_dead_letters"
  dimensions          = { queue = each.key }
  statistic           = "Maximum"
  comparison_operator = "GreaterThanThreshold"
  threshold           = 0
  period              = 60
  evaluation_periods  = 3
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
}

# Menos de 4 GB libres, de los 20 con los que arranca.
resource "aws_cloudwatch_metric_alarm" "database_storage" {
  alarm_name          = "${local.name}-database-storage"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  statistic           = "Minimum"
  comparison_operator = "LessThanThreshold"
  threshold           = 4 * 1024 * 1024 * 1024
  period              = 300
  evaluation_periods  = 1
  alarm_actions       = [aws_sns_topic.alarms.arn]
}
